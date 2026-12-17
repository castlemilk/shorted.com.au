package shorts

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

type fakeRadarsStore struct {
	shortsstore.Store
	gotSqueeze shortsstore.SqueezeRadarFilter
	gotRaising shortsstore.CapitalRaisingsFilter
	squeeze    []shortsstore.SqueezeRadarItem
	raisings   []shortsstore.CapitalRaisingItem
}

func (f *fakeRadarsStore) ListSqueezeRadar(_ context.Context, filter shortsstore.SqueezeRadarFilter) ([]shortsstore.SqueezeRadarItem, error) {
	f.gotSqueeze = filter
	return f.squeeze, nil
}

func (f *fakeRadarsStore) ListRecentCapitalRaisings(_ context.Context, filter shortsstore.CapitalRaisingsFilter) ([]shortsstore.CapitalRaisingItem, error) {
	f.gotRaising = filter
	return f.raisings, nil
}

func TestRadarsHandlers(t *testing.T) {
	dtc := 12.4
	adv := 850000.0
	shortPct := 11.2
	fake := &fakeRadarsStore{
		squeeze: []shortsstore.SqueezeRadarItem{
			{
				StockCode:              "PLS",
				CompanyName:            "Pilbara Minerals Ltd",
				Industry:               "Materials",
				ShortPercent:           18.4,
				ReportedShortPositions: 10540000,
				AvgDailyVolume20d:      &adv,
				DaysToCover:            &dtc,
				InsiderBuys90d:         2,
			},
		},
		raisings: []shortsstore.CapitalRaisingItem{
			{
				StockCode:        "SYA",
				CompanyName:      "Sayona Mining Ltd",
				Industry:         "Materials",
				AnnouncementDate: "2026-12-10",
				Headline:         "Institutional Placement and Share Purchase Plan",
				RaisingType:      "spp",
				IsPriceSensitive: true,
				SourceURL:        "https://announcements.asx.com.au/asxpdf/test.pdf",
				ShortPercent:     &shortPct,
			},
		},
	}

	srv := &ShortsServer{store: NewStoreAdapter(fake), logger: NewLoggerAdapter()}
	mux := http.NewServeMux()
	srv.RegisterRadarRoutes(mux)

	t.Run("GET /api/v1/squeeze-radar parses filters through StoreAdapter", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, SqueezeRadarPath+"?minShortPct=5&minDaysToCover=8&onlyInsiderBuying=true&limit=50", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.InDelta(t, 5.0, fake.gotSqueeze.MinShortPct, 0.001)
		require.NotNil(t, fake.gotSqueeze.MinDaysToCover)
		assert.InDelta(t, 8.0, *fake.gotSqueeze.MinDaysToCover, 0.001)
		assert.True(t, fake.gotSqueeze.OnlyInsiderBuying)
		assert.Equal(t, 50, fake.gotSqueeze.Limit)

		var body struct {
			Count int                            `json:"count"`
			Items []shortsstore.SqueezeRadarItem `json:"items"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		require.Len(t, body.Items, 1)
		assert.Equal(t, "PLS", body.Items[0].StockCode)
		assert.Nil(t, body.Items[0].GrossShortPctT1, "unreported T+1 gross short stays null")
	})

	t.Run("GET /api/v1/capital-raisings parses filters through StoreAdapter", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, CapitalRaisingsPath+"?raisingType=spp&days=60&minShortPct=3&limit=25", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "spp", fake.gotRaising.RaisingType)
		assert.Equal(t, 60, fake.gotRaising.Days)
		require.NotNil(t, fake.gotRaising.MinShortPct)
		assert.InDelta(t, 3.0, *fake.gotRaising.MinShortPct, 0.001)
		assert.Equal(t, 25, fake.gotRaising.Limit)

		var body struct {
			Count int                              `json:"count"`
			Items []shortsstore.CapitalRaisingItem `json:"items"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		require.Len(t, body.Items, 1)
		assert.Equal(t, "SYA", body.Items[0].StockCode)
		assert.Nil(t, body.Items[0].EstimatedQuartersFunding)
	})

	t.Run("invalid query parameters return 400 and plainStore returns 503", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, CapitalRaisingsPath+"?raisingType=unknown", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusBadRequest, rec.Code)

		plainSrv := &ShortsServer{store: NewStoreAdapter(plainStore{}), logger: NewLoggerAdapter()}
		plainMux := http.NewServeMux()
		plainSrv.RegisterRadarRoutes(plainMux)

		req2 := httptest.NewRequest(http.MethodGet, SqueezeRadarPath, nil)
		rec2 := httptest.NewRecorder()
		plainMux.ServeHTTP(rec2, req2)
		assert.Equal(t, http.StatusServiceUnavailable, rec2.Code)
	})
}
