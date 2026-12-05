package ownership

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
)

// A session-local fixture exercises multiple insert batches, row policies and
// rollback of a replacement that fails after its first batch.
func TestSnapshotReplacementWithRLS(t *testing.T) {
	dsn := os.Getenv("OWNERSHIP_TEST_POSTGRES_URL")
	if dsn == "" {
		t.Skip("set OWNERSHIP_TEST_POSTGRES_URL to a disposable administrator connection")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(dsn)
	require.NoError(t, err)
	cfg.MaxConns = 1
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, `
CREATE TEMP TABLE fund_holding_snapshots (
 id bigint DEFAULT 1, institution_slug text, fund_name text, fund_code text, source_kind text,
 source_url text, as_at date, holdings_total int, holdings_matched int, value_total_aud numeric,
 fetched_at timestamptz, UNIQUE(institution_slug,fund_name,as_at));
CREATE TEMP TABLE fund_holdings (
 snapshot_id bigint, stock_code text, security_name text, units numeric, value_aud numeric,
 weight_pct numeric, match_method text CHECK (match_method='ticker'));
ALTER TABLE pg_temp.fund_holdings ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_holdings ON pg_temp.fund_holdings TO pg_read_all_stats USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON pg_temp.fund_holding_snapshots TO pg_read_all_stats;
GRANT SELECT, INSERT, DELETE ON pg_temp.fund_holdings TO pg_read_all_stats;
SET ROLE pg_read_all_stats;`)
		return err
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	require.NoError(t, err)
	defer pool.Close()
	store := pgStore{db: pool}
	snap := snapshot{InstitutionSlug: "fixture", FundName: "fixture", AsAt: "2000-01-01", Holdings: make([]holding, 257)}
	for i := range snap.Holdings {
		snap.Holdings[i] = holding{Code: "BHP", Match: "ticker"}
	}
	n, err := store.SaveSnapshot(ctx, snap)
	require.NoError(t, err)
	require.Equal(t, 257, n)
	snap.Holdings[256].Match = "invalid"
	_, err = store.SaveSnapshot(ctx, snap)
	require.Error(t, err)
	var count int
	require.NoError(t, pool.QueryRow(ctx, "SELECT count(*) FROM pg_temp.fund_holdings").Scan(&count))
	require.Equal(t, 257, count)
	snap.Holdings = snap.Holdings[:1]
	n, err = store.SaveSnapshot(ctx, snap)
	require.NoError(t, err)
	require.Equal(t, 1, n)
	require.NoError(t, pool.QueryRow(ctx, "SELECT count(*) FROM pg_temp.fund_holdings").Scan(&count))
	require.Equal(t, 1, count)
}
