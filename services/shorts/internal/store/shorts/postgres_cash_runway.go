package shorts

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/cashrunway"
	"github.com/jackc/pgx/v5/pgconn"
)

// AppendixCashRunwayFilter narrows results returned by ListLatestAppendixCashRunway.
type AppendixCashRunwayFilter struct {
	StockCode   string
	FormType    string // "", "appendix_4c", or "appendix_5b"
	MaxQuarters *float64
	MinShortPct *float64
	Limit       int
}

// AppendixCashRunwayItem is the latest extracted Appendix 4C or Appendix 5B
// quarterly cash-runway filing for one ASX stock, joined with company metadata
// and latest ASIC short interest.
//
// Pointer fields intentionally omit `omitempty` so missing or N/A figures
// serialize as JSON `null` and are never coerced to 0.
type AppendixCashRunwayItem struct {
	StockCode                string   `json:"stockCode"`
	CompanyName              string   `json:"companyName"`
	Industry                 string   `json:"industry"`
	FormType                 string   `json:"formType"`
	QuarterEndDate           string   `json:"quarterEndDate"`
	AnnouncementDate         string   `json:"announcementDate"`
	AnnouncementHeadline     string   `json:"announcementHeadline"`
	SourceURL                string   `json:"sourceUrl"`
	NetOperatingCashFlowAUD  *float64 `json:"netOperatingCashFlowAud"`
	CashAndEquivalentsAUD    *float64 `json:"cashAndEquivalentsAud"`
	UnusedFinancingAUD       *float64 `json:"unusedFinancingAud"`
	TotalAvailableFundingAUD *float64 `json:"totalAvailableFundingAud"`
	EstimatedQuartersFunding *float64 `json:"estimatedQuartersFunding"`
	IsCashFlowPositive       *bool    `json:"isCashFlowPositive"`
	Currency                 string   `json:"currency"`
	UnitMultiplier           int64    `json:"unitMultiplier"`
	ShortPercent             *float64 `json:"shortPercent"`
}

const listLatestAppendixCashRunwaySQL = `
WITH latest_filings AS (
  SELECT DISTINCT ON (r.stock_code)
    r.stock_code,
    r.form_type,
    r.quarter_end_date,
    r.announcement_date,
    r.announcement_headline,
    r.source_url,
    r.net_operating_cash_flow_aud,
    r.cash_and_equivalents_aud,
    r.unused_financing_aud,
    r.total_available_funding_aud,
    r.estimated_quarters_funding,
    r.is_cash_flow_positive,
    r.currency,
    r.unit_multiplier
  FROM public.appendix_cash_runway r
  WHERE ($1 = '' OR r.stock_code = $1)
    AND ($2 = '' OR r.form_type = $2)
  ORDER BY r.stock_code, r.quarter_end_date DESC, r.announcement_date DESC
)
SELECT
  lf.stock_code,
  COALESCE(NULLIF(TRIM(cm.company_name), ''), lf.stock_code) AS company_name,
  COALESCE(cm.industry, '') AS industry,
  lf.form_type,
  lf.quarter_end_date,
  lf.announcement_date,
  lf.announcement_headline,
  lf.source_url,
  lf.net_operating_cash_flow_aud,
  lf.cash_and_equivalents_aud,
  lf.unused_financing_aud,
  lf.total_available_funding_aud,
  lf.estimated_quarters_funding,
  lf.is_cash_flow_positive,
  lf.currency,
  lf.unit_multiplier,
  ms.current_percent::double precision AS short_percent
FROM latest_filings lf
LEFT JOIN "company-metadata" cm ON cm.stock_code = lf.stock_code
LEFT JOIN mv_top_shorts ms ON ms.product_code = lf.stock_code
WHERE ($3::double precision IS NULL OR (lf.estimated_quarters_funding IS NOT NULL AND lf.estimated_quarters_funding <= $3))
  AND ($4::double precision IS NULL OR (ms.current_percent IS NOT NULL AND ms.current_percent >= $4))
ORDER BY
  lf.estimated_quarters_funding ASC NULLS LAST,
  ms.current_percent DESC NULLS LAST,
  lf.announcement_date DESC,
  lf.stock_code ASC
LIMIT $5`

// ListLatestAppendixCashRunway returns the newest Appendix 4C / 5B filing per
// stock code, joined with mv_top_shorts and company-metadata.
func (s *postgresStore) ListLatestAppendixCashRunway(
	ctx context.Context,
	filter AppendixCashRunwayFilter,
) ([]AppendixCashRunwayItem, error) {
	if s.db == nil {
		return nil, errors.New("cash runway store has no database pool")
	}

	limit := filter.Limit
	if limit <= 0 {
		limit = 100
	}
	if limit > 250 {
		limit = 250
	}

	stockCode := strings.ToUpper(strings.TrimSpace(filter.StockCode))
	formType := strings.ToLower(strings.TrimSpace(filter.FormType))

	rows, err := s.db.Query(
		ctx,
		listLatestAppendixCashRunwaySQL,
		stockCode,
		formType,
		filter.MaxQuarters,
		filter.MinShortPct,
		limit,
	)
	if err != nil {
		var pgErr *pgconn.PgError
		// Gracefully serve an empty feed before migration 000171 is applied.
		if errors.As(err, &pgErr) && pgErr.Code == "42P01" && strings.Contains(pgErr.Message, "appendix_cash_runway") {
			return []AppendixCashRunwayItem{}, nil
		}
		return nil, fmt.Errorf("list latest appendix cash runway: %w", err)
	}
	defer rows.Close()

	items := make([]AppendixCashRunwayItem, 0)
	for rows.Next() {
		var (
			item        AppendixCashRunwayItem
			quarterEnd  time.Time
			announcedOn time.Time
		)
		if err := rows.Scan(
			&item.StockCode,
			&item.CompanyName,
			&item.Industry,
			&item.FormType,
			&quarterEnd,
			&announcedOn,
			&item.AnnouncementHeadline,
			&item.SourceURL,
			&item.NetOperatingCashFlowAUD,
			&item.CashAndEquivalentsAUD,
			&item.UnusedFinancingAUD,
			&item.TotalAvailableFundingAUD,
			&item.EstimatedQuartersFunding,
			&item.IsCashFlowPositive,
			&item.Currency,
			&item.UnitMultiplier,
			&item.ShortPercent,
		); err != nil {
			return nil, fmt.Errorf("scan appendix cash runway row: %w", err)
		}
		if cashrunway.QuarterEndIsPossible(quarterEnd, announcedOn) {
			item.QuarterEndDate = quarterEnd.Format("2006-01-02")
		}
		item.AnnouncementDate = announcedOn.Format("2006-01-02")
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate appendix cash runway rows: %w", err)
	}
	return checkedCashRunway(items, filter.MaxQuarters), nil
}

// checkedCashRunway drops the figures that cannot be right from rows stored before
// the parser checked them, then filters and orders again: the query did both by the
// figures as stored.
func checkedCashRunway(items []AppendixCashRunwayItem, maxQuarters *float64) []AppendixCashRunwayItem {
	out := make([]AppendixCashRunwayItem, 0, len(items))
	for _, item := range items {
		f := cashrunway.Clean(cashrunway.Figures{
			NetOperatingCashFlow:  item.NetOperatingCashFlowAUD,
			CashAndEquivalents:    item.CashAndEquivalentsAUD,
			UnusedFinancing:       item.UnusedFinancingAUD,
			TotalAvailableFunding: item.TotalAvailableFundingAUD,
			QuartersOfFunding:     item.EstimatedQuartersFunding,
			CashFlowPositive:      item.IsCashFlowPositive,
			UnitMultiplier:        item.UnitMultiplier,
		})
		item.NetOperatingCashFlowAUD = f.NetOperatingCashFlow
		item.CashAndEquivalentsAUD = f.CashAndEquivalents
		item.UnusedFinancingAUD = f.UnusedFinancing
		item.TotalAvailableFundingAUD = f.TotalAvailableFunding
		item.EstimatedQuartersFunding = f.QuartersOfFunding
		item.IsCashFlowPositive = f.CashFlowPositive
		if maxQuarters != nil && (f.QuartersOfFunding == nil || *f.QuartersOfFunding > *maxQuarters) {
			continue
		}
		out = append(out, item)
	}
	quarters := func(i int) float64 {
		if q := out[i].EstimatedQuartersFunding; q != nil {
			return *q
		}
		return math.Inf(1)
	}
	sort.SliceStable(out, func(i, j int) bool { return quarters(i) < quarters(j) })
	return out
}
