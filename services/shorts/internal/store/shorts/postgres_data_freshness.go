package shorts

// postgres_data_freshness.go provides the fast, read-only cross-dataset freshness
// and anomaly snapshot behind GET /api/admin/data-freshness.
//
// Large tables use pg_class.reltuples (O(1) catalog lookup) instead of COUNT(*)
// alongside indexed MAX(date/timestamp) lookups so the entire 20-dataset audit
// executes inside a single READ ONLY transaction with a 5-second timeout.

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// DatasetFreshnessRow is one dataset's raw freshness measurement from Postgres.
type DatasetFreshnessRow struct {
	Dataset    string
	Category   string
	RowCount   int64
	LatestDate string // YYYY-MM-DD or "" when no rows exist
	SLADays    int
	Optional   bool
}

// DataAnomalyRow is one active data-integrity anomaly (count > 0).
type DataAnomalyRow struct {
	Anomaly string
	Count   int64
	Sample  string
}

// DataFreshnessSnapshot is the raw read returned by DataFreshnessAdminStore.
type DataFreshnessSnapshot struct {
	Datasets  []DatasetFreshnessRow
	Anomalies []DataAnomalyRow
}

// DataFreshnessAdminStore is the additive read-only freshness view used by
// GET /api/admin/data-freshness. Keeping it separate preserves existing store fakes.
type DataFreshnessAdminStore interface {
	ReadDataFreshnessSnapshot(ctx context.Context) (*DataFreshnessSnapshot, error)
}

const dataFreshnessDatasetsSQL = `
SELECT dataset, category, rows, COALESCE(latest_date, '') AS latest_date, sla_days, optional FROM (
  SELECT 1 AS ord, 'shorts' AS dataset, 'Market Core' AS category,
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.shorts'::regclass) AS rows,
         (SELECT max("DATE")::date::text FROM shorts) AS latest_date, 12 AS sla_days, false AS optional
  UNION ALL SELECT 2, 'stock_prices', 'Market Core',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.stock_prices'::regclass),
         (SELECT max(date)::text FROM stock_prices), 5, false
  UNION ALL SELECT 3, 'index_prices', 'Market Core',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.index_prices'::regclass),
         (SELECT max(date)::text FROM index_prices), 5, false
  UNION ALL SELECT 4, 'asx_announcements', 'Filings & News',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.asx_announcements'::regclass),
         (SELECT max(announcement_date)::date::text FROM asx_announcements), 5, false
  UNION ALL SELECT 5, 'news_articles', 'Filings & News',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.news_articles'::regclass),
         (SELECT max(published_at)::date::text FROM news_articles), 2, false
  UNION ALL SELECT 6, 'editorial_takes', 'Filings & News',
         (SELECT count(*)::bigint FROM editorial_takes),
         (SELECT max(published_at)::date::text FROM editorial_takes), 7, false
  UNION ALL SELECT 7, 'weekly_reports', 'Filings & News',
         (SELECT count(*)::bigint FROM weekly_reports),
         (SELECT max(report_date)::text FROM weekly_reports), 12, false
  UNION ALL SELECT 8, 'director_trades', 'Company Intelligence',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.director_trades'::regclass),
         (SELECT max(trade_date)::text FROM director_trades WHERE trade_date <= current_date + 7), 14, false
  UNION ALL SELECT 9, 'substantial_holder_notices', 'Company Intelligence',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.substantial_holder_notices'::regclass),
         (SELECT max(announced_on)::text FROM substantial_holder_notices), 14, false
  UNION ALL SELECT 10, 'financial_report_extractions', 'Company Intelligence',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.financial_report_extractions'::regclass),
         (SELECT max(extracted_at)::date::text FROM financial_report_extractions), 14, false
  UNION ALL SELECT 11, 'stock_fundamentals', 'Company Intelligence',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.stock_fundamentals'::regclass),
         (SELECT max(last_success_at)::date::text FROM stock_fundamentals_sync), 7, false
  UNION ALL SELECT 12, 'stock_signals', 'Company Intelligence',
         (SELECT count(*)::bigint FROM stock_signals),
         (SELECT max(fetched_at)::date::text FROM stock_signals), 14, false
  UNION ALL SELECT 13, 'strategy_daily_runs', 'Strategies & Macro',
         (SELECT count(*)::bigint FROM strategy_daily_runs),
         (SELECT max(as_of)::text FROM strategy_daily_runs), 5, false
  UNION ALL SELECT 14, 'economic_observations', 'Strategies & Macro',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.economic_observations'::regclass),
         (SELECT max(period)::text FROM economic_observations), 65, false
  UNION ALL SELECT 15, 'property_listings', 'Housing',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.property_listings'::regclass),
         (SELECT max(last_seen_at)::date::text FROM property_listings), 3, false
  UNION ALL SELECT 16, 'housing_drop_index_daily', 'Housing',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.housing_drop_index_daily'::regclass),
         (SELECT max(snapshot_date)::text FROM housing_drop_index_daily), 3, false
  UNION ALL SELECT 17, 'fund_holdings', 'Ownership & Influence',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.fund_holdings'::regclass),
         (SELECT max(fetched_at)::date::text FROM fund_holding_snapshots), 45, false
  UNION ALL SELECT 18, 'politician_appointments', 'Ownership & Influence',
         (SELECT count(*)::bigint FROM politician_appointments),
         (SELECT max(fetched_at)::date::text FROM politician_appointments), 14, false
  UNION ALL SELECT 19, 'commonwealth_grants', 'Ownership & Influence',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.commonwealth_grants'::regclass),
         (SELECT max(fetched_at)::date::text FROM commonwealth_grants), 14, true
  UNION ALL SELECT 20, 'industry_intelligence_records', 'Ownership & Influence',
         (SELECT COALESCE(NULLIF(reltuples, -1), 0)::bigint FROM pg_class WHERE oid = 'public.industry_intelligence_records'::regclass),
         (SELECT max(as_of)::text FROM industry_intelligence_records WHERE as_of <= current_date + 7), 180, false
) q ORDER BY ord`

const dataFreshnessAnomaliesSQL = `
SELECT anomaly, count, COALESCE(sample, '') AS sample FROM (
  SELECT 'director_trades future dates (> +7d)' AS anomaly,
         count(*)::bigint AS count,
         max(trade_date)::text AS sample
  FROM director_trades WHERE trade_date > current_date + 7
  UNION ALL
  SELECT 'industry_intelligence future dates (> +7d)',
         count(*)::bigint,
         max(as_of)::text
  FROM industry_intelligence_records WHERE as_of > current_date + 7
  UNION ALL
  SELECT 'latest shorts sync_status failed',
         count(*)::bigint,
         max(left(coalesce(error_message, status), 120))
  FROM (
    SELECT status, error_message
    FROM sync_status
    WHERE (prices_records_updated = 0 AND metrics_records_updated = 0) OR shorts_records_updated > 0
    ORDER BY started_at DESC
    LIMIT 1
  ) latest
  WHERE latest.status = 'failed'
) a WHERE count > 0`

// ReadDataFreshnessSnapshot runs the cross-dataset freshness and anomaly queries
// inside a single READ ONLY transaction bounded by crawlOpsStatementTimeout (5s).
func (s *postgresStore) ReadDataFreshnessSnapshot(ctx context.Context) (*DataFreshnessSnapshot, error) {
	snap := &DataFreshnessSnapshot{}
	err := s.crawlOpsRead(ctx, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, dataFreshnessDatasetsSQL)
		if err != nil {
			return fmt.Errorf("query dataset freshness: %w", err)
		}
		defer rows.Close()
		for rows.Next() {
			var r DatasetFreshnessRow
			if err := rows.Scan(&r.Dataset, &r.Category, &r.RowCount, &r.LatestDate, &r.SLADays, &r.Optional); err != nil {
				return fmt.Errorf("scan dataset freshness: %w", err)
			}
			snap.Datasets = append(snap.Datasets, r)
		}
		if err := rows.Err(); err != nil {
			return fmt.Errorf("iterate dataset freshness: %w", err)
		}

		arows, err := tx.Query(ctx, dataFreshnessAnomaliesSQL)
		if err != nil {
			return fmt.Errorf("query data anomalies: %w", err)
		}
		defer arows.Close()
		for arows.Next() {
			var a DataAnomalyRow
			var sample sql.NullString
			if err := arows.Scan(&a.Anomaly, &a.Count, &sample); err != nil {
				return fmt.Errorf("scan data anomaly: %w", err)
			}
			a.Sample = sample.String
			snap.Anomalies = append(snap.Anomalies, a)
		}
		if err := arows.Err(); err != nil {
			return fmt.Errorf("iterate data anomalies: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return snap, nil
}
