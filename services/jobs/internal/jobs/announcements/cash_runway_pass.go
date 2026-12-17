package announcements

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// pendingCashRunwayFiling is a stored Appendix 4C or 5B announcement that has
// not yet been extracted into public.appendix_cash_runway.
type pendingCashRunwayFiling struct {
	StockCode        string
	AnnouncementDate string // YYYY-MM-DD
	Headline         string
	URL              string
}

type cashRunwayPassStore interface {
	SelectPendingCashRunway(ctx context.Context, limit int) ([]pendingCashRunwayFiling, error)
	UpsertCashRunway(ctx context.Context, rec *AppendixCashRunwayRecord) error
}

type cashRunwayPassResult struct {
	Selected int
	Parsed   int
	Upserted int
	Skipped  int
	Errors   int
}

const selectPendingCashRunwaySQL = `
SELECT stock_code, to_char(announcement_date, 'YYYY-MM-DD'), headline, pdf_url
FROM (
  SELECT DISTINCT ON (a.pdf_url)
    a.stock_code,
    a.announcement_date,
    a.headline,
    a.pdf_url
  FROM asx_announcements a
  WHERE (a.headline ILIKE '%appendix 4c%' OR a.headline ILIKE '%appendix 5b%')
    AND a.pdf_url IS NOT NULL
    AND a.pdf_url <> ''
    AND NOT EXISTS (
      SELECT 1
      FROM public.appendix_cash_runway r
      WHERE r.stock_code = a.stock_code
        AND r.source_url = a.pdf_url
    )
  ORDER BY a.pdf_url, a.announcement_date DESC, a.stock_code
) pending
ORDER BY announcement_date DESC, stock_code
LIMIT $1
`

type postgresCashRunwayPassStore struct {
	db *pgxpool.Pool
}

func (s *postgresCashRunwayPassStore) SelectPendingCashRunway(ctx context.Context, limit int) ([]pendingCashRunwayFiling, error) {
	rows, err := s.db.Query(ctx, selectPendingCashRunwaySQL, limit)
	if err != nil {
		return nil, fmt.Errorf("select pending cash runway filings: %w", err)
	}
	defer rows.Close()

	var out []pendingCashRunwayFiling
	for rows.Next() {
		var item pendingCashRunwayFiling
		if err := rows.Scan(&item.StockCode, &item.AnnouncementDate, &item.Headline, &item.URL); err != nil {
			return nil, fmt.Errorf("scan pending cash runway filing: %w", err)
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func (s *postgresCashRunwayPassStore) UpsertCashRunway(ctx context.Context, rec *AppendixCashRunwayRecord) error {
	return UpsertAppendixCashRunway(ctx, s.db, rec)
}

// runCashRunwayPass downloads and deterministically parses pending Appendix 4C
// and Appendix 5B PDF announcements into public.appendix_cash_runway.
func runCashRunwayPass(
	ctx context.Context,
	store cashRunwayPassStore,
	fetchText func(context.Context, string) string,
	limit int,
	delay time.Duration,
	dryRun bool,
	logf func(string, ...any),
) (cashRunwayPassResult, error) {
	if limit <= 0 {
		return cashRunwayPassResult{}, nil
	}
	if logf == nil {
		logf = func(string, ...any) {}
	}

	pending, err := store.SelectPendingCashRunway(ctx, limit)
	if err != nil {
		return cashRunwayPassResult{}, err
	}

	res := cashRunwayPassResult{Selected: len(pending)}
	for i, item := range pending {
		if ctx.Err() != nil {
			return res, ctx.Err()
		}
		if i > 0 && delay > 0 {
			timer := time.NewTimer(delay)
			select {
			case <-ctx.Done():
				timer.Stop()
				return res, ctx.Err()
			case <-timer.C:
			}
		}

		formType, ok := ClassifyAppendixCashFlowForm(item.Headline)
		if !ok {
			res.Skipped++
			continue
		}

		text := fetchText(ctx, item.URL)
		if strings.TrimSpace(text) == "" {
			res.Skipped++
			continue
		}

		ext, parseErr := ParseAppendixCashFlowText(text, formType)
		if parseErr != nil || ext == nil || ext.QuarterEndDate == "" {
			res.Skipped++
			continue
		}

		// Require at least one extracted cash/runway signal so malformed PDFs do
		// not store empty placeholder rows.
		if ext.EstimatedQuartersFunding == nil &&
			ext.TotalAvailableFundingAUD == nil &&
			ext.CashAndEquivalentsAUD == nil &&
			ext.NetOperatingCashFlowAUD == nil {
			res.Skipped++
			continue
		}

		res.Parsed++
		rec := &AppendixCashRunwayRecord{
			StockCode:                strings.ToUpper(strings.TrimSpace(item.StockCode)),
			FormType:                 formType,
			QuarterEndDate:           ext.QuarterEndDate,
			AnnouncementDate:         item.AnnouncementDate,
			AnnouncementHeadline:     item.Headline,
			SourceURL:                item.URL,
			NetOperatingCashFlowAUD:  ext.NetOperatingCashFlowAUD,
			CashAndEquivalentsAUD:    ext.CashAndEquivalentsAUD,
			UnusedFinancingAUD:       ext.UnusedFinancingAUD,
			TotalAvailableFundingAUD: ext.TotalAvailableFundingAUD,
			EstimatedQuartersFunding: ext.EstimatedQuartersFunding,
			IsCashFlowPositive:       ext.IsCashFlowPositive,
			Currency:                 ext.Currency,
			UnitMultiplier:           ext.UnitMultiplier,
			ExtractionMethod:         "deterministic_pdf",
		}
		if dryRun {
			logf("[dry-run] cash-runway %s (%s q=%s): funding=%v quarters=%v cf_pos=%v",
				rec.StockCode, rec.FormType, rec.QuarterEndDate,
				rec.TotalAvailableFundingAUD, rec.EstimatedQuartersFunding, rec.IsCashFlowPositive)
			continue
		}
		if err := store.UpsertCashRunway(ctx, rec); err != nil {
			res.Errors++
			logf("cash-runway upsert failed for %s (%s): %v", rec.StockCode, rec.SourceURL, err)
			continue
		}
		res.Upserted++
	}
	return res, nil
}
