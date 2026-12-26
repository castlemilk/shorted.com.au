// Package switches tells the service which features are switched off in Flaggr.
//
// The service does not ask Flaggr itself: neither place it runs has Flaggr's key. The edge
// worker in front of it does (services/edge-worker/worker.js), and names in one request header
// what is off, which is also what it names when it cannot reach Flaggr. No header means
// everything is on: that is a local run, or a caller that comes past the worker.
//
// The header can only hide something from the request that carries it, so it needs no proof of
// who sent it. The worker removes it from callers all the same: an answer it stores is shared.
//
// The flags are listed in web/src/@/lib/flags/registry.ts.
package switches

import (
	"context"
	"net/http"
	"strings"
)

// Header lists the flags that are off for this request, separated by commas.
const Header = "X-Shorted-Off"

// The flags the service obeys.
const (
	PoliticianInterests = "politician-interests"
	StockVerdict        = "stock-verdict"
	MCPCards            = "mcp-cards"
)

type offKey struct{}

// WithOff returns ctx with the flags named in header marked off.
func WithOff(ctx context.Context, header string) context.Context {
	if strings.TrimSpace(header) == "" {
		return ctx
	}
	off := map[string]bool{}
	for _, name := range strings.Split(header, ",") {
		off[strings.TrimSpace(name)] = true
	}
	return context.WithValue(ctx, offKey{}, off)
}

// Off reports whether flag is off for the request behind ctx.
func Off(ctx context.Context, flag string) bool {
	off, _ := ctx.Value(offKey{}).(map[string]bool)
	return off[flag]
}

// Middleware reads Header, so that every handler under it, RPC, REST or MCP, can ask Off.
func Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if header := r.Header.Get(Header); header != "" {
			r = r.WithContext(WithOff(r.Context(), header))
		}
		next.ServeHTTP(w, r)
	})
}
