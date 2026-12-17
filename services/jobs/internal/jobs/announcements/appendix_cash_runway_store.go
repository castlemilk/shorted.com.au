package announcements

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// AppendixCashRunwayRecord is a persisted row for public.appendix_cash_runway.
type AppendixCashRunwayRecord struct {
	StockCode                string
	FormType                 string // "appendix_4c" or "appendix_5b"
	QuarterEndDate           string // YYYY-MM-DD
	AnnouncementDate         string // YYYY-MM-DD
	AnnouncementHeadline     string
	SourceURL                string
	NetOperatingCashFlowAUD  *float64
	CashAndEquivalentsAUD    *float64
	UnusedFinancingAUD       *float64
	TotalAvailableFundingAUD *float64
	EstimatedQuartersFunding *float64
	IsCashFlowPositive       *bool
	Currency                 string
	UnitMultiplier           int64
	ExtractionMethod         string
}

const upsertAppendixCashRunwaySQL = `
INSERT INTO public.appendix_cash_runway (
  stock_code,
  form_type,
  quarter_end_date,
  announcement_date,
  announcement_headline,
  source_url,
  net_operating_cash_flow_aud,
  cash_and_equivalents_aud,
  unused_financing_aud,
  total_available_funding_aud,
  estimated_quarters_funding,
  is_cash_flow_positive,
  currency,
  unit_multiplier,
  extraction_method,
  extracted_at
)
VALUES (
  $1,
  $2,
  $3::date,
  $4::date,
  $5,
  $6,
  $7,
  $8,
  $9,
  $10,
  $11,
  $12,
  $13,
  $14,
  $15,
  now()
)
ON CONFLICT (stock_code, form_type, quarter_end_date) DO UPDATE SET
  announcement_date           = EXCLUDED.announcement_date,
  announcement_headline       = EXCLUDED.announcement_headline,
  source_url                  = EXCLUDED.source_url,
  net_operating_cash_flow_aud = EXCLUDED.net_operating_cash_flow_aud,
  cash_and_equivalents_aud    = EXCLUDED.cash_and_equivalents_aud,
  unused_financing_aud        = EXCLUDED.unused_financing_aud,
  total_available_funding_aud = EXCLUDED.total_available_funding_aud,
  estimated_quarters_funding  = EXCLUDED.estimated_quarters_funding,
  is_cash_flow_positive       = EXCLUDED.is_cash_flow_positive,
  currency                    = EXCLUDED.currency,
  unit_multiplier             = EXCLUDED.unit_multiplier,
  extraction_method           = EXCLUDED.extraction_method,
  extracted_at                = now()`

// UpsertAppendixCashRunway idempotently inserts or updates one extracted
// Appendix 4C or Appendix 5B filing keyed by (stock_code, form_type, quarter_end_date).
func UpsertAppendixCashRunway(ctx context.Context, db *pgxpool.Pool, rec *AppendixCashRunwayRecord) error {
	if db == nil {
		return errors.New("appendix cash runway store: database pool is nil")
	}
	if rec == nil {
		return errors.New("appendix cash runway store: record is nil")
	}

	stockCode := strings.ToUpper(strings.TrimSpace(rec.StockCode))
	if stockCode == "" || len(stockCode) > 16 {
		return fmt.Errorf("appendix cash runway store: invalid stock code %q", rec.StockCode)
	}
	if rec.FormType != FormTypeAppendix4C && rec.FormType != FormTypeAppendix5B {
		return fmt.Errorf("appendix cash runway store: invalid form type %q", rec.FormType)
	}
	if strings.TrimSpace(rec.QuarterEndDate) == "" {
		return errors.New("appendix cash runway store: quarter_end_date is required")
	}
	if strings.TrimSpace(rec.AnnouncementDate) == "" {
		return errors.New("appendix cash runway store: announcement_date is required")
	}

	currency := strings.ToUpper(strings.TrimSpace(rec.Currency))
	if currency == "" {
		currency = "AUD"
	}
	multiplier := rec.UnitMultiplier
	if multiplier <= 0 {
		multiplier = 1000
	}
	method := strings.TrimSpace(rec.ExtractionMethod)
	if method == "" {
		method = DefaultExtractionMethod
	}

	_, err := db.Exec(
		ctx,
		upsertAppendixCashRunwaySQL,
		stockCode,
		rec.FormType,
		strings.TrimSpace(rec.QuarterEndDate),
		strings.TrimSpace(rec.AnnouncementDate),
		strings.TrimSpace(rec.AnnouncementHeadline),
		strings.TrimSpace(rec.SourceURL),
		rec.NetOperatingCashFlowAUD,
		rec.CashAndEquivalentsAUD,
		rec.UnusedFinancingAUD,
		rec.TotalAvailableFundingAUD,
		rec.EstimatedQuartersFunding,
		rec.IsCashFlowPositive,
		currency,
		multiplier,
		method,
	)
	if err != nil {
		return fmt.Errorf("upsert appendix cash runway (%s %s %s): %w", stockCode, rec.FormType, rec.QuarterEndDate, err)
	}
	return nil
}
