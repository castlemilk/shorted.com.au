package shorts

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	pkgotel "github.com/castlemilk/shorted.com.au/services/pkg/otel"
	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
	"go.opentelemetry.io/otel/attribute"
	otelmetric "go.opentelemetry.io/otel/metric"
)

// FunnelEventsPath is the internal-secret-authenticated ingest endpoint used by
// Next.js (/api/analytics/funnel, checkout, webhook) to persist first-party
// monetisation funnel events and emit Prometheus counters.
const FunnelEventsPath = "/api/internal/funnel-events"

const (
	funnelEventBodyLimit    = 8 * 1024
	funnelEventQueueSize    = 512
	funnelEventBatchMax     = 50
	funnelEventFlushEvery   = 5 * time.Second
	funnelEventWriteTimeout = 3 * time.Second
)

// FunnelEventStore is reached by type assertion on ShortsStore so shared mocks
// stay untouched.
type FunnelEventStore interface {
	RecordFunnelEventsBatch(ctx context.Context, rows []shortsstore.FunnelEventRow) error
}

func funnelEventStoreFrom(s ShortsStore) FunnelEventStore {
	w, _ := s.(FunnelEventStore)
	return w
}

// funnelEventBatcher decouples HTTP ingestion from Supabase Postgres writes:
// handlers enqueue non-blockingly in microseconds, and one background goroutine
// flushes up to 50 rows per 5s in a single pgx batch. If the bounded queue is
// saturated, excess events drop instead of holding DB connections or memory.
type funnelEventBatcher struct {
	store      FunnelEventStore
	logger     Logger
	ch         chan shortsstore.FunnelEventRow
	flushEvery time.Duration
	batchMax   int
	once       sync.Once
}

func newFunnelEventBatcher(store FunnelEventStore, logger Logger, flushEvery time.Duration, batchMax int) *funnelEventBatcher {
	if flushEvery <= 0 {
		flushEvery = funnelEventFlushEvery
	}
	if batchMax <= 0 {
		batchMax = funnelEventBatchMax
	}
	return &funnelEventBatcher{
		store:      store,
		logger:     logger,
		ch:         make(chan shortsstore.FunnelEventRow, funnelEventQueueSize),
		flushEvery: flushEvery,
		batchMax:   batchMax,
	}
}

func (b *funnelEventBatcher) start() {
	b.once.Do(func() {
		go b.run()
	})
}

func (b *funnelEventBatcher) enqueue(row shortsstore.FunnelEventRow) bool {
	if b == nil || b.store == nil {
		return false
	}
	b.start()
	select {
	case b.ch <- row:
		return true
	default:
		return false
	}
}

func (b *funnelEventBatcher) run() {
	ticker := time.NewTicker(b.flushEvery)
	defer ticker.Stop()

	buf := make([]shortsstore.FunnelEventRow, 0, b.batchMax)
	flush := func() {
		if len(buf) == 0 {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), funnelEventWriteTimeout)
		err := b.store.RecordFunnelEventsBatch(ctx, buf)
		cancel()
		if err != nil && b.logger != nil {
			b.logger.Errorf("funnel event batch persist failed (%d rows): %v", len(buf), err)
		}
		buf = buf[:0]
	}

	for {
		select {
		case row := <-b.ch:
			buf = append(buf, row)
			if len(buf) >= b.batchMax {
				flush()
			}
		case <-ticker.C:
			flush()
		}
	}
}

type funnelEventPayload struct {
	EventName string `json:"event_name"`
	Origin    string `json:"origin"`
	Surface   string `json:"surface"`
	Source    string `json:"source"`
	Feature   string `json:"feature"`
	Gate      string `json:"gate"`
	Action    string `json:"action"`
	Tier      string `json:"tier"`
	Interval  string `json:"interval"`
	Country   string `json:"country"`
	ValueAUD  int    `json:"value_aud"`
}

var allowedFunnelEvents = map[string]struct{}{
	"funnel_gate_hit":         {},
	"funnel_gate_cta":         {},
	"digest_subscribe":        {},
	"view_pricing":            {},
	"pricing_interval_toggle": {},
	"pricing_ppp_copy":        {},
	"research_capture_shown":  {},
	"research_capture_cta":    {},
	"sign_up":                 {},
	"begin_checkout":          {},
	"purchase":                {},
	"subscription_activated":  {},
	"subscription_canceled":   {},
	"payment_failed":          {},
}

var allowedFunnelSurfaces = map[string]struct{}{
	"/":                  {},
	"/alerts":            {},
	"/alerts/*":          {},
	"/battlegrounds":     {},
	"/blog":              {},
	"/blog/*":            {},
	"/calculators":       {},
	"/calculators/*":     {},
	"/compare":           {},
	"/compare/*":         {},
	"/dashboards":        {},
	"/dashboards/*":      {},
	"/housing":           {},
	"/housing/*":         {},
	"/insider-trading":   {},
	"/insider-trading/*": {},
	"/learn":             {},
	"/learn/*":           {},
	"/market":            {},
	"/market/*":          {},
	"/ownership":         {},
	"/ownership/*":       {},
	"/pricing":           {},
	"/pulse":             {},
	"/pulse/*":           {},
	"/screener":          {},
	"/shorts":            {},
	"/shorts/*":          {},
	"/signin":            {},
	"/signup":            {},
	"/strategies":        {},
	"/strategies/*":      {},
	"/subscribe/*":       {},
	"/themes":            {},
	"/themes/*":          {},
	"/top":               {},
	"/welcome":           {},
}

var allowedFunnelSources = map[string]struct{}{
	"blog":                {},
	"calculator":          {},
	"compare":             {},
	"digest":              {},
	"email":               {},
	"funnel_gate":         {},
	"global40":            {},
	"google":              {},
	"home":                {},
	"inline_gate":         {},
	"learn":               {},
	"market":              {},
	"ownership":           {},
	"ppp":                 {},
	"premium_gate":        {},
	"pricing":             {},
	"pricing_post_signup": {},
	"pulse":               {},
	"research_session":    {},
	"screener":            {},
	"stock":               {},
	"strategy":            {},
	"stripe_webhook":      {},
	"top":                 {},
	"usage_meter":         {},
	"welcome":             {},
}

var allowedFunnelFeatures = map[string]struct{}{
	"ai_chat":           {},
	"alerts":            {},
	"api_access":        {},
	"backtest_export":   {},
	"calculator_ticker": {},
	"csv_export":        {},
	"dashboard_save":    {},
	"digest":            {},
	"general":           {},
	"ownership_dossier": {},
	"premium":           {},
	"screener_export":   {},
	"short_backtest":    {},
	"strategy_save":     {},
	"tear_sheet":        {},
	"watchlist":         {},
}

func normalizeFunnelEvent(in funnelEventPayload) (shortsstore.FunnelEventRow, bool) {
	eventName := strings.TrimSpace(strings.ToLower(in.EventName))
	if _, ok := allowedFunnelEvents[eventName]; !ok {
		return shortsstore.FunnelEventRow{}, false
	}

	origin := strings.TrimSpace(strings.ToLower(in.Origin))
	if origin != "server" {
		origin = "client"
	}

	surface := strings.TrimSpace(strings.ToLower(in.Surface))
	if _, ok := allowedFunnelSurfaces[surface]; !ok {
		surface = "/other"
	}

	source := strings.TrimSpace(strings.ToLower(in.Source))
	if _, ok := allowedFunnelSources[source]; !ok {
		source = "other"
	}

	feature := strings.TrimSpace(strings.ToLower(in.Feature))
	if _, ok := allowedFunnelFeatures[feature]; !ok {
		feature = "general"
	}

	gate := strings.TrimSpace(strings.ToLower(in.Gate))
	if gate != "signin" && gate != "premium" {
		gate = "none"
	}

	action := strings.TrimSpace(strings.ToLower(in.Action))
	switch action {
	case "signin", "signup", "checkout", "pricing", "copy", "subscribed", "already_subscribed":
	default:
		action = "none"
	}

	tier := strings.TrimSpace(strings.ToLower(in.Tier))
	switch tier {
	case "free", "premium", "api_access":
	case "apiaccess":
		tier = "api_access"
	default:
		tier = "none"
	}

	interval := strings.TrimSpace(strings.ToLower(in.Interval))
	if interval != "month" && interval != "year" {
		interval = "none"
	}

	country := strings.TrimSpace(strings.ToUpper(in.Country))
	if len(country) != 2 || country[0] < 'A' || country[0] > 'Z' || country[1] < 'A' || country[1] > 'Z' {
		country = "ZZ"
	}

	valueAUD := in.ValueAUD
	if valueAUD < 0 {
		valueAUD = 0
	}
	if valueAUD > 100000 {
		valueAUD = 100000
	}

	return shortsstore.FunnelEventRow{
		EventName:       eventName,
		Origin:          origin,
		Surface:         surface,
		Source:          source,
		Feature:         feature,
		Gate:            gate,
		Action:          action,
		Tier:            tier,
		BillingInterval: interval,
		Country:         country,
		ValueAUD:        valueAUD,
	}, true
}

// FunnelEventsHandler serves POST /api/internal/funnel-events with bounded
// asynchronous Postgres batching so ingestion never blocks HTTP latency or
// exhausts Supabase pool connections.
func (s *ShortsServer) FunnelEventsHandler() http.HandlerFunc {
	return s.funnelEventsHandlerWithBatcher(
		newFunnelEventBatcher(funnelEventStoreFrom(s.store), s.logger, funnelEventFlushEvery, funnelEventBatchMax),
	)
}

func (s *ShortsServer) funnelEventsHandlerWithBatcher(batcher *funnelEventBatcher) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", http.MethodPost)
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}

		body, err := io.ReadAll(io.LimitReader(r.Body, funnelEventBodyLimit+1))
		if err != nil {
			http.Error(w, "Bad Request", http.StatusBadRequest)
			return
		}
		if len(body) > funnelEventBodyLimit {
			http.Error(w, "Payload Too Large", http.StatusRequestEntityTooLarge)
			return
		}

		var payload funnelEventPayload
		if err := json.Unmarshal(body, &payload); err != nil {
			http.Error(w, "Invalid JSON", http.StatusBadRequest)
			return
		}

		row, ok := normalizeFunnelEvent(payload)
		if !ok {
			http.Error(w, "Unsupported event_name", http.StatusBadRequest)
			return
		}

		if pkgotel.FunnelEventsTotal != nil {
			pkgotel.FunnelEventsTotal.Add(r.Context(), 1, otelmetric.WithAttributes(
				attribute.String("event_name", row.EventName),
				attribute.String("origin", row.Origin),
				attribute.String("surface", row.Surface),
				attribute.String("source", row.Source),
				attribute.String("feature", row.Feature),
				attribute.String("tier", row.Tier),
				attribute.String("interval", row.BillingInterval),
			))
		}
		if row.ValueAUD > 0 && pkgotel.FunnelRevenueAUDTotal != nil {
			pkgotel.FunnelRevenueAUDTotal.Add(r.Context(), int64(row.ValueAUD), otelmetric.WithAttributes(
				attribute.String("event_name", row.EventName),
				attribute.String("origin", row.Origin),
				attribute.String("tier", row.Tier),
				attribute.String("interval", row.BillingInterval),
				attribute.String("source", row.Source),
			))
		}

		batcher.enqueue(row)
		w.WriteHeader(http.StatusAccepted)
	}
}
