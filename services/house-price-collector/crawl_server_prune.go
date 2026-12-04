package main

import (
	"context"
	"fmt"
)

// expiredDispatchPruneBatch bounds each targeted BrandBrain purge request.
const expiredDispatchPruneBatch = 500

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
