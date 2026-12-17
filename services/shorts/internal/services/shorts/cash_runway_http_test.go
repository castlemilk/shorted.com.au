package shorts

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeCashRunwayStore struct {
	items      []shortsstore.AppendixCashRunwayItem
	lastFilter shortsstore.AppendixCashRunwayFilter
	err        error
}

func (f *fakeCashRunwayStore) ListLatestAppendixCashRunway(
	_ context.Context,
	filter shortsstore.AppendixCashRunwayFilter,
) ([]shortsstore.AppendixCashRunwayItem, error) {
	f.lastFilter = filter
	if f.err != nil {
		return nil, f.err
	}
	return f.items, nil
}

func floatPtr(v float64) *float64 { return &v }
func boolPtr(v bool) *bool        { return &v }

func TestCashRunwayHandler_FilterParsingAndClamping(t *testing.T) {
	srv := &ShortsServer{}
	store := &fakeCashRunwayStore{items: []shortsstore.AppendixCashRunwayItem{}}
	handler := srv.cashRunwayHandlerWithStore(store)

	t.Run("parses all valid filters and clamps high limit to 250", func(t *testing.T) {
		req := httptest.NewRequest(
			http.MethodGet,
			CashRunwayPath+"?stock=zip&formType=appendix_4c&maxQuarters=4&minShortPct=2.5&limit=999",
			nil,
		)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "public, max-age=600, stale-while-revalidate=1800", rec.Header().Get("Cache-Control"))
		assert.Equal(t, "application/json", rec.Header().Get("Content-Type"))

		assert.Equal(t, "ZIP", store.lastFilter.StockCode)
		assert.Equal(t, "appendix_4c", store.lastFilter.FormType)
		require.NotNil(t, store.lastFilter.MaxQuarters)
		assert.Equal(t, 4.0, *store.lastFilter.MaxQuarters)
		require.NotNil(t, store.lastFilter.MinShortPct)
		assert.Equal(t, 2.5, *store.lastFilter.MinShortPct)
		assert.Equal(t, 250, store.lastFilter.Limit)
	})

	t.Run("clamps low limit to 1", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, CashRunwayPath+"?limit=0", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, 1, store.lastFilter.Limit)
	})

	t.Run("defaults limit to 100", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, CashRunwayPath, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, 100, store.lastFilter.Limit)
	})

	t.Run("rejects invalid formType, stock, numeric filters, and non-GET methods", func(t *testing.T) {
		for _, url := range []string{
			CashRunwayPath + "?formType=appendix_3y",
			CashRunwayPath + "?stock=bad!code",
			CashRunwayPath + "?maxQuarters=-1",
			CashRunwayPath + "?minShortPct=105",
			CashRunwayPath + "?limit=abc",
		} {
			req := httptest.NewRequest(http.MethodGet, url, nil)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			assert.Equal(t, http.StatusBadRequest, rec.Code, "url=%s", url)
			assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"), "url=%s", url)
		}

		postReq := httptest.NewRequest(http.MethodPost, CashRunwayPath, nil)
		postRec := httptest.NewRecorder()
		handler.ServeHTTP(postRec, postReq)
		assert.Equal(t, http.StatusMethodNotAllowed, postRec.Code)
	})
}

func TestCashRunwayHandler_NullFidelityAndEmptyState(t *testing.T) {
	srv := &ShortsServer{}

	t.Run("preserves explicit JSON nulls for N/A quarters and missing short interest", func(t *testing.T) {
		store := &fakeCashRunwayStore{
			items: []shortsstore.AppendixCashRunwayItem{
				{
					StockCode:                "CFP",
					CompanyName:              "Cash Flow Positive Ltd",
					Industry:                 "Software & Services",
					FormType:                 "appendix_4c",
					QuarterEndDate:           "2026-09-30",
					AnnouncementDate:         "2026-10-28",
					AnnouncementHeadline:     "Appendix 4C Quarterly Cash Flow Report",
					SourceURL:                "https://announcements.asx.com.au/asxpdf/20261028/pdf/cfp.pdf",
					NetOperatingCashFlowAUD:  floatPtr(2_450_000),
					CashAndEquivalentsAUD:    floatPtr(18_300_000),
					UnusedFinancingAUD:       nil,
					TotalAvailableFundingAUD: floatPtr(18_300_000),
					EstimatedQuartersFunding: nil,
					IsCashFlowPositive:       boolPtr(true),
					Currency:                 "AUD",
					UnitMultiplier:           1000,
					ShortPercent:             nil,
				},
			},
		}
		handler := srv.cashRunwayHandlerWithStore(store)
		req := httptest.NewRequest(http.MethodGet, CashRunwayPath, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "public, max-age=600, stale-while-revalidate=1800", rec.Header().Get("Cache-Control"))

		var decoded struct {
			Count int              `json:"count"`
			Items []map[string]any `json:"items"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &decoded))
		require.Equal(t, 1, decoded.Count)
		require.Len(t, decoded.Items, 1)

		row := decoded.Items[0]
		assert.Equal(t, "CFP", row["stockCode"])
		_, hasQuarters := row["estimatedQuartersFunding"]
		assert.True(t, hasQuarters, "estimatedQuartersFunding key must be present as explicit null")
		assert.Nil(t, row["estimatedQuartersFunding"])
		assert.Equal(t, true, row["isCashFlowPositive"])

		_, hasShort := row["shortPercent"]
		assert.True(t, hasShort, "shortPercent key must be present as explicit null")
		assert.Nil(t, row["shortPercent"])

		_, hasUnused := row["unusedFinancingAud"]
		assert.True(t, hasUnused, "unusedFinancingAud key must be present as explicit null")
		assert.Nil(t, row["unusedFinancingAud"])
	})

	t.Run("returns 200 with empty array when store has no rows", func(t *testing.T) {
		store := &fakeCashRunwayStore{items: nil}
		handler := srv.cashRunwayHandlerWithStore(store)
		req := httptest.NewRequest(http.MethodGet, CashRunwayPath, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "public, max-age=600, stale-while-revalidate=1800", rec.Header().Get("Cache-Control"))
		assert.Contains(t, rec.Body.String(), `"items":[]`)
		assert.Contains(t, rec.Body.String(), `"count":0`)
	})

	t.Run("RegisterCashRunwayRoutes binds GET /api/v1/cash-runway on ServeMux", func(t *testing.T) {
		mux := http.NewServeMux()
		srv.RegisterCashRunwayRoutes(mux)

		req := httptest.NewRequest(http.MethodGet, CashRunwayPath, nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Contains(t, rec.Body.String(), `"items":[]`)
	})
}
