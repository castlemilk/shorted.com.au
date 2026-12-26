package shorts

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

const (
	// PoliticianAppointmentsPath serves verbatim APH Parliamentary Handbook
	// ministry, shadow ministry, and committee appointments for a politician.
	PoliticianAppointmentsPath = "/api/v1/politician-appointments"

	// CommonwealthGrantsPath serves GrantConnect (CC BY 3.0 AU) Commonwealth grant
	// awards matched strictly by exact ABN or verified manual mapping.
	CommonwealthGrantsPath = "/api/v1/commonwealth-grants"

	// PoliticianGiftsPath serves Register of Members'/Senators' Interests
	// Items 11 (Gifts) and 12 (Sponsored travel or hospitality) plus rollups.
	PoliticianGiftsPath = "/api/v1/politician-gifts"

	parliamentV2CacheControl = "public, max-age=3600, stale-while-revalidate=7200"

	politicianAppointmentsSourceNote = "Australian Parliamentary Handbook OData API (handbookapi.aph.gov.au, CC BY-NC-ND 4.0 — verbatim appointment facts only)."
	commonwealthGrantsSourceNote     = "GrantConnect (Department of Finance, CC BY 3.0 AU). Matched to ASX tickers strictly by exact ABN or verified manual review; null values denote unreported figures."
	politicianGiftsSourceNote        = "Registers of Members' and Senators' Interests, Parliament of Australia (Items 11 & 12 — verbatim declarations; the registers record what is declared, never monetary value)."
)

var (
	parliamentSlugRe  = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,127}$`)
	grantsStockCodeRe = regexp.MustCompile(`^[A-Z0-9]{1,16}$`)
	partyAbRe         = regexp.MustCompile(`^[A-Z0-9_-]{1,16}$`)
)

// ParliamentV2Store is reached via unwrapStoreAdapter so shared test mocks do
// not need to implement these read paths.
type ParliamentV2Store interface {
	ListPoliticianAppointmentsBySlug(ctx context.Context, slug string) (string, []shortsstore.PoliticianAppointmentItem, error)
	ListCommonwealthGrantsByStock(ctx context.Context, stockCode string, limit int) ([]shortsstore.CommonwealthGrantItem, error)
	ListPoliticianGifts(ctx context.Context, filter shortsstore.PoliticianGiftFilter) (*shortsstore.PoliticianGiftsResponse, error)
}

func parliamentV2StoreFrom(s ShortsStore) ParliamentV2Store {
	if s == nil {
		return nil
	}
	if p, ok := s.(ParliamentV2Store); ok {
		return p
	}
	p, _ := unwrapStoreAdapter(s).(ParliamentV2Store)
	return p
}

// RegisterParliamentV2Routes binds the public Parliament & Influence v2 read
// endpoints on mux with CORS enabled.
func (s *ShortsServer) RegisterParliamentV2Routes(mux *http.ServeMux) {
	mux.Handle(PoliticianAppointmentsPath, withCORS(s.PoliticianAppointmentsHandler()))
	mux.Handle(CommonwealthGrantsPath, withCORS(s.CommonwealthGrantsHandler()))
	mux.Handle(PoliticianGiftsPath, withCORS(s.PoliticianGiftsHandler()))
}

// PoliticianAppointmentsHandler serves GET /api/v1/politician-appointments?slug=...
func (s *ShortsServer) PoliticianAppointmentsHandler() http.HandlerFunc {
	return s.politicianAppointmentsHandlerWithStore(parliamentV2StoreFrom(s.store))
}

func (s *ShortsServer) politicianAppointmentsHandlerWithStore(store ParliamentV2Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "politician appointments store unavailable", http.StatusServiceUnavailable)
			return
		}
		slug := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("slug")))
		if !parliamentSlugRe.MatchString(slug) {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "invalid slug parameter", http.StatusBadRequest)
			return
		}

		canonical, items, err := store.ListPoliticianAppointmentsBySlug(r.Context(), slug)
		if err != nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "failed to load politician appointments", http.StatusInternalServerError)
			return
		}
		if items == nil {
			items = []shortsstore.PoliticianAppointmentItem{}
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", parliamentV2CacheControl)
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodHead {
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"slug":   canonical,
			"count":  len(items),
			"items":  items,
			"source": politicianAppointmentsSourceNote,
		})
	}
}

// CommonwealthGrantsHandler serves GET /api/v1/commonwealth-grants?stock=CODE&limit=25
func (s *ShortsServer) CommonwealthGrantsHandler() http.HandlerFunc {
	return s.commonwealthGrantsHandlerWithStore(parliamentV2StoreFrom(s.store))
}

func (s *ShortsServer) commonwealthGrantsHandlerWithStore(store ParliamentV2Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "commonwealth grants store unavailable", http.StatusServiceUnavailable)
			return
		}
		stock := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("stock")))
		if !grantsStockCodeRe.MatchString(stock) {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "invalid stock parameter", http.StatusBadRequest)
			return
		}
		limit := 25
		if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
			n, err := strconv.Atoi(rawLimit)
			if err != nil || n < 1 {
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid limit parameter", http.StatusBadRequest)
				return
			}
			if n > 100 {
				n = 100
			}
			limit = n
		}

		items, err := store.ListCommonwealthGrantsByStock(r.Context(), stock, limit)
		if err != nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "failed to load commonwealth grants", http.StatusInternalServerError)
			return
		}
		if items == nil {
			items = []shortsstore.CommonwealthGrantItem{}
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", parliamentV2CacheControl)
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodHead {
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"stockCode": stock,
			"count":     len(items),
			"items":     items,
			"source":    commonwealthGrantsSourceNote,
		})
	}
}

// PoliticianGiftsHandler serves GET /api/v1/politician-gifts with optional
// item (11|12), chamber (house|senate), party, holder, theme, slug, q,
// current (true|false), limit, and offset query parameters.
func (s *ShortsServer) PoliticianGiftsHandler() http.HandlerFunc {
	return s.politicianGiftsHandlerWithStore(parliamentV2StoreFrom(s.store))
}

func (s *ShortsServer) politicianGiftsHandlerWithStore(store ParliamentV2Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "politician gifts store unavailable", http.StatusServiceUnavailable)
			return
		}
		// These are register entries, so the register's switch takes them down too. Not an empty
		// list: that would say nobody declared a gift, and the site would store it.
		if !registerEnabled(r.Context()) {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "the registers of interests are switched off", http.StatusNotFound)
			return
		}

		q := r.URL.Query()
		filter := shortsstore.PoliticianGiftFilter{
			CurrentOnly: true,
			Limit:       50,
			Offset:      0,
		}

		if rawItem := strings.TrimSpace(q.Get("item")); rawItem != "" {
			switch rawItem {
			case "11":
				filter.ItemNo = 11
			case "12":
				filter.ItemNo = 12
			default:
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid item parameter (expected 11 or 12)", http.StatusBadRequest)
				return
			}
		}

		if rawChamber := strings.ToLower(strings.TrimSpace(q.Get("chamber"))); rawChamber != "" {
			if rawChamber != "house" && rawChamber != "senate" {
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid chamber parameter", http.StatusBadRequest)
				return
			}
			filter.Chamber = rawChamber
		}

		if rawParty := strings.ToUpper(strings.TrimSpace(q.Get("party"))); rawParty != "" {
			if !partyAbRe.MatchString(rawParty) {
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid party parameter", http.StatusBadRequest)
				return
			}
			filter.PartyAb = rawParty
		}

		if rawHolder := strings.ToLower(strings.TrimSpace(q.Get("holder"))); rawHolder != "" {
			switch rawHolder {
			case "self", "spouse_partner", "dependent_children", "unspecified":
				filter.Holder = rawHolder
			default:
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid holder parameter", http.StatusBadRequest)
				return
			}
		}

		if rawTheme := strings.ToLower(strings.TrimSpace(q.Get("theme"))); rawTheme != "" {
			switch rawTheme {
			case "lounges", "sport", "travel", "arts", "clubs":
				filter.Theme = rawTheme
			default:
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid theme parameter", http.StatusBadRequest)
				return
			}
		}

		if rawSlug := strings.ToLower(strings.TrimSpace(q.Get("slug"))); rawSlug != "" {
			if !parliamentSlugRe.MatchString(rawSlug) {
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid slug parameter", http.StatusBadRequest)
				return
			}
			filter.Slug = rawSlug
		}

		if rawQuery := strings.TrimSpace(q.Get("q")); rawQuery != "" {
			if len(rawQuery) > 100 {
				rawQuery = rawQuery[:100]
			}
			filter.Query = rawQuery
		}

		if rawCurrent := strings.ToLower(strings.TrimSpace(q.Get("current"))); rawCurrent != "" {
			switch rawCurrent {
			case "true", "1":
				filter.CurrentOnly = true
			case "false", "0":
				filter.CurrentOnly = false
			default:
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid current parameter", http.StatusBadRequest)
				return
			}
		}

		if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
			n, err := strconv.Atoi(rawLimit)
			if err != nil || n < 1 {
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid limit parameter", http.StatusBadRequest)
				return
			}
			if n > 200 {
				n = 200
			}
			filter.Limit = n
		}

		if rawOffset := strings.TrimSpace(q.Get("offset")); rawOffset != "" {
			n, err := strconv.Atoi(rawOffset)
			if err != nil || n < 0 {
				w.Header().Set("Cache-Control", "no-store")
				http.Error(w, "invalid offset parameter", http.StatusBadRequest)
				return
			}
			filter.Offset = n
		}

		resp, err := store.ListPoliticianGifts(r.Context(), filter)
		if err != nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "failed to load politician gifts", http.StatusInternalServerError)
			return
		}
		if resp == nil {
			resp = &shortsstore.PoliticianGiftsResponse{
				Entries:    []shortsstore.PoliticianGiftEntry{},
				ByHolder:   []shortsstore.PoliticianGiftHolderCount{},
				ByParty:    []shortsstore.PoliticianGiftPartyCount{},
				TopMembers: []shortsstore.PoliticianGiftMemberCount{},
				TopThemes:  []shortsstore.PoliticianGiftThemeCount{},
			}
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", parliamentV2CacheControl)
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodHead {
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"summary":    resp.Summary,
			"total":      resp.Total,
			"limit":      filter.Limit,
			"offset":     filter.Offset,
			"entries":    resp.Entries,
			"byHolder":   resp.ByHolder,
			"byParty":    resp.ByParty,
			"topMembers": resp.TopMembers,
			"topThemes":  resp.TopThemes,
			"source":     politicianGiftsSourceNote,
		})
	}
}
