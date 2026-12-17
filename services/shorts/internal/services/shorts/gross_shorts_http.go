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
	// GrossShortSalesPath serves the public ASX T+1 Daily Gross Short Sales
	// ("Early Short-Flow") snapshot enriched with ASIC T+4 aggregate net short
	// interest where available.
	GrossShortSalesPath = "/api/v1/gross-short-sales"

	grossShortsCacheControl = "public, max-age=300, stale-while-revalidate=900"
	grossShortsDefaultLimit = 100
	grossShortsMinLimit     = 1
	grossShortsMaxLimit     = 250

	grossShortsMethodologyNote = "ASX T+1 Daily Gross Short Sales measure daily gross short-sale turnover before intraday covering or netting. ASIC T+4 aggregate short interest measures net open short positions four trading days later. Null values indicate unreported or unavailable figures, never zero."
)

var grossShortsStockCodeRe = regexp.MustCompile(`^[A-Z0-9]{1,16}$`)

// GrossShortsStore is reached via type assertion on ShortsStore so shared test
// mocks do not need to implement this read path.
type GrossShortsStore interface {
	ListLatestASXGrossShortSales(
		ctx context.Context,
		filter shortsstore.ASXGrossShortSalesFilter,
	) (*shortsstore.ASXGrossShortSalesSnapshot, error)
}

func grossShortsStoreFrom(s ShortsStore) GrossShortsStore {
	if s == nil {
		return nil
	}
	if g, ok := s.(GrossShortsStore); ok {
		return g
	}
	g, _ := unwrapStoreAdapter(s).(GrossShortsStore)
	return g
}

type grossShortSalesResponse struct {
	ReportDate  *string                             `json:"reportDate"`
	Count       int                                 `json:"count"`
	Items       []shortsstore.ASXGrossShortSaleItem `json:"items"`
	Methodology string                              `json:"methodology"`
}

// RegisterGrossShortsRoutes registers the public ASX T+1 gross short sales
// read endpoint on mux with CORS enabled.
func (s *ShortsServer) RegisterGrossShortsRoutes(mux *http.ServeMux) {
	mux.Handle(GrossShortSalesPath, withCORS(s.GrossShortSalesHandler()))
}

// GrossShortSalesHandler serves GET /api/v1/gross-short-sales.
func (s *ShortsServer) GrossShortSalesHandler() http.HandlerFunc {
	return s.grossShortSalesHandlerWithStore(grossShortsStoreFrom(s.store))
}

func (s *ShortsServer) grossShortSalesHandlerWithStore(store GrossShortsStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "gross short sales store unavailable", http.StatusServiceUnavailable)
			return
		}

		filter, msg := parseGrossShortsQuery(r)
		if msg != "" {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, msg, http.StatusBadRequest)
			return
		}

		snapshot, err := store.ListLatestASXGrossShortSales(r.Context(), filter)
		if err != nil {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "failed to load gross short sales", http.StatusInternalServerError)
			return
		}

		var reportDate *string
		items := []shortsstore.ASXGrossShortSaleItem{}
		if snapshot != nil {
			reportDate = snapshot.ReportDate
			if snapshot.Items != nil {
				items = snapshot.Items
			}
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", grossShortsCacheControl)
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodHead {
			return
		}
		_ = json.NewEncoder(w).Encode(grossShortSalesResponse{
			ReportDate:  reportDate,
			Count:       len(items),
			Items:       items,
			Methodology: grossShortsMethodologyNote,
		})
	}
}

func parseGrossShortsQuery(r *http.Request) (shortsstore.ASXGrossShortSalesFilter, string) {
	q := r.URL.Query()
	filter := shortsstore.ASXGrossShortSalesFilter{
		Limit: grossShortsDefaultLimit,
	}

	if rawStock := strings.TrimSpace(q.Get("stock")); rawStock != "" {
		code := strings.ToUpper(rawStock)
		if !grossShortsStockCodeRe.MatchString(code) {
			return shortsstore.ASXGrossShortSalesFilter{}, "invalid stock code"
		}
		filter.StockCode = code
	}

	if rawMin := strings.TrimSpace(q.Get("minGrossPct")); rawMin != "" {
		val, err := strconv.ParseFloat(rawMin, 64)
		if err != nil || math.IsNaN(val) || math.IsInf(val, 0) || val < 0 || val > 100 {
			return shortsstore.ASXGrossShortSalesFilter{}, "invalid minGrossPct"
		}
		filter.MinGrossPct = &val
	}

	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil {
			return shortsstore.ASXGrossShortSalesFilter{}, "invalid limit"
		}
		if n < grossShortsMinLimit {
			n = grossShortsMinLimit
		} else if n > grossShortsMaxLimit {
			n = grossShortsMaxLimit
		}
		filter.Limit = n
	}

	return filter, ""
}
