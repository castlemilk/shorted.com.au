package shorts

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

const (
	defaultRadarLimit = 100
	maxRadarLimit     = 250

	defaultSqueezeMinShortPct = 2.0
	defaultCapitalRaisingDays = 90
	maxCapitalRaisingDays     = 180
)

// SqueezeRadarFilter narrows ListSqueezeRadar.
type SqueezeRadarFilter struct {
	StockCode         string
	MinShortPct       float64
	MinDaysToCover    *float64
	OnlyInsiderBuying bool
	Limit             int
}

// SqueezeRadarItem combines ASIC T+4 aggregate short interest, 20-trading-day
// average volume (Days-to-Cover), recent 90-day Appendix 3Y director buys/sells,
// ASX T+1 gross short flow, and Appendix 4C/5B cash runway when available.
//
// Pointer fields serialize as JSON null when unreported — never coerced to 0.
type SqueezeRadarItem struct {
	StockCode                string   `json:"stockCode"`
	CompanyName              string   `json:"companyName"`
	Industry                 string   `json:"industry"`
	ShortPercent             float64  `json:"shortPercent"`
	ReportedShortPositions   int64    `json:"reportedShortPositions"`
	LatestShortDate          *string  `json:"latestShortDate"`
	AvgDailyVolume20d        *float64 `json:"avgDailyVolume20d"`
	DaysToCover              *float64 `json:"daysToCover"`
	LatestCloseAud           *float64 `json:"latestCloseAud"`
	GrossShortPctT1          *float64 `json:"grossShortPctT1"`
	EstimatedQuartersFunding *float64 `json:"estimatedQuartersFunding"`
	IsCashFlowPositive       *bool    `json:"isCashFlowPositive"`
	InsiderBuys90d           int      `json:"insiderBuys90d"`
	InsiderSells90d          int      `json:"insiderSells90d"`
}

// CapitalRaisingsFilter narrows ListRecentCapitalRaisings.
type CapitalRaisingsFilter struct {
	StockCode   string
	RaisingType string // "", "placement", "spp", "entitlement_offer", "appendix_3b", "trading_halt_raising"
	Days        int
	MinShortPct *float64
	Limit       int
}

// CapitalRaisingItem represents a deterministically classified ASX capital
// raising / dilution announcement joined with ASIC short interest and latest
// Appendix 4C/5B cash runway when available.
type CapitalRaisingItem struct {
	StockCode                string   `json:"stockCode"`
	CompanyName              string   `json:"companyName"`
	Industry                 string   `json:"industry"`
	AnnouncementDate         string   `json:"announcementDate"`
	Headline                 string   `json:"headline"`
	RaisingType              string   `json:"raisingType"`
	IsPriceSensitive         bool     `json:"isPriceSensitive"`
	SourceURL                string   `json:"sourceUrl,omitempty"`
	ShortPercent             *float64 `json:"shortPercent"`
	EstimatedQuartersFunding *float64 `json:"estimatedQuartersFunding"`
	IsCashFlowPositive       *bool    `json:"isCashFlowPositive"`
}

const listSqueezeRadarSQL = `
WITH candidate_shorts AS (
  SELECT
    ts.product_code AS stock_code,
    COALESCE(NULLIF(btrim(ts.company_name), ''), NULLIF(btrim(ts.product_name), ''), ts.product_code) AS company_name,
    COALESCE(ts.industry, '') AS industry,
    ts.current_percent::double precision AS short_percent,
    ROUND(ts.reported_short_positions)::bigint AS reported_short_positions,
    ts.latest_date
  FROM mv_top_shorts ts
  WHERE ts.current_percent >= $1
    AND ts.reported_short_positions > 0
    AND ($2 = '' OR ts.product_code = $2)
),
recent_prices AS (
  SELECT
    sp.stock_code,
    sp.volume,
    sp.close::double precision AS close_price,
    ROW_NUMBER() OVER (PARTITION BY sp.stock_code ORDER BY sp.date DESC) AS rn
  FROM public.stock_prices sp
  JOIN candidate_shorts cs ON cs.stock_code = sp.stock_code
  WHERE sp.date >= CURRENT_DATE - INTERVAL '45 days'
),
volume_stats AS (
  SELECT
    stock_code,
    AVG(CASE WHEN volume > 0 THEN volume::double precision END) AS avg_daily_volume_20d,
    MAX(CASE WHEN rn = 1 THEN close_price END) AS latest_close_aud
  FROM recent_prices
  WHERE rn <= 20
  GROUP BY stock_code
),
insider_90d AS (
  SELECT
    dt.stock_code,
    COUNT(*) FILTER (
      WHERE LOWER(COALESCE(dt.direction, dt.trade_type, '')) IN ('buy', 'bought', 'acquired', 'on_market_purchase', 'purchase')
    )::int AS buys_90d,
    COUNT(*) FILTER (
      WHERE LOWER(COALESCE(dt.direction, dt.trade_type, '')) IN ('sell', 'sold', 'disposed', 'on_market_sale', 'sale')
    )::int AS sells_90d
  FROM public.director_trades dt
  JOIN candidate_shorts cs ON cs.stock_code = dt.stock_code
  WHERE dt.trade_date >= CURRENT_DATE - INTERVAL '90 days'
  GROUP BY dt.stock_code
),
latest_gross_date AS (
  SELECT MAX(report_date) AS max_date FROM public.asx_gross_short_sales
),
latest_gross AS (
  SELECT DISTINCT ON (g.stock_code)
    g.stock_code,
    g.gross_short_pct
  FROM public.asx_gross_short_sales g
  JOIN latest_gross_date d ON d.max_date IS NOT NULL AND g.report_date = d.max_date
  ORDER BY g.stock_code, g.gross_short_sales DESC
),
latest_runway AS (
  SELECT DISTINCT ON (r.stock_code)
    r.stock_code,
    r.estimated_quarters_funding,
    r.is_cash_flow_positive
  FROM public.appendix_cash_runway r
  ORDER BY r.stock_code, r.quarter_end_date DESC, r.announcement_date DESC
),
assembled AS (
  SELECT
    cs.stock_code,
    cs.company_name,
    cs.industry,
    cs.short_percent,
    cs.reported_short_positions,
    cs.latest_date,
    vs.avg_daily_volume_20d,
    CASE
      WHEN vs.avg_daily_volume_20d IS NOT NULL AND vs.avg_daily_volume_20d > 0
      THEN cs.reported_short_positions::double precision / vs.avg_daily_volume_20d
      ELSE NULL
    END AS days_to_cover,
    vs.latest_close_aud,
    lg.gross_short_pct AS gross_short_pct_t1,
    lr.estimated_quarters_funding,
    lr.is_cash_flow_positive,
    COALESCE(ins.buys_90d, 0) AS insider_buys_90d,
    COALESCE(ins.sells_90d, 0) AS insider_sells_90d
  FROM candidate_shorts cs
  LEFT JOIN volume_stats vs ON vs.stock_code = cs.stock_code
  LEFT JOIN insider_90d ins ON ins.stock_code = cs.stock_code
  LEFT JOIN latest_gross lg ON lg.stock_code = cs.stock_code
  LEFT JOIN latest_runway lr ON lr.stock_code = cs.stock_code
)
SELECT
  stock_code,
  company_name,
  industry,
  short_percent,
  reported_short_positions,
  latest_date,
  avg_daily_volume_20d,
  days_to_cover,
  latest_close_aud,
  gross_short_pct_t1,
  estimated_quarters_funding,
  is_cash_flow_positive,
  insider_buys_90d,
  insider_sells_90d
FROM assembled
WHERE ($3::double precision IS NULL OR (days_to_cover IS NOT NULL AND days_to_cover >= $3))
  AND ($4::boolean = FALSE OR insider_buys_90d > 0)
ORDER BY days_to_cover DESC NULLS LAST, short_percent DESC, stock_code ASC
LIMIT $5`

// ListSqueezeRadar computes Days-to-Cover, insider buying counts, T+1 gross
// short flow, and cash runway across heavily shorted ASX stocks.
func (s *postgresStore) ListSqueezeRadar(
	ctx context.Context,
	filter SqueezeRadarFilter,
) ([]SqueezeRadarItem, error) {
	if s.db == nil {
		return nil, errors.New("squeeze radar store has no database pool")
	}
	minShort := filter.MinShortPct
	if minShort < 0 || math.IsNaN(minShort) || math.IsInf(minShort, 0) {
		minShort = defaultSqueezeMinShortPct
	}
	limit := clampRadarLimit(filter.Limit)
	stock := strings.ToUpper(strings.TrimSpace(filter.StockCode))

	queryCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()

	rows, err := s.db.Query(
		queryCtx,
		listSqueezeRadarSQL,
		minShort,
		stock,
		filter.MinDaysToCover,
		filter.OnlyInsiderBuying,
		limit,
	)
	if err != nil {
		return nil, fmt.Errorf("list squeeze radar: %w", err)
	}
	defer rows.Close()

	items := make([]SqueezeRadarItem, 0)
	for rows.Next() {
		var (
			item      SqueezeRadarItem
			shortDate *time.Time
			adv       *float64
			dtc       *float64
			closeAud  *float64
			grossT1   *float64
			quarters  *float64
		)
		if err := rows.Scan(
			&item.StockCode,
			&item.CompanyName,
			&item.Industry,
			&item.ShortPercent,
			&item.ReportedShortPositions,
			&shortDate,
			&adv,
			&dtc,
			&closeAud,
			&grossT1,
			&quarters,
			&item.IsCashFlowPositive,
			&item.InsiderBuys90d,
			&item.InsiderSells90d,
		); err != nil {
			return nil, fmt.Errorf("scan squeeze radar row: %w", err)
		}
		if shortDate != nil {
			d := shortDate.UTC().Format("2006-01-02")
			item.LatestShortDate = &d
		}
		item.AvgDailyVolume20d = finiteFloatPtr(adv)
		item.DaysToCover = finiteFloatPtr(dtc)
		item.LatestCloseAud = finiteFloatPtr(closeAud)
		item.GrossShortPctT1 = finiteFloatPtr(grossT1)
		item.EstimatedQuartersFunding = finiteFloatPtr(quarters)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate squeeze radar rows: %w", err)
	}
	return items, nil
}

const listCapitalRaisingsSQL = `
WITH matched_announcements AS (
  SELECT
    a.stock_code,
    a.announcement_date,
    a.headline,
    a.is_price_sensitive,
    COALESCE(a.pdf_url, '') AS source_url,
    CASE
      WHEN a.headline ~* '(share purchase plan|\mSPP\M)' THEN 'spp'
      WHEN a.headline ~* '(entitlement offer|rights issue|\mANREO\M|\mARE[O0]\M|renounceable)' THEN 'entitlement_offer'
      WHEN a.headline ~* '(proposed issue of securities|appendix\s*3b)' THEN 'appendix_3b'
      WHEN a.headline ~* '(trading halt)' AND a.headline ~* '(capital\s+rais|placement|entitlement|equity\s+rais)' THEN 'trading_halt_raising'
      WHEN a.headline ~* '(institutional placement|share placement|capital raising|equity raising|\mplacement\M)' THEN 'placement'
      ELSE ''
    END AS raising_type
  FROM public.asx_announcements a
  WHERE a.is_price_sensitive = true
    AND a.announcement_date >= CURRENT_DATE - ($1::int * INTERVAL '1 day')
    AND ($2 = '' OR a.stock_code = $2)
    AND a.headline ~* '(share purchase plan|\mSPP\M|entitlement offer|rights issue|renounceable|proposed issue of securities|appendix\s*3b|capital raising|equity raising|institutional placement|share placement|\mplacement\M)'
),
latest_runway AS (
  SELECT DISTINCT ON (r.stock_code)
    r.stock_code,
    r.estimated_quarters_funding,
    r.is_cash_flow_positive
  FROM public.appendix_cash_runway r
  ORDER BY r.stock_code, r.quarter_end_date DESC, r.announcement_date DESC
)
SELECT
  m.stock_code,
  COALESCE(NULLIF(btrim(cm.company_name), ''), m.stock_code) AS company_name,
  COALESCE(cm.industry, '') AS industry,
  m.announcement_date,
  m.headline,
  m.raising_type,
  m.is_price_sensitive,
  m.source_url,
  ts.current_percent::double precision AS short_percent,
  lr.estimated_quarters_funding,
  lr.is_cash_flow_positive
FROM matched_announcements m
LEFT JOIN "company-metadata" cm ON cm.stock_code = m.stock_code
LEFT JOIN mv_top_shorts ts ON ts.product_code = m.stock_code
LEFT JOIN latest_runway lr ON lr.stock_code = m.stock_code
WHERE m.raising_type <> ''
  AND ($3 = '' OR m.raising_type = $3)
  AND ($4::double precision IS NULL OR (ts.current_percent IS NOT NULL AND ts.current_percent >= $4))
ORDER BY m.announcement_date DESC, ts.current_percent DESC NULLS LAST, m.stock_code ASC
LIMIT $5`

// ListRecentCapitalRaisings returns deterministically classified ASX capital
// raising & dilution announcements from public.asx_announcements joined with
// ASIC short interest and Appendix 4C/5B cash runway.
func (s *postgresStore) ListRecentCapitalRaisings(
	ctx context.Context,
	filter CapitalRaisingsFilter,
) ([]CapitalRaisingItem, error) {
	if s.db == nil {
		return nil, errors.New("capital raisings store has no database pool")
	}
	days := filter.Days
	if days <= 0 {
		days = defaultCapitalRaisingDays
	}
	if days > maxCapitalRaisingDays {
		days = maxCapitalRaisingDays
	}
	limit := clampRadarLimit(filter.Limit)
	stock := strings.ToUpper(strings.TrimSpace(filter.StockCode))
	raisingType := strings.ToLower(strings.TrimSpace(filter.RaisingType))

	queryCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()

	rows, err := s.db.Query(
		queryCtx,
		listCapitalRaisingsSQL,
		days,
		stock,
		raisingType,
		filter.MinShortPct,
		limit,
	)
	if err != nil {
		return nil, fmt.Errorf("list recent capital raisings: %w", err)
	}
	defer rows.Close()

	items := make([]CapitalRaisingItem, 0)
	for rows.Next() {
		var (
			item     CapitalRaisingItem
			annDate  time.Time
			shortPct *float64
			quarters *float64
		)
		if err := rows.Scan(
			&item.StockCode,
			&item.CompanyName,
			&item.Industry,
			&annDate,
			&item.Headline,
			&item.RaisingType,
			&item.IsPriceSensitive,
			&item.SourceURL,
			&shortPct,
			&quarters,
			&item.IsCashFlowPositive,
		); err != nil {
			return nil, fmt.Errorf("scan capital raising row: %w", err)
		}
		item.AnnouncementDate = annDate.UTC().Format("2006-01-02")
		item.ShortPercent = finiteFloatPtr(shortPct)
		item.EstimatedQuartersFunding = finiteFloatPtr(quarters)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate capital raising rows: %w", err)
	}
	return items, nil
}

func clampRadarLimit(limit int) int {
	if limit <= 0 {
		return defaultRadarLimit
	}
	if limit > maxRadarLimit {
		return maxRadarLimit
	}
	return limit
}

func finiteFloatPtr(v *float64) *float64 {
	if v == nil || math.IsNaN(*v) || math.IsInf(*v, 0) {
		return nil
	}
	cp := *v
	return &cp
}
