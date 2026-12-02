package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestOfficialMarketPersistsPartialRunAndRefreshes_Integration(t *testing.T) {
	pool, ctx := isolatedHousingTestPool(t)
	migration, err := os.ReadFile("../migrations/000053_add_house_prices.up.sql")
	require.NoError(t, err)
	_, err = pool.Exec(ctx, string(migration))
	require.NoError(t, err)
	_, err = pool.Exec(ctx, `
		ALTER TABLE house_price_regions ADD COLUMN sal_code text;
		CREATE TABLE suburb_demographics (sal_code text, sal_name text, state_code text, population int);
		INSERT INTO house_price_ingest_runs (source, last_period, rows_upserted, status)
			VALUES ('rba_cash_rate', '2026-08-31', 12, 'ok');
	`)
	require.NoError(t, err)
	revalidated := make(chan string, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		revalidated <- r.URL.Query().Get("tag")
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(server.Close)
	t.Setenv("REVALIDATION_URL", server.URL)
	t.Setenv("REVALIDATION_SECRET", "fixture")
	period := time.Date(2026, 9, 30, 0, 0, 0, 0, time.UTC)
	job := func(source, measure string) officialJob {
		return officialJob{name: source, fn: func(context.Context) ([]Observation, error) {
			return []Observation{{
				RegionCode: "AUS", RegionName: "Australia", RegionType: "national",
				Measure: measure, DwellingType: "all", Period: period, PeriodFreq: "Q",
				Value: 100, Source: source, SourceLicence: "CC-BY-4.0",
			}}, nil
		}}
	}
	jobs := []officialJob{
		job("abs_res_dwell_st", "mean_price"),
		{name: "rba_cash_rate", fn: func(context.Context) ([]Observation, error) {
			return nil, errors.New("fixture source unavailable")
		}},
		job("vg_sa", "median_price"),
	}
	require.Equal(t, 1, runOfficialMarket(ctx, jobs, func(ctx context.Context, source officialJob) bool {
		return runOfficialJob(ctx, pool, source)
	}, func(ctx context.Context) error {
		return refreshWithViews(pool, refreshHousingMVChecked)
	}))
	var receipts, facts, headlines int
	require.NoError(t, pool.QueryRow(ctx, `SELECT count(*) FROM house_price_ingest_runs WHERE
		(source IN ('abs_res_dwell_st','vg_sa') AND status='ok' AND last_period='2026-09-30' AND rows_upserted=1)
		OR (source='rba_cash_rate' AND status='error' AND last_period='2026-08-31' AND detail='fixture source unavailable')`).Scan(&receipts))
	require.NoError(t, pool.QueryRow(ctx, `SELECT count(*) FROM house_prices WHERE period='2026-09-30'`).Scan(&facts))
	require.NoError(t, pool.QueryRow(ctx, `SELECT count(*) FROM mv_housing_headline WHERE period='2026-09-30'`).Scan(&headlines))
	require.Equal(t, 3, receipts)
	require.Equal(t, 2, facts)
	require.Equal(t, 2, headlines)
	select {
	case tag := <-revalidated:
		require.Equal(t, "housing", tag)
	default:
		t.Fatal("the refresh did not notify the housing cache")
	}

	// Match the production function's warning-and-continue contract. The
	// collector has to detect the warning and leave the cache alone.
	_, err = pool.Exec(ctx, `
		CREATE OR REPLACE FUNCTION refresh_housing_materialized_views()
		RETURNS void LANGUAGE plpgsql AS $$
		BEGIN
			RAISE WARNING 'Skipping mv_housing_headline: fixture view failure';
		END;
		$$
	`)
	require.NoError(t, err)
	require.ErrorContains(t, refreshWithViews(pool, refreshHousingMVChecked), "skipped 1 view(s): mv_housing_headline")
	select {
	case <-revalidated:
		t.Fatal("a skipped headline view must not be revalidated")
	default:
	}

}
