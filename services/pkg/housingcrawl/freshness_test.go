package housingcrawl

import (
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	_ FreshnessQuerier = (*pgxpool.Pool)(nil)
	_ FreshnessQuerier = (pgx.Tx)(nil)
)

func freshnessTarget(display, state, postcode string) Target {
	return Target{Suburb: display, Display: display, State: state, Postcode: postcode}
}

func freshnessAgo(now time.Time, age time.Duration) *time.Time {
	last := now.Add(-age)
	return &last
}

func TestClassifyFreshness_TTLBoundary(t *testing.T) {
	now := time.Date(2026, 12, 4, 3, 0, 0, 0, time.UTC)
	rows := []FreshnessRow{
		{Target: freshnessTarget("Fresh", "NSW", "2000"), LastCrawled: freshnessAgo(now, 23*time.Hour)},
		{Target: freshnessTarget("Boundary", "NSW", "2001"), LastCrawled: freshnessAgo(now, 24*time.Hour)},
		{Target: freshnessTarget("Stale", "VIC", "3000"), LastCrawled: freshnessAgo(now, 25*time.Hour)},
		{Target: freshnessTarget("Never", "QLD", "4000")},
	}

	got := ClassifyFreshness(rows, FreshnessConfig{TTL: 24 * time.Hour, AlarmAfter: 72 * time.Hour}, now)

	if got.Catalog != 4 || got.Observed != 3 || got.NeverObserved != 1 {
		t.Fatalf("catalog coverage = catalog:%d observed:%d never:%d, want 4/3/1", got.Catalog, got.Observed, got.NeverObserved)
	}
	if got.Fresh != 1 || got.Stale != 2 {
		t.Fatalf("fresh/stale = %d/%d, want 1/2; age exactly at TTL must be stale", got.Fresh, got.Stale)
	}
	if got.FreshestAge != 23*time.Hour || got.MedianAge != 24*time.Hour || got.OldestAge != 25*time.Hour {
		t.Fatalf("ages = freshest:%s median:%s oldest:%s, want 23h/24h/25h", got.FreshestAge, got.MedianAge, got.OldestAge)
	}
	if got.OldestSuburb.Display != "Stale" {
		t.Fatalf("OldestSuburb = %q, want Stale", got.OldestSuburb.Display)
	}
	if got.Alarm {
		t.Fatal("25h oldest observed age must not cross the 72h alarm horizon")
	}
}

func TestClassifyFreshness_NeverObservedDoesNotAlarm(t *testing.T) {
	now := time.Date(2026, 12, 4, 3, 0, 0, 0, time.UTC)
	rows := []FreshnessRow{
		{Target: freshnessTarget("Fresh", "NSW", "2000"), LastCrawled: freshnessAgo(now, time.Hour)},
		{Target: freshnessTarget("Never", "VIC", "3000")},
	}

	got := ClassifyFreshness(rows, FreshnessConfig{TTL: 24 * time.Hour, AlarmAfter: 2 * time.Hour}, now)
	if got.Alarm {
		t.Fatal("a never-observed coverage gap must not fire the oldest-observed alarm")
	}
	if got.Observed != 1 || got.NeverObserved != 1 || got.Fresh != 1 || got.Stale != 0 {
		t.Fatalf("unexpected coverage: %+v", got)
	}
}

func TestClassifyFreshness_ZeroObservedHasNoBaseline(t *testing.T) {
	now := time.Date(2026, 12, 4, 3, 0, 0, 0, time.UTC)
	rows := []FreshnessRow{
		{Target: freshnessTarget("NeverA", "NSW", "2000")},
		{Target: freshnessTarget("NeverB", "VIC", "3000")},
	}

	got := ClassifyFreshness(rows, FreshnessConfig{TTL: 24 * time.Hour, AlarmAfter: 120 * time.Hour}, now)
	if got.Catalog != 2 || got.Observed != 0 || got.NeverObserved != 2 || got.Fresh != 0 || got.Stale != 0 {
		t.Fatalf("zero-observed counts are wrong: %+v", got)
	}
	if got.FreshestAge != 0 || got.MedianAge != 0 || got.OldestAge != 0 {
		t.Fatalf("zero-observed baseline ages must be zero, got freshest:%s median:%s oldest:%s", got.FreshestAge, got.MedianAge, got.OldestAge)
	}
	if got.OldestSuburb != (Target{}) {
		t.Fatalf("zero-observed OldestSuburb = %+v, want zero value", got.OldestSuburb)
	}
	if got.Alarm {
		t.Fatal("zero observed targets have no baseline and must not alarm")
	}
}

func TestClassifyFreshness_FutureTimestampClampsAgeToZero(t *testing.T) {
	now := time.Date(2026, 12, 4, 3, 0, 0, 0, time.UTC)
	future := now.Add(2 * time.Hour)
	rows := []FreshnessRow{{Target: freshnessTarget("Future", "NSW", "2000"), LastCrawled: &future}}

	got := ClassifyFreshness(rows, FreshnessConfig{TTL: 24 * time.Hour, AlarmAfter: 120 * time.Hour}, now)
	if got.FreshestAge != 0 || got.MedianAge != 0 || got.OldestAge != 0 {
		t.Fatalf("future timestamp ages = %s/%s/%s, want zero", got.FreshestAge, got.MedianAge, got.OldestAge)
	}
	if got.Observed != 1 || got.Fresh != 1 || got.Stale != 0 || got.Alarm {
		t.Fatalf("future timestamp must count as observed and fresh without alarm: %+v", got)
	}
}

func TestCatalogCoverage_PerStateAggregation(t *testing.T) {
	now := time.Date(2026, 12, 4, 3, 0, 0, 0, time.UTC)
	rows := []FreshnessRow{
		{Target: freshnessTarget("Fresh", "NSW", "2000"), LastCrawled: freshnessAgo(now, 2*time.Hour)},
		{Target: freshnessTarget("Boundary", "NSW", "2001"), LastCrawled: freshnessAgo(now, 24*time.Hour)},
		{Target: freshnessTarget("Never", "VIC", "3000")},
	}

	got := ClassifyFreshness(rows, FreshnessConfig{TTL: 24 * time.Hour, AlarmAfter: 120 * time.Hour}, now)
	wantNSW := StateFreshness{Catalog: 2, Observed: 2, Fresh: 1, Stale: 1}
	wantVIC := StateFreshness{Catalog: 1, NeverObserved: 1}
	if got.ByState["NSW"] != wantNSW {
		t.Errorf("NSW = %+v, want %+v", got.ByState["NSW"], wantNSW)
	}
	if got.ByState["VIC"] != wantVIC {
		t.Errorf("VIC = %+v, want %+v (all-never-observed states must be present)", got.ByState["VIC"], wantVIC)
	}
	if len(got.ByState) != 2 {
		t.Fatalf("ByState has %d states, want 2: %+v", len(got.ByState), got.ByState)
	}

	var totals StateFreshness
	for _, state := range got.ByState {
		totals.Catalog += state.Catalog
		totals.Observed += state.Observed
		totals.NeverObserved += state.NeverObserved
		totals.Fresh += state.Fresh
		totals.Stale += state.Stale
	}
	wantTotals := StateFreshness{Catalog: got.Catalog, Observed: got.Observed, NeverObserved: got.NeverObserved, Fresh: got.Fresh, Stale: got.Stale}
	if totals != wantTotals {
		t.Fatalf("state totals = %+v, want catalog totals %+v", totals, wantTotals)
	}
}

func TestDeltaTTL(t *testing.T) {
	for _, tc := range []struct {
		name string
		raw  string
		want time.Duration
	}{
		{name: "empty uses default", raw: "", want: 24 * time.Hour},
		{name: "invalid uses default", raw: "not-a-number", want: 24 * time.Hour},
		{name: "valid override", raw: "36", want: 36 * time.Hour},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := DeltaTTL(tc.raw); got != tc.want {
				t.Fatalf("DeltaTTL(%q) = %s, want %s", tc.raw, got, tc.want)
			}
		})
	}
}

func TestFreshnessKey_Normalises(t *testing.T) {
	a := freshnessKey("St Kilda", "vic", " 3182 ")
	b := freshnessKey("ST KILDA", "VIC", "3182")
	if a != b {
		t.Fatalf("keys differ: %q vs %q", a, b)
	}
}
