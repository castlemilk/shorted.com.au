package main

import (
	"context"
	"errors"
	"strings"
	"testing"
)

// finishRunWithoutNarrative is the call main's fallback paths make.
func finishRunWithoutNarrative(ctx context.Context, store dataOnlyStore, slug string, data *ReportData, dryRun bool, cause error) error {
	return finishDataOnly(ctx, store, slug, data, dryRun, cause)
}

func TestDataOnlyHeadlineFollowsTheSlugShape(t *testing.T) {
	tests := []struct {
		slug, headline, summaryStart string
	}{
		{"2026-W48", "ASX Short Selling Report: Week 48, 2026", "Weekly short position data for week 48 of 2026. "},
		// A leading zero is not part of the week's name.
		{"2026-W06", "ASX Short Selling Report: Week 6, 2026", "Weekly short position data for week 6 of 2026. "},
		{"2026-W53", "ASX Short Selling Report: Week 53, 2026", "Weekly short position data for week 53 of 2026. "},
		// The bug this replaces: a monthly report headed "Week 2026-11".
		{"2026-11", "ASX Short Selling Report: November 2026", "Monthly short position data for November 2026. "},
		{"2026-01", "ASX Short Selling Report: January 2026", "Monthly short position data for January 2026. "},
		{"2025", "ASX Short Selling Report: 2025", "Yearly short position data for 2025. "},
		// Not a month: shown as given, no cadence claimed.
		{"2026-13", "ASX Short Selling Report: 2026-13", "Short position data for 2026-13. "},
		{"2026-00", "ASX Short Selling Report: 2026-00", "Short position data for 2026-00. "},
		{"latest", "ASX Short Selling Report: latest", "Short position data for latest. "},
	}
	data := &ReportData{MarketStats: MarketStats{TotalStocksShorted: 704, AvgShortPct: 1.657}}
	for _, tt := range tests {
		t.Run(tt.slug, func(t *testing.T) {
			if got := dataOnlyHeadline(tt.slug); got != tt.headline {
				t.Errorf("headline = %q, want %q", got, tt.headline)
			}
			want := tt.summaryStart + "704 stocks tracked with an average short position of 1.66%."
			if got := dataOnlySummary(tt.slug, data); got != want {
				t.Errorf("summary = %q, want %q", got, want)
			}
			if strings.Contains(dataOnlyHeadline(tt.slug), "Week "+tt.slug) {
				t.Errorf("headline still carries the raw slug as a week: %q", dataOnlyHeadline(tt.slug))
			}
		})
	}
}

// fakeDataOnlyStore records what the fallback asked the database to do.
type fakeDataOnlyStore struct {
	calls   int
	outcome dataOnlyOutcome
	err     error
}

func (f *fakeDataOnlyStore) store(context.Context, string, *ReportData) (dataOnlyOutcome, error) {
	f.calls++
	return f.outcome, f.err
}

// Both fallback paths (no key, a failed generation) store the figures and then
// fail the run with the DEGRADED code, so the cron monitor alerts.
func TestFallbackStoresThenFailsTheRun(t *testing.T) {
	llmErr := errors.New("GPT-5.2 pass 1 failed: boom")
	causes := map[string]error{
		"no OPENAI_API_KEY": errNoOpenAIKey,
		"generation failed": llmErr,
	}
	for name, cause := range causes {
		t.Run(name, func(t *testing.T) {
			db := &fakeDataOnlyStore{outcome: dataOnlyStored}
			err := finishRunWithoutNarrative(context.Background(), db.store, "2026-11", &ReportData{}, false, cause)
			if db.calls != 1 {
				t.Fatalf("store called %d times, want 1: the data-only report must still be stored", db.calls)
			}
			if err == nil {
				t.Fatal("a run without a narrative returned nil: it would exit 0 and page nobody")
			}
			if got := dataOnlyExitCode(err); got != exitCodeDegraded {
				t.Errorf("exit code = %d, want %d", got, exitCodeDegraded)
			}
			if !errors.Is(err, cause) {
				t.Errorf("the cause is lost from %v", err)
			}
			if !strings.Contains(err.Error(), "2026-11") || !strings.Contains(err.Error(), "data-only report was stored") {
				t.Errorf("error does not say what happened to the slug: %v", err)
			}
		})
	}
}

// A narrated report already stored is kept, and the run still fails: the
// generation it was asked for did not happen.
func TestFallbackOverANarratedReportStillFails(t *testing.T) {
	db := &fakeDataOnlyStore{outcome: dataOnlyKeptNarrated}
	err := finishRunWithoutNarrative(context.Background(), db.store, "2026-W48", &ReportData{}, false, errNoOpenAIKey)
	if got := dataOnlyExitCode(err); got != exitCodeDegraded {
		t.Fatalf("exit code = %d, want %d (err: %v)", got, exitCodeDegraded, err)
	}
	if !strings.Contains(err.Error(), "narrated report already stored was kept") {
		t.Errorf("error does not say the narrated report was kept: %v", err)
	}
}

// Nothing stored is the ordinary failure, not DEGRADED.
func TestFallbackStoreFailureIsExitOne(t *testing.T) {
	dbErr := errors.New("connection refused")
	db := &fakeDataOnlyStore{err: dbErr}
	err := finishRunWithoutNarrative(context.Background(), db.store, "2026-W48", &ReportData{}, false, errNoOpenAIKey)
	if !errors.Is(err, dbErr) {
		t.Fatalf("err = %v, want it to wrap the store error", err)
	}
	if got := dataOnlyExitCode(err); got != 1 {
		t.Errorf("exit code = %d, want 1", got)
	}
}

// A dry run writes nothing and succeeds on both paths, as it did before.
func TestFallbackDryRunWritesNothingAndPasses(t *testing.T) {
	for _, cause := range []error{errNoOpenAIKey, errors.New("generation failed")} {
		db := &fakeDataOnlyStore{}
		err := finishRunWithoutNarrative(context.Background(), db.store, "2026-W48", &ReportData{}, true, cause)
		if err != nil {
			t.Errorf("dry run returned %v, want nil", err)
		}
		if db.calls != 0 {
			t.Errorf("dry run called the store %d times", db.calls)
		}
	}
}
