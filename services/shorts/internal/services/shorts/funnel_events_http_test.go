package shorts

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeFunnelStore struct {
	ShortsStore
	mu   sync.Mutex
	rows []shortsstore.FunnelEventRow
}

func (f *fakeFunnelStore) RecordFunnelEventsBatch(_ context.Context, rows []shortsstore.FunnelEventRow) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.rows = append(f.rows, rows...)
	return nil
}

func (f *fakeFunnelStore) snapshot() []shortsstore.FunnelEventRow {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]shortsstore.FunnelEventRow, len(f.rows))
	copy(out, f.rows)
	return out
}

func TestFunnelEventsHandlerAcceptsNormalizesAndBatches(t *testing.T) {
	store := &fakeFunnelStore{}
	srv := &ShortsServer{
		store:  store,
		logger: NewLoggerAdapter(),
	}
	batcher := newFunnelEventBatcher(store, srv.logger, 10*time.Millisecond, 10)
	handler := srv.funnelEventsHandlerWithBatcher(batcher)

	body, err := json.Marshal(map[string]any{
		"event_name": "begin_checkout",
		"origin":     "server",
		"surface":    "/shorts/*",
		"source":     "funnel_gate",
		"feature":    "alerts",
		"gate":       "premium",
		"action":     "checkout",
		"tier":       "premium",
		"interval":   "year",
		"country":    "au",
		"value_aud":  36,
	})
	require.NoError(t, err)

	req := httptest.NewRequest(http.MethodPost, FunnelEventsPath, bytes.NewReader(body))
	rec := httptest.NewRecorder()
	handler(rec, req)

	assert.Equal(t, http.StatusAccepted, rec.Code)
	require.Eventually(t, func() bool {
		return len(store.snapshot()) == 1
	}, time.Second, 5*time.Millisecond)

	assert.Equal(t, shortsstore.FunnelEventRow{
		EventName:       "begin_checkout",
		Origin:          "server",
		Surface:         "/shorts/*",
		Source:          "funnel_gate",
		Feature:         "alerts",
		Gate:            "premium",
		Action:          "checkout",
		Tier:            "premium",
		BillingInterval: "year",
		Country:         "AU",
		ValueAUD:        36,
	}, store.snapshot()[0])
}

func TestFunnelEventsHandlerRejectsUnknownEventAndBoundsUnlistedLabels(t *testing.T) {
	store := &fakeFunnelStore{}
	srv := &ShortsServer{
		store:  store,
		logger: NewLoggerAdapter(),
	}
	batcher := newFunnelEventBatcher(store, srv.logger, 10*time.Millisecond, 10)
	handler := srv.funnelEventsHandlerWithBatcher(batcher)

	badReq := httptest.NewRequest(http.MethodPost, FunnelEventsPath, bytes.NewBufferString(`{"event_name":"evil_cardinality"}`))
	badRec := httptest.NewRecorder()
	handler(badRec, badReq)
	assert.Equal(t, http.StatusBadRequest, badRec.Code)

	req := httptest.NewRequest(http.MethodPost, FunnelEventsPath, bytes.NewBufferString(`{
		"event_name":"funnel_gate_hit",
		"surface":"/shorts/BHP?secret=1",
		"source":"user@example.com",
		"feature":"unlisted_feature",
		"country":"INVALID",
		"value_aud":-50
	}`))
	rec := httptest.NewRecorder()
	handler(rec, req)
	assert.Equal(t, http.StatusAccepted, rec.Code)

	require.Eventually(t, func() bool {
		return len(store.snapshot()) == 1
	}, time.Second, 5*time.Millisecond)

	row := store.snapshot()[0]
	assert.Equal(t, "/other", row.Surface)
	assert.Equal(t, "other", row.Source)
	assert.Equal(t, "general", row.Feature)
	assert.Equal(t, "ZZ", row.Country)
	assert.Equal(t, 0, row.ValueAUD)
}
