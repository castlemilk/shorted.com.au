package shorts

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

type fakeDataFreshnessStore struct {
	snap *shortsstore.DataFreshnessSnapshot
	err  error
}

func (f *fakeDataFreshnessStore) ReadDataFreshnessSnapshot(context.Context) (*shortsstore.DataFreshnessSnapshot, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.snap, nil
}

func TestBuildDataFreshnessReportClassification(t *testing.T) {
	now := time.Date(2027, 1, 2, 12, 0, 0, 0, time.UTC)

	snap := &shortsstore.DataFreshnessSnapshot{
		Datasets: []shortsstore.DatasetFreshnessRow{
			{Dataset: "shorts", Category: "Market Core", RowCount: 2_337_880, LatestDate: "2026-12-23", SLADays: 12},
			{Dataset: "news_articles", Category: "Filings & News", RowCount: 481_917, LatestDate: "2026-12-30", SLADays: 2},
			{Dataset: "stock_signals", Category: "Company Intelligence", RowCount: 2_042, LatestDate: "2026-11-01", SLADays: 14},
			{Dataset: "commonwealth_grants", Category: "Ownership & Influence", RowCount: 0, LatestDate: "", SLADays: 14, Optional: true},
			{Dataset: "weekly_reports", Category: "Filings & News", RowCount: 0, LatestDate: "", SLADays: 12, Optional: false},
		},
		Anomalies: []shortsstore.DataAnomalyRow{
			{Anomaly: "director_trades future dates (> +7d)", Count: 2, Sample: "2205-04-10"},
		},
	}

	report := buildDataFreshnessReport(snap, now)
	assert.Equal(t, "critical", report.Status)
	assert.Equal(t, 5, report.Summary.Total)
	assert.Equal(t, 1, report.Summary.OK)       // shorts (10d <= 12d)
	assert.Equal(t, 2, report.Summary.Stale)    // news_articles (3d > 2d) + optional commonwealth_grants
	assert.Equal(t, 1, report.Summary.Critical) // stock_signals (62d > 28d)
	assert.Equal(t, 1, report.Summary.Missing)  // weekly_reports (0 rows, required)
	assert.Equal(t, 1, report.Summary.Anomalies)

	// Missing datasets keep AgeDays == nil (distinct from 0).
	assert.Nil(t, report.Datasets[3].AgeDays)
	assert.Equal(t, "stale", report.Datasets[3].Status)
	assert.Nil(t, report.Datasets[4].AgeDays)
	assert.Equal(t, "missing", report.Datasets[4].Status)
	require.NotNil(t, report.Datasets[0].AgeDays)
	assert.Equal(t, 10, *report.Datasets[0].AgeDays)
	assert.Equal(t, "ok", report.Datasets[0].Status)
}

func TestBuildDataFreshnessReportHealthyAndDegraded(t *testing.T) {
	now := time.Date(2027, 1, 2, 12, 0, 0, 0, time.UTC)

	healthy := buildDataFreshnessReport(&shortsstore.DataFreshnessSnapshot{
		Datasets: []shortsstore.DatasetFreshnessRow{
			{Dataset: "shorts", Category: "Market Core", RowCount: 100, LatestDate: "2027-01-01", SLADays: 12},
		},
	}, now)
	assert.Equal(t, "healthy", healthy.Status)
	assert.Empty(t, healthy.Anomalies)

	degraded := buildDataFreshnessReport(&shortsstore.DataFreshnessSnapshot{
		Datasets: []shortsstore.DatasetFreshnessRow{
			{Dataset: "shorts", Category: "Market Core", RowCount: 100, LatestDate: "2027-01-01", SLADays: 12},
			{Dataset: "commonwealth_grants", Category: "Ownership & Influence", RowCount: 0, LatestDate: "", SLADays: 14, Optional: true},
		},
	}, now)
	assert.Equal(t, "degraded", degraded.Status)
}

func TestDataFreshnessAdminRouteAuthAndMethods(t *testing.T) {
	t.Setenv("INTERNAL_SERVICE_SECRET", "freshness-secret")

	mux := http.NewServeMux()
	store := &fakeDataFreshnessStore{
		snap: &shortsstore.DataFreshnessSnapshot{
			Datasets: []shortsstore.DatasetFreshnessRow{
				{Dataset: "shorts", Category: "Market Core", RowCount: 100, LatestDate: "2027-01-02", SLADays: 12},
			},
		},
	}
	fixedNow := func() time.Time { return time.Date(2027, 1, 2, 0, 0, 0, 0, time.UTC) }
	registerDataFreshnessAdminRoute(mux, nil, store, fixedNow)

	// Missing secret -> 401
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, dataFreshnessAdminPath, nil))
	assert.Equal(t, http.StatusUnauthorized, rec.Code)

	// POST with valid secret -> 405
	reqPost := httptest.NewRequest(http.MethodPost, dataFreshnessAdminPath, nil)
	reqPost.Header.Set("x-internal-secret", "freshness-secret")
	recPost := httptest.NewRecorder()
	mux.ServeHTTP(recPost, reqPost)
	assert.Equal(t, http.StatusMethodNotAllowed, recPost.Code)

	// GET with valid secret -> 200 JSON + no-store
	reqOK := httptest.NewRequest(http.MethodGet, dataFreshnessAdminPath, nil)
	reqOK.Header.Set("x-internal-secret", "freshness-secret")
	recOK := httptest.NewRecorder()
	mux.ServeHTTP(recOK, reqOK)
	assert.Equal(t, http.StatusOK, recOK.Code)
	assert.Equal(t, "no-store", recOK.Header().Get("Cache-Control"))

	var out DataFreshnessReport
	require.NoError(t, json.Unmarshal(recOK.Body.Bytes(), &out))
	assert.Equal(t, "healthy", out.Status)
	assert.Len(t, out.Datasets, 1)

	// Store error -> 500
	muxErr := http.NewServeMux()
	registerDataFreshnessAdminRoute(muxErr, nil, &fakeDataFreshnessStore{err: errors.New("boom")}, fixedNow)
	reqErr := httptest.NewRequest(http.MethodGet, dataFreshnessAdminPath, nil)
	reqErr.Header.Set("x-internal-secret", "freshness-secret")
	recErr := httptest.NewRecorder()
	muxErr.ServeHTTP(recErr, reqErr)
	assert.Equal(t, http.StatusInternalServerError, recErr.Code)
}
