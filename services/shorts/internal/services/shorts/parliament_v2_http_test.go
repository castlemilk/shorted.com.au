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

type fakeParliamentV2Store struct {
	shortsstore.Store
	gotSlug  string
	gotStock string
	gotLimit int
	appts    []shortsstore.PoliticianAppointmentItem
	grants   []shortsstore.CommonwealthGrantItem
}

func (f *fakeParliamentV2Store) ListPoliticianAppointmentsBySlug(_ context.Context, slug string) (string, []shortsstore.PoliticianAppointmentItem, error) {
	f.gotSlug = slug
	return "anthony-albanese", f.appts, nil
}

func (f *fakeParliamentV2Store) ListCommonwealthGrantsByStock(_ context.Context, stockCode string, limit int) ([]shortsstore.CommonwealthGrantItem, error) {
	f.gotStock = stockCode
	f.gotLimit = limit
	return f.grants, nil
}

func TestParliamentV2Handlers(t *testing.T) {
	start := "2022-05-23"
	val := 1250000.0
	abn := "49004028077"
	fake := &fakeParliamentV2Store{
		appts: []shortsstore.PoliticianAppointmentItem{
			{
				AppointmentKind: "ministry",
				Title:           "Prime Minister",
				Role:            "Prime Minister",
				StartDate:       &start,
				EndDate:         nil,
				IsCurrent:       true,
				Source:          "aph-parliamentary-handbook",
				SourceURL:       "https://handbook.aph.gov.au/Parliamentarian/R36",
			},
		},
		grants: []shortsstore.CommonwealthGrantItem{
			{
				GrantAwardID:    "GA12345",
				Agency:          "Department of Industry, Science and Resources",
				ProgramTitle:    "Critical Minerals Development Program",
				GranteeName:     "BHP Group Ltd",
				GranteeABN:      &abn,
				StockCode:       "BHP",
				MatchConfidence: "exact_abn",
				ValueAUD:        &val,
				ApprovalDate:    &start,
				Source:          "grantconnect",
				SourceURL:       "https://www.grants.gov.au/Ga/Show/GA12345",
			},
		},
	}

	srv := &ShortsServer{store: NewStoreAdapter(fake), logger: NewLoggerAdapter()}
	mux := http.NewServeMux()
	srv.RegisterParliamentV2Routes(mux)

	t.Run("GET /api/v1/politician-appointments resolves through StoreAdapter", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, PoliticianAppointmentsPath+"?slug=anthony-albanese", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "anthony-albanese", fake.gotSlug)
		var body struct {
			Slug  string                                  `json:"slug"`
			Count int                                     `json:"count"`
			Items []shortsstore.PoliticianAppointmentItem `json:"items"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		assert.Equal(t, "anthony-albanese", body.Slug)
		require.Len(t, body.Items, 1)
		assert.Equal(t, "Prime Minister", body.Items[0].Title)
		assert.Nil(t, body.Items[0].EndDate)
	})

	t.Run("GET /api/v1/politician-appointments validates slug", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, PoliticianAppointmentsPath+"?slug=INVALID!", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusBadRequest, rec.Code)
	})

	t.Run("GET /api/v1/commonwealth-grants resolves through StoreAdapter", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, CommonwealthGrantsPath+"?stock=bhp&limit=10", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "BHP", fake.gotStock)
		assert.Equal(t, 10, fake.gotLimit)
		var body struct {
			StockCode string                              `json:"stockCode"`
			Count     int                                 `json:"count"`
			Items     []shortsstore.CommonwealthGrantItem `json:"items"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		assert.Equal(t, "BHP", body.StockCode)
		require.Len(t, body.Items, 1)
		assert.Equal(t, "exact_abn", body.Items[0].MatchConfidence)
		require.NotNil(t, body.Items[0].ValueAUD)
		assert.InDelta(t, 1250000.0, *body.Items[0].ValueAUD, 0.01)
	})

	t.Run("plainStore returns 503 unavailable", func(t *testing.T) {
		plainSrv := &ShortsServer{store: NewStoreAdapter(plainStore{}), logger: NewLoggerAdapter()}
		plainMux := http.NewServeMux()
		plainSrv.RegisterParliamentV2Routes(plainMux)

		req := httptest.NewRequest(http.MethodGet, CommonwealthGrantsPath+"?stock=BHP", nil)
		rec := httptest.NewRecorder()
		plainMux.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusServiceUnavailable, rec.Code)
	})
}
