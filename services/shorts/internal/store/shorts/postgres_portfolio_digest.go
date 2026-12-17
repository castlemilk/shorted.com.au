package shorts

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// PortfolioDigestHolding is one persisted ASX holding tracked for a user's
// weekly personalised short-exposure digest.
type PortfolioDigestHolding struct {
	Symbol       string   `json:"symbol"`
	Shares       float64  `json:"shares"`
	AveragePrice *float64 `json:"averagePrice,omitempty"`
}

// PortfolioDigestSubscription represents one user's saved weekly portfolio
// short-exposure digest preference and tracked holdings.
type PortfolioDigestSubscription struct {
	UserID           string                   `json:"userId"`
	Email            string                   `json:"email"`
	RecipientName    string                   `json:"recipientName,omitempty"`
	Holdings         []PortfolioDigestHolding `json:"holdings"`
	Enabled          bool                     `json:"enabled"`
	Cadence          string                   `json:"cadence"`
	UnsubscribeToken string                   `json:"unsubscribeToken,omitempty"`
	LastSentAt       *time.Time               `json:"lastSentAt,omitempty"`
	UnsubscribedAt   *time.Time               `json:"unsubscribedAt,omitempty"`
	CreatedAt        time.Time                `json:"createdAt"`
	UpdatedAt        time.Time                `json:"updatedAt"`
}

func generatePortfolioUnsubscribeToken() (string, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

const upsertPortfolioDigestSQL = `
INSERT INTO public.portfolio_digest_subscriptions (
  user_id,
  email,
  recipient_name,
  holdings,
  enabled,
  cadence,
  unsubscribe_token,
  unsubscribed_at,
  updated_at
)
VALUES (
  $1,
  $2,
  NULLIF($3, ''),
  $4::jsonb,
  $5,
  'weekly',
  $6,
  CASE WHEN $5 THEN NULL ELSE now() END,
  now()
)
ON CONFLICT (user_id) DO UPDATE SET
  email           = EXCLUDED.email,
  recipient_name  = EXCLUDED.recipient_name,
  holdings        = EXCLUDED.holdings,
  enabled         = EXCLUDED.enabled,
  cadence         = EXCLUDED.cadence,
  unsubscribed_at = CASE WHEN EXCLUDED.enabled THEN NULL ELSE COALESCE(public.portfolio_digest_subscriptions.unsubscribed_at, now()) END,
  updated_at      = now()
RETURNING
  user_id,
  email,
  COALESCE(recipient_name, ''),
  holdings,
  enabled,
  cadence,
  unsubscribe_token,
  last_sent_at,
  unsubscribed_at,
  created_at,
  updated_at`

// UpsertPortfolioDigestSubscription creates or updates one user's weekly
// portfolio digest subscription and tracked holdings.
func (s *postgresStore) UpsertPortfolioDigestSubscription(
	ctx context.Context,
	sub PortfolioDigestSubscription,
) (*PortfolioDigestSubscription, error) {
	if s.db == nil {
		return nil, errors.New("portfolio digest store has no database pool")
	}
	token := strings.TrimSpace(sub.UnsubscribeToken)
	if token == "" {
		var err error
		token, err = generatePortfolioUnsubscribeToken()
		if err != nil {
			return nil, err
		}
	}
	holdings := sub.Holdings
	if holdings == nil {
		holdings = []PortfolioDigestHolding{}
	}
	holdingsJSON, err := json.Marshal(holdings)
	if err != nil {
		return nil, err
	}

	return scanPortfolioDigestRow(s.db.QueryRow(
		ctx,
		upsertPortfolioDigestSQL,
		sub.UserID,
		strings.ToLower(strings.TrimSpace(sub.Email)),
		strings.TrimSpace(sub.RecipientName),
		string(holdingsJSON),
		sub.Enabled,
		token,
	))
}

const getPortfolioDigestSQL = `
SELECT
  user_id,
  email,
  COALESCE(recipient_name, ''),
  holdings,
  enabled,
  cadence,
  unsubscribe_token,
  last_sent_at,
  unsubscribed_at,
  created_at,
  updated_at
FROM public.portfolio_digest_subscriptions
WHERE user_id = $1`

// GetPortfolioDigestSubscription returns one user's saved subscription, or
// (nil, nil) if none exists.
func (s *postgresStore) GetPortfolioDigestSubscription(
	ctx context.Context,
	userID string,
) (*PortfolioDigestSubscription, error) {
	if s.db == nil {
		return nil, errors.New("portfolio digest store has no database pool")
	}
	sub, err := scanPortfolioDigestRow(s.db.QueryRow(ctx, getPortfolioDigestSQL, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return sub, err
}

const listActivePortfolioDigestsSQL = `
SELECT
  user_id,
  email,
  COALESCE(recipient_name, ''),
  holdings,
  enabled,
  cadence,
  unsubscribe_token,
  last_sent_at,
  unsubscribed_at,
  created_at,
  updated_at
FROM public.portfolio_digest_subscriptions
WHERE enabled = true AND unsubscribed_at IS NULL
ORDER BY updated_at DESC
LIMIT $1`

// ListActivePortfolioDigestSubscriptions returns active opted-in subscribers
// for admin review, preview, and approved dispatch.
func (s *postgresStore) ListActivePortfolioDigestSubscriptions(
	ctx context.Context,
	limit int,
) ([]PortfolioDigestSubscription, error) {
	if s.db == nil {
		return nil, errors.New("portfolio digest store has no database pool")
	}
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	rows, err := s.db.Query(ctx, listActivePortfolioDigestsSQL, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []PortfolioDigestSubscription
	for rows.Next() {
		sub, err := scanPortfolioDigestRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *sub)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

const markPortfolioDigestSentSQL = `
UPDATE public.portfolio_digest_subscriptions
SET last_sent_at = now(), updated_at = now()
WHERE user_id = ANY($1::text[])`

// MarkPortfolioDigestSent records delivery timestamps for approved recipients.
func (s *postgresStore) MarkPortfolioDigestSent(ctx context.Context, userIDs []string) (int64, error) {
	if s.db == nil {
		return 0, errors.New("portfolio digest store has no database pool")
	}
	if len(userIDs) == 0 {
		return 0, nil
	}
	tag, err := s.db.Exec(ctx, markPortfolioDigestSentSQL, userIDs)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

const unsubscribePortfolioDigestByTokenSQL = `
UPDATE public.portfolio_digest_subscriptions
SET enabled = false, unsubscribed_at = now(), updated_at = now()
WHERE unsubscribe_token = $1`

// UnsubscribePortfolioDigestByToken disables a subscription via its signed
// per-subscriber opt-out token.
func (s *postgresStore) UnsubscribePortfolioDigestByToken(ctx context.Context, token string) (bool, error) {
	if s.db == nil {
		return false, errors.New("portfolio digest store has no database pool")
	}
	tag, err := s.db.Exec(ctx, unsubscribePortfolioDigestByTokenSQL, token)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

type portfolioDigestScanner interface {
	Scan(dest ...any) error
}

func scanPortfolioDigestRow(row portfolioDigestScanner) (*PortfolioDigestSubscription, error) {
	var sub PortfolioDigestSubscription
	var holdingsRaw []byte
	if err := row.Scan(
		&sub.UserID,
		&sub.Email,
		&sub.RecipientName,
		&holdingsRaw,
		&sub.Enabled,
		&sub.Cadence,
		&sub.UnsubscribeToken,
		&sub.LastSentAt,
		&sub.UnsubscribedAt,
		&sub.CreatedAt,
		&sub.UpdatedAt,
	); err != nil {
		return nil, err
	}
	if len(holdingsRaw) > 0 {
		if err := json.Unmarshal(holdingsRaw, &sub.Holdings); err != nil {
			return nil, err
		}
	}
	if sub.Holdings == nil {
		sub.Holdings = []PortfolioDigestHolding{}
	}
	return &sub, nil
}
