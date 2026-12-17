package shorts

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakePortfolioDigestStore struct {
	subs map[string]shortsstore.PortfolioDigestSubscription
}

func newFakePortfolioDigestStore() *fakePortfolioDigestStore {
	return &fakePortfolioDigestStore{
		subs: make(map[string]shortsstore.PortfolioDigestSubscription),
	}
}

func (f *fakePortfolioDigestStore) UpsertPortfolioDigestSubscription(
	_ context.Context,
	sub shortsstore.PortfolioDigestSubscription,
) (*shortsstore.PortfolioDigestSubscription, error) {
	now := time.Now().UTC()
	if existing, ok := f.subs[sub.UserID]; ok {
		sub.UnsubscribeToken = existing.UnsubscribeToken
		sub.CreatedAt = existing.CreatedAt
	} else {
		sub.UnsubscribeToken = "tok_0123456789abcdef0123456789abcdef"
		sub.CreatedAt = now
	}
	sub.UpdatedAt = now
	if !sub.Enabled {
		sub.UnsubscribedAt = &now
	} else {
		sub.UnsubscribedAt = nil
	}
	f.subs[sub.UserID] = sub
	return &sub, nil
}

func (f *fakePortfolioDigestStore) GetPortfolioDigestSubscription(
	_ context.Context,
	userID string,
) (*shortsstore.PortfolioDigestSubscription, error) {
	sub, ok := f.subs[userID]
	if !ok {
		return nil, nil
	}
	return &sub, nil
}

func (f *fakePortfolioDigestStore) ListActivePortfolioDigestSubscriptions(
	_ context.Context,
	limit int,
) ([]shortsstore.PortfolioDigestSubscription, error) {
	var out []shortsstore.PortfolioDigestSubscription
	for _, sub := range f.subs {
		if sub.Enabled && sub.UnsubscribedAt == nil {
			out = append(out, sub)
			if len(out) >= limit {
				break
			}
		}
	}
	return out, nil
}

func (f *fakePortfolioDigestStore) MarkPortfolioDigestSent(_ context.Context, userIDs []string) (int64, error) {
	now := time.Now().UTC()
	var n int64
	for _, id := range userIDs {
		if sub, ok := f.subs[id]; ok {
			sub.LastSentAt = &now
			f.subs[id] = sub
			n++
		}
	}
	return n, nil
}

func (f *fakePortfolioDigestStore) UnsubscribePortfolioDigestByToken(_ context.Context, token string) (bool, error) {
	now := time.Now().UTC()
	for id, sub := range f.subs {
		if sub.UnsubscribeToken == token {
			sub.Enabled = false
			sub.UnsubscribedAt = &now
			f.subs[id] = sub
			return true, nil
		}
	}
	return false, nil
}

func TestPortfolioDigestHTTPFlow(t *testing.T) {
	srv := &ShortsServer{}
	store := newFakePortfolioDigestStore()
	mainHandler := srv.portfolioDigestHandlerWithStore(store)
	activeHandler := srv.portfolioDigestActiveHandlerWithStore(store)
	markHandler := srv.portfolioDigestMarkSentHandlerWithStore(store)
	unsubHandler := srv.portfolioDigestUnsubscribeHandlerWithStore(store)

	// Rejects empty holdings when enabled
	badRec := httptest.NewRecorder()
	badReq := httptest.NewRequest(http.MethodPut, PortfolioDigestPath, bytes.NewBufferString(`{
		"userId":"u1","email":"reader@example.com","enabled":true,"holdings":[]
	}`))
	mainHandler(badRec, badReq)
	assert.Equal(t, http.StatusBadRequest, badRec.Code)

	// Upserts valid holdings, normalizing codes and deduplicating
	putRec := httptest.NewRecorder()
	putReq := httptest.NewRequest(http.MethodPut, PortfolioDigestPath, bytes.NewBufferString(`{
		"userId":"u1",
		"email":"Reader@Example.com",
		"recipientName":"Ben",
		"enabled":true,
		"holdings":[
			{"symbol":"bhp","shares":100,"averagePrice":42.5},
			{"symbol":"BHP","shares":50},
			{"symbol":"wbt","shares":500}
		]
	}`))
	mainHandler(putRec, putReq)
	require.Equal(t, http.StatusOK, putRec.Code)

	var putBody struct {
		OK           bool                                    `json:"ok"`
		Subscribed   bool                                    `json:"subscribed"`
		Subscription shortsstore.PortfolioDigestSubscription `json:"subscription"`
	}
	require.NoError(t, json.Unmarshal(putRec.Body.Bytes(), &putBody))
	assert.True(t, putBody.OK)
	assert.True(t, putBody.Subscribed)
	assert.Equal(t, "reader@example.com", putBody.Subscription.Email)
	require.Len(t, putBody.Subscription.Holdings, 2)
	assert.Equal(t, "BHP", putBody.Subscription.Holdings[0].Symbol)
	assert.Equal(t, "WBT", putBody.Subscription.Holdings[1].Symbol)

	// Lists active subscriber
	listRec := httptest.NewRecorder()
	activeHandler(listRec, httptest.NewRequest(http.MethodGet, PortfolioDigestActivePath, nil))
	require.Equal(t, http.StatusOK, listRec.Code)
	var listBody struct {
		Count int `json:"count"`
	}
	require.NoError(t, json.Unmarshal(listRec.Body.Bytes(), &listBody))
	assert.Equal(t, 1, listBody.Count)

	// Marks sent
	markRec := httptest.NewRecorder()
	markHandler(markRec, httptest.NewRequest(http.MethodPost, PortfolioDigestMarkSentPath, bytes.NewBufferString(`{"userIds":["u1"]}`)))
	require.Equal(t, http.StatusOK, markRec.Code)
	assert.NotNil(t, store.subs["u1"].LastSentAt)

	// One-click unsubscribe by token removes from active list
	unsubRec := httptest.NewRecorder()
	unsubHandler(unsubRec, httptest.NewRequest(http.MethodPost, PortfolioDigestUnsubscribePath, bytes.NewBufferString(`{"token":"tok_0123456789abcdef0123456789abcdef"}`)))
	require.Equal(t, http.StatusOK, unsubRec.Code)

	listRec2 := httptest.NewRecorder()
	activeHandler(listRec2, httptest.NewRequest(http.MethodGet, PortfolioDigestActivePath, nil))
	require.NoError(t, json.Unmarshal(listRec2.Body.Bytes(), &listBody))
	assert.Equal(t, 0, listBody.Count)
}
