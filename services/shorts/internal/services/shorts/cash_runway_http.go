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
	// CashRunwayPath serves public Appendix 4C / 5B quarterly cash runway data.
	CashRunwayPath = "/api/v1/cash-runway"

	cashRunwayCacheControl = "public, max-age=600, stale-while-revalidate=1800"
	cashRunwayDefaultLimit = 100
	cashRunwayMinLimit     = 1
	cashRunwayMaxLimit     = 250
	cashRunwaySourceLabel  = "ASX Appendix 4C / 5B Quarterly Cash Flow Reports & ASIC Short Positions"
)

var cashRunwayStockCodeRe = regexp.MustCompile(`^[A-Z0-9]{2,10}$`)

// CashRunwayStore is reached by type assertion on ShortsStore so shared test
// mocks do not need to implement this method.
type CashRunwayStore interface {
	ListLatestAppendixCashRunway(ctx context.Context, filter shortsstore.AppendixCashRunwayFilter) ([]shortsstore.AppendixCashRunwayItem, error)
}

func cashRunwayStoreFrom(s ShortsStore) CashRunwayStore {
	if s == nil {
		return nil
	}
	if cs, ok := s.(CashRunwayStore); ok {
		return cs
	}
	cs, _ := unwrapStoreAdapter(s).(CashRunwayStore)
	return cs
}

// RegisterCashRunwayRoutes registers the public GET /api/v1/cash-runway route on mux.
func (s *ShortsServer) RegisterCashRunwayRoutes(mux *http.ServeMux) {
	mux.Handle(CashRunwayPath, withCORS(s.CashRunwayHandler()))
}

// CashRunwayHandler serves public GET /api/v1/cash-runway requests.
func (s *ShortsServer) CashRunwayHandler() http.HandlerFunc {
	return s.cashRunwayHandlerWithStore(cashRunwayStoreFrom(s.store))
}

func parseCashRunwayFilter(r *http.Request) (shortsstore.AppendixCashRunwayFilter, string) {
	q := r.URL.Query()
	filter := shortsstore.AppendixCashRunwayFilter{
		Limit: cashRunwayDefaultLimit,
	}

	if rawStock := strings.TrimSpace(q.Get("stock")); rawStock != "" {
		stock := strings.ToUpper(rawStock)
		if !cashRunwayStockCodeRe.MatchString(stock) {
			return filter, "invalid stock parameter"
		}
		filter.StockCode = stock
	}

	if rawForm := strings.TrimSpace(q.Get("formType")); rawForm != "" {
		form := strings.ToLower(rawForm)
		if form != "appendix_4c" && form != "appendix_5b" {
			return filter, "invalid formType parameter (expected appendix_4c or appendix_5b)"
		}
		filter.FormType = form
	}

	if rawMaxQ := strings.TrimSpace(q.Get("maxQuarters")); rawMaxQ != "" {
		v, err := strconv.ParseFloat(rawMaxQ, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
			return filter, "invalid maxQuarters parameter"
		}
		filter.MaxQuarters = &v
	}

	if rawMinShort := strings.TrimSpace(q.Get("minShortPct")); rawMinShort != "" {
		v, err := strconv.ParseFloat(rawMinShort, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > 100 {
			return filter, "invalid minShortPct parameter"
		}
		filter.MinShortPct = &v
	}

	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil {
			return filter, "invalid limit parameter"
		}
		if n < cashRunwayMinLimit {
			n = cashRunwayMinLimit
		}
		if n > cashRunwayMaxLimit {
			n = cashRunwayMaxLimit
		}
		filter.Limit = n
	}

	return filter, ""
}

func (s *ShortsServer) cashRunwayHandlerWithStore(store CashRunwayStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		filter, msg := parseCashRunwayFilter(r)
		if msg != "" {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, msg, http.StatusBadRequest)
			return
		}

		if store == nil {
			writeCashRunwayJSON(w, http.StatusOK, map[string]any{
				"count":  0,
				"items":  []shortsstore.AppendixCashRunwayItem{},
				"source": cashRunwaySourceLabel,
			})
			return
		}

		items, err := store.ListLatestAppendixCashRunway(r.Context(), filter)
		if err != nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "failed to load cash runway filings", http.StatusInternalServerError)
			return
		}
		if items == nil {
			items = []shortsstore.AppendixCashRunwayItem{}
		}

		writeCashRunwayJSON(w, http.StatusOK, map[string]any{
			"count":  len(items),
			"items":  items,
			"source": cashRunwaySourceLabel,
		})
	}
}

func writeCashRunwayJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", cashRunwayCacheControl)
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
