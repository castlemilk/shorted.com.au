package main

// The data-only fallback: what a run stores when it has the period's figures
// but could not get a narrative out of the LLM.
//
// The report is still stored and published, because the figures are right and
// a page with numbers beats a 404. But the run FAILS (exit 10, DEGRADED), so
// the cron monitor alerts. Between 2026-10-30 and 2026-12-01 every weekly and
// monthly report was published this way with exit 0 and nobody was told.
//
// A fallback row is told apart from a narrated one by what it lacks: llm_model
// is NULL and narrative is '{}' (through the API: an empty narrative, no FAQs
// and quality_score 0). No column names it, so dataOnlyUpsertSQL's guard is
// the single definition of "this row is a fallback".

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"regexp"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// exitCodeDegraded is the jobs monolith's convention (runner.ExitCodeError's
// doc): 10 = DEGRADED, part of the work landed and part did not. Here the
// figures were stored and the narrative was not. Exit 1 stays "nothing was
// stored". `shorted weekly-report` exits the same way; keep the two in step.
const exitCodeDegraded = 10

// errNoOpenAIKey is the cause recorded when the run has no key to narrate with.
var errNoOpenAIKey = errors.New("OPENAI_API_KEY is not set")

// dataOnlyOutcome is what the fallback write did to the slug's row.
type dataOnlyOutcome int

const (
	// dataOnlyStored: no row existed, or the existing row was itself a
	// fallback; the row now holds this run's figures.
	dataOnlyStored dataOnlyOutcome = iota
	// dataOnlyKeptNarrated: a narrated report is already stored for the slug
	// and was left exactly as it was.
	dataOnlyKeptNarrated
)

// narrativeMissingError is the outcome of every run that ends in the fallback.
// It is always an error: main turns it into exit 10.
type narrativeMissingError struct {
	Slug    string
	Cause   error
	Outcome dataOnlyOutcome
}

func (e *narrativeMissingError) Error() string {
	stored := "a data-only report was stored and published in its place"
	if e.Outcome == dataOnlyKeptNarrated {
		stored = "the narrated report already stored was kept"
	}
	return fmt.Sprintf("weekly-report: DEGRADED no narrative for %s (%v); %s", e.Slug, e.Cause, stored)
}

func (e *narrativeMissingError) Unwrap() error { return e.Cause }

// dataOnlyStore writes the fallback row. It is a parameter so the exit
// behaviour is testable without a database.
type dataOnlyStore func(ctx context.Context, slug string, data *ReportData) (dataOnlyOutcome, error)

// finishDataOnly ends a run that has no narrative. cause is why.
//
//   - dry run: nothing is written and the run succeeds, as before.
//   - the write fails: an ordinary error (exit 1), nothing was stored.
//   - the write succeeds: a *narrativeMissingError, so the run still fails.
func finishDataOnly(ctx context.Context, store dataOnlyStore, slug string, data *ReportData, dryRun bool, cause error) error {
	if dryRun {
		log.Printf("DRY RUN - would store data-only report for %s (%v)", slug, cause)
		return nil
	}
	outcome, err := store(ctx, slug, data)
	if err != nil {
		return fmt.Errorf("store data-only report: %w", err)
	}
	if outcome == dataOnlyKeptNarrated {
		log.Printf("A narrated report is already stored for %s; it was not overwritten by the data-only fallback", slug)
	} else {
		log.Printf("Stored data-only report for %s (no narrative)", slug)
	}
	return &narrativeMissingError{Slug: slug, Cause: cause, Outcome: outcome}
}

// The slug shapes, the same three the read path filters on
// (reportSlugPatterns in services/shorts/internal/store/shorts/postgres_reports.go).
var (
	weeklySlugRe  = regexp.MustCompile(`^(\d{4})-W(\d{2})$`)
	monthlySlugRe = regexp.MustCompile(`^(\d{4})-(\d{2})$`)
	yearlySlugRe  = regexp.MustCompile(`^\d{4}$`)
)

// dataOnlyPeriod names a slug's period twice: for the headline ("Week 48,
// 2026", "November 2026", "2025") and for the summary sentence ("Weekly short
// position data for week 48 of 2026"). A slug of no known shape is shown as it
// is, with no cadence claimed.
func dataOnlyPeriod(slug string) (headline, sentence string) {
	if m := weeklySlugRe.FindStringSubmatch(slug); m != nil {
		week, _ := strconv.Atoi(m[2])
		return fmt.Sprintf("Week %d, %s", week, m[1]),
			fmt.Sprintf("Weekly short position data for week %d of %s", week, m[1])
	}
	if m := monthlySlugRe.FindStringSubmatch(slug); m != nil {
		if month, _ := strconv.Atoi(m[2]); month >= 1 && month <= 12 {
			name := fmt.Sprintf("%s %s", time.Month(month), m[1])
			return name, "Monthly short position data for " + name
		}
	}
	if yearlySlugRe.MatchString(slug) {
		return slug, "Yearly short position data for " + slug
	}
	return slug, "Short position data for " + slug
}

// dataOnlyHeadline is the fallback headline. It used to be "Week <slug>" for
// every cadence, so a monthly report read "Week 2026-11".
func dataOnlyHeadline(slug string) string {
	headline, _ := dataOnlyPeriod(slug)
	return "ASX Short Selling Report: " + headline
}

// dataOnlySummary is the fallback standfirst.
func dataOnlySummary(slug string, data *ReportData) string {
	_, sentence := dataOnlyPeriod(slug)
	return fmt.Sprintf("%s. %d stocks tracked with an average short position of %.2f%%.",
		sentence, data.MarketStats.TotalStocksShorted, data.MarketStats.AvgShortPct)
}

// dataOnlyUpsertSQL writes the fallback row. The WHERE on the conflict branch
// is the no-overwrite rule: only a row that is itself a fallback is updated. A
// narrated report, published or held back by the quality gate, is never
// touched, and the statement then affects zero rows.
//
// The other direction needs nothing here: storeReport's upsert sets every
// column, so a later narrated run replaces a fallback row whole.
const dataOnlyUpsertSQL = `
	INSERT INTO weekly_reports (
		week_slug, report_date, previous_date, headline, summary,
		narrative, top_shorted, risers, fallers, market_stats,
		industry_breakdown, published_at
	) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
	ON CONFLICT (week_slug) DO UPDATE SET
		report_date = EXCLUDED.report_date,
		previous_date = EXCLUDED.previous_date,
		headline = EXCLUDED.headline,
		summary = EXCLUDED.summary,
		top_shorted = EXCLUDED.top_shorted,
		risers = EXCLUDED.risers,
		fallers = EXCLUDED.fallers,
		market_stats = EXCLUDED.market_stats,
		-- Enrichment is WARN-and-continue: a failed industry query yields a
		-- NULL breakdown, which must never clobber a previously stored one.
		industry_breakdown = COALESCE(EXCLUDED.industry_breakdown, weekly_reports.industry_breakdown),
		published_at = NOW()
	WHERE weekly_reports.llm_model IS NULL
	  AND weekly_reports.narrative = '{}'::jsonb
`

// storeDataOnlyReport writes the fallback row for slug and says whether a
// narrated report stood in its way.
func storeDataOnlyReport(ctx context.Context, db *pgxpool.Pool, slug string, data *ReportData) (dataOnlyOutcome, error) {
	var cols [4]string
	for i, f := range []struct {
		name string
		v    any
	}{
		{"top_shorted", data.TopShorted},
		{"risers", data.Risers},
		{"fallers", data.Fallers},
		{"market_stats", data.MarketStats},
	} {
		b, err := json.Marshal(f.v)
		if err != nil {
			return dataOnlyStored, fmt.Errorf("marshal %s: %w", f.name, err)
		}
		cols[i] = string(b)
	}

	tag, err := db.Exec(ctx, dataOnlyUpsertSQL,
		slug, data.ReportDate, data.PreviousDate, dataOnlyHeadline(slug), dataOnlySummary(slug, data),
		`{}`, cols[0], cols[1], cols[2], cols[3],
		marshalIndustryBreakdown(data),
	)
	if err != nil {
		return dataOnlyStored, err
	}
	if tag.RowsAffected() == 0 {
		return dataOnlyKeptNarrated, nil
	}
	return dataOnlyStored, nil
}

// dataOnlyExitCode is the process exit code for finishDataOnly's result: 0 for
// a dry run, exitCodeDegraded once the fallback has been dealt with, 1 when
// nothing could be stored.
func dataOnlyExitCode(err error) int {
	var missing *narrativeMissingError
	switch {
	case err == nil:
		return 0
	case errors.As(err, &missing):
		return exitCodeDegraded
	default:
		return 1
	}
}
