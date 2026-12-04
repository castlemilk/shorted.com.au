package main

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"
)

// expiredDispatchPruneBatch bounds each targeted BrandBrain purge request.
const expiredDispatchPruneBatch = 500

// expiredOpenDispatchIDs returns a deterministic snapshot of open jobs whose dispatch TTL
// has lapsed. Callers hold the shared enqueue lock from this read through the targeted prune.
func expiredOpenDispatchIDs(ctx context.Context, pool *pgxpool.Pool) ([]string, error) {
	rows, err := pool.Query(ctx, `SELECT job_id FROM crawl_dispatch
		WHERE closed_at IS NULL AND expires_at <= now() ORDER BY job_id`)
	if err != nil {
		return nil, fmt.Errorf("select expired open dispatches: %w", err)
	}
	defer rows.Close()

	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, fmt.Errorf("scan expired open dispatch: %w", err)
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read expired open dispatches: %w", err)
	}
	return ids, nil
}

// pruneExpiredDispatches deletes only the named pending housing jobs. Batches run
// sequentially so an error preserves the count from earlier successful requests
// and prevents every later batch from running.
func pruneExpiredDispatches(ctx context.Context, client *brandbrainAgentClient, ids []string) (int, error) {
	pruned := 0
	for start := 0; start < len(ids); start += expiredDispatchPruneBatch {
		end := min(start+expiredDispatchPruneBatch, len(ids))
		resp, err := client.purge(ctx, crawlPurgeRequest{
			Kind: "housing", Statuses: []string{"pending"},
			JobIDs: ids[start:end], DryRun: false,
		})
		if err != nil {
			return pruned, fmt.Errorf("expired dispatch purge batch %d-%d: %w", start, end, err)
		}
		pruned += resp.Purged
	}
	return pruned, nil
}
