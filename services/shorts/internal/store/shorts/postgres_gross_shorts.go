package shorts

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

const (
	defaultGrossShortSalesLimit = 100
	maxGrossShortSalesLimit     = 250
)

// ASXGrossShortSalesFilter narrows ListLatestASXGrossShortSales.
type ASXGrossShortSalesFilter struct {
	StockCode   string
	MinGrossPct *float64
	Limit       int
}

// ASXGrossShortSaleItem represents one ASX T+1 Daily Gross Short Sales record
// joined with company metadata and the latest ASIC T+4 aggregate net short
// position percentage when available.
//
// Pointer fields preserve SQL NULL as JSON null so absent issued capital,
// gross short percentage, or ASIC net short coverage is never coerced to 0.
type ASXGrossShortSaleItem struct {
	ReportDate      string   `json:"reportDate"`
	StockCode       string   `json:"stockCode"`
	CompanyName     string   `json:"companyName"`
	Industry        string   `json:"industry"`
	ProductClass    string   `json:"productClass"`
	GrossShortSales int64    `json:"grossShortSales"`
	IssuedCapital   *int64   `json:"issuedCapital"`
	GrossShortPct   *float64 `json:"grossShortPct"`
	AsicNetShortPct *float64 `json:"asicNetShortPct"`
	AsicReportDate  *string  `json:"asicReportDate"`
	Source          string   `json:"source"`
	SourceURL       string   `json:"sourceUrl,omitempty"`
}

// ASXGrossShortSalesSnapshot holds the latest available ASX T+1 gross short
// sales report date and matching items.
type ASXGrossShortSalesSnapshot struct {
	ReportDate *string                 `json:"reportDate"`
	Items      []ASXGrossShortSaleItem `json:"items"`
}

// ListLatestASXGrossShortSales returns the latest available ASX T+1 gross short
// sales rows joined against mv_top_shorts (ASIC T+4 net short %) and
// "company-metadata" (company name and industry).
//
// When public.asx_gross_short_sales has no rows yet (or before the migration
// lands in a staged rollout), it returns an empty snapshot with ReportDate nil
// instead of an error.
func (s *postgresStore) ListLatestASXGrossShortSales(
	ctx context.Context,
	filter ASXGrossShortSalesFilter,
) (*ASXGrossShortSalesSnapshot, error) {
	if s.db == nil {
		return nil, errors.New("gross short sales store has no database pool")
	}

	queryCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	var latestDate *time.Time
	err := s.db.QueryRow(queryCtx, `SELECT MAX(report_date) FROM public.asx_gross_short_sales`).Scan(&latestDate)
	if err != nil {
		if isUndefinedTableError(err) {
			return &ASXGrossShortSalesSnapshot{
				ReportDate: nil,
				Items:      []ASXGrossShortSaleItem{},
			}, nil
		}
		return nil, fmt.Errorf("list latest asx gross short sales: latest date: %w", err)
	}
	if latestDate == nil {
		return &ASXGrossShortSalesSnapshot{
			ReportDate: nil,
			Items:      []ASXGrossShortSaleItem{},
		}, nil
	}

	limit := clampGrossShortSalesLimit(filter.Limit)
	reportDateStr := latestDate.UTC().Format("2006-01-02")

	conds := []string{"g.report_date = $1"}
	args := []any{*latestDate}

	if code := strings.ToUpper(strings.TrimSpace(filter.StockCode)); code != "" {
		args = append(args, code)
		conds = append(conds, fmt.Sprintf("g.stock_code = $%d", len(args)))
	}
	if filter.MinGrossPct != nil && !math.IsNaN(*filter.MinGrossPct) && !math.IsInf(*filter.MinGrossPct, 0) && *filter.MinGrossPct > 0 {
		args = append(args, *filter.MinGrossPct)
		conds = append(conds, fmt.Sprintf("g.gross_short_pct IS NOT NULL AND g.gross_short_pct >= $%d", len(args)))
	}

	args = append(args, limit)
	limitParam := len(args)

	sql := fmt.Sprintf(`
		SELECT
			g.report_date,
			g.stock_code,
			COALESCE(NULLIF(btrim(cm.company_name), ''), g.company_name, '') AS company_name,
			COALESCE(cm.industry, '') AS industry,
			g.product_class,
			g.gross_short_sales,
			g.issued_capital,
			g.gross_short_pct,
			ts.current_percent AS asic_net_short_pct,
			ts.latest_date AS asic_report_date,
			g.source,
			g.source_url
		FROM public.asx_gross_short_sales g
		LEFT JOIN mv_top_shorts ts ON ts.product_code = g.stock_code
		LEFT JOIN "company-metadata" cm ON cm.stock_code = g.stock_code
		WHERE %s
		ORDER BY g.gross_short_pct DESC NULLS LAST, g.gross_short_sales DESC, g.stock_code ASC
		LIMIT $%d`,
		strings.Join(conds, " AND "),
		limitParam,
	)

	rows, err := s.db.Query(queryCtx, sql, args...)
	if err != nil {
		return nil, fmt.Errorf("list latest asx gross short sales: query: %w", err)
	}
	defer rows.Close()

	items := make([]ASXGrossShortSaleItem, 0)
	for rows.Next() {
		var (
			rowDate    time.Time
			item       ASXGrossShortSaleItem
			asicDate   *time.Time
			issuedCap  *int64
			grossPct   *float64
			asicNetPct *float64
		)
		if err := rows.Scan(
			&rowDate,
			&item.StockCode,
			&item.CompanyName,
			&item.Industry,
			&item.ProductClass,
			&item.GrossShortSales,
			&issuedCap,
			&grossPct,
			&asicNetPct,
			&asicDate,
			&item.Source,
			&item.SourceURL,
		); err != nil {
			return nil, fmt.Errorf("list latest asx gross short sales: scan: %w", err)
		}
		item.ReportDate = rowDate.UTC().Format("2006-01-02")
		if issuedCap != nil && *issuedCap > 0 {
			v := *issuedCap
			item.IssuedCapital = &v
		}
		if item.IssuedCapital != nil && grossPct != nil && !math.IsNaN(*grossPct) && !math.IsInf(*grossPct, 0) {
			v := *grossPct
			item.GrossShortPct = &v
		}
		if asicNetPct != nil && !math.IsNaN(*asicNetPct) && !math.IsInf(*asicNetPct, 0) {
			v := *asicNetPct
			item.AsicNetShortPct = &v
		}
		if asicDate != nil {
			formatted := asicDate.UTC().Format("2006-01-02")
			item.AsicReportDate = &formatted
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list latest asx gross short sales: rows: %w", err)
	}

	return &ASXGrossShortSalesSnapshot{
		ReportDate: &reportDateStr,
		Items:      items,
	}, nil
}

func clampGrossShortSalesLimit(limit int) int {
	if limit <= 0 {
		return defaultGrossShortSalesLimit
	}
	if limit > maxGrossShortSalesLimit {
		return maxGrossShortSalesLimit
	}
	return limit
}

func isUndefinedTableError(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "42P01"
}
