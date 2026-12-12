package housingcrawl

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/castlemilk/shorted.com.au/services/pkg/testpostgres"
)

func freshnessIntegrationTx(t *testing.T) (context.Context, pgx.Tx) {
	t.Helper()
	dbURL, err := testpostgres.Admin("HOUSING_TEST_DB_URL", "HOUSING_TESTCONTAINERS")
	if err != nil {
		t.Fatalf("start the test Postgres: %v", err)
	}
	if dbURL == "" {
		t.Skip("set HOUSING_TEST_DB_URL, or HOUSING_TESTCONTAINERS=1 with -tags=testcontainers, to run the freshness integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(pool.Close)
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin isolated freshness fixture: %v", err)
	}
	t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
	return ctx, tx
}

func TestFreshnessObservedListingsNotWork_Integration(t *testing.T) {
	ctx, tx := freshnessIntegrationTx(t)
	_, err := tx.Exec(ctx, `
		CREATE TEMP TABLE property_listings (
			id BIGSERIAL PRIMARY KEY,
			suburb TEXT,
			state_code TEXT,
			postcode TEXT,
			last_seen_at TIMESTAMPTZ NOT NULL,
			is_active BOOLEAN NOT NULL DEFAULT true
		);
		CREATE TEMP TABLE crawl_jobs (
			id BIGSERIAL PRIMARY KEY,
			suburb TEXT,
			state_code TEXT,
			postcode TEXT,
			status TEXT NOT NULL
		);
		CREATE TEMP TABLE crawl_dispatch (
			id BIGSERIAL PRIMARY KEY,
			suburb TEXT,
			state_code TEXT,
			postcode TEXT,
			status TEXT NOT NULL
		);`)
	if err != nil {
		t.Fatalf("create isolated freshness fixture: %v", err)
	}

	now := time.Now().UTC()
	targets := []Target{
		freshnessTarget("Observed", "VIC", "3000"),
		freshnessTarget("Work Only", "NSW", "2000"),
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO property_listings (suburb, state_code, postcode, last_seen_at, is_active)
		VALUES ('observed', 'vic', ' 3000 ', $1, true)`, now.Add(-time.Hour)); err != nil {
		t.Fatalf("seed persisted listing: %v", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO crawl_jobs (suburb, state_code, postcode, status)
		VALUES ('Work Only', 'NSW', '2000', 'queued'),
		       ('Work Only', 'NSW', '2000', 'failed');
		INSERT INTO crawl_dispatch (suburb, state_code, postcode, status)
		VALUES ('Work Only', 'NSW', '2000', 'queued');`); err != nil {
		t.Fatalf("seed non-coverage work: %v", err)
	}

	assertCoverage := func(churnDays int) {
		t.Helper()
		rows, err := QueryCatalogFreshness(ctx, tx, targets, churnDays)
		if err != nil {
			t.Fatalf("query catalog freshness: %v", err)
		}
		if len(rows) != 2 || rows[0].LastCrawled == nil || rows[1].LastCrawled != nil {
			t.Fatalf("listing-based observation is wrong: %+v", rows)
		}
		if rows[0].Active != 1 || rows[1].Active != 0 {
			t.Fatalf("active listing counts = %d/%d, want 1/0", rows[0].Active, rows[1].Active)
		}
		got := ClassifyFreshness(rows, FreshnessConfig{TTL: 24 * time.Hour, AlarmAfter: 120 * time.Hour}, now)
		if got.Observed != 1 || got.NeverObserved != 1 {
			t.Fatalf("observed/never-observed = %d/%d, want 1/1; work rows are not coverage", got.Observed, got.NeverObserved)
		}
	}

	// property_price_events deliberately does not exist yet: churnDays=0 must not
	// query it, and queued/failed/dispatch work must not count as observation.
	assertCoverage(0)

	if _, err := tx.Exec(ctx, `
		INSERT INTO crawl_jobs (suburb, state_code, postcode, status)
		VALUES ('Work Only', 'NSW', '2000', 'accepted'),
		       ('Work Only', 'NSW', '2000', 'succeeded');
		INSERT INTO crawl_dispatch (suburb, state_code, postcode, status)
		VALUES ('Work Only', 'NSW', '2000', 'accepted');`); err != nil {
		t.Fatalf("seed accepted-looking work: %v", err)
	}
	assertCoverage(0)

	// Only create and seed the event table when churn is actually requested.
	if _, err := tx.Exec(ctx, `
		CREATE TEMP TABLE property_price_events (
			id BIGSERIAL PRIMARY KEY,
			listing_pk BIGINT NOT NULL REFERENCES property_listings(id),
			observed_at TIMESTAMPTZ NOT NULL
		)`); err != nil {
		t.Fatalf("create requested price-event table: %v", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO property_price_events (listing_pk, observed_at)
		SELECT id, $1 FROM property_listings WHERE suburb = 'observed'`, now); err != nil {
		t.Fatalf("seed requested price-event churn: %v", err)
	}
	rows, err := QueryCatalogFreshness(ctx, tx, targets, 7)
	if err != nil {
		t.Fatalf("query catalog freshness with churn: %v", err)
	}
	if rows[0].Churn7d != 1 || rows[1].Churn7d != 0 {
		t.Fatalf("churn counts = %d/%d, want 1/0", rows[0].Churn7d, rows[1].Churn7d)
	}
}
