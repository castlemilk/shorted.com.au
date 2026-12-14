package shorts

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/housingcrawl"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/housingcrawlstatus"
)

const (
	housingCrawlAdminPath    = "/api/admin/housing-crawl"
	housingCrawlAdminTimeout = 30 * time.Second
)

// housingCrawlStatusSource resolves the same independently readable sources as
// the admin MCP crawl-status tool. The HTTP transport supplies no OAuth user:
// possession of the internal service secret is not a Firebase identity.
type housingCrawlStatusSource interface {
	HousingCrawlDependencies(ctx context.Context, userID string) housingcrawlstatus.Dependencies
}

// newHousingCrawlAdminHandler serves the canonical read directly. Source
// failures are data in the partial model, not transport failures.
func newHousingCrawlAdminHandler(source housingCrawlStatusSource, now func() time.Time, getenv func(string) string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", http.MethodGet)
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		ctx, cancel := context.WithTimeout(r.Context(), housingCrawlAdminTimeout)
		defer cancel()
		deps := source.HousingCrawlDependencies(ctx, "")
		ttl := housingcrawl.DeltaTTL(getenv("CRAWL_DELTA_TTL_HOURS"))
		out := housingcrawlstatus.Read(ctx, deps, now().UTC(), ttl)
		_ = json.NewEncoder(w).Encode(out)
	}
}

// registerHousingCrawlAdminRoute mounts one fixed, secret-gated read. It is not
// an MCP proxy and deliberately has no CORS/OPTIONS writer or subpaths.
func registerHousingCrawlAdminRoute(mux *http.ServeMux, source housingCrawlStatusSource, now func() time.Time, getenv func(string) string) {
	mux.HandleFunc(housingCrawlAdminPath, adminAuthMiddleware(newHousingCrawlAdminHandler(source, now, getenv)))
}
