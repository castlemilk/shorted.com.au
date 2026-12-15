package shorts

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// FunnelEventRow is one low-cardinality, non-PII monetisation funnel event
// written to public.funnel_events (migration 000164).
type FunnelEventRow struct {
	EventName       string
	Origin          string
	Surface         string
	Source          string
	Feature         string
	Gate            string
	Action          string
	Tier            string
	BillingInterval string
	Country         string
	ValueAUD        int
}

const insertFunnelEventSQL = `
	INSERT INTO public.funnel_events (
		event_name, origin, surface, source, feature,
		gate, action, tier, billing_interval, country, value_aud
	) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`

// RecordFunnelEventsBatch writes a batch of validated funnel events in a single
// pgx pipeline round-trip. If migration 000164 has not been applied yet
// (undefined_table 42P01), it returns nil so Prometheus metrics still record
// without failing requests or generating noisy errors.
func (s *postgresStore) RecordFunnelEventsBatch(ctx context.Context, rows []FunnelEventRow) error {
	if len(rows) == 0 {
		return nil
	}
	if s.db == nil {
		return errors.New("funnel event store has no database pool")
	}

	batch := &pgx.Batch{}
	for _, row := range rows {
		batch.Queue(
			insertFunnelEventSQL,
			row.EventName,
			row.Origin,
			row.Surface,
			row.Source,
			row.Feature,
			row.Gate,
			row.Action,
			row.Tier,
			row.BillingInterval,
			row.Country,
			row.ValueAUD,
		)
	}

	br := s.db.SendBatch(ctx, batch)
	defer func() { _ = br.Close() }()

	for range rows {
		if _, err := br.Exec(); err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "42P01" {
				return nil
			}
			return fmt.Errorf("insert funnel event batch: %w", err)
		}
	}
	return nil
}
