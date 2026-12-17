package shorts

import (
	"context"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

const (
	// PortfolioDigestPath handles GET (?user_id=...) and PUT for one user's
	// weekly personalised portfolio short-exposure digest subscription.
	PortfolioDigestPath = "/api/internal/portfolio-digest"
	// PortfolioDigestActivePath lists active opted-in subscribers for admin
	// preview and human-approved dispatch.
	PortfolioDigestActivePath = "/api/internal/portfolio-digest/active"
	// PortfolioDigestMarkSentPath stamps last_sent_at for delivered user IDs.
	PortfolioDigestMarkSentPath = "/api/internal/portfolio-digest/mark-sent"
	// PortfolioDigestUnsubscribePath disables a subscription by opt-out token.
	PortfolioDigestUnsubscribePath = "/api/internal/portfolio-digest/unsubscribe"
)

const (
	portfolioDigestBodyLimit   = 32 * 1024
	portfolioDigestMaxHoldings = 50
	portfolioDigestMaxBatchIDs = 500
)

var (
	portfolioStockCodeRe = regexp.MustCompile(`^[A-Z0-9]{2,6}$`)
	portfolioEmailRe     = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
)

// PortfolioDigestStore is reached by type assertion on ShortsStore so shared
// test mocks stay untouched.
type PortfolioDigestStore interface {
	UpsertPortfolioDigestSubscription(ctx context.Context, sub shortsstore.PortfolioDigestSubscription) (*shortsstore.PortfolioDigestSubscription, error)
	GetPortfolioDigestSubscription(ctx context.Context, userID string) (*shortsstore.PortfolioDigestSubscription, error)
	ListActivePortfolioDigestSubscriptions(ctx context.Context, limit int) ([]shortsstore.PortfolioDigestSubscription, error)
	MarkPortfolioDigestSent(ctx context.Context, userIDs []string) (int64, error)
	UnsubscribePortfolioDigestByToken(ctx context.Context, token string) (bool, error)
}

func portfolioDigestStoreFrom(s ShortsStore) PortfolioDigestStore {
	if s == nil {
		return nil
	}
	if w, ok := s.(PortfolioDigestStore); ok {
		return w
	}
	w, _ := unwrapStoreAdapter(s).(PortfolioDigestStore)
	return w
}

type portfolioDigestUpsertPayload struct {
	UserID        string                               `json:"userId"`
	Email         string                               `json:"email"`
	RecipientName string                               `json:"recipientName,omitempty"`
	Holdings      []shortsstore.PortfolioDigestHolding `json:"holdings"`
	Enabled       bool                                 `json:"enabled"`
}

func validatePortfolioDigestPayload(raw portfolioDigestUpsertPayload) (shortsstore.PortfolioDigestSubscription, string) {
	userID := strings.TrimSpace(raw.UserID)
	if userID == "" || len(userID) > 128 {
		return shortsstore.PortfolioDigestSubscription{}, "invalid userId"
	}
	email := strings.ToLower(strings.TrimSpace(raw.Email))
	if len(email) < 3 || len(email) > 320 || !portfolioEmailRe.MatchString(email) {
		return shortsstore.PortfolioDigestSubscription{}, "invalid email"
	}
	if len(raw.Holdings) > portfolioDigestMaxHoldings {
		return shortsstore.PortfolioDigestSubscription{}, "too many holdings (max 50)"
	}
	if raw.Enabled && len(raw.Holdings) == 0 {
		return shortsstore.PortfolioDigestSubscription{}, "at least one holding is required to enable weekly digest"
	}

	seen := make(map[string]struct{}, len(raw.Holdings))
	clean := make([]shortsstore.PortfolioDigestHolding, 0, len(raw.Holdings))
	for _, h := range raw.Holdings {
		sym := strings.ToUpper(strings.TrimSpace(h.Symbol))
		if !portfolioStockCodeRe.MatchString(sym) {
			return shortsstore.PortfolioDigestSubscription{}, "invalid holding stock code"
		}
		if math.IsNaN(h.Shares) || math.IsInf(h.Shares, 0) || h.Shares < 0 || h.Shares > 1e9 {
			return shortsstore.PortfolioDigestSubscription{}, "invalid holding shares"
		}
		var avg *float64
		if h.AveragePrice != nil {
			v := *h.AveragePrice
			if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > 1e6 {
				return shortsstore.PortfolioDigestSubscription{}, "invalid holding averagePrice"
			}
			avg = &v
		}
		if _, dup := seen[sym]; dup {
			continue
		}
		seen[sym] = struct{}{}
		clean = append(clean, shortsstore.PortfolioDigestHolding{
			Symbol:       sym,
			Shares:       h.Shares,
			AveragePrice: avg,
		})
	}

	name := strings.TrimSpace(raw.RecipientName)
	if len(name) > 120 {
		name = name[:120]
	}

	return shortsstore.PortfolioDigestSubscription{
		UserID:        userID,
		Email:         email,
		RecipientName: name,
		Holdings:      clean,
		Enabled:       raw.Enabled,
		Cadence:       "weekly",
	}, ""
}

// PortfolioDigestHandler serves GET and PUT /api/internal/portfolio-digest.
func (s *ShortsServer) PortfolioDigestHandler() http.HandlerFunc {
	return s.portfolioDigestHandlerWithStore(portfolioDigestStoreFrom(s.store))
}

func (s *ShortsServer) portfolioDigestHandlerWithStore(store PortfolioDigestStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			http.Error(w, "portfolio digest store unavailable", http.StatusServiceUnavailable)
			return
		}
		switch r.Method {
		case http.MethodGet:
			userID := strings.TrimSpace(r.URL.Query().Get("user_id"))
			if userID == "" || len(userID) > 128 {
				http.Error(w, "user_id is required", http.StatusBadRequest)
				return
			}
			sub, err := store.GetPortfolioDigestSubscription(r.Context(), userID)
			if err != nil {
				http.Error(w, "failed to load subscription", http.StatusInternalServerError)
				return
			}
			if sub == nil {
				writePortfolioDigestJSON(w, http.StatusNotFound, map[string]any{"subscribed": false})
				return
			}
			writePortfolioDigestJSON(w, http.StatusOK, map[string]any{
				"subscribed":   sub.Enabled && sub.UnsubscribedAt == nil,
				"subscription": sub,
			})
		case http.MethodPut:
			body, err := io.ReadAll(io.LimitReader(r.Body, portfolioDigestBodyLimit+1))
			if err != nil || len(body) > portfolioDigestBodyLimit {
				http.Error(w, "invalid request body", http.StatusBadRequest)
				return
			}
			var payload portfolioDigestUpsertPayload
			if err := json.Unmarshal(body, &payload); err != nil {
				http.Error(w, "invalid JSON payload", http.StatusBadRequest)
				return
			}
			sub, msg := validatePortfolioDigestPayload(payload)
			if msg != "" {
				http.Error(w, msg, http.StatusBadRequest)
				return
			}
			saved, err := store.UpsertPortfolioDigestSubscription(r.Context(), sub)
			if err != nil {
				http.Error(w, "failed to save subscription", http.StatusInternalServerError)
				return
			}
			writePortfolioDigestJSON(w, http.StatusOK, map[string]any{
				"ok":           true,
				"subscribed":   saved.Enabled && saved.UnsubscribedAt == nil,
				"subscription": saved,
			})
		default:
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		}
	}
}

// PortfolioDigestActiveHandler serves GET /api/internal/portfolio-digest/active.
func (s *ShortsServer) PortfolioDigestActiveHandler() http.HandlerFunc {
	return s.portfolioDigestActiveHandlerWithStore(portfolioDigestStoreFrom(s.store))
}

func (s *ShortsServer) portfolioDigestActiveHandlerWithStore(store PortfolioDigestStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			http.Error(w, "portfolio digest store unavailable", http.StatusServiceUnavailable)
			return
		}
		limit := 200
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 500 {
				limit = n
			}
		}
		subs, err := store.ListActivePortfolioDigestSubscriptions(r.Context(), limit)
		if err != nil {
			http.Error(w, "failed to list active subscriptions", http.StatusInternalServerError)
			return
		}
		if subs == nil {
			subs = []shortsstore.PortfolioDigestSubscription{}
		}
		writePortfolioDigestJSON(w, http.StatusOK, map[string]any{
			"count":         len(subs),
			"subscriptions": subs,
		})
	}
}

// PortfolioDigestMarkSentHandler serves POST /api/internal/portfolio-digest/mark-sent.
func (s *ShortsServer) PortfolioDigestMarkSentHandler() http.HandlerFunc {
	return s.portfolioDigestMarkSentHandlerWithStore(portfolioDigestStoreFrom(s.store))
}

func (s *ShortsServer) portfolioDigestMarkSentHandlerWithStore(store PortfolioDigestStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			http.Error(w, "portfolio digest store unavailable", http.StatusServiceUnavailable)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, portfolioDigestBodyLimit+1))
		if err != nil || len(body) > portfolioDigestBodyLimit {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		var req struct {
			UserIDs []string `json:"userIds"`
		}
		if err := json.Unmarshal(body, &req); err != nil {
			http.Error(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		if len(req.UserIDs) == 0 || len(req.UserIDs) > portfolioDigestMaxBatchIDs {
			http.Error(w, "userIds must contain 1..500 entries", http.StatusBadRequest)
			return
		}
		updated, err := store.MarkPortfolioDigestSent(r.Context(), req.UserIDs)
		if err != nil {
			http.Error(w, "failed to mark sent", http.StatusInternalServerError)
			return
		}
		writePortfolioDigestJSON(w, http.StatusOK, map[string]any{"ok": true, "updated": updated})
	}
}

// PortfolioDigestUnsubscribeHandler serves POST /api/internal/portfolio-digest/unsubscribe.
func (s *ShortsServer) PortfolioDigestUnsubscribeHandler() http.HandlerFunc {
	return s.portfolioDigestUnsubscribeHandlerWithStore(portfolioDigestStoreFrom(s.store))
}

func (s *ShortsServer) portfolioDigestUnsubscribeHandlerWithStore(store PortfolioDigestStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			http.Error(w, "portfolio digest store unavailable", http.StatusServiceUnavailable)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, 4096))
		if err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		var req struct {
			Token string `json:"token"`
		}
		if err := json.Unmarshal(body, &req); err != nil {
			http.Error(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		token := strings.TrimSpace(req.Token)
		if len(token) < 16 || len(token) > 128 {
			http.Error(w, "invalid token", http.StatusBadRequest)
			return
		}
		changed, err := store.UnsubscribePortfolioDigestByToken(r.Context(), token)
		if err != nil {
			http.Error(w, "failed to unsubscribe", http.StatusInternalServerError)
			return
		}
		writePortfolioDigestJSON(w, http.StatusOK, map[string]any{"ok": true, "unsubscribed": changed})
	}
}

func writePortfolioDigestJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
