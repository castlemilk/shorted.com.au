package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/absdata"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type regionalWorker string

const (
	regionalWorkerLocal      regionalWorker = "local"
	regionalWorkerManual     regionalWorker = "manual"
	regionalWorkerBackup     regionalWorker = "remote"
	regionalTransientBackoff                = 2 * time.Hour
)

type regionalReceipt struct {
	LastSuccess       time.Time      `json:"last_success,omitempty"`
	LastLocalSuccess  time.Time      `json:"last_local_success,omitempty"`
	Failure           string         `json:"failure,omitempty"`
	LastRemoteSuccess time.Time      `json:"last_remote_success,omitempty"`
	Worker            regionalWorker `json:"worker,omitempty"`
	RetryAfter        time.Time      `json:"retry_after,omitempty"`
	CooldownUntil     time.Time      `json:"cooldown_until,omitempty"`
}

func runCouncilRegional(ctx context.Context, pool *pgxpool.Pool, worker regionalWorker, statusOnly bool) int {
	return runCouncilRegionalWith(ctx, pool, absdata.NewClient().WithoutRetries(), time.Now, worker, statusOnly)
}

func runCouncilRegionalWith(ctx context.Context, pool *pgxpool.Pool, client *absdata.Client, clock func() time.Time, worker regionalWorker, statusOnly bool) int {
	// Keep the receipt, due decision and writes in the lock's transaction.
	// Transaction-scoped locks also work through the transaction pooler.
	var options pgx.TxOptions
	if statusOnly {
		options.AccessMode = pgx.ReadOnly
		options.IsoLevel = pgx.RepeatableRead
	}
	tx, err := pool.BeginTx(ctx, options)
	if err != nil {
		return regionalOutcome("database_unavailable")
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(cleanup)
	}()
	if !statusOnly {
		var locked bool
		if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0))", regionalSource).Scan(&locked); err != nil {
			return regionalOutcome("lock_error")
		}
		if !locked {
			log.Printf("source=%s status=busy worker=%s", regionalSource, worker)
			return 0
		}
	}

	var fetched time.Time
	var status, detail string
	err = tx.QueryRow(ctx, `SELECT last_fetched_at, status, COALESCE(detail, '')
		FROM house_price_ingest_runs WHERE source = $1`, regionalSource).Scan(&fetched, &status, &detail)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return regionalOutcome("receipt_error")
	}
	var receipt regionalReceipt
	// Legacy manual receipts contain empty detail on success and plain text on failure.
	if strings.HasPrefix(strings.TrimSpace(detail), "{") && json.Unmarshal([]byte(detail), &receipt) != nil {
		return regionalOutcome("receipt_error")
	}
	if status == "ok" && receipt.LastSuccess.IsZero() {
		receipt.LastSuccess = fetched
	}
	now := clock().UTC()
	next := regionalNextCheck(now, receipt, worker)
	if statusOnly || next.After(now) {
		var salePeriod *time.Time
		if err := tx.QueryRow(ctx, `SELECT max(period) FROM lga_series
			WHERE source=$1 AND measure IN ('house_median_price','attached_median_price') AND value > 0`, regionalSource).Scan(&salePeriod); err != nil {
			return regionalOutcome("price_period_unavailable")
		}
		dueStatus := "not_due"
		if !next.After(now) {
			dueStatus = "due"
		}
		log.Printf("source=%s status=%s last_outcome=%s last_failure=%s last_attempt=%s next_check_after=%s last_success=%s last_local_success=%s sale_price_period=%s worker=%s last_worker=%s last_remote_success=%s cooldown_until=%s",
			regionalSource, dueStatus, status, receipt.Failure, regionalTime(fetched), regionalTime(next),
			regionalTime(receipt.LastSuccess), regionalTime(receipt.LastLocalSuccess), regionalPeriod(salePeriod), worker, receipt.Worker, regionalTime(receipt.LastRemoteSuccess), regionalTime(receipt.CooldownUntil))
		return 0
	}

	receipt.Worker = worker
	receipt.RetryAfter = now.Add(regionalTransientBackoff)
	ix, err := loadLGAIndex(ctx, tx)
	if err != nil {
		return recordRegionalFailure(ctx, tx, receipt, "council_index_unavailable")
	}
	rows, err := ingestCouncilRegional(ctx, client, ix)
	if err != nil {
		var response *absdata.StatusError
		if errors.As(err, &response) {
			switch response.Status {
			case http.StatusTooManyRequests:
				receipt.CooldownUntil = regionalRetryAfter(clock().UTC(), response.RetryAfter)
				return recordRegionalFailure(ctx, tx, receipt, "rate_limited")
			case http.StatusForbidden, http.StatusUnauthorized:
				receipt.CooldownUntil = laterOfRegionalTime(clock().UTC().Add(7*24*time.Hour), regionalRetryAfter(clock().UTC(), response.RetryAfter))
				return recordRegionalFailure(ctx, tx, receipt, "access_denied")
			}
		}
		return recordRegionalFailure(ctx, tx, receipt, "source_fetch_failed")
	}

	housePeriod, houseCouncils := regionalPriceCoverage(rows, "house_median_price")
	attachedPeriod, attachedCouncils := regionalPriceCoverage(rows, "attached_median_price")
	if houseCouncils < 450 || attachedCouncils < 300 {
		log.Printf("source=%s status=thin_price_coverage house_councils=%d attached_councils=%d", regionalSource, houseCouncils, attachedCouncils)
		return recordRegionalFailure(ctx, tx, receipt, "thin_price_coverage")
	}
	var oldHouse, oldAttached *time.Time
	err = tx.QueryRow(ctx, `SELECT max(period) FILTER (WHERE measure='house_median_price'),
		max(period) FILTER (WHERE measure='attached_median_price')
		FROM lga_series WHERE source=$1 AND value > 0
		AND measure IN ('house_median_price','attached_median_price')`, regionalSource).Scan(&oldHouse, &oldAttached)
	if err != nil {
		return regionalOutcome("price_period_unavailable")
	}
	if (oldHouse != nil && housePeriod.Before(*oldHouse)) || (oldAttached != nil && attachedPeriod.Before(*oldAttached)) {
		return recordRegionalFailure(ctx, tx, receipt, "stale_price_period")
	}
	salePeriod := laterOfRegionalTime(housePeriod, attachedPeriod)
	n, err := upsertLGASeriesTx(ctx, tx, rows)
	if err != nil {
		return regionalOutcome("write_error")
	}
	period := latestSeriesPeriod(rows)
	completed := clock().UTC()
	receipt.LastSuccess = completed
	receipt.Failure = ""
	receipt.CooldownUntil = time.Time{}
	receipt.RetryAfter = time.Time{}
	switch worker {
	case regionalWorkerLocal:
		receipt.LastLocalSuccess = completed
	case regionalWorkerBackup:
		receipt.LastRemoteSuccess = completed
	}
	if _, err := tx.Exec(ctx, updateRunSQL, regionalSource, period, n, "ok", regionalDetail(receipt)); err != nil || tx.Commit(ctx) != nil {
		return regionalOutcome("commit_error")
	}
	log.Printf("source=%s status=committed sale_price_period=%s max_series_period=%s rows=%d house_price_councils=%d attached_price_councils=%d last_local_success=%s worker=%s last_remote_success=%s", regionalSource, salePeriod.Format(time.DateOnly), period.Format(time.DateOnly), n, houseCouncils, attachedCouncils, regionalTime(receipt.LastLocalSuccess), worker, regionalTime(receipt.LastRemoteSuccess))
	return 0
}

func regionalOutcome(status string) int {
	log.Printf("source=%s status=%s", regionalSource, status)
	return 1
}

func recordRegionalFailure(ctx context.Context, tx pgx.Tx, receipt regionalReceipt, reason string) int {
	receipt.Failure = reason
	if _, err := tx.Exec(ctx, updateRunSQL, regionalSource, nil, 0, "error", regionalDetail(receipt)); err != nil || tx.Commit(ctx) != nil {
		return regionalOutcome("failure_receipt_error")
	}
	log.Printf("source=%s status=%s cooldown_until=%s worker=%s retry_after=%s", regionalSource, reason, regionalTime(receipt.CooldownUntil), receipt.Worker, regionalTime(receipt.RetryAfter))
	return 1
}

func regionalNextCheck(now time.Time, receipt regionalReceipt, worker regionalWorker) time.Time {
	next := regionalNextRun(receipt)
	if worker == regionalWorkerBackup {
		// Leave the full first UTC day to the Mac, including its 04:30 local run.
		eligible := laterOfRegionalTime(now, next).UTC()
		earliest := time.Date(eligible.Year(), eligible.Month(), 2, 0, 0, 0, 0, time.UTC)
		next = laterOfRegionalTime(next, earliest)
	}
	if until, blocked := regionalCloudWindow(laterOfRegionalTime(now, next)); blocked {
		next = laterOfRegionalTime(next, until)
	}
	return next
}

func regionalNextRun(receipt regionalReceipt) time.Time {
	hold := laterOfRegionalTime(receipt.CooldownUntil, receipt.RetryAfter)
	if receipt.LastSuccess.IsZero() {
		return hold
	}
	last := receipt.LastSuccess.UTC()
	next := time.Date(last.Year(), last.Month()+1, 1, 0, 0, 0, 0, time.UTC)
	return laterOfRegionalTime(next, hold)
}

func regionalDetail(receipt regionalReceipt) string {
	body, _ := json.Marshal(receipt)
	return string(body)
}

func regionalTime(t time.Time) string {
	if t.IsZero() {
		return "unknown"
	}
	return t.UTC().Format(time.RFC3339)
}

func regionalPeriod(t *time.Time) string {
	if t == nil {
		return "unknown"
	}
	return t.Format(time.DateOnly)
}

// Monthly Cloud Run starts on the 5th at 16:00 UTC. Avoid its ABS
// activity from the previous day through the next day, including retries.
func regionalCloudWindow(now time.Time) (time.Time, bool) {
	now = now.UTC()
	start := time.Date(now.Year(), now.Month(), 5, 16, 0, 0, 0, time.UTC)
	until := start.Add(24 * time.Hour)
	return until, !now.Before(start.Add(-24*time.Hour)) && now.Before(until)
}

func regionalPriceCoverage(rows []LGASeriesRow, measure string) (time.Time, int) {
	var period time.Time
	for _, row := range rows {
		if row.Measure == measure && row.Value > 0 {
			period = laterOfRegionalTime(period, row.Period)
		}
	}
	councils := make(map[string]struct{})
	for _, row := range rows {
		if row.Measure == measure && row.Value > 0 && row.Period.Equal(period) {
			councils[row.LGACode] = struct{}{}
		}
	}
	return period, len(councils)
}

func regionalRetryAfter(now time.Time, value string) time.Time {
	// Apply a conservative day of host cooldown even when ABS omits a header.
	minimum := now.Add(24 * time.Hour)
	if delta, err := strconv.ParseInt(value, 10, 64); err == nil && delta > 0 {
		// Convert seconds without overflowing time.Duration.
		return laterOfRegionalTime(minimum, time.Unix(now.Unix()+min(delta, 253402300799-now.Unix()), 0).UTC())
	}
	if until, err := http.ParseTime(value); err == nil {
		return laterOfRegionalTime(minimum, until)
	}
	return minimum
}

func laterOfRegionalTime(a, b time.Time) time.Time {
	if b.After(a) {
		return b
	}
	return a
}
