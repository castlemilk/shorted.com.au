package weeklyreport

// Real-Postgres tests for the two upserts on weekly_reports, against the table
// as migrations 000016, 000018 and 000019 build it: a data-only fallback never
// overwrites a narrated report, and a narrated run replaces a fallback whole.
// They need a disposable server: a URL in WEEKLY_REPORT_TEST_DATABASE_URL, or a
// container when WEEKLY_REPORT_TESTCONTAINERS=1 with the testcontainers tag.
// Without either, the tests skip. make test-weeklyreport-pg runs them.

import (
	"context"
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"

	"github.com/castlemilk/shorted.com.au/services/pkg/testpostgres"
)

// TestMain removes the container the suite starts under WEEKLY_REPORT_TESTCONTAINERS=1.
func TestMain(m *testing.M) {
	os.Exit(testpostgres.Main(m))
}

const weeklyReportMigrationsDir = "../../../../migrations"

var weeklyReportMigrations = []string{
	"000016_add_weekly_reports.up.sql",
	"000018_add_generation_history.up.sql",
	"000019_add_citations_and_trend_insights.up.sql",
}

func weeklyReportTestDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn, err := testpostgres.Admin("WEEKLY_REPORT_TEST_DATABASE_URL", "WEEKLY_REPORT_TESTCONTAINERS")
	require.NoError(t, err)
	if dsn == "" {
		t.Skip("set WEEKLY_REPORT_TEST_DATABASE_URL, or WEEKLY_REPORT_TESTCONTAINERS=1 with -tags=testcontainers")
	}
	ctx := context.Background()
	name := fmt.Sprintf("weeklyreport_%d_%d", time.Now().UnixNano()%1e9, rand.Intn(1e6))

	admin, err := pgxpool.New(ctx, dsn)
	require.NoError(t, err)
	_, err = admin.Exec(ctx, "CREATE DATABASE "+name)
	require.NoError(t, err)
	t.Cleanup(func() {
		admin.Close()
		cleanup, err := pgxpool.New(context.Background(), dsn)
		if err != nil {
			return
		}
		defer cleanup.Close()
		_, _ = cleanup.Exec(context.Background(), "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})

	cfg, err := pgxpool.ParseConfig(dsn)
	require.NoError(t, err)
	cfg.ConnConfig.Database = name
	// The production pool runs simple protocol, so the statements here must too.
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	for _, file := range weeklyReportMigrations {
		sql, err := os.ReadFile(filepath.Join(weeklyReportMigrationsDir, file))
		require.NoError(t, err)
		_, err = pool.Exec(ctx, string(sql))
		require.NoError(t, err, file)
	}
	return pool
}

// storedReport is the part of a weekly_reports row the rules are about.
type storedReport struct {
	Headline, Summary, Narrative, TopShorted string
	Model                                    *string
	Quality                                  *float64
	Published                                bool
}

func readStoredReport(t *testing.T, pool *pgxpool.Pool, slug string) storedReport {
	t.Helper()
	var r storedReport
	err := pool.QueryRow(context.Background(), `
		SELECT headline, summary, narrative::text, top_shorted::text, llm_model, quality_score, published_at IS NOT NULL
		FROM weekly_reports WHERE week_slug = $1`, slug).
		Scan(&r.Headline, &r.Summary, &r.Narrative, &r.TopShorted, &r.Model, &r.Quality, &r.Published)
	require.NoError(t, err)
	return r
}

func reportDataFor(slug, topCode string) *ReportData {
	return &ReportData{
		WeekSlug:     slug,
		ReportDate:   "2026-11-25",
		PreviousDate: "2026-10-26",
		TopShorted:   []TopStock{{Rank: 1, Code: topCode, Name: topCode + " Ltd", ShortPct: 20.8}},
		Risers:       []Mover{},
		Fallers:      []Mover{},
		MarketStats:  MarketStats{TotalStocksShorted: 704, AvgShortPct: 1.66},
	}
}

func narratedResult() *NarrativeResult {
	return &NarrativeResult{
		Headline:  "GMD shorts pile in as lithium names crowd the top 10",
		Summary:   "A written standfirst.",
		Narrative: Narrative{OpeningHook: "The hook.", TopAnalysis: "The top.", Outlook: "The outlook."},
		FAQs:      []FAQ{{Question: "Q?", Answer: "A."}},
		Model:     "gpt-5.2",
	}
}

func TestWeeklyReportPGFallbackOnAnEmptySlugIsStoredAndPublished(t *testing.T) {
	pool := weeklyReportTestDB(t)
	ctx := context.Background()

	outcome, err := storeDataOnlyReport(ctx, pool, "2026-11", reportDataFor("2026-11", "GMD"))
	require.NoError(t, err)
	require.Equal(t, dataOnlyStored, outcome)

	got := readStoredReport(t, pool, "2026-11")
	require.Equal(t, "ASX Short Selling Report: November 2026", got.Headline)
	require.Equal(t, "{}", got.Narrative)
	require.Nil(t, got.Model, "llm_model NULL is what marks a fallback row")
	require.Nil(t, got.Quality)
	require.True(t, got.Published)
}

// A second failed run refreshes its own fallback row: the guard only protects
// narrated reports.
func TestWeeklyReportPGFallbackRefreshesAFallback(t *testing.T) {
	pool := weeklyReportTestDB(t)
	ctx := context.Background()

	_, err := storeDataOnlyReport(ctx, pool, "2026-W48", reportDataFor("2026-W48", "PLS"))
	require.NoError(t, err)
	outcome, err := storeDataOnlyReport(ctx, pool, "2026-W48", reportDataFor("2026-W48", "GMD"))
	require.NoError(t, err)
	require.Equal(t, dataOnlyStored, outcome)
	require.Contains(t, readStoredReport(t, pool, "2026-W48").TopShorted, "GMD")
}

// The rerun after the LLM is fixed: the narrated upsert replaces every part of
// the fallback row, and the row stops looking like a fallback.
func TestWeeklyReportPGNarratedRunReplacesAFallback(t *testing.T) {
	pool := weeklyReportTestDB(t)
	ctx := context.Background()

	_, err := storeDataOnlyReport(ctx, pool, "2026-11", reportDataFor("2026-11", "PLS"))
	require.NoError(t, err)

	narrative := narratedResult()
	require.NoError(t, storeReport(ctx, pool, "2026-11", reportDataFor("2026-11", "GMD"), narrative,
		&QualityResult{Score: 0.9, PublishReady: true}))

	got := readStoredReport(t, pool, "2026-11")
	require.Equal(t, narrative.Headline, got.Headline)
	require.Equal(t, narrative.Summary, got.Summary)
	require.Contains(t, got.Narrative, "The hook.")
	require.Contains(t, got.TopShorted, "GMD")
	require.NotNil(t, got.Model)
	require.Equal(t, "gpt-5.2", *got.Model)
	require.NotNil(t, got.Quality)
	require.True(t, got.Published)

	var rows int
	require.NoError(t, pool.QueryRow(ctx, `SELECT count(*) FROM weekly_reports WHERE week_slug = '2026-11'`).Scan(&rows))
	require.Equal(t, 1, rows)
}

// The no-overwrite rule. Before the guard, a fallback over a narrated report
// replaced its headline, summary and figures and left the narrative under them.
func TestWeeklyReportPGFallbackNeverOverwritesANarratedReport(t *testing.T) {
	pool := weeklyReportTestDB(t)
	ctx := context.Background()

	for _, tt := range []struct {
		name    string
		slug    string
		quality *QualityResult
	}{
		{"published", "2026-W43", &QualityResult{Score: 0.9, PublishReady: true}},
		// Held back by the quality gate: a fallback must not publish it either.
		{"held by the quality gate", "2026-W42", &QualityResult{Score: 0.3, PublishReady: false}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			require.NoError(t, storeReport(ctx, pool, tt.slug, reportDataFor(tt.slug, "DRO"), narratedResult(), tt.quality))
			before := readStoredReport(t, pool, tt.slug)

			outcome, err := storeDataOnlyReport(ctx, pool, tt.slug, reportDataFor(tt.slug, "GMD"))
			require.NoError(t, err)
			require.Equal(t, dataOnlyKeptNarrated, outcome)
			require.Equal(t, before, readStoredReport(t, pool, tt.slug), "the narrated row changed")
			require.Equal(t, tt.quality.PublishReady, before.Published)
		})
	}
}
