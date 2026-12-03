package shorts

import (
	"context"
	"fmt"
	"time"
)

// GetDirectorTrades retrieves director trades for a specific stock
func (s *postgresStore) GetDirectorTrades(stockCode string, limit int32) ([]*DirectorTrade, int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	query := `WITH reviewed AS (
			SELECT *
			FROM director_disclosure_changes
			WHERE stock_code = $1
		), combined AS (
			SELECT d.id, d.stock_code, d.director_name, d.trade_type, d.shares_traded,
			       d.price_per_share, d.total_value, d.trade_date, d.announcement_url,
			       ''::text AS security_class, ''::text AS change_description,
			       ''::text AS filing_id, 0 AS form_page
			FROM director_trades d
			WHERE d.stock_code = $1
			  AND NOT EXISTS (
			      SELECT 1
			      FROM reviewed r
			      WHERE r.filing_id = substring(d.announcement_url from '[?&]idsId=([0-9]{8})')
			        AND (
			          d.shares_traded = 0 OR (
			            r.trade_date = d.trade_date AND r.quantity = d.shares_traded
			            AND lower(btrim(r.director_name)) = lower(btrim(d.director_name))
			          )
			        )
			  )
			UNION ALL
			SELECT id, stock_code, director_name, trade_type, quantity,
			       price_per_unit, total_value, trade_date, source_url,
			       security_class, change_description, filing_id, form_page
			FROM reviewed
		)
		SELECT id, stock_code, director_name, trade_type, shares_traded, price_per_share, total_value,
		       trade_date, announcement_url, security_class, change_description, filing_id, form_page, COUNT(*) OVER ()
		FROM combined
		ORDER BY trade_date DESC, id DESC`

	args := []any{stockCode}
	if limit > 0 {
		query += " LIMIT $2"
		args = append(args, limit)
	}

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to query director trades: %w", err)
	}
	defer rows.Close()

	var trades []*DirectorTrade
	var total int
	for rows.Next() {
		t := &DirectorTrade{}
		if err := rows.Scan(
			&t.ID, &t.StockCode, &t.DirectorName, &t.TradeType,
			&t.SharesTraded, &t.PricePerShare, &t.TotalValue,
			&t.TradeDate, &t.AnnouncementURL, &t.SecurityClass, &t.ChangeDescription, &t.FilingID, &t.FormPage, &total,
		); err != nil {
			return nil, 0, fmt.Errorf("failed to scan director trade: %w", err)
		}
		trades = append(trades, t)
	}

	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("error iterating director trade rows: %w", err)
	}

	return trades, total, nil
}
