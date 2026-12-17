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

	// CommonwealthGrantsPath serves GrantConnect (CC-BY 4.0) Commonwealth grant
	// awards matched strictly by exact ABN or verified manual mapping.
	CommonwealthGrantsPath = "/api/v1/commonwealth-grants"

	parliamentV2CacheControl = "public, max-age=3600, stale-while-revalidate=7200"

	politicianAppointmentsSourceNote = "Australian Parliamentary Handbook OData API (handbookapi.aph.gov.au, CC BY-NC-ND 4.0 — verbatim appointment facts only)."
	commonwealthGrantsSourceNote     = "GrantConnect (Department of Finance, CC-BY 4.0). Matched to ASX tickers strictly by exact ABN or verified manual review; null values denote unreported figures."
)

var (
	parliamentSlugRe  = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,127}$`)
	grantsStockCodeRe = regexp.MustCompile(`^[A-Z0-9]{1,16}$`)
)

// ParliamentV2Store is reached via unwrapStoreAdapter so shared test mocks do
// not need to implement these read paths.
type ParliamentV2Store interface {
	ListPoliticianAppointmentsBySlug(ctx context.Context, slug string) (string, []shortsstore.PoliticianAppointmentItem, error)
	ListCommonwealthGrantsByStock(ctx context.Context, stockCode string, limit int) ([]shortsstore.CommonwealthGrantItem, error)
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
