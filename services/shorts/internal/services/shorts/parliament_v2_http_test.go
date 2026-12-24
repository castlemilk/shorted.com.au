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
	gotSlug       string
	gotStock      string
	gotLimit      int
	gotGiftFilter shortsstore.PoliticianGiftFilter
	appts         []shortsstore.PoliticianAppointmentItem
	grants        []shortsstore.CommonwealthGrantItem
	gifts         *shortsstore.PoliticianGiftsResponse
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

func (f *fakeParliamentV2Store) ListPoliticianGifts(_ context.Context, filter shortsstore.PoliticianGiftFilter) (*shortsstore.PoliticianGiftsResponse, error) {
	f.gotGiftFilter = filter
	return f.gifts, nil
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
		gifts: &shortsstore.PoliticianGiftsResponse{
			Summary: shortsstore.PoliticianGiftSummary{
				TotalEntries:    120,
				GiftsCount:      80,
				TravelCount:     40,
				DistinctMembers: 55,
				DatedCount:      95,
				UndatedCount:    25,
				AsAt:            &start,
			},
			Total: 1,
			Entries: []shortsstore.PoliticianGiftEntry{
				{
					Slug:              "anthony-albanese",
					DisplayName:       "Anthony Albanese",
					PartyAb:           "ALP",
					Chamber:           "house",
					Division:          "Grayndler",
					MemberState:       "NSW",
					ItemNo:            11,
					ItemLabel:         "Gift",
					Holder:            "self",
					DeclaredText:      "Qantas Chairman's Lounge membership",
					DeclaredFrom:      &start,
					DeclaredFromKnown: true,
					CurrentlyDeclared: true,
					SourceURL:         "https://www.aph.gov.au/example.pdf",
				},
			},
			ByHolder: []shortsstore.PoliticianGiftHolderCount{
				{Holder: "self", Count: 100},
			},
			ByParty: []shortsstore.PoliticianGiftPartyCount{
				{PartyAb: "ALP", EntryCount: 60, MemberCount: 30},
			},
			TopMembers: []shortsstore.PoliticianGiftMemberCount{
				{
					Slug:        "anthony-albanese",
					DisplayName: "Anthony Albanese",
					PartyAb:     "ALP",
					Chamber:     "house",
					Division:    "Grayndler",
					MemberState: "NSW",
					GiftsCount:  4,
					TravelCount: 2,
					TotalCount:  6,
				},
			},
			TopThemes: []shortsstore.PoliticianGiftThemeCount{
				{Key: "lounges", Label: "Airline lounges & upgrades", EntryCount: 45, MemberCount: 38},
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
			Source    string                              `json:"source"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		assert.Equal(t, "BHP", body.StockCode)
		assert.Contains(t, body.Source, "CC BY 3.0 AU")
		require.Len(t, body.Items, 1)
		assert.Equal(t, "exact_abn", body.Items[0].MatchConfidence)
		require.NotNil(t, body.Items[0].ValueAUD)
		assert.InDelta(t, 1250000.0, *body.Items[0].ValueAUD, 0.01)
	})

	t.Run("GET /api/v1/politician-gifts parses filters and returns rollups", func(t *testing.T) {
		req := httptest.NewRequest(
			http.MethodGet,
			PoliticianGiftsPath+"?item=11&chamber=house&party=alp&holder=self&theme=lounges&q=qantas&current=false&limit=25&offset=5",
			nil,
		)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, int32(11), fake.gotGiftFilter.ItemNo)
		assert.Equal(t, "house", fake.gotGiftFilter.Chamber)
		assert.Equal(t, "ALP", fake.gotGiftFilter.PartyAb)
		assert.Equal(t, "self", fake.gotGiftFilter.Holder)
		assert.Equal(t, "lounges", fake.gotGiftFilter.Theme)
		assert.Equal(t, "qantas", fake.gotGiftFilter.Query)
		assert.False(t, fake.gotGiftFilter.CurrentOnly)
		assert.Equal(t, 25, fake.gotGiftFilter.Limit)
		assert.Equal(t, 5, fake.gotGiftFilter.Offset)

		var body struct {
			Summary shortsstore.PoliticianGiftSummary `json:"summary"`
			Total   int32                             `json:"total"`
			Entries []shortsstore.PoliticianGiftEntry `json:"entries"`
			Source  string                            `json:"source"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		assert.Equal(t, int32(120), body.Summary.TotalEntries)
		assert.Equal(t, int32(1), body.Total)
		require.Len(t, body.Entries, 1)
		assert.Equal(t, "Qantas Chairman's Lounge membership", body.Entries[0].DeclaredText)
		assert.Contains(t, body.Source, "Parliament of Australia")
	})

	t.Run("GET /api/v1/politician-gifts rejects invalid query params", func(t *testing.T) {
		for _, rawURL := range []string{
			PoliticianGiftsPath + "?item=1",
			PoliticianGiftsPath + "?chamber=lords",
			PoliticianGiftsPath + "?holder=other",
			PoliticianGiftsPath + "?theme=invalid",
			PoliticianGiftsPath + "?limit=0",
			PoliticianGiftsPath + "?offset=-1",
		} {
			req := httptest.NewRequest(http.MethodGet, rawURL, nil)
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			assert.Equal(t, http.StatusBadRequest, rec.Code, "expected 400 for %s", rawURL)
		}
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
