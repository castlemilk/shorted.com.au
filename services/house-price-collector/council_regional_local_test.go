package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/absdata"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestRegionalDueAcrossShortMonthAndProviderCooldown(t *testing.T) {
	last := time.Date(2026, time.January, 31, 20, 0, 0, 0, time.UTC)
	if want := time.Date(2026, time.February, 1, 0, 0, 0, 0, time.UTC); regionalNextRun(regionalReceipt{LastSuccess: last}) != want {
		t.Fatal("a late January success must not suppress February")
	}
	now := time.Date(2026, time.February, 5, 15, 0, 0, 0, time.UTC)
	if until, blocked := regionalCloudWindow(now); !blocked || until.Day() != 6 || until.Hour() != 16 {
		t.Fatalf("expected monthly cloud window, got %s %v", until, blocked)
	}
	if _, blocked := regionalCloudWindow(now.Add(48 * time.Hour)); blocked {
		t.Fatal("cloud exclusion should be bounded")
	}
	for input, delay := range map[string]time.Duration{"": 24 * time.Hour, "60": 24 * time.Hour, "172800": 48 * time.Hour, now.Add(72 * time.Hour).Format(http.TimeFormat): 72 * time.Hour} {
		if got := regionalRetryAfter(now, input).Sub(now); got != delay {
			t.Errorf("retry-after %q = %v, want %v", input, got, delay)
		}
	}
}

func TestRegionalBackupForecastIncludesNextMonthGrace(t *testing.T) {
	now := time.Date(2026, time.December, 3, 0, 0, 0, 0, time.UTC)
	receipt := regionalReceipt{LastSuccess: now.Add(-24 * time.Hour)}
	local := time.Date(2027, time.January, 1, 0, 0, 0, 0, time.UTC)
	for worker, want := range map[regionalWorker]time.Time{
		regionalWorkerLocal:  local,
		regionalWorkerBackup: local.Add(24 * time.Hour),
	} {
		if next := regionalNextCheck(now, receipt, worker); !next.Equal(want) {
			t.Errorf("%s next check = %v; want %v", worker, next, want)
		}
	}
}

func TestRegionalPriceCoverageExcludesOtherMeasuresAndHistoricalCouncils(t *testing.T) {
	rows := []LGASeriesRow{
		{LGACode: "a", Measure: "house_median_price", Value: 1, Period: june30(2024)},
		{LGACode: "a", Measure: "house_median_price", Value: 2, Period: june30(2024)},
		{LGACode: "b", Measure: "house_median_price", Value: 0, Period: june30(2024)},
		{LGACode: "b", Measure: "house_median_price", Value: 1, Period: june30(2023)},
		{LGACode: "c", Measure: "attached_median_price", Value: 1, Period: june30(2024)},
		{LGACode: "d", Measure: "dwelling_approvals_fy", Value: 1, Period: june30(2025)},
	}
	if period, coverage := regionalPriceCoverage(rows, "house_median_price"); !period.Equal(june30(2024)) || coverage != 1 {
		t.Fatalf("sale period=%s house price coverage=%d", period, coverage)
	}
}

func seedRegionalFixture(t *testing.T, ctx context.Context, pool *pgxpool.Pool) {
	t.Helper()
	if _, err := pool.Exec(ctx, `
		CREATE TABLE lga (lga_code24 text PRIMARY KEY, kind text, state_code text, lga_name text);
		INSERT INTO lga SELECT i::text, 'council', 'NSW', 'Fixture' FROM generate_series(21000,21499) i;
		CREATE TABLE lga_series (
			lga_code24 text, measure text, period date, period_label text, value float8,
			unit text, source text, source_licence text, fetched_at timestamptz DEFAULT now(),
			PRIMARY KEY(lga_code24,measure,period,source));
		CREATE TABLE house_price_ingest_runs (
			source text PRIMARY KEY, last_period date, last_fetched_at timestamptz,
			rows_upserted integer, status text CHECK(status IN ('ok','error')), detail text);
	`); err != nil {
		t.Fatal(err)
	}
}

func TestRegionalLocalLifecycle(t *testing.T) {
	pool, ctx := replaceTestPool(t)
	seedRegionalFixture(t, ctx, pool)
	var requests, scenario atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if scenario.Load() == 429 {
			w.Header().Set("Retry-After", "172800")
			w.WriteHeader(429)
			return
		}
		if scenario.Load() == 403 {
			w.WriteHeader(403)
			return
		}
		writeRegionalFixtureCSV(w)
	}))
	defer server.Close()
	client := absdata.NewClient().WithoutRetries().WithBaseURL(server.URL)
	clock := time.Now().UTC()
	clock = time.Date(clock.Year(), clock.Month(), 15, 12, 0, 0, 0, time.UTC)
	run := func(at time.Time, statusOnly bool, want int) {
		t.Helper()
		if got := runCouncilRegionalWith(ctx, pool, client, func() time.Time { return at }, regionalWorkerLocal, statusOnly); got != want {
			t.Fatalf("code=%d want=%d", got, want)
		}
	}
	count := func(want int32) {
		t.Helper()
		if got := requests.Load(); got != want {
			t.Fatalf("requests=%d want=%d", got, want)
		}
	}
	run(clock, true, 0)
	release, err := lockOfficialJobSource(ctx, pool, regionalSource)
	if err != nil {
		t.Fatal(err)
	}
	run(clock, false, 0)
	release()
	count(0)
	if _, err := pool.Exec(ctx, "ALTER TABLE house_price_ingest_runs ADD CONSTRAINT reject_success CHECK (status <> 'ok')"); err != nil {
		t.Fatal(err)
	}
	run(clock, false, 1)
	var emptyRows int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM lga_series").Scan(&emptyRows); err != nil || emptyRows != 0 {
		t.Fatalf("failed receipt committed %d facts: %v", emptyRows, err)
	}
	if _, err := pool.Exec(ctx, "ALTER TABLE house_price_ingest_runs DROP CONSTRAINT reject_success"); err != nil {
		t.Fatal(err)
	}
	run(clock, false, 0)
	run(clock, false, 0)
	count(2)
	var vintage string
	var rows int
	if err := pool.QueryRow(ctx, `SELECT max(period)::text, count(*) FROM lga_series WHERE measure='house_median_price'`).Scan(&vintage, &rows); err != nil || vintage != "2024-06-30" || rows != 500 {
		t.Fatalf("median receipt period=%s rows=%d err=%v", vintage, rows, err)
	}
	scenario.Store(429)
	nextMonth := clock.AddDate(0, 1, 0)
	run(nextMonth, false, 1)
	count(3)
	run(nextMonth.Add(time.Hour), false, 0)
	count(3)
	scenario.Store(403)
	run(nextMonth.Add(72*time.Hour), false, 1)
	count(4)
	var receipt string
	if err := pool.QueryRow(ctx, `SELECT detail FROM house_price_ingest_runs WHERE status='error'`).Scan(&receipt); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(receipt, "access_denied") || !strings.Contains(receipt, "last_local_success") {
		t.Fatal("access denial lost the last local success")
	}
}

func writeRegionalFixtureCSV(w http.ResponseWriter) {
	_, _ = fmt.Fprintln(w, "LGA_2021,MEASURE,TIME_PERIOD,OBS_VALUE")
	for i := 21000; i < 21500; i++ {
		_, _ = fmt.Fprintf(w, "%d,HOUSES_3,2024,510000\n%d,HOUSES_5,2024,310000\n%d,BUILDING_4,2025,11\n", i, i, i)
	}
}
