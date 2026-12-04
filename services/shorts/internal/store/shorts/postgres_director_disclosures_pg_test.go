package shorts

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestReviewedDirectorDisclosuresPreserveParcelsAgainstPostgres(t *testing.T) {
	adminURL := os.Getenv("SHORTS_TEST_POSTGRES_URL")
	if adminURL == "" {
		t.Skip("SHORTS_TEST_POSTGRES_URL not set")
	}
	for _, shared := range []string{"supabase", "pooler", ":6543"} {
		if strings.Contains(adminURL, shared) {
			t.Fatalf("refusing a shared or pooled database (%q)", shared)
		}
	}
	ctx := context.Background()
	pool := fundamentalsTestDatabase(t, ctx, adminURL)
	exec := func(query string) {
		t.Helper()
		_, err := pool.Exec(ctx, query)
		require.NoError(t, err)
	}
	exec(readFileT(t, "000024_add_director_trades.up.sql"))
	exec(readFileT(t, "000162_director_disclosure_changes.up.sql"))
	exec(`
		INSERT INTO director_trades (stock_code, director_name, trade_type, shares_traded, trade_date, announcement_url)
		VALUES
		  ('EVN', 'Unknown Director', 'buy', 0, '2026-11-30', 'https://www.asx.com.au/asx?idsId=03172528'),
		  ('EVN', 'Alex Director', 'buy', 100, '2026-11-27', 'https://www.asx.com.au/asx?idsId=03172528'),
		  ('EVN', 'Alex Director', 'buy', 500, '2026-09-10', 'https://www.asx.com.au/asx?idsId=03172528'),
		  ('EVN', 'Other Director', 'sell', 50, '2026-08-05', 'https://www.asx.com.au/asx?idsId=03000000');
		INSERT INTO director_disclosure_changes
		  (id, stock_code, filing_id, form_page, lot_index, director_name, trade_type, change_description, security_class,
		   quantity, trade_date, lodged_on, source_url)
		VALUES
		  ('10000000-0000-0000-0000-000000000001', 'EVN', '03172528', 4, 1, 'Alex Director', 'other',
		   'Rights grant', 'Class A rights', 100, '2026-11-27', '2026-11-30', 'https://announcements.asx.com.au/form.pdf#page=4'),
		  ('10000000-0000-0000-0000-000000000002', 'EVN', '03172528', 4, 2, 'Alex Director', 'other',
		   'Rights grant', 'Class B rights', 100, '2026-11-27', '2026-11-30', 'https://announcements.asx.com.au/form.pdf#page=4');
	`)
	store := &postgresStore{db: pool}
	trades, total, err := store.GetDirectorTrades("EVN", 2)
	require.NoError(t, err)
	require.Equal(t, 4, total)
	require.Len(t, trades, 2)
	require.Equal(t, "Class B rights", trades[0].SecurityClass)
	require.Equal(t, "Class A rights", trades[1].SecurityClass)
	for _, trade := range trades {
		require.Equal(t, "other", trade.TradeType)
		require.Equal(t, "Rights grant", trade.ChangeDescription)
		require.Equal(t, "03172528", trade.FilingID)
		require.EqualValues(t, 4, trade.FormPage)
		require.EqualValues(t, 100, trade.SharesTraded)
	}

	trades, _, err = store.GetDirectorTrades("EVN", 10)
	require.NoError(t, err)
	require.Len(t, trades, 4)
	require.Equal(t, "2026-09-10", trades[2].TradeDate)
	require.Equal(t, "Other Director", trades[3].DirectorName)
}
