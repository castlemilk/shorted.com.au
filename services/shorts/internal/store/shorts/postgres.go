package shorts

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	shortsv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/shorts/v1alpha1"
	stocksv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/stocks/v1alpha1"
	"github.com/castlemilk/shorted.com.au/services/pkg/asxcalendar"
	"github.com/castlemilk/shorted.com.au/services/pkg/keymetrics"
	"github.com/castlemilk/shorted.com.au/services/pkg/log"
	shortedotel "github.com/castlemilk/shorted.com.au/services/pkg/otel"
	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/instrument"
	"github.com/exaring/otelpgx"
	"github.com/jackc/pgtype"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/types/known/timestamppb"
)

const (
	companyMetadataTableName  = "company-metadata"
	stockDetailsQueryTemplate = `
SELECT 
	COALESCE(stock_code, '') as stock_code,
	COALESCE(company_name, '') as company_name,
	COALESCE(industry, '') as industry,
	COALESCE(address, '') as address,
	COALESCE(summary, '') as summary,
	COALESCE(details, '') as details,
	COALESCE(website, '') as website,
	%s,
	COALESCE(tags, ARRAY[]::text[]) as tags,
	COALESCE(enhanced_summary, '') as enhanced_summary,
	COALESCE(company_history, '') as company_history,
	COALESCE(key_people, '[]'::jsonb) as key_people,
	COALESCE(financial_reports, '[]'::jsonb) as financial_reports,
	COALESCE(competitive_advantages, '') as competitive_advantages,
	COALESCE(risk_factors, '') as risk_factors,
	COALESCE(recent_developments, '') as recent_developments,
	COALESCE(social_media_links, '{}'::jsonb) as social_media_links,
	COALESCE(enrichment_status, '') as enrichment_status,
	enrichment_date,
	COALESCE(enrichment_error, '') as enrichment_error,
	COALESCE(financial_statements, '{}'::jsonb) as financial_statements,
	COALESCE(key_metrics, '{}'::jsonb) as key_metrics,
	COALESCE(logo_icon_gcs_url, '') as logo_icon_gcs_url,
	COALESCE(logo_svg_gcs_url, '') as logo_svg_gcs_url,
	COALESCE(logo_source_url, '') as logo_source_url,
	COALESCE(logo_format, '') as logo_format
FROM "company-metadata"
WHERE stock_code = $1
LIMIT 1`
)

const searchStocksQuery = `
	WITH latest_shorts AS (
		SELECT DISTINCT ON ("PRODUCT_CODE")
			"PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS",
			"PRODUCT_CODE",
			"PRODUCT",
			"TOTAL_PRODUCT_IN_ISSUE",
			"REPORTED_SHORT_POSITIONS",
			"DATE"
		FROM shorts
		ORDER BY "PRODUCT_CODE", "DATE" DESC
	),
	search_results AS (
		SELECT
			s."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" as percentage_shorted,
			s."PRODUCT_CODE" as product_code,
			COALESCE(NULLIF(m.company_name, ''), s."PRODUCT") as name,
			s."TOTAL_PRODUCT_IN_ISSUE" as total_product_in_issue,
			s."REPORTED_SHORT_POSITIONS" as reported_short_positions,
			COALESCE(m.industry, '') as industry,
			COALESCE(m.tags, ARRAY[]::text[]) as tags,
			COALESCE(m.logo_gcs_url, '') as logo_url,
			CASE
				WHEN s."PRODUCT_CODE" = $1 THEN 100
				WHEN s."PRODUCT_CODE" ILIKE $2 THEN 50
				WHEN m.search_vector @@ plainto_tsquery('english', $1) THEN ts_rank(m.search_vector, plainto_tsquery('english', $1)) * 10
				WHEN s."PRODUCT" ILIKE $2 THEN 20
				WHEN m.company_name ILIKE $2 THEN 20
				ELSE 1
			END as relevance
		FROM latest_shorts s
		LEFT JOIN "company-metadata" m ON s."PRODUCT_CODE" = m.stock_code
		WHERE
			EXISTS (
				SELECT 1
				FROM stock_prices p
				WHERE p.stock_code = s."PRODUCT_CODE"
			) AND (
				s."PRODUCT_CODE" = $1 OR
				s."PRODUCT_CODE" ILIKE $2 OR
				s."PRODUCT" ILIKE $2 OR
				m.company_name ILIKE $2 OR
				m.search_vector @@ plainto_tsquery('english', $1)
			)
	)
	SELECT
		percentage_shorted,
		product_code,
		name,
		total_product_in_issue,
		reported_short_positions,
		industry,
		tags,
		logo_url
	FROM search_results
	ORDER BY relevance DESC, percentage_shorted DESC
	LIMIT $3`

type postgresPoolSettings struct {
	maxConns int32
	minConns int32
}

func postgresPoolSettingsFromEnv() postgresPoolSettings {
	maxConns := envInt("SHORTS_DB_MAX_CONNS", 3)
	if maxConns < 1 {
		maxConns = 3
	}

	minConns := max(envInt("SHORTS_DB_MIN_CONNS", 0), 0)
	if minConns > maxConns {
		minConns = maxConns
	}

	return postgresPoolSettings{
		maxConns: int32(maxConns),
		minConns: int32(minConns),
	}
}

func envInt(key string, defaultValue int) int {
	value := os.Getenv(key)
	if value == "" {
		return defaultValue
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return defaultValue
	}
	return parsed
}

// postgresStore implements the Store interface for a PostgreSQL backend.
type postgresStore struct {
	db                *pgxpool.Pool
	stockDetailsQuery string
	// readBy caches the read_by probe (readByUnknown, readByAbsent, readByPresent).
	readBy atomic.Int32
	// readByAbsentAt is when readBy last answered absent (unix nanos). An absent answer is
	// re-probed after readByAbsentTTL, so an API started before 000154 is hand-applied
	// picks the column up without a restart.
	readByAbsentAt atomic.Int64
}

// Pool exposes the underlying connection pool.
//
// It exists so peripheral subsystems (currently rate-limit quota accounting,
// pkg/ratelimit) can reuse the API's existing pool instead of opening a second
// one. Supabase's max_connections is shared across every service, so "just
// open another pool" is how a small feature becomes a capacity incident.
// Callers reach it by type-asserting the Store to
// `interface{ Pool() *pgxpool.Pool }` — it is intentionally not part of the
// Store interface, which is about data access, not connection plumbing.
func (s *postgresStore) Pool() *pgxpool.Pool {
	return s.db
}

// postgresConnString builds the connection URL through net/url so that a password
// with '@', '/', ':' or '%' is escaped. pgx ends the userinfo at the first '@', so
// a plain format string would split such a password.
func postgresConnString(username, password, address, database string) string {
	u := url.URL{
		Scheme: "postgres",
		User:   url.UserPassword(username, password),
		Host:   address,
		Path:   "/" + database,
	}
	return u.String()
}

// newPostgresStore initializes a new store with a PostgreSQL backend.
// Returns an error instead of panicking to allow graceful handling.
func newPostgresStore(config Config) (Store, error) {
	// Configure connection pool for better concurrency
	poolConfig, err := pgxpool.ParseConfig(postgresConnString(config.PostgresUsername,
		config.PostgresPassword, config.PostgresAddress, config.PostgresDatabase))
	if err != nil {
		return nil, fmt.Errorf("unable to parse database config: %w", err)
	}

	// IMPORTANT: Use simple protocol mode to avoid prepared statement cache conflicts
	// with pooled Postgres connections (e.g. Supabase/pgbouncer).
	//
	// Without this, Postgres can return:
	//   ERROR: prepared statement "stmtcache_..." already exists (SQLSTATE 42P05)
	poolConfig.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol

	// Supabase max_connections is shared across services. Keep the per-instance
	// pool conservative and tune via env if Cloud Run scaling changes.
	poolSettings := postgresPoolSettingsFromEnv()
	poolConfig.MaxConns = poolSettings.maxConns
	poolConfig.MinConns = poolSettings.minConns
	poolConfig.MaxConnLifetime = time.Hour        // Maximum connection lifetime
	poolConfig.MaxConnIdleTime = time.Minute * 30 // Maximum idle time

	// Add OTel tracing to pgx — every Query/QueryRow/Exec gets a child span.
	// SQL text is excluded from attributes for security; only db.operation is recorded.
	poolConfig.ConnConfig.Tracer = otelpgx.NewTracer(
		otelpgx.WithTrimSQLInSpanName(),
		otelpgx.WithDisableQuerySpanNamePrefix(),
		otelpgx.WithDisableSQLStatementInAttributes(),
	)

	dbPool, err := pgxpool.NewWithConfig(context.Background(), poolConfig)
	if err != nil {
		return nil, fmt.Errorf("unable to connect to database: %w", err)
	}

	// Register async gauge callbacks for connection pool stats
	shortedotel.RegisterDBPoolMetrics(dbPool)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	stockDetailsQuery, err := buildStockDetailsQuery(ctx, dbPool)
	if err != nil {
		dbPool.Close()
		return nil, fmt.Errorf("unable to build stock details query: %w", err)
	}

	return &postgresStore{
		db:                dbPool,
		stockDetailsQuery: stockDetailsQuery,
	}, nil
}

func buildStockDetailsQuery(ctx context.Context, db *pgxpool.Pool) (string, error) {
	// Only use GCS URLs - no fallback to external company_logo_link
	logoExpr := `COALESCE(logo_gcs_url, ''::text) as logo_gcs_url`
	log.Infof("Using logo_gcs_url only (no external URL fallback)")

	return fmt.Sprintf(stockDetailsQueryTemplate, logoExpr), nil
}

// QueryRowContext executes a query that returns at most one row.
// It wraps the underlying pgxpool.Pool.QueryRow.
func (s *postgresStore) QueryRowContext(ctx context.Context, query string, args ...any) Row {
	return s.db.QueryRow(ctx, query, args...)
}

// GetCrawlRunStatuses reads the residential-crawl health records (migration 000089).
// These are written by the Mac-based house-price-collector because the GCP-only
// jobmonitor can't observe a job that runs off Cloud Run; the admin jobs handler
// maps them into JobStatus rows. Degrades gracefully (empty slice) when the table
// has not yet been created — e.g. a dev DB or an env where the migration hasn't run.
func (s *postgresStore) GetCrawlRunStatuses() ([]*CrawlRunStatus, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	const query = `
		SELECT run_type, host, COALESCE(run_id, ''),
			started_at, finished_at, COALESCE(status, ''),
			suburbs_selected, suburbs_done, listings_touched, events_written,
			blocked_count, rewarm_needed, freshness_oldest_hours,
			COALESCE(detail, ''), updated_at
		FROM crawl_run_status
		ORDER BY run_type, host`

	rows, err := s.db.Query(ctx, query)
	if err != nil {
		if strings.Contains(err.Error(), "crawl_run_status") ||
			strings.Contains(err.Error(), "does not exist") ||
			strings.Contains(err.Error(), "relation") {
			return []*CrawlRunStatus{}, nil
		}
		return nil, fmt.Errorf("GetCrawlRunStatuses: query failed: %w", err)
	}
	defer rows.Close()

	var out []*CrawlRunStatus
	for rows.Next() {
		c := &CrawlRunStatus{}
		if err := rows.Scan(
			&c.RunType, &c.Host, &c.RunID,
			&c.StartedAt, &c.FinishedAt, &c.Status,
			&c.SuburbsSelected, &c.SuburbsDone, &c.ListingsTouched, &c.EventsWritten,
			&c.BlockedCount, &c.RewarmNeeded, &c.FreshnessOldestHours,
			&c.Detail, &c.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("GetCrawlRunStatuses: scan row: %w", err)
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("GetCrawlRunStatuses: iterate rows: %w", err)
	}
	return out, nil
}

// GetStock retrieves a single stock by its ID, including metadata.
func (s *postgresStore) GetStock(productCode string) (*stocksv1alpha1.Stock, error) {
	query := `
SELECT 
	s."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" as percentage_shorted,
	s."PRODUCT_CODE" as product_code,
	COALESCE(NULLIF(m.company_name, ''), s."PRODUCT") as name, 
	COALESCE(s."PRODUCT", '') as raw_product,
	s."TOTAL_PRODUCT_IN_ISSUE" as total_product_in_issue, 
	s."REPORTED_SHORT_POSITIONS" as reported_short_positions,
	COALESCE(m.industry, '') as industry,
	COALESCE(m.tags, ARRAY[]::text[]) as tags,
	COALESCE(m.logo_gcs_url, '') as logo_url,
	COALESCE(px.close * s."TOTAL_PRODUCT_IN_ISSUE", 0) as market_cap,
	COALESCE(px.adv, 0) as average_daily_value_20d,
	COALESCE(px.advol, 0) as average_daily_volume_20d
FROM shorts s
LEFT JOIN "company-metadata" m ON s."PRODUCT_CODE" = m.stock_code
-- Market cap is derived (latest close x shares on issue) rather than read from
-- company-metadata.market_cap, so it agrees with the shares-on-issue figure
-- returned beside it and moves when either input moves. The stored column is a
-- text snapshot of unknown vintage.
LEFT JOIN LATERAL (
	SELECT
		(ARRAY_AGG(w.close ORDER BY w.date DESC))[1] AS close,
		-- Below a handful of sessions an "average" is a single print with a
		-- confident name. mv_screener_data uses the same floor.
		CASE WHEN COUNT(*) >= 5 THEN AVG(w.close * w.volume) END AS adv,
		CASE WHEN COUNT(*) >= 5 THEN AVG(w.volume) END AS advol
	FROM (
		SELECT date, close, volume
		FROM stock_prices
		WHERE stock_code = s."PRODUCT_CODE"
		  AND volume > 0
		ORDER BY date DESC
		LIMIT 20
	) w
) px ON TRUE
WHERE s."PRODUCT_CODE" = $1 
ORDER BY s."DATE" DESC LIMIT 1`

	rows, err := s.db.Query(context.Background(), query, productCode)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	if !rows.Next() {
		// Fall back to company-metadata so real ASX companies with no ASIC
		// reportable short position (below threshold or never shorted) still
		// render a valid /shorts/<code> page instead of returning 404 on
		// internal links from news cards and politician registers.
		return s.getStockFromMetadata(productCode)
	}

	stock := &stocksv1alpha1.Stock{}
	var rawProduct string
	if err := rows.Scan(
		&stock.PercentageShorted,
		&stock.ProductCode,
		&stock.Name,
		&rawProduct,
		&stock.TotalProductInIssue,
		&stock.ReportedShortPositions,
		&stock.Industry,
		&stock.Tags,
		&stock.LogoUrl,
		&stock.MarketCap,
		&stock.AverageDailyValue_20D,
		&stock.AverageDailyVolume_20D,
	); err != nil {
		return nil, err
	}
	stock.LiquidityBand = liquidityBand(stock.AverageDailyValue_20D)
	stock.DaysToCover = daysToCover(float64(stock.ReportedShortPositions), stock.AverageDailyVolume_20D)
	stock.SecurityType = string(ClassifySecurity(rawProduct, stock.ProductCode, float64(stock.TotalProductInIssue)))
	return stock, nil
}

// getStockFromMetadata resolves a known ASX company from "company-metadata"
// when it has no rows in the ASIC shorts table. PercentageShorted and
// ReportedShortPositions remain 0; callers distinguish no-ASIC-data from an
// active short via PercentageShorted == 0 and an empty short series.
func (s *postgresStore) getStockFromMetadata(productCode string) (*stocksv1alpha1.Stock, error) {
	query := `
SELECT
	m.stock_code as product_code,
	COALESCE(NULLIF(m.company_name, ''), m.stock_code) as name,
	COALESCE(m.industry, '') as industry,
	COALESCE(m.tags, ARRAY[]::text[]) as tags,
	COALESCE(m.logo_gcs_url, '') as logo_url,
	COALESCE(
		CASE
			WHEN (m.key_metrics ->> 'market_cap') ~ '^[0-9]+(\.[0-9]+)?$'
				THEN (m.key_metrics ->> 'market_cap')::double precision
			WHEN m.market_cap ~ '^[0-9]+(\.[0-9]+)?$'
				THEN m.market_cap::double precision
			ELSE 0
		END,
		0
	) as market_cap,
	COALESCE(px.adv, 0) as average_daily_value_20d,
	COALESCE(px.advol, 0) as average_daily_volume_20d
FROM "company-metadata" m
LEFT JOIN LATERAL (
	SELECT
		CASE WHEN COUNT(*) >= 5 THEN AVG(w.close * w.volume) END AS adv,
		CASE WHEN COUNT(*) >= 5 THEN AVG(w.volume) END AS advol
	FROM (
		SELECT date, close, volume
		FROM stock_prices
		WHERE stock_code = m.stock_code
		  AND volume > 0
		ORDER BY date DESC
		LIMIT 20
	) w
) px ON TRUE
WHERE m.stock_code = $1
LIMIT 1`

	rows, err := s.db.Query(context.Background(), query, productCode)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	if !rows.Next() {
		return nil, fmt.Errorf("stock not found: %s", productCode)
	}

	stock := &stocksv1alpha1.Stock{}
	if err := rows.Scan(
		&stock.ProductCode,
		&stock.Name,
		&stock.Industry,
		&stock.Tags,
		&stock.LogoUrl,
		&stock.MarketCap,
		&stock.AverageDailyValue_20D,
		&stock.AverageDailyVolume_20D,
	); err != nil {
		return nil, err
	}
	stock.LiquidityBand = liquidityBand(stock.AverageDailyValue_20D)
	stock.SecurityType = string(ClassifySecurity(stock.Name, stock.ProductCode, 0))
	return stock, nil
}

// GetTop10Shorts retrieves the top 10 shorted stocks.
func (s *postgresStore) GetTopShorts(period string, limit int32, offset int32, summaryOnly bool, productCodes ...string) ([]*stocksv1alpha1.TimeSeriesData, int, error) {
	return FetchTimeSeriesData(s.db, int(limit), int(offset), period, summaryOnly, productCodes...)
}

// GetStockData retrieves the time series data for a single stock, downsampling it for performance.
// periodToTruncInterval is the date_trunc granularity used when a series is
// bucketed for display. Only the long windows are coarsened; everything up to
// 2Y is already one bucket per trading day, so bucketing there is a no-op.
func periodToTruncInterval(period string) string {
	switch strings.ToUpper(period) {
	case "5Y", "10Y", "MAX":
		return "week"
	default:
		return "day"
	}
}

func (s *postgresStore) GetStockData(q StockDataQuery) (*stocksv1alpha1.TimeSeriesData, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Window: an explicit from/to wins over the period shorthand, so a caller
	// after one specific span no longer has to pull MAX and throw most of it
	// away.
	var where string
	args := []any{q.ProductCode}
	switch {
	case q.From != "":
		where = ` AND "DATE" >= $2::timestamp`
		args = append(args, q.From+" 00:00:00")
		if q.To != "" {
			where += ` AND "DATE" <= $3::timestamp`
			args = append(args, q.To+" 23:59:59")
		}
	case q.To != "":
		where = ` AND "DATE" <= $2::timestamp`
		args = append(args, q.To+" 23:59:59")
	default:
		// Anchored on MAX("DATE") rather than CURRENT_DATE so the window still
		// works against historical data.
		where = fmt.Sprintf(
			` AND "DATE" > (SELECT MAX("DATE") FROM shorts) - INTERVAL '%s'`,
			periodToInterval(q.Period))
	}

	base := `FROM shorts
		WHERE "PRODUCT_CODE" = $1` + where + `
		  AND "PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" IS NOT NULL`

	// Full resolution returns the stored rows untouched. Otherwise the long
	// periods are bucketed as they always have been, so existing chart callers
	// see no change.
	//
	// Each row also carries how many raw observations it stands for (1, or the
	// bucket's COUNT(*)), and their sum is total_observations. It has to come
	// from the raw rows: when the series is bucketed, the number of points is
	// a count of BUCKETS. Reporting that as "observations" told an integrator
	// that 16 years of MAX held 846 daily observations when 846 is the number
	// of weekly buckets and the real daily count is several thousand. It used
	// to be a separate SELECT COUNT(*) over the same window before every chart
	// read: 220,977 calls in 90 days on prod (2026-10-21 review DBP-02).
	var query string
	if q.FullResolution {
		query = `SELECT "DATE" as interval_start,
			       "PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" as avg_percent,
			       "REPORTED_SHORT_POSITIONS" as short_positions,
			       "TOTAL_PRODUCT_IN_ISSUE" as product_in_issue,
			       1::bigint as observations
			` + base + `
			ORDER BY interval_start ASC`
	} else {
		query = fmt.Sprintf(`SELECT date_trunc('%s', "DATE") as interval_start,
			       AVG("PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS") as avg_percent,
			       AVG("REPORTED_SHORT_POSITIONS") as short_positions,
			       AVG("TOTAL_PRODUCT_IN_ISSUE") as product_in_issue,
			       COUNT(*) as observations
			`+base+`
			GROUP BY interval_start
			ORDER BY interval_start ASC`, periodToTruncInterval(q.Period))
	}

	var asOf *time.Time
	if q.AsOf != "" {
		parsed, err := time.Parse("2006-01-02", q.AsOf)
		if err != nil {
			return nil, fmt.Errorf("invalid as_of %q: %w", q.AsOf, err)
		}
		asOf = &parsed
	}

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var points []*stocksv1alpha1.TimeSeriesPoint
	var totalObservations int
	for rows.Next() {
		var date pgtype.Timestamp
		var percent, shortPositions, productInIssue pgtype.Float8
		var observations int64
		if err := rows.Scan(&date, &percent, &shortPositions, &productInIssue, &observations); err != nil {
			return nil, err
		}
		// Counted before any row is skipped below: total_observations is the
		// raw rows in the window, whatever the as_of or the point cap keeps.
		totalObservations += int(observations)
		// Skip if the date or percent is null
		if date.Status != pgtype.Present || percent.Status != pgtype.Present {
			continue
		}
		// Publication date is derived from the report date rather than stored:
		// it is the known T+4 rule, applied over the ASX trading calendar.
		availableFrom := asxcalendar.AvailableFrom(date.Time)
		if asOf != nil && availableFrom.After(*asOf) {
			// Not yet public as at the caller's as_of. Dropping it here rather
			// than in SQL keeps the trading-day calendar in one place.
			continue
		}
		point := &stocksv1alpha1.TimeSeriesPoint{
			Timestamp:     timestamppb.New(date.Time),
			ShortPosition: percent.Float,
			AvailableFrom: availableFrom.Format("2006-01-02"),
		}
		// The raw count and its denominator, so a caller can work in shares and
		// see a capital raising move the denominator rather than misreading it
		// as short covering.
		if shortPositions.Status == pgtype.Present {
			point.ReportedShortPositions = shortPositions.Float
		}
		if productInIssue.Status == pgtype.Present {
			point.TotalProductInIssue = productInIssue.Float
		}
		points = append(points, point)
	}
	if rows.Err() != nil {
		return nil, rows.Err()
	}

	if q.MaxPoints > 0 && len(points) > int(q.MaxPoints) {
		points = thinTimeSeries(points, int(q.MaxPoints))
	}

	out := &stocksv1alpha1.TimeSeriesData{
		ProductCode:       q.ProductCode,
		Points:            points,
		TotalObservations: int32(totalObservations),
		// Any shape that is not the complete stored record is downsampled —
		// bucketing counts, not just the point cap.
		Downsampled: len(points) < totalObservations,
	}
	if len(points) > 0 {
		out.LatestShortPosition = points[len(points)-1].ShortPosition
	} else {
		out.Points = []*stocksv1alpha1.TimeSeriesPoint{}
	}
	return out, nil
}

// thinTimeSeries reduces points to at most max entries, evenly spaced, always
// keeping the first and last observation — the endpoints are what a reader
// anchors a trend on, and dropping either changes the story the series tells.
func thinTimeSeries(points []*stocksv1alpha1.TimeSeriesPoint, max int) []*stocksv1alpha1.TimeSeriesPoint {
	if max <= 0 || len(points) <= max {
		return points
	}
	if max == 1 {
		return points[len(points)-1:]
	}
	out := make([]*stocksv1alpha1.TimeSeriesPoint, 0, max)
	// Spread max picks across the index range inclusive of both ends.
	step := float64(len(points)-1) / float64(max-1)
	for i := range max {
		out = append(out, points[int(math.Round(float64(i)*step))])
	}
	return out
}

// GetStockDetails implements Store.
// fetch the stock metadata following the schema:
/**
Table "public.metadata"
      Column       | Type | Collation | Nullable | Default
-------------------+------+-----------+----------+---------
 company_name      | text |           |          |
 address           | text |           |          |
 summary           | text |           |          |
 details           | text |           |          |
 website           | text |           |          |
 stock_code        | text |           |          |
 links             | text |           |          |
 images            | text |           |          |
 company_logo_link | text |           |          |
 gcsUrl            | text |           |          |
*/
func (s *postgresStore) GetStockDetails(stockCode string) (*stocksv1alpha1.StockDetails, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	row := s.db.QueryRow(ctx, s.stockDetailsQuery, stockCode)

	var (
		productCode,
		companyName,
		industry,
		address,
		summary,
		details,
		website,
		logoGCSURL sql.NullString
		enhancedSummary         sql.NullString
		companyHistory          sql.NullString
		competitiveAdvantages   sql.NullString
		riskFactors             sql.NullString
		recentDevelopments      sql.NullString
		enrichmentStatus        sql.NullString
		enrichmentError         sql.NullString
		enrichmentDate          pgtype.Timestamptz
		tags                    []string
		keyPeopleJSON           []byte
		financialReportsJSON    []byte
		socialMediaLinksJSON    []byte
		financialStatementsJSON []byte
		keyMetricsJSON          []byte
		logoIconGcsURL          sql.NullString
		logoSvgGcsURL           sql.NullString
		logoSourceURL           sql.NullString
		logoFormat              sql.NullString
	)

	if err := row.Scan(
		&productCode,
		&companyName,
		&industry,
		&address,
		&summary,
		&details,
		&website,
		&logoGCSURL,
		&tags,
		&enhancedSummary,
		&companyHistory,
		&keyPeopleJSON,
		&financialReportsJSON,
		&competitiveAdvantages,
		&riskFactors,
		&recentDevelopments,
		&socialMediaLinksJSON,
		&enrichmentStatus,
		&enrichmentDate,
		&enrichmentError,
		&financialStatementsJSON,
		&keyMetricsJSON,
		&logoIconGcsURL,
		&logoSvgGcsURL,
		&logoSourceURL,
		&logoFormat,
	); err != nil {
		// If no metadata exists, check if the stock exists in shorts table
		// and return minimal details if it does
		if errors.Is(err, pgx.ErrNoRows) {
			return s.getMinimalStockDetails(ctx, stockCode)
		}
		return nil, err
	}

	detailsProto := &stocksv1alpha1.StockDetails{
		ProductCode:           productCode.String,
		CompanyName:           companyName.String,
		Industry:              industry.String,
		Address:               address.String,
		Summary:               summary.String,
		Details:               details.String,
		Website:               website.String,
		GcsUrl:                logoGCSURL.String,
		Tags:                  tags,
		EnhancedSummary:       enhancedSummary.String,
		CompanyHistory:        companyHistory.String,
		CompetitiveAdvantages: competitiveAdvantages.String,
		RecentDevelopments:    recentDevelopments.String,
		SocialMediaLinks:      parseSocialMediaLinks(socialMediaLinksJSON),
		EnrichmentStatus:      enrichmentStatus.String,
		EnrichmentError:       enrichmentError.String,
		LogoGcsUrl:            logoGCSURL.String, // Same as GcsUrl for backward compatibility
		LogoIconGcsUrl:        logoIconGcsURL.String,
		LogoSvgGcsUrl:         logoSvgGcsURL.String,
		LogoSourceUrl:         logoSourceURL.String,
		LogoFormat:            logoFormat.String,
	}

	if enrichmentDate.Status == pgtype.Present {
		detailsProto.EnrichmentDate = timestamppb.New(enrichmentDate.Time)
	}

	if keyPeople, err := parseKeyPeople(keyPeopleJSON); err == nil {
		detailsProto.KeyPeople = keyPeople
	}

	if reports, err := parseFinancialReports(financialReportsJSON); err == nil {
		detailsProto.FinancialReports = reports
	}

	if rf := strings.TrimSpace(riskFactors.String); rf != "" {
		if parsed, err := parseStringArray([]byte(rf)); err == nil {
			detailsProto.RiskFactors = parsed
		} else {
			detailsProto.RiskFactors = []string{riskFactors.String}
		}
	}

	// Parse financial statements
	fs := parseFinancialStatements(financialStatementsJSON)

	// Parse key_metrics and merge with financial_statements info
	if !isEmptyJSON(keyMetricsJSON) {
		var keyMetrics map[string]any
		if err := json.Unmarshal(keyMetricsJSON, &keyMetrics); err == nil {
			// If no financial_statements, create a minimal one with just info
			if fs == nil {
				fs = &stocksv1alpha1.FinancialStatements{
					Success: true,
				}
			}
			// Merge key_metrics into financial_statements.info
			fs.Info = mergeKeyMetricsToInfo(keyMetrics, fs.Info)
		}
	}

	if fs != nil {
		detailsProto.FinancialStatements = fs
	}

	detailsProto.IndustryHistory = s.industryHistory(ctx, stockCode)

	return detailsProto, nil
}

// industryHistory returns every recorded classification for a stock, oldest
// first (#557).
//
// Separate query rather than a join on the details statement: that statement is
// built dynamically from whichever columns company-metadata actually has
// (buildStockDetailsQuery), and a repeated field does not fit a single row
// anyway without an aggregate that would have to be unpacked again.
//
// A failure here returns nil rather than failing the whole response. The
// timeline is supplementary — capture began 2026-09 and usually holds one
// seeded row — so losing it must not take the stock page down with it. The
// error is logged so a broken table is visible rather than silently empty.
func (s *postgresStore) industryHistory(ctx context.Context, stockCode string) []*stocksv1alpha1.IndustryObservation {
	rows, err := s.db.Query(ctx, `
		SELECT COALESCE(industry, ''), observed_from::text, source
		FROM stock_industry_history
		WHERE stock_code = $1
		ORDER BY observed_from ASC`, stockCode)
	if err != nil {
		log.Errorf("industry history for %s: %v", stockCode, err)
		return nil
	}
	defer rows.Close()

	var out []*stocksv1alpha1.IndustryObservation
	for rows.Next() {
		obs := &stocksv1alpha1.IndustryObservation{}
		if err := rows.Scan(&obs.Industry, &obs.ObservedFrom, &obs.Source); err != nil {
			log.Errorf("scan industry history for %s: %v", stockCode, err)
			return nil
		}
		out = append(out, obs)
	}
	return out
}

// getMinimalStockDetails returns minimal stock details from the shorts table
// when company-metadata doesn't exist. This provides graceful degradation
// for stocks that have short position data but no enriched metadata yet.
func (s *postgresStore) getMinimalStockDetails(ctx context.Context, stockCode string) (*stocksv1alpha1.StockDetails, error) {
	query := `
		SELECT "PRODUCT_CODE", "PRODUCT"
		FROM shorts
		WHERE "PRODUCT_CODE" = $1
		ORDER BY "DATE" DESC
		LIMIT 1`

	var productCode, productName string
	err := s.db.QueryRow(ctx, query, stockCode).Scan(&productCode, &productName)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("stock not found: %s", stockCode)
		}
		return nil, err
	}

	// Return minimal details with just the stock code and company name from shorts table
	return &stocksv1alpha1.StockDetails{
		ProductCode:      productCode,
		CompanyName:      cleanCompanyName(productName, productCode),
		EnrichmentStatus: "pending", // Indicate that enrichment hasn't been done yet
	}, nil
}

type dbPerson struct {
	Name        string `json:"name"`
	Role        string `json:"role"`
	Bio         string `json:"bio"`
	ImageURL    string `json:"image_url,omitempty"`
	ImageGCSURL string `json:"image_gcs_url,omitempty"`
	LinkedInURL string `json:"linkedin_url,omitempty"`
	SourceURL   string `json:"source_url,omitempty"`
	SourceType  string `json:"source_type,omitempty"`
}

type dbFinancialReport struct {
	URL    string `json:"url"`
	Title  string `json:"title"`
	Type   string `json:"type"`
	Date   string `json:"date"`
	Source string `json:"source"`
	GCSURL string `json:"gcsUrl"`
}

type dbSocialMediaLinks struct {
	Twitter  *string `json:"twitter"`
	LinkedIn *string `json:"linkedin"`
	Facebook *string `json:"facebook"`
	YouTube  *string `json:"youtube"`
	Website  *string `json:"website"`
}

type dbFinancialStatementsInfo struct {
	MarketCap     *float64 `json:"market_cap"`
	CurrentPrice  *float64 `json:"current_price"`
	PeRatio       *float64 `json:"pe_ratio"`
	Eps           *float64 `json:"eps"`
	DividendYield *float64 `json:"dividend_yield"`
	Beta          *float64 `json:"beta"`
	Week52High    *float64 `json:"week_52_high"`
	Week52Low     *float64 `json:"week_52_low"`
	Volume        *float64 `json:"volume"`
	EmployeeCount *float64 `json:"employee_count"`
	Sector        *string  `json:"sector"`
	Industry      *string  `json:"industry"`
}

type dbFinancialStatements struct {
	Success   bool                       `json:"success"`
	Annual    *dbFinancialStatementSet   `json:"annual"`
	Quarterly *dbFinancialStatementSet   `json:"quarterly"`
	Info      *dbFinancialStatementsInfo `json:"info"`
	Error     string                     `json:"error"`
}

type dbFinancialStatementSet struct {
	IncomeStatement map[string]map[string]*float64 `json:"income_statement"`
	BalanceSheet    map[string]map[string]*float64 `json:"balance_sheet"`
	CashFlow        map[string]map[string]*float64 `json:"cash_flow"`
}

func parseKeyPeople(data []byte) ([]*stocksv1alpha1.CompanyPerson, error) {
	if isEmptyJSON(data) {
		return nil, nil
	}
	var raw []dbPerson
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, err
	}
	people := make([]*stocksv1alpha1.CompanyPerson, 0, len(raw))
	for _, person := range raw {
		if person.Name == "" && person.Role == "" && person.Bio == "" {
			continue
		}
		people = append(people, &stocksv1alpha1.CompanyPerson{
			Name:        person.Name,
			Role:        person.Role,
			Bio:         person.Bio,
			ImageUrl:    person.ImageURL,
			ImageGcsUrl: person.ImageGCSURL,
			LinkedinUrl: person.LinkedInURL,
			SourceUrl:   person.SourceURL,
			SourceType:  person.SourceType,
		})
	}
	return people, nil
}

func parseFinancialReports(data []byte) ([]*stocksv1alpha1.FinancialReport, error) {
	if isEmptyJSON(data) {
		return nil, nil
	}
	var raw []dbFinancialReport
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, err
	}
	reports := make([]*stocksv1alpha1.FinancialReport, 0, len(raw))
	for _, report := range raw {
		if report.URL == "" {
			continue
		}
		reports = append(reports, &stocksv1alpha1.FinancialReport{
			Url:    report.URL,
			Title:  report.Title,
			Type:   report.Type,
			Date:   report.Date,
			Source: report.Source,
			GcsUrl: report.GCSURL,
		})
	}
	return reports, nil
}

func parseSocialMediaLinks(data []byte) *stocksv1alpha1.SocialMediaLinks {
	if isEmptyJSON(data) {
		return nil
	}
	var links dbSocialMediaLinks
	if err := json.Unmarshal(data, &links); err != nil {
		return nil
	}
	result := &stocksv1alpha1.SocialMediaLinks{}
	var hasValue bool
	if links.Twitter != nil {
		result.Twitter = *links.Twitter
		hasValue = true
	}
	if links.LinkedIn != nil {
		result.Linkedin = *links.LinkedIn
		hasValue = true
	}
	if links.Facebook != nil {
		result.Facebook = *links.Facebook
		hasValue = true
	}
	if links.YouTube != nil {
		result.Youtube = *links.YouTube
		hasValue = true
	}
	if links.Website != nil {
		result.Website = *links.Website
		hasValue = true
	}
	if !hasValue {
		return nil
	}
	return result
}

func parseStringArray(data []byte) ([]string, error) {
	if isEmptyJSON(data) {
		return nil, nil
	}
	var vals []string
	if err := json.Unmarshal(data, &vals); err != nil {
		return nil, err
	}
	return vals, nil
}

func parseFinancialStatements(data []byte) *stocksv1alpha1.FinancialStatements {
	if isEmptyJSON(data) {
		return nil
	}
	var raw dbFinancialStatements
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil
	}
	statements := &stocksv1alpha1.FinancialStatements{
		Success:   raw.Success,
		Error:     raw.Error,
		Annual:    convertStatementSet(raw.Annual),
		Quarterly: convertStatementSet(raw.Quarterly),
		Info:      convertFinancialInfo(raw.Info),
	}
	if statements.Info == nil && statements.Annual == nil && statements.Quarterly == nil && !statements.Success && statements.Error == "" {
		return nil
	}
	return statements
}

func convertStatementSet(src *dbFinancialStatementSet) *stocksv1alpha1.FinancialStatementSet {
	if src == nil {
		return nil
	}
	set := &stocksv1alpha1.FinancialStatementSet{
		IncomeStatement: convertStatementMap(src.IncomeStatement),
		BalanceSheet:    convertStatementMap(src.BalanceSheet),
		CashFlow:        convertStatementMap(src.CashFlow),
	}
	if len(set.IncomeStatement) == 0 {
		set.IncomeStatement = nil
	}
	if len(set.BalanceSheet) == 0 {
		set.BalanceSheet = nil
	}
	if len(set.CashFlow) == 0 {
		set.CashFlow = nil
	}
	if set.IncomeStatement == nil && set.BalanceSheet == nil && set.CashFlow == nil {
		return nil
	}
	return set
}

func convertStatementMap(src map[string]map[string]*float64) map[string]*stocksv1alpha1.StatementValues {
	if len(src) == 0 {
		return nil
	}
	result := make(map[string]*stocksv1alpha1.StatementValues, len(src))
	for period, metrics := range src {
		if len(metrics) == 0 {
			continue
		}
		values := &stocksv1alpha1.StatementValues{
			Metrics: make(map[string]float64, len(metrics)),
		}
		for key, val := range metrics {
			if val == nil {
				continue
			}
			values.Metrics[key] = *val
		}
		if len(values.Metrics) > 0 {
			result[period] = values
		}
	}
	if len(result) == 0 {
		return nil
	}
	return result
}

func convertFinancialInfo(info *dbFinancialStatementsInfo) *stocksv1alpha1.FinancialStatementsInfo {
	if info == nil {
		return nil
	}
	fsInfo := &stocksv1alpha1.FinancialStatementsInfo{}
	var hasValue bool

	// Helper to check for valid non-zero values
	isValidFloat := func(f *float64) bool {
		return f != nil && *f != 0
	}
	isValidString := func(s *string) bool {
		if s == nil {
			return false
		}
		trimmed := strings.TrimSpace(*s)
		if trimmed == "" || trimmed == "0" || trimmed == "0.0" || trimmed == "0000" {
			return false
		}
		return true
	}

	if isValidFloat(info.MarketCap) {
		fsInfo.MarketCap = *info.MarketCap
		hasValue = true
	}
	if isValidFloat(info.CurrentPrice) {
		fsInfo.CurrentPrice = *info.CurrentPrice
		hasValue = true
	}
	if isValidFloat(info.PeRatio) {
		fsInfo.PeRatio = *info.PeRatio
		hasValue = true
	}
	if isValidFloat(info.Eps) {
		fsInfo.Eps = *info.Eps
		hasValue = true
	}
	if isValidFloat(info.DividendYield) {
		fsInfo.DividendYield = *info.DividendYield
		hasValue = true
	}
	if isValidFloat(info.Beta) {
		fsInfo.Beta = *info.Beta
		hasValue = true
	}
	if isValidFloat(info.Week52High) {
		fsInfo.Week_52High = *info.Week52High
		hasValue = true
	}
	if isValidFloat(info.Week52Low) {
		fsInfo.Week_52Low = *info.Week52Low
		hasValue = true
	}
	if isValidFloat(info.Volume) {
		fsInfo.Volume = *info.Volume
		hasValue = true
	}
	if info.EmployeeCount != nil && *info.EmployeeCount > 0 {
		fsInfo.EmployeeCount = int64(*info.EmployeeCount)
		hasValue = true
	}
	if isValidString(info.Sector) {
		fsInfo.Sector = *info.Sector
		hasValue = true
	}
	if isValidString(info.Industry) {
		fsInfo.Industry = *info.Industry
		hasValue = true
	}

	if !hasValue {
		return nil
	}
	return fsInfo
}

func isEmptyJSON(data []byte) bool {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return true
	}
	switch string(trimmed) {
	case "[]", "{}", "null", `""`:
		return true
	default:
		return false
	}
}

// mergeKeyMetricsToInfo merges key_metrics JSONB data with existing financial_statements.info
// This allows us to use key_metrics data from the daily sync when financial_statements.info is empty
func mergeKeyMetricsToInfo(keyMetrics map[string]any, existing *stocksv1alpha1.FinancialStatementsInfo) *stocksv1alpha1.FinancialStatementsInfo {
	// Initialize info if it doesn't exist
	if existing == nil {
		existing = &stocksv1alpha1.FinancialStatementsInfo{}
	}

	// Helper to safely convert interface{} to float64, returning 0 if invalid or zero
	toFloat64 := func(v any) float64 {
		if v == nil {
			return 0
		}
		var f float64
		switch val := v.(type) {
		case float64:
			f = val
		case float32:
			f = float64(val)
		case int:
			f = float64(val)
		case int64:
			f = float64(val)
		case string:
			trimmed := strings.TrimSpace(val)
			if trimmed == "" || trimmed == "0" || trimmed == "0.0" || trimmed == "0000" {
				return 0
			}
			if _, err := fmt.Sscanf(trimmed, "%f", &f); err != nil {
				return 0
			}
		default:
			return 0
		}
		return f
	}

	// Helper to safely convert interface{} to int64, returning 0 if invalid or zero
	toInt64 := func(v any) int64 {
		if v == nil {
			return 0
		}
		switch val := v.(type) {
		case int:
			return int64(val)
		case int64:
			return val
		case float64:
			return int64(val)
		case float32:
			return int64(val)
		case string:
			trimmed := strings.TrimSpace(val)
			if trimmed == "" || trimmed == "0" || trimmed == "0.0" || trimmed == "0000" {
				return 0
			}
			var i int64
			if _, err := fmt.Sscanf(trimmed, "%d", &i); err != nil {
				return 0
			}
			return i
		default:
			return 0
		}
	}

	// Helper to safely convert interface{} to string, returning "" if invalid or zero-like
	toString := func(v any) string {
		if v == nil {
			return ""
		}
		if str, ok := v.(string); ok {
			trimmed := strings.TrimSpace(str)
			if trimmed == "" || trimmed == "0" || trimmed == "0.0" || trimmed == "0000" {
				return ""
			}
			return trimmed
		}
		return ""
	}

	// key_metrics WINS for the market-moving fields (plan
	// docs/plans/fundamentals-coverage.md §5.3). financial_statements.info is a
	// stale manual snapshot with no date: it showed BHP at A$220bn while the
	// peers card, reading key_metrics, showed A$331bn. A key_metrics value
	// replaces the snapshot's whenever it is present, non-zero and finite; the
	// snapshot survives only where key_metrics has nothing.
	preferKeyMetric := func(dst *float64, key string) {
		if v := toFloat64(keyMetrics[key]); v != 0 && !math.IsNaN(v) && !math.IsInf(v, 0) {
			*dst = v
		}
	}
	preferKeyMetric(&existing.MarketCap, "market_cap")
	preferKeyMetric(&existing.PeRatio, "pe_ratio")
	preferKeyMetric(&existing.Eps, "eps")
	preferKeyMetric(&existing.DividendYield, "dividend_yield")
	preferKeyMetric(&existing.Beta, "beta")
	preferKeyMetric(&existing.Week_52High, "fifty_two_week_high")
	preferKeyMetric(&existing.Week_52Low, "fifty_two_week_low")

	// Everything else still prefers existing values over key_metrics.
	if existing.CurrentPrice == 0 {
		existing.CurrentPrice = toFloat64(keyMetrics["current_price"])
	}
	if existing.Volume == 0 {
		existing.Volume = toFloat64(keyMetrics["avg_volume"])
	}
	if existing.EmployeeCount == 0 {
		existing.EmployeeCount = toInt64(keyMetrics["employee_count"])
	}
	if existing.Sector == "" {
		existing.Sector = toString(keyMetrics["sector"])
	}
	if existing.Industry == "" {
		existing.Industry = toString(keyMetrics["industry"])
	}

	return existing
}

// GetHeatmapData retrieves the top shorted stocks by industry.
func (s *postgresStore) GetIndustryTreeMap(limit int32, period string, viewMode string) (*stocksv1alpha1.IndustryTreeMap, error) {
	return FetchTreeMapData(s.db, limit, period, viewMode)
}

func (s *postgresStore) RegisterEmail(email string) error {
	query := `insert into "subscriptions" (email) values ($1)`
	_, err := s.db.Exec(context.Background(), query, email)
	return err
}

// GetAllStockCodes retrieves all stock codes from company-metadata
func (s *postgresStore) GetAllStockCodes() ([]string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `SELECT stock_code FROM "company-metadata" WHERE stock_code IS NOT NULL ORDER BY stock_code`
	rows, err := s.db.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var stockCodes []string
	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err != nil {
			return nil, err
		}
		stockCodes = append(stockCodes, code)
	}

	return stockCodes, rows.Err()
}

// StockExists checks if a stock exists in company-metadata
func (s *postgresStore) StockExists(stockCode string) (bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	var exists bool
	query := `SELECT EXISTS(SELECT 1 FROM "company-metadata" WHERE stock_code = $1)`
	err := s.db.QueryRow(ctx, query, stockCode).Scan(&exists)
	return exists, err
}

// UpdateKeyMetrics updates the key_metrics column for a stock
func (s *postgresStore) UpdateKeyMetrics(stockCode string, metrics map[string]any) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Strip ±Inf/NaN before they reach JSONB. mv_screener_data casts this
	// column with ::double precision, so a stored "Infinity" string becomes a
	// float Infinity at the view and breaks every consumer downstream — see
	// keymetrics.Sanitise for the full rationale.
	metricsJSON, err := json.Marshal(keymetrics.Sanitise(metrics))
	if err != nil {
		return fmt.Errorf("failed to marshal metrics: %w", err)
	}

	query := `
		UPDATE "company-metadata"
		SET 
			key_metrics = $2::jsonb,
			key_metrics_updated_at = CURRENT_TIMESTAMP
		WHERE stock_code = $1
	`

	result, err := s.db.Exec(ctx, query, stockCode, metricsJSON)
	if err != nil {
		return fmt.Errorf("failed to update key_metrics: %w", err)
	}

	if result.RowsAffected() == 0 {
		return fmt.Errorf("stock not found: %s", stockCode)
	}

	return nil
}

// SearchStocks searches for stocks by symbol or company name, including industry and tags
func (s *postgresStore) SearchStocks(query string, limit int32) ([]*stocksv1alpha1.Stock, error) {
	// Create context with timeout to prevent hanging
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Prepare search patterns
	exactQuery := query
	partialQuery := "%" + query + "%"

	rows, err := s.db.Query(ctx, searchStocksQuery, exactQuery, partialQuery, limit)
	if err != nil {
		log.Errorf("Database query failed for search '%s': %v", query, err)
		// Check if it's a context timeout
		if ctx.Err() == context.DeadlineExceeded {
			log.Errorf("Search query timed out for '%s'", query)
			return nil, fmt.Errorf("search query timed out: %w", err)
		}
		return nil, fmt.Errorf("failed to search stocks: %w", err)
	}
	defer rows.Close()

	var results []*stocksv1alpha1.Stock
	for rows.Next() {
		stock := &stocksv1alpha1.Stock{}
		if err := rows.Scan(
			&stock.PercentageShorted,
			&stock.ProductCode,
			&stock.Name,
			&stock.TotalProductInIssue,
			&stock.ReportedShortPositions,
			&stock.Industry,
			&stock.Tags,
			&stock.LogoUrl,
		); err != nil {
			log.Errorf("Failed to scan stock row for search '%s': %v", query, err)
			return nil, fmt.Errorf("failed to scan stock row: %w", err)
		}
		results = append(results, stock)
	}

	log.Debugf("Search completed for '%s': found %d stocks", query, len(results))
	return results, nil
}

// GetMarketByDate retrieves all short positions for a specific trading date.
// Uses timestamp range comparison to leverage the (DATE, PRODUCT_CODE) index.
// GetMarketByDate returns the securities reported on one trading date.
//
// This is a POINT-IN-TIME universe and that is its most valuable property: it
// reads the append-only ASIC report at `date` and joins metadata OUTWARD, so a
// security that has since delisted is still present at the dates it was
// actually reported. Asking for 2015-06-16 returns the 2015 universe, 250 of
// whose 436 names no longer exist — which is what makes a survivorship-free
// backtest possible at all. An INNER JOIN to company-metadata here would
// silently delete exactly the failures whose absence flatters every study.
//
// includeZero controls whether names with no reported short position that day
// are part of the universe. The default excludes them, which is right for a
// "most shorted" board and wrong for building a research universe: dropping
// the zero-interest names biases anything that sorts on short interest.
func (s *postgresStore) GetMarketByDate(date string, limit, offset int32, includeZero, ordinaryOnly bool) ([]*stocksv1alpha1.Stock, int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Use timestamp range to hit the index instead of ::date cast
	dateStart := date + " 00:00:00"
	dateEnd := date + " 23:59:59"

	// A zero short position is a real observation; only a NULL is missing data.
	// Spelled out per alias rather than rewritten, so the two queries cannot
	// drift and neither depends on string surgery over SQL.
	shortFilter, aliasedShortFilter :=
		` AND "PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" > 0`,
		` AND s."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" > 0`
	if includeZero {
		shortFilter = ` AND "PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" IS NOT NULL`
		aliasedShortFilter = ` AND s."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" IS NOT NULL`
	}

	// Count total stocks for this date
	countQuery := `
		SELECT COUNT(*)
		FROM shorts
		WHERE "DATE" >= $1 AND "DATE" <= $2` + shortFilter

	var totalCount int
	if err := s.db.QueryRow(ctx, countQuery, dateStart, dateEnd).Scan(&totalCount); err != nil {
		return nil, 0, fmt.Errorf("failed to count stocks for date %s: %w", date, err)
	}

	// Fetch stocks for this date.
	//
	// Size and liquidity are computed AS OF the requested date, not as of
	// today: the shares-on-issue denominator is on the ASIC row itself, and
	// the prices are filtered to `date`, so a 2015 query returns 2015's market
	// cap and 2015's traded value. Reading a current market cap from
	// company-metadata would have attached today's size to a decade-old
	// universe — and to securities that no longer exist, where the honest
	// answer is what they were worth at the time.
	//
	// LEFT JOIN LATERAL, so a name we hold no prices for still appears with
	// zeroes rather than dropping out of the universe: this response's whole
	// value is that it does not silently delete constituents.
	query := `
		SELECT
			s."PRODUCT_CODE" as product_code,
			COALESCE(NULLIF(m.company_name, ''), s."PRODUCT") as name,
			COALESCE(s."PRODUCT", '') as raw_product,
			s."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" as percentage_shorted,
			s."REPORTED_SHORT_POSITIONS" as reported_short_positions,
			s."TOTAL_PRODUCT_IN_ISSUE" as total_product_in_issue,
			-- Prefer a classification observed on or before this date; fall
			-- back to the current label only when no history covers it. The
			-- fallback is the COMMON case for any historical cross-section —
			-- capture began recently and the past cannot be reconstructed — so
			-- the source is returned alongside rather than left to be assumed.
			COALESCE(NULLIF(ih.industry, ''), m.industry, '') as industry,
			COALESCE(ih.source, 'current') as industry_source,
			COALESCE(ih.observed_from::text, '') as industry_as_of,
			COALESCE(m.logo_gcs_url, '') as logo_url,
			COALESCE(px.close * s."TOTAL_PRODUCT_IN_ISSUE", 0) as market_cap,
			COALESCE(px.adv, 0) as average_daily_value_20d,
			COALESCE(px.advol, 0) as average_daily_volume_20d,
			-- Derived from the price join already above, so this costs nothing.
			-- px.close is non-null exactly when at least one traded session
			-- exists on or before this date, which is the condition under which
			-- a return can be computed for this row at all.
			(px.close IS NOT NULL) as has_price_history,
			-- The delisting record (#576). LIFETIME, not as-of, unlike every
			-- other column here: these answer "when and at what value does this
			-- position CLOSE", which is necessarily a question about dates
			-- after the one being asked for. The proto says so, loudly, because
			-- using them as a signal is lookahead.
			--
			-- Separate laterals from the px one above on purpose: px is capped
			-- at 20 sessions ON OR BEFORE the date, which is exactly what a
			-- 20-day average needs and exactly wrong for a terminal value.
			COALESCE(lr.last_reported::text, '') as last_reported_date,
			COALESCE(fc.close, 0) as final_close,
			COALESCE(fc.date::text, '') as final_close_date,
			-- Has any provider ever been ASKED for this code (#576). Only
			-- meaningful when px.close is NULL, and combined into price_status
			-- in Go rather than spelled out here so the three states have one
			-- definition rather than a SQL CASE and a Go constant to keep in
			-- step.
			(ba.stock_code IS NOT NULL) as backfill_attempted
		FROM shorts s
		LEFT JOIN "company-metadata" m ON s."PRODUCT_CODE" = m.stock_code
		LEFT JOIN LATERAL (
			SELECT h.industry, h.source, h.observed_from
			FROM stock_industry_history h
			WHERE h.stock_code = s."PRODUCT_CODE" AND h.observed_from <= $2::date
			ORDER BY h.observed_from DESC
			LIMIT 1
		) ih ON TRUE
		LEFT JOIN LATERAL (
			SELECT
				(ARRAY_AGG(w.close ORDER BY w.date DESC))[1] AS close,
				CASE WHEN COUNT(*) >= 5 THEN AVG(w.close * w.volume) END AS adv,
				CASE WHEN COUNT(*) >= 5 THEN AVG(w.volume) END AS advol
			FROM (
				SELECT date, close, volume
				FROM stock_prices
				WHERE stock_code = s."PRODUCT_CODE" AND date <= $2::date
				  -- A halted or untraded session is missing data, not a day of
				  -- zero interest; averaging it in understates turnover and
				  -- inflates days-to-cover for exactly the illiquid names where
				  -- the metric is already most fragile. Matches the filter
				  -- mv_screener_data uses.
				  AND volume > 0
				ORDER BY date DESC
				LIMIT 20
			) w
		) px ON TRUE
		-- Both hit an index whose leading column is the code and whose second
		-- is the date descending (on shorts the smallest such index, which is
		-- idx_shorts_product_code_date until 000142 and 000143 leave only
		-- idx_shorts_timeseries_full, and the stock_prices
		-- equivalent), so each is an index read of one row rather
		-- than a scan of the 2.1M-row report or the 3.7M-row price table.
		LEFT JOIN LATERAL (
			SELECT MAX(r."DATE")::date AS last_reported
			FROM shorts r
			WHERE r."PRODUCT_CODE" = s."PRODUCT_CODE"
		) lr ON TRUE
		LEFT JOIN LATERAL (
			SELECT p.close, p.date
			FROM stock_prices p
			WHERE p.stock_code = s."PRODUCT_CODE" AND p.volume > 0
			ORDER BY p.date DESC
			LIMIT 1
		) fc ON TRUE
		-- Primary-key lookup on a table with one row per code, and LEFT so a
		-- code nobody has attempted still returns its row.
		LEFT JOIN stock_price_backfill_attempts ba ON ba.stock_code = s."PRODUCT_CODE"
		WHERE s."DATE" >= $1 AND s."DATE" <= $2` + aliasedShortFilter + `
		ORDER BY s."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS" DESC`

	// Pagination moves into Go when ordinaryOnly is set.
	//
	// The instrument classifier is Go — deliberately, so migration 000043's
	// rules have one counterpart rather than a second SQL copy to keep in step
	// — which means SQL cannot filter. Leaving LIMIT/OFFSET in the query then
	// slices the UNFILTERED set and filters the slice, so a page comes back
	// short, offsets skip rows, and the count describes a different set from
	// the rows beside it. Reported twice: as #565 (totalCount 731 next to 689
	// rows) and again as #577 after this fix was accidentally reverted —
	// limit 100 returning 99, limit 500 returning 497, and six names of a
	// 553-row universe unreachable at any page size.
	//
	// A date's universe is ~740 rows, so reading it whole and paginating after
	// the filter costs almost nothing and makes the count and the page describe
	// the same set.
	queryArgs := []any{dateStart, dateEnd}
	if !ordinaryOnly {
		query += ` LIMIT $3 OFFSET $4`
		queryArgs = append(queryArgs, limit, offset)
	}

	rows, err := s.db.Query(ctx, query, queryArgs...)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to query market by date %s: %w", date, err)
	}
	defer rows.Close()

	var stocks []*stocksv1alpha1.Stock
	for rows.Next() {
		stock := &stocksv1alpha1.Stock{}
		var rawProduct string
		var backfillAttempted bool
		if err := rows.Scan(
			&stock.ProductCode,
			&stock.Name,
			&rawProduct,
			&stock.PercentageShorted,
			&stock.ReportedShortPositions,
			&stock.TotalProductInIssue,
			&stock.Industry,
			&stock.IndustrySource,
			&stock.IndustryAsOf,
			&stock.LogoUrl,
			&stock.MarketCap,
			&stock.AverageDailyValue_20D,
			&stock.AverageDailyVolume_20D,
			&stock.HasPriceHistory,
			&stock.LastReportedDate,
			&stock.FinalClose,
			&stock.FinalCloseDate,
			&backfillAttempted,
		); err != nil {
			return nil, 0, fmt.Errorf("failed to scan stock row: %w", err)
		}
		stock.PriceStatus = priceStatus(stock.HasPriceHistory, backfillAttempted)
		stock.GicsSector = GICSSector(stock.Industry)
		stock.LiquidityBand = liquidityBand(stock.AverageDailyValue_20D)
		stock.DaysToCover = daysToCover(float64(stock.ReportedShortPositions), stock.AverageDailyVolume_20D)
		stock.SecurityType = string(ClassifySecurity(rawProduct, stock.ProductCode, float64(stock.TotalProductInIssue)))
		// Filtered here rather than in SQL so there is ONE classifier: the
		// rules live in Go, and the MVs' copy in migration 000043 is the thing
		// that has to agree with it, not a second definition to maintain.
		if ordinaryOnly && stock.SecurityType != string(instrument.SecurityTypeOrdinary) {
			continue
		}
		stocks = append(stocks, stock)
	}

	if ordinaryOnly {
		// The count must describe what the caller can actually page through.
		totalCount = len(stocks)
		start := min(int(offset), len(stocks))
		end := len(stocks)
		if limit > 0 && start+int(limit) < end {
			end = start + int(limit)
		}
		stocks = stocks[start:end]
	}

	return stocks, totalCount, nil
}

// GetAvailableDates retrieves available trading dates with short position data.
// Uses timestamp comparisons to leverage indexes on the DATE column.
func (s *postgresStore) GetAvailableDates(limit int, before string) ([]string, string, string, int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Fast path: the mv_available_dates materialized view (migration 000049).
	// The equivalent DISTINCT scan over the 2.2M-row shorts table was ~60% of
	// total DB execution time (~1.5-2s/call); the MV serves it in ~1ms. Falls
	// back to the raw DISTINCT query if the MV doesn't exist yet.
	var datesQuery string
	var args []any
	if before != "" {
		datesQuery = `SELECT date FROM mv_available_dates WHERE date < $1::date ORDER BY date DESC LIMIT $2`
		args = []any{before, limit}
	} else {
		datesQuery = `SELECT date FROM mv_available_dates ORDER BY date DESC LIMIT $1`
		args = []any{limit}
	}

	rows, err := s.db.Query(ctx, datesQuery, args...)
	if err != nil {
		log.Infof("mv_available_dates not available, using fallback query: %v", err)
		if before != "" {
			datesQuery = `
				SELECT DISTINCT "DATE"::date as date
				FROM shorts
				WHERE "DATE" < $1::timestamp
				ORDER BY date DESC
				LIMIT $2`
			args = []any{before + " 00:00:00", limit}
		} else {
			datesQuery = `
				SELECT DISTINCT "DATE"::date as date
				FROM shorts
				ORDER BY date DESC
				LIMIT $1`
			args = []any{limit}
		}
		rows, err = s.db.Query(ctx, datesQuery, args...)
		if err != nil {
			return nil, "", "", 0, fmt.Errorf("failed to query available dates: %w", err)
		}
	}
	defer rows.Close()

	var dates []string
	for rows.Next() {
		var d time.Time
		if err := rows.Scan(&d); err != nil {
			return nil, "", "", 0, fmt.Errorf("failed to scan date row: %w", err)
		}
		dates = append(dates, d.Format("2006-01-02"))
	}

	// Bounds and total in one round trip. totalCount describes the DATASET, not
	// this page: `dates` is a page of at most `limit` entries (90 by default),
	// and a caller pages back through it with `before`.
	//
	// This used to report len(dates), doubled to `limit * 2` whenever the page
	// came back full — a fabricated number meant only to "signal that there are
	// more". It read as a fact. An integrator auditing the API for a backtest
	// took the 90-date page at face value, concluded the dataset held about
	// four months, wrote the API off as unable to support a walk-forward study
	// and moved on (issue #537) — while earliestDate said 2010. A count that is
	// invented cannot be sanity-checked against the bounds beside it, so it is
	// worse than no count at all.
	//
	// mv_available_dates holds one row per trading date (~3.9k), so COUNT(*)
	// over it is trivial; the raw COUNT(DISTINCT "DATE") this avoids scans 2.1M
	// rows and is why the number was estimated in the first place.
	var earliest, latest time.Time
	var totalCount int
	boundsQuery := `SELECT MIN(date), MAX(date), COUNT(*) FROM mv_available_dates`
	if err := s.db.QueryRow(ctx, boundsQuery).Scan(&earliest, &latest, &totalCount); err != nil {
		log.Infof("mv_available_dates bounds unavailable, using fallback query: %v", err)
		boundsQuery = `SELECT MIN("DATE"), MAX("DATE"), COUNT(DISTINCT "DATE") FROM shorts`
		if err := s.db.QueryRow(ctx, boundsQuery).Scan(&earliest, &latest, &totalCount); err != nil {
			return nil, "", "", 0, fmt.Errorf("failed to get date bounds: %w", err)
		}
	}

	return dates, earliest.Format("2006-01-02"), latest.Format("2006-01-02"), totalCount, nil
}

// GetNextAvailableDate returns the first trading date after `after`, or "" if
// there is none.
//
// GetMarketByDate used to derive next_date from the 90 most recent dates, so
// every date older than those 90 reported the oldest of them as its next date:
// on 2026-09-26 both 2024-01-02 and 2015-03-02 said 2026-05-18, and a client
// stepping forward from an old date jumped years at once.
func (s *postgresStore) GetNextAvailableDate(after string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// MIN over no rows is NULL, which scans into a nil *time.Time.
	var next *time.Time
	err := s.db.QueryRow(ctx,
		`SELECT MIN(date) FROM mv_available_dates WHERE date > $1::date`, after).Scan(&next)
	if err != nil {
		// Same fallback as GetAvailableDates, for a database without the MV
		// (migration 000049). The (DATE, PRODUCT_CODE) unique index serves it.
		log.Infof("mv_available_dates not available, using fallback query: %v", err)
		err = s.db.QueryRow(ctx,
			`SELECT MIN("DATE") FROM shorts WHERE "DATE" >= $1::date + 1`, after).Scan(&next)
		if err != nil {
			return "", fmt.Errorf("failed to query next available date: %w", err)
		}
	}
	if next == nil {
		return "", nil
	}
	return next.Format("2006-01-02"), nil
}

func (s *postgresStore) GetSyncStatus(filter SyncStatusFilter) ([]*shortsv1alpha1.SyncRun, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	// Build dynamic query with filters
	baseQuery := `
		SELECT 
			run_id, 
			started_at, 
			completed_at, 
			status, 
			error_message,
			shorts_records_updated, 
			prices_records_updated, 
			metrics_records_updated, 
			algolia_records_synced, 
			total_duration_seconds, 
			environment, 
			hostname,
			checkpoint_stocks_total,
			checkpoint_stocks_processed,
			checkpoint_stocks_successful,
			checkpoint_stocks_failed
		FROM sync_status
		WHERE 1=1
	`

	var args []any
	argIndex := 1

	// Filter by environment if specified
	if filter.Environment != "" {
		baseQuery += fmt.Sprintf(" AND environment = $%d", argIndex)
		args = append(args, filter.Environment)
		argIndex++
	}

	// Exclude local/development hostnames if requested
	// Local runs typically have hostnames like "localhost", local machine names, or ".local" suffix
	if filter.ExcludeLocal {
		baseQuery += fmt.Sprintf(" AND hostname NOT LIKE '%%local%%' AND hostname NOT LIKE '%%.local' AND hostname IS NOT NULL AND hostname != ''")
	}

	baseQuery += " ORDER BY started_at DESC"

	// Apply limit
	limit := filter.Limit
	if limit <= 0 {
		limit = 10
	}
	if limit > 100 {
		limit = 100
	}
	baseQuery += fmt.Sprintf(" LIMIT $%d", argIndex)
	args = append(args, limit)

	rows, err := s.db.Query(ctx, baseQuery, args...)
	if err != nil {
		return nil, fmt.Errorf("failed to query sync_status: %w", err)
	}
	defer rows.Close()

	var runs []*shortsv1alpha1.SyncRun
	for rows.Next() {
		run := &shortsv1alpha1.SyncRun{}
		var runID, status, errMsg, env, hostname sql.NullString
		var startedAt, completedAt sql.NullTime
		var shortsUpdated, pricesUpdated, metricsUpdated, algoliaSynced sql.NullInt32
		var duration sql.NullFloat64
		var checkpointStocksTotal, checkpointStocksProcessed, checkpointStocksSuccessful, checkpointStocksFailed sql.NullInt32

		if err := rows.Scan(
			&runID, &startedAt, &completedAt, &status, &errMsg,
			&shortsUpdated, &pricesUpdated, &metricsUpdated, &algoliaSynced,
			&duration, &env, &hostname,
			&checkpointStocksTotal, &checkpointStocksProcessed, &checkpointStocksSuccessful, &checkpointStocksFailed,
		); err != nil {
			return nil, fmt.Errorf("failed to scan sync_status row: %w", err)
		}

		run.RunId = runID.String
		if startedAt.Valid {
			run.StartedAt = startedAt.Time.Format(time.RFC3339)
		}
		if completedAt.Valid {
			run.CompletedAt = completedAt.Time.Format(time.RFC3339)
		}
		run.Status = status.String
		run.ErrorMessage = errMsg.String
		run.ShortsRecordsUpdated = shortsUpdated.Int32
		run.PricesRecordsUpdated = pricesUpdated.Int32
		run.MetricsRecordsUpdated = metricsUpdated.Int32
		run.AlgoliaRecordsSynced = algoliaSynced.Int32
		run.TotalDurationSeconds = duration.Float64
		run.Environment = env.String
		run.Hostname = hostname.String
		run.CheckpointStocksTotal = checkpointStocksTotal.Int32
		run.CheckpointStocksProcessed = checkpointStocksProcessed.Int32
		run.CheckpointStocksSuccessful = checkpointStocksSuccessful.Int32
		run.CheckpointStocksFailed = checkpointStocksFailed.Int32

		runs = append(runs, run)
	}

	return runs, nil
}

func (s *postgresStore) CleanupStuckSyncRuns() (int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Mark runs as failed if they've been in 'running' state for more than 5 hours
	// This is longer than the 4-hour job timeout to account for any delays
	result, err := s.db.Exec(ctx, `
		UPDATE sync_status
		SET status = 'failed',
		    completed_at = CURRENT_TIMESTAMP,
		    error_message = 'Job timed out (cleaned up by admin)'
		WHERE status = 'running'
		  AND started_at < NOW() - INTERVAL '5 hours'
	`)
	if err != nil {
		return 0, fmt.Errorf("failed to cleanup stuck sync runs: %w", err)
	}

	return int(result.RowsAffected()), nil
}

func (s *postgresStore) GetTopStocksForEnrichment(limit int32, priority shortsv1alpha1.EnrichmentPriority) ([]*shortsv1alpha1.StockEnrichmentCandidate, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if limit <= 0 {
		limit = 100
	}

	// Safety cap to avoid runaway queries (we can still batch all stocks).
	if limit > 10000 {
		limit = 10000
	}

	orderBy := "market_cap DESC"
	if priority == shortsv1alpha1.EnrichmentPriority_ENRICHMENT_PRIORITY_SHORT_POSITION {
		orderBy = "short_position_percent DESC"
	}

	whereClause := "WHERE m.stock_code IS NOT NULL"
	if priority == shortsv1alpha1.EnrichmentPriority_ENRICHMENT_PRIORITY_UNENRICHED {
		whereClause += " AND COALESCE(m.enrichment_status, 'pending') != 'completed'"
	}
	if priority == shortsv1alpha1.EnrichmentPriority_ENRICHMENT_PRIORITY_STALE {
		// Consider enrichment stale if older than 30 days or missing.
		whereClause += " AND (m.enrichment_date IS NULL OR m.enrichment_date < CURRENT_TIMESTAMP - INTERVAL '30 days')"
	}

	// Use latest shorts date for short_position_percent.
	query := fmt.Sprintf(`
		WITH latest AS (SELECT MAX("DATE") AS max_date FROM shorts)
		SELECT
			m.stock_code,
			COALESCE(m.company_name, '') as company_name,
			COALESCE(m.industry, '') as industry,
			COALESCE((m.key_metrics->>'market_cap')::double precision, 0) as market_cap,
			COALESCE(s."PERCENT_OF_TOTAL_PRODUCT_IN_ISSUE_REPORTED_AS_SHORT_POSITIONS", 0) * 100 as short_position_percent,
			COALESCE(m.enrichment_status, 'pending') as enrichment_status,
			m.enrichment_date as last_enriched
		FROM "company-metadata" m
		LEFT JOIN latest l ON true
		LEFT JOIN shorts s ON s."PRODUCT_CODE" = m.stock_code AND s."DATE" = l.max_date
		%s
		ORDER BY %s
		LIMIT $1
	`, whereClause, orderBy)

	rows, err := s.db.Query(ctx, query, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to query enrichment candidates: %w", err)
	}
	defer rows.Close()

	var results []*shortsv1alpha1.StockEnrichmentCandidate
	for rows.Next() {
		var (
			stockCode            string
			companyName          string
			industry             string
			marketCap            float64
			shortPositionPercent float64
			enrichmentStatus     string
			lastEnriched         pgtype.Timestamptz
		)
		if err := rows.Scan(
			&stockCode,
			&companyName,
			&industry,
			&marketCap,
			&shortPositionPercent,
			&enrichmentStatus,
			&lastEnriched,
		); err != nil {
			return nil, fmt.Errorf("failed to scan enrichment candidate: %w", err)
		}

		candidate := &shortsv1alpha1.StockEnrichmentCandidate{
			StockCode:            stockCode,
			CompanyName:          companyName,
			Industry:             industry,
			MarketCap:            marketCap,
			ShortPositionPercent: shortPositionPercent,
			EnrichmentStatus:     enrichmentStatus,
		}
		if lastEnriched.Status == pgtype.Present {
			candidate.LastEnriched = timestamppb.New(lastEnriched.Time)
		}
		results = append(results, candidate)
	}
	if rows.Err() != nil {
		return nil, fmt.Errorf("failed to iterate enrichment candidates: %w", rows.Err())
	}

	// Set a simple priority score (higher is more important).
	for i := range results {
		results[i].PriorityScore = int32(len(results) - i)
	}

	return results, nil
}

func (s *postgresStore) UpdateLogoURLs(stockCode, logoGCSURL, logoIconGCSURL string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	query := `
		UPDATE "company-metadata"
		SET logo_gcs_url = $1, logo_icon_gcs_url = $2
		WHERE stock_code = $3
	`
	_, err := s.db.Exec(ctx, query, logoGCSURL, logoIconGCSURL, stockCode)
	if err != nil {
		return fmt.Errorf("failed to update logo URLs: %w", err)
	}
	return nil
}

func (s *postgresStore) UpdateLogoURLsWithSVG(stockCode, logoGCSURL, logoIconGCSURL, logoSVGGCSURL, logoSourceURL, logoFormat string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	query := `
		UPDATE "company-metadata"
		SET logo_gcs_url = $1, 
		    logo_icon_gcs_url = $2,
		    logo_svg_gcs_url = $3,
		    logo_source_url = $4,
		    logo_format = $5
		WHERE stock_code = $6
	`
	_, err := s.db.Exec(ctx, query, logoGCSURL, logoIconGCSURL, logoSVGGCSURL, logoSourceURL, logoFormat, stockCode)
	if err != nil {
		return fmt.Errorf("failed to update logo URLs with SVG: %w", err)
	}
	return nil
}

func (s *postgresStore) SavePendingEnrichment(enrichmentID, stockCode string, status shortsv1alpha1.EnrichmentStatus, data *shortsv1alpha1.EnrichmentData, quality *shortsv1alpha1.QualityScore) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if enrichmentID == "" {
		return "", fmt.Errorf("enrichmentID is required")
	}
	if stockCode == "" {
		return "", fmt.Errorf("stockCode is required")
	}
	if data == nil {
		return "", fmt.Errorf("enrichment data is required")
	}
	if quality == nil {
		return "", fmt.Errorf("quality score is required")
	}

	// Use protojson with EmitUnpopulated to ensure all fields are included
	// and UseProtoNames to match the proto field names
	marshaler := protojson.MarshalOptions{
		EmitUnpopulated: true,
		UseProtoNames:   true,
	}

	dataJSON, err := marshaler.Marshal(data)
	if err != nil {
		return "", fmt.Errorf("failed to marshal enrichment data: %w", err)
	}

	// Strip NUL bytes and control characters that PostgreSQL JSONB rejects
	dataJSON = sanitizeJSONBytes(dataJSON)

	// Validate JSON is valid before inserting
	if len(dataJSON) == 0 || string(dataJSON) == "null" {
		return "", fmt.Errorf("enrichment data marshaled to empty or null JSON")
	}

	// Verify it's valid JSON by attempting to parse it
	// Use json.Valid() which is stricter and matches PostgreSQL's JSONB validation
	if !json.Valid(dataJSON) {
		return "", fmt.Errorf("enrichment data produced invalid JSON (not valid per json.Valid): %s", string(dataJSON))
	}
	var testData any
	if err := json.Unmarshal(dataJSON, &testData); err != nil {
		return "", fmt.Errorf("enrichment data produced invalid JSON: %w (JSON: %s)", err, string(dataJSON))
	}

	qualityJSON, err := marshaler.Marshal(quality)
	if err != nil {
		return "", fmt.Errorf("failed to marshal quality score: %w", err)
	}

	// Strip NUL bytes and control characters that PostgreSQL JSONB rejects
	qualityJSON = sanitizeJSONBytes(qualityJSON)

	// Validate quality JSON
	if len(qualityJSON) == 0 || string(qualityJSON) == "null" {
		return "", fmt.Errorf("quality score marshaled to empty or null JSON")
	}

	// Use json.Valid() which is stricter and matches PostgreSQL's JSONB validation
	if !json.Valid(qualityJSON) {
		return "", fmt.Errorf("quality score produced invalid JSON (not valid per json.Valid): %s", string(qualityJSON))
	}
	var testQuality any
	if err := json.Unmarshal(qualityJSON, &testQuality); err != nil {
		return "", fmt.Errorf("quality score produced invalid JSON: %w (JSON: %s)", err, string(qualityJSON))
	}

	dbStatus := enrichmentStatusToDB(status)

	// If this is a new pending review, we want to see if one already exists for this stock.
	// If so, we'll use its enrichment_id to update it instead of creating a new one.
	// This prevents multiple pending reviews for the same stock.
	finalEnrichmentID := enrichmentID
	if dbStatus == "pending_review" {
		var existingID string
		checkQuery := `SELECT enrichment_id::text FROM "enrichment-pending" WHERE stock_code = $1 AND status = 'pending_review' LIMIT 1`
		err := s.db.QueryRow(ctx, checkQuery, stockCode).Scan(&existingID)
		if err == nil && existingID != "" {
			finalEnrichmentID = existingID
		}
	}

	query := `
		INSERT INTO "enrichment-pending" (
			enrichment_id,
			stock_code,
			enrichment_data,
			quality_score,
			status
		) VALUES ($1::uuid, $2, $3::jsonb, $4::jsonb, $5)
		ON CONFLICT (enrichment_id) DO UPDATE SET
			stock_code = EXCLUDED.stock_code,
			enrichment_data = EXCLUDED.enrichment_data,
			quality_score = EXCLUDED.quality_score,
			status = EXCLUDED.status,
			created_at = CURRENT_TIMESTAMP,
			reviewed_at = NULL,
			reviewed_by = NULL,
			review_notes = NULL
	`

	// Convert []byte to string for PostgreSQL - pgx handles both but string is more explicit
	// This ensures proper encoding and avoids any byte-level issues
	dataJSONStr := string(dataJSON)
	qualityJSONStr := string(qualityJSON)

	// Log the JSON being inserted for debugging (truncated to avoid huge logs)
	dataJSONPreview := dataJSONStr
	qualityJSONPreview := qualityJSONStr
	if len(dataJSONPreview) > 500 {
		dataJSONPreview = dataJSONPreview[:500] + "... (truncated)"
	}
	if len(qualityJSONPreview) > 500 {
		qualityJSONPreview = qualityJSONPreview[:500] + "... (truncated)"
	}
	log.Debugf("Saving enrichment for %s: dataJSON length=%d, qualityJSON length=%d", stockCode, len(dataJSON), len(qualityJSON))
	log.Debugf("Data JSON (first 500 chars): %s", dataJSONPreview)
	log.Debugf("Quality JSON (first 500 chars): %s", qualityJSONPreview)

	_, err = s.db.Exec(ctx, query, finalEnrichmentID, stockCode, dataJSONStr, qualityJSONStr, dbStatus)
	if err != nil {
		// Include JSON snippets in error for debugging
		return "", fmt.Errorf("failed to save pending enrichment: %w (dataJSON length: %d, qualityJSON length: %d, dataJSON preview: %s)",
			err, len(dataJSON), len(qualityJSON), dataJSONStr)
	}
	return finalEnrichmentID, nil
}

func (s *postgresStore) ListPendingEnrichments(limit int32, offset int32) ([]*shortsv1alpha1.PendingEnrichmentSummary, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if limit <= 0 {
		limit = 100
	}
	if limit > 1000 {
		limit = 1000
	}
	if offset < 0 {
		offset = 0
	}

	query := `
		SELECT
			enrichment_id::text,
			stock_code,
			status,
			created_at,
			quality_score
		FROM "enrichment-pending"
		WHERE status = 'pending_review'
		ORDER BY created_at DESC
		LIMIT $1 OFFSET $2
	`

	rows, err := s.db.Query(ctx, query, limit, offset)
	if err != nil {
		return nil, fmt.Errorf("failed to list pending enrichments: %w", err)
	}
	defer rows.Close()

	var results []*shortsv1alpha1.PendingEnrichmentSummary
	for rows.Next() {
		var (
			enrichmentID string
			stockCode    string
			status       string
			createdAt    pgtype.Timestamptz
			qualityJSON  []byte
		)
		if err := rows.Scan(&enrichmentID, &stockCode, &status, &createdAt, &qualityJSON); err != nil {
			return nil, fmt.Errorf("failed to scan pending enrichment summary: %w", err)
		}

		quality := &shortsv1alpha1.QualityScore{}
		if !isEmptyJSON(qualityJSON) {
			if err := protojson.Unmarshal(qualityJSON, quality); err != nil {
				return nil, fmt.Errorf("failed to unmarshal quality score: %w", err)
			}
		}

		summary := &shortsv1alpha1.PendingEnrichmentSummary{
			EnrichmentId: enrichmentID,
			StockCode:    stockCode,
			Status:       enrichmentStatusFromDB(status),
			QualityScore: quality,
		}
		if createdAt.Status == pgtype.Present {
			summary.CreatedAt = timestamppb.New(createdAt.Time)
		}
		results = append(results, summary)
	}

	if rows.Err() != nil {
		return nil, fmt.Errorf("failed to iterate pending enrichments: %w", rows.Err())
	}
	return results, nil
}

func (s *postgresStore) GetPendingEnrichment(enrichmentID string) (*shortsv1alpha1.PendingEnrichment, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if enrichmentID == "" {
		return nil, fmt.Errorf("enrichmentID is required")
	}

	query := `
		SELECT
			enrichment_id::text,
			stock_code,
			status,
			enrichment_data,
			quality_score,
			created_at,
			reviewed_at,
			reviewed_by,
			review_notes
		FROM "enrichment-pending"
		WHERE enrichment_id = $1::uuid
		LIMIT 1
	`

	var (
		id          string
		stockCode   string
		status      string
		dataJSON    []byte
		qualityJSON []byte
		createdAt   pgtype.Timestamptz
		reviewedAt  pgtype.Timestamptz
		reviewedBy  sql.NullString
		reviewNotes sql.NullString
	)

	if err := s.db.QueryRow(ctx, query, enrichmentID).Scan(
		&id,
		&stockCode,
		&status,
		&dataJSON,
		&qualityJSON,
		&createdAt,
		&reviewedAt,
		&reviewedBy,
		&reviewNotes,
	); err != nil {
		return nil, fmt.Errorf("failed to get pending enrichment: %w", err)
	}

	data := &shortsv1alpha1.EnrichmentData{}
	if !isEmptyJSON(dataJSON) {
		if err := protojson.Unmarshal(dataJSON, data); err != nil {
			return nil, fmt.Errorf("failed to unmarshal enrichment data: %w", err)
		}
	}

	quality := &shortsv1alpha1.QualityScore{}
	if !isEmptyJSON(qualityJSON) {
		if err := protojson.Unmarshal(qualityJSON, quality); err != nil {
			return nil, fmt.Errorf("failed to unmarshal quality score: %w", err)
		}
	}

	pending := &shortsv1alpha1.PendingEnrichment{
		EnrichmentId: id,
		StockCode:    stockCode,
		Status:       enrichmentStatusFromDB(status),
		Data:         data,
		QualityScore: quality,
		ReviewedBy:   reviewedBy.String,
		ReviewNotes:  reviewNotes.String,
	}
	if createdAt.Status == pgtype.Present {
		pending.CreatedAt = timestamppb.New(createdAt.Time)
	}
	if reviewedAt.Status == pgtype.Present {
		pending.ReviewedAt = timestamppb.New(reviewedAt.Time)
	}

	return pending, nil
}

func (s *postgresStore) GetPendingEnrichmentByStockCode(stockCode string) (*shortsv1alpha1.PendingEnrichmentSummary, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if stockCode == "" {
		return nil, fmt.Errorf("stockCode is required")
	}

	query := `
		SELECT
			enrichment_id::text,
			stock_code,
			status,
			created_at,
			quality_score
		FROM "enrichment-pending"
		WHERE stock_code = $1 AND status = 'pending_review'
		ORDER BY created_at DESC
		LIMIT 1
	`

	var (
		enrichmentID string
		dbStockCode  string
		status       string
		createdAt    pgtype.Timestamptz
		qualityJSON  []byte
	)

	err := s.db.QueryRow(ctx, query, stockCode).Scan(
		&enrichmentID,
		&dbStockCode,
		&status,
		&createdAt,
		&qualityJSON,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) || errors.Is(err, pgx.ErrNoRows) {
			return nil, nil // No pending enrichment found
		}
		return nil, fmt.Errorf("failed to get pending enrichment by stock code: %w", err)
	}

	quality := &shortsv1alpha1.QualityScore{}
	if !isEmptyJSON(qualityJSON) {
		if err := protojson.Unmarshal(qualityJSON, quality); err != nil {
			return nil, fmt.Errorf("failed to unmarshal quality score: %w", err)
		}
	}

	summary := &shortsv1alpha1.PendingEnrichmentSummary{
		EnrichmentId: enrichmentID,
		StockCode:    dbStockCode,
		Status:       enrichmentStatusFromDB(status),
		QualityScore: quality,
	}
	if createdAt.Status == pgtype.Present {
		summary.CreatedAt = timestamppb.New(createdAt.Time)
	}

	return summary, nil
}

func (s *postgresStore) ReviewEnrichment(enrichmentID string, approve bool, reviewedBy, reviewNotes string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if enrichmentID == "" {
		return fmt.Errorf("enrichmentID is required")
	}

	newStatus := "rejected"
	if approve {
		newStatus = "approved"
	}

	query := `
		UPDATE "enrichment-pending"
		SET
			status = $2,
			reviewed_at = CURRENT_TIMESTAMP,
			reviewed_by = $3,
			review_notes = $4
		WHERE enrichment_id = $1::uuid
	`
	result, err := s.db.Exec(ctx, query, enrichmentID, newStatus, reviewedBy, reviewNotes)
	if err != nil {
		return fmt.Errorf("failed to review enrichment: %w", err)
	}
	if result.RowsAffected() == 0 {
		return fmt.Errorf("pending enrichment not found: %s", enrichmentID)
	}
	return nil
}

func (s *postgresStore) ApplyEnrichment(stockCode string, data *shortsv1alpha1.EnrichmentData) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if stockCode == "" {
		return fmt.Errorf("stockCode is required")
	}
	if data == nil {
		return fmt.Errorf("enrichment data is required")
	}

	// Convert nested proto messages to the DB JSON shape expected by existing parsers.
	keyPeople := make([]dbPerson, 0, len(data.KeyPeople))
	for _, person := range data.KeyPeople {
		if person == nil {
			continue
		}
		keyPeople = append(keyPeople, dbPerson{
			Name:        person.Name,
			Role:        person.Role,
			Bio:         person.Bio,
			ImageURL:    person.ImageUrl,
			ImageGCSURL: person.ImageGcsUrl,
			LinkedInURL: person.LinkedinUrl,
			SourceURL:   person.SourceUrl,
			SourceType:  person.SourceType,
		})
	}
	keyPeopleJSON, err := json.Marshal(keyPeople)
	if err != nil {
		return fmt.Errorf("failed to marshal key_people: %w", err)
	}
	log.Debugf("ApplyEnrichment %s: key_people JSON (%d bytes): %s", stockCode, len(keyPeopleJSON), string(keyPeopleJSON))

	reports := make([]dbFinancialReport, 0, len(data.FinancialReports))
	for _, report := range data.FinancialReports {
		if report == nil {
			continue
		}
		reports = append(reports, dbFinancialReport{
			URL:    report.Url,
			Title:  report.Title,
			Type:   report.Type,
			Date:   report.Date,
			Source: report.Source,
			GCSURL: report.GcsUrl,
		})
	}
	reportsJSON, err := json.Marshal(reports)
	if err != nil {
		return fmt.Errorf("failed to marshal financial_reports: %w", err)
	}
	log.Debugf("ApplyEnrichment %s: financial_reports JSON (%d bytes)", stockCode, len(reportsJSON))

	var links dbSocialMediaLinks
	if data.SocialMediaLinks != nil {
		if data.SocialMediaLinks.Twitter != "" {
			v := data.SocialMediaLinks.Twitter
			links.Twitter = &v
		}
		if data.SocialMediaLinks.Linkedin != "" {
			v := data.SocialMediaLinks.Linkedin
			links.LinkedIn = &v
		}
		if data.SocialMediaLinks.Facebook != "" {
			v := data.SocialMediaLinks.Facebook
			links.Facebook = &v
		}
		if data.SocialMediaLinks.Youtube != "" {
			v := data.SocialMediaLinks.Youtube
			links.YouTube = &v
		}
		if data.SocialMediaLinks.Website != "" {
			v := data.SocialMediaLinks.Website
			links.Website = &v
		}
	}
	socialLinksJSON, err := json.Marshal(links)
	if err != nil {
		return fmt.Errorf("failed to marshal social_media_links: %w", err)
	}
	log.Debugf("ApplyEnrichment %s: social_media_links JSON (%d bytes): %s", stockCode, len(socialLinksJSON), string(socialLinksJSON))
	log.Debugf("ApplyEnrichment %s: tags=%v, risk_factors=%v", stockCode, data.Tags, data.RiskFactors)

	enhancedSummary := sql.NullString{String: data.EnhancedSummary, Valid: data.EnhancedSummary != ""}
	companyHistory := sql.NullString{String: data.CompanyHistory, Valid: data.CompanyHistory != ""}
	competitiveAdvantages := sql.NullString{String: data.CompetitiveAdvantages, Valid: data.CompetitiveAdvantages != ""}
	recentDevelopments := sql.NullString{String: data.RecentDevelopments, Valid: data.RecentDevelopments != ""}

	// Convert risk_factors []string to JSON string for TEXT column storage
	var riskFactorsJSON sql.NullString
	if len(data.RiskFactors) > 0 {
		riskFactorsBytes, err := json.Marshal(data.RiskFactors)
		if err != nil {
			return fmt.Errorf("failed to marshal risk_factors: %w", err)
		}
		riskFactorsJSON = sql.NullString{String: string(riskFactorsBytes), Valid: true}
	}

	// Handle logo URLs (only update if provided)
	logoGcsUrl := sql.NullString{String: data.LogoGcsUrl, Valid: data.LogoGcsUrl != ""}
	logoIconGcsUrl := sql.NullString{String: data.LogoIconGcsUrl, Valid: data.LogoIconGcsUrl != ""}
	logoSvgGcsUrl := sql.NullString{String: data.LogoSvgGcsUrl, Valid: data.LogoSvgGcsUrl != ""}
	logoSourceUrl := sql.NullString{String: data.LogoSourceUrl, Valid: data.LogoSourceUrl != ""}
	logoFormat := sql.NullString{String: data.LogoFormat, Valid: data.LogoFormat != ""}

	// Handle discovered website (only update if provided and current website is empty)
	discoveredWebsite := sql.NullString{String: data.DiscoveredWebsite, Valid: data.DiscoveredWebsite != ""}
	if discoveredWebsite.Valid {
		log.Infof("ApplyEnrichment %s: discovered website to apply: %s", stockCode, data.DiscoveredWebsite)
	}

	query := `
		UPDATE "company-metadata"
		SET
			tags = $2,
			enhanced_summary = $3,
			company_history = $4,
			key_people = $5::jsonb,
			financial_reports = $6::jsonb,
			competitive_advantages = $7,
			risk_factors = $8,
			recent_developments = $9,
			social_media_links = $10::jsonb,
			enrichment_status = 'completed',
			enrichment_date = CURRENT_TIMESTAMP,
			enrichment_error = NULL,
			-- Update logo URLs if provided (COALESCE keeps existing value if new is NULL)
			logo_gcs_url = COALESCE($11, logo_gcs_url),
			logo_icon_gcs_url = COALESCE($12, logo_icon_gcs_url),
			logo_svg_gcs_url = COALESCE($13, logo_svg_gcs_url),
			logo_source_url = COALESCE($14, logo_source_url),
			logo_format = COALESCE($15, logo_format),
			-- Also update the legacy gcsUrl field for backward compatibility
			"gcsUrl" = COALESCE($11, "gcsUrl"),
			-- Update website if discovered and current is empty (don't overwrite existing)
			website = CASE 
				WHEN (website IS NULL OR website = '') AND $16::text IS NOT NULL AND $16::text != ''
				THEN $16::text 
				ELSE website 
			END,
			-- Also populate the base summary field with enhanced_summary if summary is empty
			-- This ensures the "About" section always has content after enrichment
			summary = CASE 
				WHEN (summary IS NULL OR summary = '') AND $3::text IS NOT NULL AND $3::text != ''
				THEN $3::text 
				ELSE summary 
			END
		WHERE stock_code = $1
	`

	// Convert []byte to string for PostgreSQL - pgx handles both but string is more explicit
	// This ensures proper encoding and avoids any byte-level issues with jsonb columns
	keyPeopleJSONStr := string(keyPeopleJSON)
	reportsJSONStr := string(reportsJSON)
	socialLinksJSONStr := string(socialLinksJSON)

	result, err := s.db.Exec(
		ctx,
		query,
		stockCode,
		data.Tags,
		enhancedSummary,
		companyHistory,
		keyPeopleJSONStr,
		reportsJSONStr,
		competitiveAdvantages,
		riskFactorsJSON,
		recentDevelopments,
		socialLinksJSONStr,
		logoGcsUrl,
		logoIconGcsUrl,
		logoSvgGcsUrl,
		logoSourceUrl,
		logoFormat,
		discoveredWebsite,
	)
	if err != nil {
		return fmt.Errorf("failed to apply enrichment: %w", err)
	}
	if result.RowsAffected() == 0 {
		return fmt.Errorf("stock not found: %s", stockCode)
	}
	return nil
}

// GetWeeklyReport retrieves a weekly report by its week slug (e.g., "2026-W06")
func (s *postgresStore) GetWeeklyReport(weekSlug string) (*WeeklyReport, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	query := `
		SELECT
			id::text,
			week_slug,
			report_date::text,
			previous_date::text,
			headline,
			summary,
			narrative,
			top_shorted,
			risers,
			fallers,
			industry_breakdown,
			market_stats,
			faqs,
			COALESCE(citations::text, '[]'),
			COALESCE(trend_insights::text, '{}'),
			quality_score,
			llm_model,
			retry_count,
			created_at::text,
			published_at::text
		FROM weekly_reports
		WHERE week_slug = $1
		  AND published_at IS NOT NULL
		LIMIT 1
	`

	var report WeeklyReport
	var industryBreakdown, marketStats, faqs []byte
	var citations, trendInsights []byte
	var qualityScore sql.NullFloat64
	var llmModel, publishedAt sql.NullString

	err := s.db.QueryRow(ctx, query, weekSlug).Scan(
		&report.ID,
		&report.WeekSlug,
		&report.ReportDate,
		&report.PreviousDate,
		&report.Headline,
		&report.Summary,
		&report.Narrative,
		&report.TopShorted,
		&report.Risers,
		&report.Fallers,
		&industryBreakdown,
		&marketStats,
		&faqs,
		&citations,
		&trendInsights,
		&qualityScore,
		&llmModel,
		&report.RetryCount,
		&report.CreatedAt,
		&publishedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil // No report found
		}
		return nil, fmt.Errorf("failed to get weekly report: %w", err)
	}

	report.IndustryBreakdown = industryBreakdown
	report.MarketStats = marketStats
	report.FAQs = faqs
	report.Citations = citations
	report.TrendInsights = trendInsights
	if qualityScore.Valid {
		report.QualityScore = &qualityScore.Float64
	}
	if llmModel.Valid {
		report.LLMModel = &llmModel.String
	}
	if publishedAt.Valid {
		report.PublishedAt = &publishedAt.String
	}

	return &report, nil
}

// GetStockFinancialHighlights fetches extracted financial metrics from financial_report_extractions
func (s *postgresStore) GetStockFinancialHighlights(stockCodes []string, maxPerStock int) (map[string][]FinancialReportHighlight, error) {
	if len(stockCodes) == 0 {
		return nil, nil
	}
	if maxPerStock <= 0 {
		maxPerStock = 2
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `
		SELECT stock_code, report_title, COALESCE(report_type, ''), report_date::text, COALESCE(metrics::text, '{}'), COALESCE(digest, ''), COALESCE(digest_confidence, 0)
		FROM financial_report_extractions
		WHERE stock_code = ANY($1)
		  AND metrics::text != '{}'
		ORDER BY stock_code, report_date DESC
	`

	rows, err := s.db.Query(ctx, query, stockCodes)
	if err != nil {
		return nil, fmt.Errorf("failed to query financial highlights: %w", err)
	}
	defer rows.Close()

	result := make(map[string][]FinancialReportHighlight)
	for rows.Next() {
		var code, title, reportType, reportDate, metricsJSON, digest string
		var confidence float64
		if err := rows.Scan(&code, &title, &reportType, &reportDate, &metricsJSON, &digest, &confidence); err != nil {
			continue
		}

		// Limit per stock
		if len(result[code]) >= maxPerStock {
			continue
		}

		// The trust funnel (plan fundamentals-coverage.md §4.1): ungrounded
		// entries and echoed few-shot examples are dropped, provenance keys
		// stripped. A report left with no metric does not take a slot.
		metrics := parseHighlightMetrics([]byte(metricsJSON))
		if len(metrics) == 0 {
			continue
		}

		result[code] = append(result[code], FinancialReportHighlight{
			ReportTitle: title,
			ReportType:  reportType,
			ReportDate:  reportDate,
			Metrics:     metrics,
			Digest:      digest,
			Confidence:  confidence,
		})
	}

	return result, nil
}

// sanitizeJSONBytes strips NUL bytes and other control characters that
// PostgreSQL's JSONB parser rejects, even though Go's json.Valid accepts them.
func sanitizeJSONBytes(b []byte) []byte {
	s := strings.ReplaceAll(string(b), "\x00", "")
	return []byte(s)
}

func enrichmentStatusToDB(status shortsv1alpha1.EnrichmentStatus) string {
	switch status {
	case shortsv1alpha1.EnrichmentStatus_ENRICHMENT_STATUS_REJECTED:
		return "rejected"
	case shortsv1alpha1.EnrichmentStatus_ENRICHMENT_STATUS_COMPLETED:
		return "approved"
	case shortsv1alpha1.EnrichmentStatus_ENRICHMENT_STATUS_PENDING_REVIEW:
		return "pending_review"
	default:
		return "pending_review"
	}
}

func enrichmentStatusFromDB(status string) shortsv1alpha1.EnrichmentStatus {
	switch strings.ToLower(status) {
	case "pending_review":
		return shortsv1alpha1.EnrichmentStatus_ENRICHMENT_STATUS_PENDING_REVIEW
	case "approved":
		return shortsv1alpha1.EnrichmentStatus_ENRICHMENT_STATUS_COMPLETED
	case "rejected":
		return shortsv1alpha1.EnrichmentStatus_ENRICHMENT_STATUS_REJECTED
	default:
		return shortsv1alpha1.EnrichmentStatus_ENRICHMENT_STATUS_UNSPECIFIED
	}
}

func (s *postgresStore) CreateEnrichmentJob(stockCode string, force bool) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `
		INSERT INTO "enrichment-jobs" (
			stock_code,
			status,
			force
		) VALUES ($1, 'queued', $2)
		RETURNING job_id::text
	`

	var jobID string
	err := s.db.QueryRow(ctx, query, stockCode, force).Scan(&jobID)
	if err != nil {
		return "", fmt.Errorf("failed to create enrichment job: %w", err)
	}

	return jobID, nil
}

func (s *postgresStore) GetActiveEnrichmentJobByStockCode(stockCode string) (*shortsv1alpha1.EnrichmentJob, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `
		SELECT
			job_id::text,
			stock_code,
			status,
			priority,
			force,
			created_at,
			started_at,
			completed_at,
			error_message,
			enrichment_id::text
		FROM "enrichment-jobs"
		WHERE stock_code = $1 AND status IN ('queued', 'processing')
		ORDER BY created_at DESC
		LIMIT 1
	`

	var (
		dbJobID      string
		dbStockCode  string
		status       string
		priority     int32
		force        bool
		createdAt    pgtype.Timestamptz
		startedAt    pgtype.Timestamptz
		completedAt  pgtype.Timestamptz
		errorMessage sql.NullString
		enrichmentID sql.NullString
	)

	err := s.db.QueryRow(ctx, query, stockCode).Scan(
		&dbJobID,
		&dbStockCode,
		&status,
		&priority,
		&force,
		&createdAt,
		&startedAt,
		&completedAt,
		&errorMessage,
		&enrichmentID,
	)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil // No active job
		}
		return nil, fmt.Errorf("failed to get active enrichment job: %w", err)
	}

	job := &shortsv1alpha1.EnrichmentJob{
		JobId:     dbJobID,
		StockCode: dbStockCode,
		Status:    enrichmentJobStatusFromDB(status),
		Priority:  priority,
		Force:     force,
	}

	if createdAt.Status == pgtype.Present {
		job.CreatedAt = timestamppb.New(createdAt.Time)
	}
	if startedAt.Status == pgtype.Present {
		job.StartedAt = timestamppb.New(startedAt.Time)
	}
	if completedAt.Status == pgtype.Present {
		job.CompletedAt = timestamppb.New(completedAt.Time)
	}
	if errorMessage.Valid {
		job.ErrorMessage = errorMessage.String
	}
	if enrichmentID.Valid {
		job.EnrichmentId = enrichmentID.String
	}

	return job, nil
}

func (s *postgresStore) GetEnrichmentJob(jobID string) (*shortsv1alpha1.EnrichmentJob, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `
		SELECT
			job_id::text,
			stock_code,
			status,
			priority,
			force,
			created_at,
			started_at,
			completed_at,
			error_message,
			enrichment_id::text
		FROM "enrichment-jobs"
		WHERE job_id = $1::uuid
		LIMIT 1
	`

	var (
		dbJobID      string
		stockCode    string
		status       string
		priority     int32
		force        bool
		createdAt    pgtype.Timestamptz
		startedAt    pgtype.Timestamptz
		completedAt  pgtype.Timestamptz
		errorMessage sql.NullString
		enrichmentID sql.NullString
	)

	err := s.db.QueryRow(ctx, query, jobID).Scan(
		&dbJobID,
		&stockCode,
		&status,
		&priority,
		&force,
		&createdAt,
		&startedAt,
		&completedAt,
		&errorMessage,
		&enrichmentID,
	)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("enrichment job not found: %s", jobID)
		}
		return nil, fmt.Errorf("failed to get enrichment job: %w", err)
	}

	job := &shortsv1alpha1.EnrichmentJob{
		JobId:     dbJobID,
		StockCode: stockCode,
		Status:    enrichmentJobStatusFromDB(status),
		Priority:  priority,
		Force:     force,
	}

	if createdAt.Status == pgtype.Present {
		job.CreatedAt = timestamppb.New(createdAt.Time)
	}
	if startedAt.Status == pgtype.Present {
		job.StartedAt = timestamppb.New(startedAt.Time)
	}
	if completedAt.Status == pgtype.Present {
		job.CompletedAt = timestamppb.New(completedAt.Time)
	}
	if errorMessage.Valid {
		job.ErrorMessage = errorMessage.String
	}
	if enrichmentID.Valid {
		job.EnrichmentId = enrichmentID.String
	}

	return job, nil
}

// UpdateEnrichmentJobStatus updates the status of an enrichment job with retry logic.
// This function will retry up to 5 times with exponential backoff to ensure the status
// is always updated, preventing jobs from getting stuck in processing.
func (s *postgresStore) UpdateEnrichmentJobStatus(jobID string, status shortsv1alpha1.EnrichmentJobStatus, enrichmentID *string, errorMsg *string) error {
	const maxRetries = 5
	const initialBackoff = 100 * time.Millisecond
	const maxBackoff = 5 * time.Second

	dbStatus := enrichmentJobStatusToDB(status)
	now := time.Now()

	var query string
	var args []any

	switch status {
	case shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_PROCESSING:
		query = `
			UPDATE "enrichment-jobs"
			SET status = $1, started_at = $2
			WHERE job_id = $3::uuid
		`
		args = []any{dbStatus, now, jobID}
	case shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_COMPLETED:
		// Handle enrichment_id - use NULL if empty, otherwise cast to UUID
		if enrichmentID != nil && *enrichmentID != "" {
			query = `
				UPDATE "enrichment-jobs"
				SET status = $1, completed_at = $2, enrichment_id = $3::uuid
				WHERE job_id = $4::uuid
			`
			args = []any{dbStatus, now, *enrichmentID, jobID}
		} else {
			query = `
				UPDATE "enrichment-jobs"
				SET status = $1, completed_at = $2
				WHERE job_id = $3::uuid
			`
			args = []any{dbStatus, now, jobID}
		}
	case shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_FAILED:
		query = `
			UPDATE "enrichment-jobs"
			SET status = $1, completed_at = $2, error_message = $3
			WHERE job_id = $4::uuid
		`
		errMsg := ""
		if errorMsg != nil {
			errMsg = *errorMsg
		}
		args = []any{dbStatus, now, errMsg, jobID}
	default:
		query = `
			UPDATE "enrichment-jobs"
			SET status = $1
			WHERE job_id = $2::uuid
		`
		args = []any{dbStatus, jobID}
	}

	var lastErr error
	backoff := initialBackoff

	for attempt := range maxRetries {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)

		_, err := s.db.Exec(ctx, query, args...)
		cancel()

		if err == nil {
			// Success - status updated
			return nil
		}

		lastErr = err

		// Don't retry on the last attempt
		if attempt < maxRetries-1 {
			// Exponential backoff with jitter
			time.Sleep(backoff)
			backoff = min(time.Duration(float64(backoff)*2.0), maxBackoff)

			log.Warnf("Failed to update enrichment job %s status to %s (attempt %d/%d), retrying: %v",
				jobID, dbStatus, attempt+1, maxRetries, err)
		}
	}

	// All retries failed - this is a critical error
	return fmt.Errorf("failed to update enrichment job status after %d attempts: %w", maxRetries, lastErr)
}

func (s *postgresStore) ListEnrichmentJobs(limit, offset int32, status *shortsv1alpha1.EnrichmentJobStatus) ([]*shortsv1alpha1.EnrichmentJob, int32, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if limit <= 0 {
		limit = 100
	}
	if limit > 1000 {
		limit = 1000
	}
	if offset < 0 {
		offset = 0
	}

	baseQuery := `
		SELECT
			job_id::text,
			stock_code,
			status,
			priority,
			force,
			created_at,
			started_at,
			completed_at,
			error_message,
			enrichment_id::text
		FROM "enrichment-jobs"
	`
	whereClause := ""
	args := []any{limit, offset}
	argIdx := 3

	if status != nil {
		whereClause = fmt.Sprintf(" WHERE status = $%d", argIdx)
		args = append(args, enrichmentJobStatusToDB(*status))
		// argIdx is only used for the WHERE clause formatting above
	}

	query := baseQuery + whereClause + `
		ORDER BY created_at DESC
		LIMIT $1 OFFSET $2
	`

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list enrichment jobs: %w", err)
	}
	defer rows.Close()

	var jobs []*shortsv1alpha1.EnrichmentJob
	for rows.Next() {
		var (
			jobID        string
			stockCode    string
			dbStatus     string
			priority     int32
			force        bool
			createdAt    pgtype.Timestamptz
			startedAt    pgtype.Timestamptz
			completedAt  pgtype.Timestamptz
			errorMessage sql.NullString
			enrichmentID sql.NullString
		)

		err := rows.Scan(
			&jobID,
			&stockCode,
			&dbStatus,
			&priority,
			&force,
			&createdAt,
			&startedAt,
			&completedAt,
			&errorMessage,
			&enrichmentID,
		)
		if err != nil {
			return nil, 0, fmt.Errorf("failed to scan enrichment job: %w", err)
		}

		job := &shortsv1alpha1.EnrichmentJob{
			JobId:     jobID,
			StockCode: stockCode,
			Status:    enrichmentJobStatusFromDB(dbStatus),
			Priority:  priority,
			Force:     force,
		}

		if createdAt.Status == pgtype.Present {
			job.CreatedAt = timestamppb.New(createdAt.Time)
		}
		if startedAt.Status == pgtype.Present {
			job.StartedAt = timestamppb.New(startedAt.Time)
		}
		if completedAt.Status == pgtype.Present {
			job.CompletedAt = timestamppb.New(completedAt.Time)
		}
		if errorMessage.Valid {
			job.ErrorMessage = errorMessage.String
		}
		if enrichmentID.Valid {
			job.EnrichmentId = enrichmentID.String
		}

		jobs = append(jobs, job)
	}

	// Get total count. Build a count-specific WHERE clause with its own $1
	// placeholder: the main query reserves $1/$2 for LIMIT/OFFSET so its
	// whereClause references $3, and reusing it here (with a single bound arg)
	// would error "there is no parameter $3" and silently zero the total.
	countQuery := `SELECT COUNT(*) FROM "enrichment-jobs"`
	var countArgs []any
	if status != nil {
		countQuery += " WHERE status = $1"
		countArgs = append(countArgs, enrichmentJobStatusToDB(*status))
	}
	var totalCount int32
	if len(countArgs) > 0 {
		err = s.db.QueryRow(ctx, countQuery, countArgs...).Scan(&totalCount)
	} else {
		err = s.db.QueryRow(ctx, countQuery).Scan(&totalCount)
	}
	if err != nil {
		log.Errorf("ListEnrichmentJobs count query failed: %v", err)
		return jobs, int32(len(jobs)), nil // Fall back to partial count
	}

	return jobs, totalCount, nil
}

func (s *postgresStore) ResetStuckJobs(stuckThresholdMinutes int) (int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Reset jobs that have been in "processing" status for more than the threshold
	query := `
		UPDATE "enrichment-jobs"
		SET status = 'queued', started_at = NULL, error_message = $1
		WHERE status = 'processing'
		  AND started_at IS NOT NULL
		  AND started_at < NOW() - INTERVAL '1 minute' * $2
		RETURNING job_id
	`
	errorMsg := fmt.Sprintf("Job was stuck in processing for > %d minutes, reset to queued", stuckThresholdMinutes)

	rows, err := s.db.Query(ctx, query, errorMsg, stuckThresholdMinutes)
	if err != nil {
		return 0, fmt.Errorf("failed to reset stuck jobs: %w", err)
	}
	defer rows.Close()

	count := 0
	for rows.Next() {
		count++
	}

	if count > 0 {
		log.Infof("Reset %d stuck enrichment job(s) back to queued", count)
	}

	return count, nil
}

func (s *postgresStore) CleanupOldCompletedJobs(keepPerStock int) (int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Delete old completed jobs, keeping only the keepPerStock most recent per stock
	// Uses a window function to identify which jobs to keep
	query := `
		WITH ranked_jobs AS (
			SELECT 
				job_id,
				ROW_NUMBER() OVER (PARTITION BY stock_code ORDER BY completed_at DESC NULLS LAST, created_at DESC) as rn
			FROM "enrichment-jobs"
			WHERE status = 'completed'
		)
		DELETE FROM "enrichment-jobs"
		WHERE job_id IN (
			SELECT job_id FROM ranked_jobs WHERE rn > $1
		)
		RETURNING job_id
	`

	rows, err := s.db.Query(ctx, query, keepPerStock)
	if err != nil {
		return 0, fmt.Errorf("failed to cleanup old completed jobs: %w", err)
	}
	defer rows.Close()

	count := 0
	for rows.Next() {
		count++
	}

	if count > 0 {
		log.Infof("Cleaned up %d old completed enrichment job(s) (kept %d most recent per stock)", count, keepPerStock)
	}

	return count, nil
}

func enrichmentJobStatusToDB(status shortsv1alpha1.EnrichmentJobStatus) string {
	switch status {
	case shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_QUEUED:
		return "queued"
	case shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_PROCESSING:
		return "processing"
	case shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_COMPLETED:
		return "completed"
	case shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_FAILED:
		return "failed"
	case shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_CANCELLED:
		return "cancelled"
	default:
		return "queued"
	}
}

func enrichmentJobStatusFromDB(status string) shortsv1alpha1.EnrichmentJobStatus {
	switch status {
	case "queued":
		return shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_QUEUED
	case "processing":
		return shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_PROCESSING
	case "completed":
		return shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_COMPLETED
	case "failed":
		return shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_FAILED
	case "cancelled":
		return shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_CANCELLED
	default:
		return shortsv1alpha1.EnrichmentJobStatus_ENRICHMENT_JOB_STATUS_UNSPECIFIED
	}
}

// GetAPISubscription retrieves the API subscription status for a user
func (s *postgresStore) GetAPISubscription(userID string) (*APISubscription, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	query := `
		SELECT user_id, user_email, COALESCE(stripe_customer_id, ''), COALESCE(stripe_subscription_id, ''),
		       status, tier, current_period_start::text, current_period_end::text, past_due_since::text, cancel_at_period_end
		FROM api_subscriptions
		WHERE user_id = $1
	`

	var sub APISubscription
	var periodStart, periodEnd, pastDueSince *string

	err := s.db.QueryRow(ctx, query, userID).Scan(
		&sub.UserID,
		&sub.UserEmail,
		&sub.StripeCustomerID,
		&sub.StripeSubscriptionID,
		&sub.Status,
		&sub.Tier,
		&periodStart,
		&periodEnd,
		&pastDueSince,
		&sub.CancelAtPeriodEnd,
	)

	if err != nil {
		if err.Error() == "no rows in result set" {
			// No subscription found, return nil (free tier)
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get subscription: %w", err)
	}

	sub.CurrentPeriodStart = periodStart
	sub.CurrentPeriodEnd = periodEnd
	sub.PastDueSince = pastDueSince
	return &sub, nil
}

func (s *postgresStore) GetAPISubscriptionByCustomer(stripeCustomerID string) (*APISubscription, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	query := `
		SELECT user_id, user_email, COALESCE(stripe_customer_id, ''), COALESCE(stripe_subscription_id, ''),
		       status, tier, current_period_start::text, current_period_end::text, past_due_since::text, cancel_at_period_end
		FROM api_subscriptions
		WHERE stripe_customer_id = $1
	`

	var sub APISubscription
	var periodStart, periodEnd, pastDueSince *string

	err := s.db.QueryRow(ctx, query, stripeCustomerID).Scan(
		&sub.UserID,
		&sub.UserEmail,
		&sub.StripeCustomerID,
		&sub.StripeSubscriptionID,
		&sub.Status,
		&sub.Tier,
		&periodStart,
		&periodEnd,
		&pastDueSince,
		&sub.CancelAtPeriodEnd,
	)

	if err != nil {
		if err.Error() == "no rows in result set" {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get subscription by customer: %w", err)
	}

	sub.CurrentPeriodStart = periodStart
	sub.CurrentPeriodEnd = periodEnd
	sub.PastDueSince = pastDueSince
	return &sub, nil
}

// upsertAPISubscriptionSQL writes a user's row from a read of Stripe. It runs on
// routine events (renewals, the daily reconcile) as well as at checkout, so it
// never NULLs a period it was not given.
//
// A NULL period means "not known here", not "none". The checkout write never
// carries a period, so the period columns keep the last known value until the
// update that follows lands the true one.
const upsertAPISubscriptionSQL = `
	INSERT INTO api_subscriptions (
		user_id, user_email, stripe_customer_id, stripe_subscription_id,
		status, tier, current_period_start, current_period_end, cancel_at_period_end
	) VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, $9)
	ON CONFLICT (user_id) DO UPDATE SET
		stripe_customer_id = EXCLUDED.stripe_customer_id,
		stripe_subscription_id = EXCLUDED.stripe_subscription_id,
		status = EXCLUDED.status,
		tier = EXCLUDED.tier,
		current_period_start = COALESCE(EXCLUDED.current_period_start, api_subscriptions.current_period_start),
		current_period_end = COALESCE(EXCLUDED.current_period_end, api_subscriptions.current_period_end),
		cancel_at_period_end = EXCLUDED.cancel_at_period_end,
		updated_at = CURRENT_TIMESTAMP
`

// otherUserSubscriptionSQL finds the row that already holds a Stripe customer under
// another user id. FOR UPDATE keeps it locked until the transaction ends, so a
// concurrent event for the same customer waits instead of deciding on stale data.
const otherUserSubscriptionSQL = `
	SELECT user_id, COALESCE(stripe_subscription_id, '')
	FROM api_subscriptions
	WHERE stripe_customer_id = $1 AND user_id <> $2
	FOR UPDATE
`

// repointSubscriptionSQL removes the row that another user holds for a customer
// whose subscription has been replaced by a new one. Both the customer and the
// user are named, so it can only ever remove that one row.
const repointSubscriptionSQL = `
	DELETE FROM api_subscriptions
	WHERE stripe_customer_id = $1 AND user_id = $2
`

// UpsertAPISubscription writes the subscription state of a user, in one transaction.
//
// A customer can already hold a row under another user id. An account that is
// deleted and recreated gets a new Firebase uid, and its checkout reuses the Stripe
// customer its email matched. The Stripe subscription id tells the two possible
// events apart:
//
//   - The subscription that row already holds, carried with older metadata (a
//     renewal still naming the old uid). The row belongs to this subscription and
//     is left alone. Deleting it here is how a paying customer silently loses
//     access, so nothing is written at all.
//   - A different subscription. A new checkout only happens once the old
//     subscription has ended (the web refuses a second checkout while the customer
//     has a live one), so the other row is stale. It is removed, and the upsert
//     writes the new subscription under this user.
//
// A write with no subscription id cannot be told apart from the first case, so it
// is refused rather than allowed to remove another user's row.
func (s *postgresStore) UpsertAPISubscription(sub *APISubscription) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin subscription upsert: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if sub.StripeCustomerID != "" {
		var otherUserID, otherSubscriptionID string
		err = tx.QueryRow(ctx, otherUserSubscriptionSQL, sub.StripeCustomerID, sub.UserID).
			Scan(&otherUserID, &otherSubscriptionID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			// No other user holds this customer, so there is nothing to re-point.
		case err != nil:
			return fmt.Errorf("failed to read subscription for customer: %w", err)
		case sub.StripeSubscriptionID == "":
			return fmt.Errorf("refusing to link customer %s to user %s without a subscription id", sub.StripeCustomerID, sub.UserID)
		case otherSubscriptionID == sub.StripeSubscriptionID:
			log.Infof("subscription already linked to another user; not re-pointing (subscription %s, user %s)", sub.StripeSubscriptionID, sub.UserID)
			return nil
		default:
			if _, err = tx.Exec(ctx, repointSubscriptionSQL, sub.StripeCustomerID, otherUserID); err != nil {
				return fmt.Errorf("failed to re-point subscription: %w", err)
			}
		}
	}

	_, err = tx.Exec(ctx, upsertAPISubscriptionSQL,
		sub.UserID,
		sub.UserEmail,
		sub.StripeCustomerID,
		sub.StripeSubscriptionID,
		sub.Status,
		sub.Tier,
		sub.CurrentPeriodStart,
		sub.CurrentPeriodEnd,
		sub.CancelAtPeriodEnd,
	)
	if err != nil {
		return fmt.Errorf("failed to upsert subscription: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("failed to commit subscription upsert: %w", err)
	}
	return nil
}

// UpdateAPISubscriptionByCustomer applies a Stripe event to the row of a customer.
// The WHERE clause matches on stripe_customer_id, so it reaches every row of that
// customer whatever user id it is keyed under. The schema makes that at most one
// row, because stripe_customer_id is UNIQUE. A customer with no row is a no-op,
// not an error (see the comment in the body).
func (s *postgresStore) UpdateAPISubscriptionByCustomer(stripeCustomerID string, update *APISubscriptionUpdate) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Build dynamic update query based on which fields are set
	setParts := []string{"updated_at = CURRENT_TIMESTAMP"}
	args := []any{}
	argNum := 1

	statusArg := 0
	if update.Status != nil {
		statusArg = argNum
		setParts = append(setParts, fmt.Sprintf("status = $%d", argNum))
		args = append(args, *update.Status)
		argNum++
	}
	if update.Tier != nil {
		setParts = append(setParts, fmt.Sprintf("tier = $%d", argNum))
		args = append(args, *update.Tier)
		argNum++
	}
	if update.CurrentPeriodStart != nil {
		setParts = append(setParts, fmt.Sprintf("current_period_start = $%d::timestamptz", argNum))
		args = append(args, *update.CurrentPeriodStart)
		argNum++
	}
	if update.CurrentPeriodEnd != nil {
		setParts = append(setParts, fmt.Sprintf("current_period_end = $%d::timestamptz", argNum))
		args = append(args, *update.CurrentPeriodEnd)
		argNum++
	}
	if update.CancelAtPeriodEnd != nil {
		setParts = append(setParts, fmt.Sprintf("cancel_at_period_end = $%d", argNum))
		args = append(args, *update.CancelAtPeriodEnd)
		argNum++
	}
	// The row names the subscription its state describes. Without this write the
	// id stays whatever the first checkout put there, and a row can keep naming a
	// subscription that has ended while its state follows the customer's current one.
	if update.StripeSubscriptionID != nil && *update.StripeSubscriptionID != "" {
		setParts = append(setParts, fmt.Sprintf("stripe_subscription_id = $%d", argNum))
		args = append(args, *update.StripeSubscriptionID)
		argNum++
	}

	// The past-due run's start. Set in the same statement as the status, so it reads the
	// row's OLD status: a row already past_due keeps its start, the first past_due
	// write starts it (from the invoice's failure time, else now), and any other status
	// clears it. A write with no status leaves it alone.
	if statusArg > 0 {
		pastDueArg := argNum
		args = append(args, update.PastDueSince)
		argNum++
		setParts = append(setParts, fmt.Sprintf(
			"past_due_since = CASE WHEN $%d = 'past_due' THEN "+
				"CASE WHEN api_subscriptions.status = 'past_due' AND api_subscriptions.past_due_since IS NOT NULL "+
				"THEN api_subscriptions.past_due_since "+
				"ELSE COALESCE($%d::timestamptz, CURRENT_TIMESTAMP) END "+
				"ELSE NULL END",
			statusArg, pastDueArg))
	}

	// Add customer ID as the last argument
	args = append(args, stripeCustomerID)

	query := fmt.Sprintf(`
		UPDATE api_subscriptions
		SET %s
		WHERE stripe_customer_id = $%d
	`, strings.Join(setParts, ", "), argNum)

	result, err := s.db.Exec(ctx, query, args...)
	if err != nil {
		return fmt.Errorf("failed to update subscription: %w", err)
	}

	// Don't treat "no rows affected" as an error - the subscription record
	// might not exist yet (checkout.session.completed will create it)
	if result.RowsAffected() == 0 {
		// Log but don't fail - this is expected when subscription events arrive
		// before the checkout completion creates the initial record
		return nil
	}

	return nil
}

// GetEnrichmentStats returns enrichment coverage statistics from company-metadata and enrichment-pending tables
func (s *postgresStore) GetEnrichmentStats() (*EnrichmentStats, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `
		SELECT
			COUNT(*) AS total_stocks,
			COUNT(*) FILTER (WHERE COALESCE(enrichment_status, '') = 'completed') AS enriched,
			COUNT(*) FILTER (WHERE COALESCE(enrichment_status, '') = 'failed') AS failed,
			COUNT(*) FILTER (WHERE COALESCE(enrichment_status, '') NOT IN ('completed', 'failed') OR enrichment_status IS NULL) AS unenriched
		FROM "company-metadata"
	`

	var totalStocks, enriched, failed, unenriched int
	err := s.db.QueryRow(ctx, query).Scan(&totalStocks, &enriched, &failed, &unenriched)
	if err != nil {
		return nil, fmt.Errorf("failed to get enrichment stats: %w", err)
	}

	// Count pending reviews from the enrichment-pending table
	pendingQuery := `SELECT COUNT(*) FROM "enrichment-pending" WHERE status = 'pending_review'`
	var pendingReview int
	err = s.db.QueryRow(ctx, pendingQuery).Scan(&pendingReview)
	if err != nil {
		// Non-fatal - table might not exist in dev
		pendingReview = 0
	}

	var coveragePercent float64
	if totalStocks > 0 {
		coveragePercent = float64(enriched) / float64(totalStocks) * 100
	}

	return &EnrichmentStats{
		TotalStocks:     totalStocks,
		Enriched:        enriched,
		PendingReview:   pendingReview,
		Failed:          failed,
		Unenriched:      unenriched,
		CoveragePercent: coveragePercent,
	}, nil
}

// GetStocksForPeopleEnrichment returns stocks that have completed enrichment with
// key_people data but have not yet had person-level enrichment (images/LinkedIn).
func (s *postgresStore) GetStocksForPeopleEnrichment(limit int) ([]StockPeopleBackfillRow, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `
		SELECT stock_code, COALESCE(company_name, ''), key_people
		FROM "company-metadata"
		WHERE enrichment_status = 'completed'
		  AND key_people IS NOT NULL
		  AND key_people != '[]'::jsonb
		  AND key_people_enriched_at IS NULL
		ORDER BY stock_code
		LIMIT $1
	`

	rows, err := s.db.Query(ctx, query, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to query stocks for people enrichment: %w", err)
	}
	defer rows.Close()

	var results []StockPeopleBackfillRow
	for rows.Next() {
		var row StockPeopleBackfillRow
		if err := rows.Scan(&row.StockCode, &row.CompanyName, &row.KeyPeople); err != nil {
			return nil, fmt.Errorf("failed to scan row: %w", err)
		}
		results = append(results, row)
	}

	return results, rows.Err()
}

// GetStocksForPeopleReenrichment returns stocks that have already been enriched but
// have people missing LinkedIn URLs. Used with --force to add LinkedIn data.
func (s *postgresStore) GetStocksForPeopleReenrichment(limit int, afterStockCode string) ([]StockPeopleBackfillRow, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Find stocks where at least one person in key_people lacks a linkedin_url.
	// afterStockCode enables cursor-based pagination (pass "" for first page).
	query := `
		SELECT stock_code, COALESCE(company_name, ''), key_people
		FROM "company-metadata"
		WHERE enrichment_status = 'completed'
		  AND key_people IS NOT NULL
		  AND key_people != '[]'::jsonb
		  AND stock_code > $2
		  AND EXISTS (
		    SELECT 1 FROM jsonb_array_elements(key_people) AS person
		    WHERE (person->>'linkedin_url' IS NULL OR person->>'linkedin_url' = '')
		      AND (person->>'name' IS NOT NULL AND person->>'name' != '')
		  )
		ORDER BY stock_code
		LIMIT $1
	`

	rows, err := s.db.Query(ctx, query, limit, afterStockCode)
	if err != nil {
		return nil, fmt.Errorf("failed to query stocks for people re-enrichment: %w", err)
	}
	defer rows.Close()

	var results []StockPeopleBackfillRow
	for rows.Next() {
		var row StockPeopleBackfillRow
		if err := rows.Scan(&row.StockCode, &row.CompanyName, &row.KeyPeople); err != nil {
			return nil, fmt.Errorf("failed to scan row: %w", err)
		}
		results = append(results, row)
	}

	return results, rows.Err()
}

// UpdateKeyPeopleEnriched updates the key_people JSONB and sets key_people_enriched_at
func (s *postgresStore) UpdateKeyPeopleEnriched(stockCode string, keyPeopleJSON []byte) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	query := `
		UPDATE "company-metadata"
		SET key_people = $1::jsonb,
		    key_people_enriched_at = NOW()
		WHERE stock_code = $2
	`

	_, err := s.db.Exec(ctx, query, string(keyPeopleJSON), stockCode)
	if err != nil {
		return fmt.Errorf("failed to update key_people for %s: %w", stockCode, err)
	}

	return nil
}

// UpdateKeyPeopleIfEmpty writes key_people ONLY when the served row currently has no
// people (NULL / '[]' / empty array). This backs the §6.5 additive people-only write:
// discovered leadership is served even when the whole-company quality score is below the
// auto-approve gate, but an existing (higher-quality) people list is never clobbered.
// It deliberately does NOT set key_people_enriched_at, leaving person-level photo/LinkedIn
// backfill free to run later. Returns true when a row was actually updated.
func (s *postgresStore) UpdateKeyPeopleIfEmpty(stockCode string, keyPeopleJSON []byte) (bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	query := `
		UPDATE "company-metadata"
		SET key_people = $1::jsonb
		WHERE stock_code = $2
		  AND (
		    key_people IS NULL
		    OR key_people = '[]'::jsonb
		    OR jsonb_typeof(key_people) <> 'array'
		  )
	`

	tag, err := s.db.Exec(ctx, query, string(keyPeopleJSON), stockCode)
	if err != nil {
		return false, fmt.Errorf("failed to conditionally update key_people for %s: %w", stockCode, err)
	}
	return tag.RowsAffected() > 0, nil
}

// GetStocksForImageBackfill returns stocks that have people with LinkedIn URLs but no images.
// Used with --backfill-images to fetch photos from authenticated LinkedIn sessions.
func (s *postgresStore) GetStocksForImageBackfill(limit int, afterStockCode string) ([]StockPeopleBackfillRow, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `
		SELECT stock_code, COALESCE(company_name, ''), key_people
		FROM "company-metadata"
		WHERE enrichment_status = 'completed'
		  AND key_people IS NOT NULL
		  AND key_people != '[]'::jsonb
		  AND stock_code > $2
		  AND EXISTS (
		    SELECT 1 FROM jsonb_array_elements(key_people) AS person
		    WHERE person->>'linkedin_url' IS NOT NULL
		      AND person->>'linkedin_url' != ''
		      AND (person->>'image_gcs_url' IS NULL OR person->>'image_gcs_url' = '')
		      AND (person->>'name' IS NOT NULL AND person->>'name' != '')
		  )
		ORDER BY stock_code
		LIMIT $1
	`

	rows, err := s.db.Query(ctx, query, limit, afterStockCode)
	if err != nil {
		return nil, fmt.Errorf("failed to query stocks for image backfill: %w", err)
	}
	defer rows.Close()

	var results []StockPeopleBackfillRow
	for rows.Next() {
		var row StockPeopleBackfillRow
		if err := rows.Scan(&row.StockCode, &row.CompanyName, &row.KeyPeople); err != nil {
			return nil, fmt.Errorf("failed to scan row: %w", err)
		}
		results = append(results, row)
	}

	return results, rows.Err()
}

// GetStocksForStateExposure returns the top-N companies by market cap that do
// not yet have a state_exposure breakdown. Used by --backfill-state-exposure.
func (s *postgresStore) GetStocksForStateExposure(limit int) ([]StateExposureCandidateRow, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Only columns that exist on BOTH local dev and prod Supabase — prod's
	// company-metadata has no `sector`/`description` columns (schema drift
	// found during the first prod backfill run, 2026-07-21).
	query := `
		SELECT
			stock_code,
			COALESCE(company_name, ''),
			COALESCE(industry, ''),
			COALESCE(summary, '')
		FROM "company-metadata"
		WHERE stock_code IS NOT NULL
		  AND (state_exposure IS NULL OR state_exposure = '[]'::jsonb)
		ORDER BY COALESCE((key_metrics->>'market_cap')::double precision, 0) DESC
		LIMIT $1
	`

	rows, err := s.db.Query(ctx, query, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to query stocks for state exposure: %w", err)
	}
	defer rows.Close()

	var results []StateExposureCandidateRow
	for rows.Next() {
		var row StateExposureCandidateRow
		if err := rows.Scan(&row.StockCode, &row.CompanyName, &row.Industry, &row.Summary); err != nil {
			return nil, fmt.Errorf("failed to scan row: %w", err)
		}
		// Sector/Description intentionally left empty — the exposure prompt
		// treats them as optional context and prod doesn't store them.
		results = append(results, row)
	}

	return results, rows.Err()
}

// UpdateStateExposure writes a validated state_exposure JSONB array for a stock.
func (s *postgresStore) UpdateStateExposure(stockCode string, exposureJSON []byte) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	query := `
		UPDATE "company-metadata"
		SET state_exposure = $1::jsonb
		WHERE stock_code = $2
	`

	_, err := s.db.Exec(ctx, query, string(exposureJSON), stockCode)
	if err != nil {
		return fmt.Errorf("failed to update state_exposure for %s: %w", stockCode, err)
	}

	return nil
}

func (s *postgresStore) UnsubscribeByID(id string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := s.db.Exec(ctx,
		`UPDATE subscriptions SET unsubscribed_at = now()
		 WHERE id = $1 AND unsubscribed_at IS NULL`, id)
	return err
}
