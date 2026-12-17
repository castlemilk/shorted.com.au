package shorts

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

const (
	// SqueezeRadarPath serves the public Short-Squeeze & Days-to-Cover Radar.
	SqueezeRadarPath = "/api/v1/squeeze-radar"

	// CapitalRaisingsPath serves the public ASX Dilution & Capital Raising Radar.
	CapitalRaisingsPath = "/api/v1/capital-raisings"

	squeezeRadarCacheControl    = "public, max-age=300, stale-while-revalidate=900"
	capitalRaisingsCacheControl = "public, max-age=600, stale-while-revalidate=1800"

	squeezeRadarMethodology    = "Days-to-Cover divides ASIC T+4 reported short shares by 20-trading-day average ASX volume. Missing or zero trading volume keeps Days-to-Cover null, never zero. Insider buy/sell counts cover Appendix 3Y filings from the trailing 90 days."
	capitalRaisingsMethodology = "Deterministically classified from price-sensitive ASX announcements (Placements, Share Purchase Plans, Entitlement Offers, Appendix 3B proposed issues, and capital-raising halts) joined with ASIC T+4 short interest and Appendix 4C/5B cash runway."
)

var (
	radarStockCodeRe        = regexp.MustCompile(`^[A-Z0-9]{1,16}$`)
	validCapitalRaisingType = map[string]bool{
		"placement":            true,
		"spp":                  true,
		"entitlement_offer":    true,
		"appendix_3b":          true,
		"trading_halt_raising": true,
	}
)

// RadarsStore is reached via unwrapStoreAdapter so shared test mocks do not
// need to implement these read paths.
type RadarsStore interface {
	ListSqueezeRadar(ctx context.Context, filter shortsstore.SqueezeRadarFilter) ([]shortsstore.SqueezeRadarItem, error)
	ListRecentCapitalRaisings(ctx context.Context, filter shortsstore.CapitalRaisingsFilter) ([]shortsstore.CapitalRaisingItem, error)
}

func radarsStoreFrom(s ShortsStore) RadarsStore {
	if s == nil {
		return nil
	}
	if r, ok := s.(RadarsStore); ok {
		return r
	}
	r, _ := unwrapStoreAdapter(s).(RadarsStore)
	return r
}

// RegisterRadarRoutes mounts GET /api/v1/squeeze-radar and
// GET /api/v1/capital-raisings on mux with CORS enabled.
func (s *ShortsServer) RegisterRadarRoutes(mux *http.ServeMux) {
	mux.Handle(SqueezeRadarPath, withCORS(s.SqueezeRadarHandler()))
	mux.Handle(CapitalRaisingsPath, withCORS(s.CapitalRaisingsHandler()))
}

// SqueezeRadarHandler serves GET /api/v1/squeeze-radar.
func (s *ShortsServer) SqueezeRadarHandler() http.HandlerFunc {
	return s.squeezeRadarHandlerWithStore(radarsStoreFrom(s.store))
}

func (s *ShortsServer) squeezeRadarHandlerWithStore(store RadarsStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "squeeze radar store unavailable", http.StatusServiceUnavailable)
			return
		}
		filter, errMsg := parseSqueezeRadarQuery(r)
		if errMsg != "" {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, errMsg, http.StatusBadRequest)
			return
		}

		items, err := store.ListSqueezeRadar(r.Context(), filter)
		if err != nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "failed to load squeeze radar", http.StatusInternalServerError)
			return
		}
		if items == nil {
			items = []shortsstore.SqueezeRadarItem{}
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", squeezeRadarCacheControl)
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodHead {
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"count":       len(items),
			"items":       items,
			"methodology": squeezeRadarMethodology,
		})
	}
}

func parseSqueezeRadarQuery(r *http.Request) (shortsstore.SqueezeRadarFilter, string) {
	q := r.URL.Query()
	filter := shortsstore.SqueezeRadarFilter{
		MinShortPct: 2.0,
		Limit:       100,
	}
	if raw := strings.TrimSpace(q.Get("stock")); raw != "" {
		code := strings.ToUpper(raw)
		if !radarStockCodeRe.MatchString(code) {
			return filter, "invalid stock parameter"
		}
		filter.StockCode = code
	}
	if raw := strings.TrimSpace(q.Get("minShortPct")); raw != "" {
		v, err := strconv.ParseFloat(raw, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > 100 {
			return filter, "invalid minShortPct parameter"
		}
		filter.MinShortPct = v
	}
	if raw := strings.TrimSpace(q.Get("minDaysToCover")); raw != "" {
		v, err := strconv.ParseFloat(raw, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
			return filter, "invalid minDaysToCover parameter"
		}
		filter.MinDaysToCover = &v
	}
	if raw := strings.TrimSpace(q.Get("onlyInsiderBuying")); raw != "" {
		b, err := strconv.ParseBool(raw)
		if err != nil {
			return filter, "invalid onlyInsiderBuying parameter"
		}
		filter.OnlyInsiderBuying = b
	}
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			return filter, "invalid limit parameter"
		}
		if n > 250 {
			n = 250
		}
		filter.Limit = n
	}
	return filter, ""
}

// CapitalRaisingsHandler serves GET /api/v1/capital-raisings.
func (s *ShortsServer) CapitalRaisingsHandler() http.HandlerFunc {
	return s.capitalRaisingsHandlerWithStore(radarsStoreFrom(s.store))
}

func (s *ShortsServer) capitalRaisingsHandlerWithStore(store RadarsStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "capital raisings store unavailable", http.StatusServiceUnavailable)
			return
		}
		filter, errMsg := parseCapitalRaisingsQuery(r)
		if errMsg != "" {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, errMsg, http.StatusBadRequest)
			return
		}

		items, err := store.ListRecentCapitalRaisings(r.Context(), filter)
		if err != nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "failed to load capital raisings", http.StatusInternalServerError)
			return
		}
		if items == nil {
			items = []shortsstore.CapitalRaisingItem{}
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", capitalRaisingsCacheControl)
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodHead {
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"count":       len(items),
			"items":       items,
			"methodology": capitalRaisingsMethodology,
		})
	}
}

func parseCapitalRaisingsQuery(r *http.Request) (shortsstore.CapitalRaisingsFilter, string) {
	q := r.URL.Query()
	filter := shortsstore.CapitalRaisingsFilter{
		Days:  90,
		Limit: 100,
	}
	if raw := strings.TrimSpace(q.Get("stock")); raw != "" {
		code := strings.ToUpper(raw)
		if !radarStockCodeRe.MatchString(code) {
			return filter, "invalid stock parameter"
		}
		filter.StockCode = code
	}
	if raw := strings.TrimSpace(q.Get("raisingType")); raw != "" {
		t := strings.ToLower(raw)
		if !validCapitalRaisingType[t] {
			return filter, "invalid raisingType parameter"
		}
		filter.RaisingType = t
	}
	if raw := strings.TrimSpace(q.Get("days")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			return filter, "invalid days parameter"
		}
		if n > 180 {
			n = 180
		}
		filter.Days = n
	}
	if raw := strings.TrimSpace(q.Get("minShortPct")); raw != "" {
		v, err := strconv.ParseFloat(raw, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > 100 {
			return filter, "invalid minShortPct parameter"
		}
		filter.MinShortPct = &v
	}
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			return filter, "invalid limit parameter"
		}
		if n > 250 {
			n = 250
		}
		filter.Limit = n
	}
	return filter, ""
}
