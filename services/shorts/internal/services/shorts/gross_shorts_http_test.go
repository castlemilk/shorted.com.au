package shorts

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeGrossShortsStore struct {
	lastFilter shortsstore.ASXGrossShortSalesFilter
	snapshot   *shortsstore.ASXGrossShortSalesSnapshot
	err        error
}

func (f *fakeGrossShortsStore) ListLatestASXGrossShortSales(
	_ context.Context,
	filter shortsstore.ASXGrossShortSalesFilter,
) (*shortsstore.ASXGrossShortSalesSnapshot, error) {
	f.lastFilter = filter
	if f.err != nil {
		return nil, f.err
	}
	return f.snapshot, nil
}

func TestGrossShortsHTTP_QueryParsingClampingAndNullSerialization(t *testing.T) {
	reportDate := "2026-12-16"
	asicDate := "2026-12-11"
	issuedBHP := int64(5071530817)
	grossPctBHP := 0.62
	asicNetBHP := 2.45

	store := &fakeGrossShortsStore{
		snapshot: &shortsstore.ASXGrossShortSalesSnapshot{
			ReportDate: &reportDate,
			Items: []shortsstore.ASXGrossShortSaleItem{
				{
					ReportDate:      reportDate,
					StockCode:       "BHP",
					CompanyName:     "BHP Group Limited",
					Industry:        "Materials",
					ProductClass:    "ORDINARY",
					GrossShortSales: 31443491,
					IssuedCapital:   &issuedBHP,
					GrossShortPct:   &grossPctBHP,
					AsicNetShortPct: &asicNetBHP,
					AsicReportDate:  &asicDate,
					Source:          "asx-gross-short-sales",
				},
				{
					ReportDate:      reportDate,
					StockCode:       "VGS",
					CompanyName:     "Vanguard MSCI Index International Shares ETF",
					Industry:        "Not Applic",
					ProductClass:    "UNITS",
					GrossShortSales: 15000,
					IssuedCapital:   nil,
					GrossShortPct:   nil,
					AsicNetShortPct: nil,
					AsicReportDate:  nil,
					Source:          "asx-gross-short-sales",
				},
			},
		},
	}

	srv := &ShortsServer{}
	handler := srv.grossShortSalesHandlerWithStore(store)

	t.Run("valid query normalizes stock, clamps high limit to 250, sets public cache headers, preserves JSON nulls", func(t *testing.T) {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, GrossShortSalesPath+"?stock=bhp&minGrossPct=0.5&limit=999", nil)
		handler(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, grossShortsCacheControl, rec.Header().Get("Cache-Control"))
		assert.Contains(t, rec.Header().Get("Content-Type"), "application/json")

		assert.Equal(t, "BHP", store.lastFilter.StockCode)
		require.NotNil(t, store.lastFilter.MinGrossPct)
		assert.InDelta(t, 0.5, *store.lastFilter.MinGrossPct, 1e-9)
		assert.Equal(t, 250, store.lastFilter.Limit)

		// Verify raw JSON explicitly encodes null for missing fields (never coerced to 0).
		var raw map[string]any
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &raw))
		assert.Equal(t, "2026-12-16", raw["reportDate"])
		assert.Equal(t, float64(2), raw["count"])

		items, ok := raw["items"].([]any)
		require.True(t, ok)
		require.Len(t, items, 2)

		second, ok := items[1].(map[string]any)
		require.True(t, ok)
		assert.Equal(t, "VGS", second["stockCode"])
		_, hasIssued := second["issuedCapital"]
		_, hasGrossPct := second["grossShortPct"]
		_, hasAsicNet := second["asicNetShortPct"]
		_, hasAsicDate := second["asicReportDate"]
		assert.True(t, hasIssued, "issuedCapital key must be present")
		assert.True(t, hasGrossPct, "grossShortPct key must be present")
		assert.True(t, hasAsicNet, "asicNetShortPct key must be present")
		assert.True(t, hasAsicDate, "asicReportDate key must be present")
		assert.Nil(t, second["issuedCapital"])
		assert.Nil(t, second["grossShortPct"])
		assert.Nil(t, second["asicNetShortPct"])
		assert.Nil(t, second["asicReportDate"])
	})

	t.Run("low limit clamps to 1 and default limit is 100", func(t *testing.T) {
		recLow := httptest.NewRecorder()
		handler(recLow, httptest.NewRequest(http.MethodGet, GrossShortSalesPath+"?limit=-5", nil))
		require.Equal(t, http.StatusOK, recLow.Code)
		assert.Equal(t, 1, store.lastFilter.Limit)

		recDefault := httptest.NewRecorder()
		handler(recDefault, httptest.NewRequest(http.MethodGet, GrossShortSalesPath, nil))
		require.Equal(t, http.StatusOK, recDefault.Code)
		assert.Equal(t, 100, store.lastFilter.Limit)
	})

	t.Run("rejects malformed query parameters and non-GET methods", func(t *testing.T) {
		for _, url := range []string{
			GrossShortSalesPath + "?stock=BHP$BAD",
			GrossShortSalesPath + "?minGrossPct=-1",
			GrossShortSalesPath + "?minGrossPct=abc",
			GrossShortSalesPath + "?limit=notanumber",
		} {
			rec := httptest.NewRecorder()
			handler(rec, httptest.NewRequest(http.MethodGet, url, nil))
			assert.Equal(t, http.StatusBadRequest, rec.Code, "url=%s", url)
			assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
		}

		postRec := httptest.NewRecorder()
		handler(postRec, httptest.NewRequest(http.MethodPost, GrossShortSalesPath, nil))
		assert.Equal(t, http.StatusMethodNotAllowed, postRec.Code)
	})
}

func TestGrossShortsHTTP_GracefulEmptyStateAndErrors(t *testing.T) {
	srv := &ShortsServer{}

	t.Run("empty table returns 200 with reportDate null and items []", func(t *testing.T) {
		store := &fakeGrossShortsStore{
			snapshot: &shortsstore.ASXGrossShortSalesSnapshot{
				ReportDate: nil,
				Items:      nil,
			},
		}
		handler := srv.grossShortSalesHandlerWithStore(store)
		rec := httptest.NewRecorder()
		handler(rec, httptest.NewRequest(http.MethodGet, GrossShortSalesPath, nil))

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, grossShortsCacheControl, rec.Header().Get("Cache-Control"))

		var raw map[string]any
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &raw))
		_, hasReportDate := raw["reportDate"]
		assert.True(t, hasReportDate)
		assert.Nil(t, raw["reportDate"])
		assert.Equal(t, float64(0), raw["count"])
		items, ok := raw["items"].([]any)
		require.True(t, ok)
		assert.Empty(t, items)
	})

	t.Run("store error returns 500 with no-store", func(t *testing.T) {
		store := &fakeGrossShortsStore{err: errors.New("db down")}
		handler := srv.grossShortSalesHandlerWithStore(store)
		rec := httptest.NewRecorder()
		handler(rec, httptest.NewRequest(http.MethodGet, GrossShortSalesPath, nil))

		assert.Equal(t, http.StatusInternalServerError, rec.Code)
		assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	})

	t.Run("RegisterGrossShortsRoutes mounts GET /api/v1/gross-short-sales on mux", func(t *testing.T) {
		mux := http.NewServeMux()
		srv.RegisterGrossShortsRoutes(mux)

		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, GrossShortSalesPath, nil))
		// srv.store is nil here, proving the route matched our handler rather than 404.
		assert.Equal(t, http.StatusServiceUnavailable, rec.Code)
	})
}
