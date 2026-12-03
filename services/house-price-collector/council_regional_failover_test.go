package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/absdata"
	"github.com/jackc/pgx/v5/pgxpool"
)

type regionalTestLog struct {
	mu  sync.Mutex
	out bytes.Buffer
}

func (output *regionalTestLog) Write(data []byte) (int, error) {
	output.mu.Lock()
	defer output.mu.Unlock()
	return output.out.Write(data)
}

func (output *regionalTestLog) String() string {
	output.mu.Lock()
	defer output.mu.Unlock()
	return output.out.String()
}

func regionalTestSlot() time.Time {
	now := time.Now().UTC()
	return time.Date(now.Year(), now.Month(), 15, 12, 0, 0, 0, time.UTC)
}

func regionalFixtureClient(t *testing.T, handler http.HandlerFunc) *absdata.Client {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return absdata.NewClient().WithoutRetries().WithBaseURL(server.URL)
}

func regionalFixtureRun(ctx context.Context, pool *pgxpool.Pool, client *absdata.Client, at time.Time, worker regionalWorker, statusOnly bool) int {
	return runCouncilRegionalWith(ctx, pool, client, func() time.Time { return at }, worker, statusOnly)
}

func regionalTestCounts(t *testing.T, ctx context.Context, pool *pgxpool.Pool, facts, receipts int) {
	t.Helper()
	var recorded, rows int
	if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM lga_series),
		(SELECT count(*) FROM house_price_ingest_runs)`).Scan(&rows, &recorded); err != nil || rows != facts || recorded != receipts {
		t.Fatalf("inconsistent durable state: facts=%d receipts=%d wanted %d/%d err=%v", rows, recorded, facts, receipts, err)
	}
}

func regionalTestReceipt(t *testing.T, ctx context.Context, pool *pgxpool.Pool, wantStatus string, wantRows int) regionalReceipt {
	t.Helper()
	var payload, status string
	var rows int
	if err := pool.QueryRow(ctx, `SELECT detail, status, rows_upserted
		FROM house_price_ingest_runs WHERE source=$1`, regionalSource).Scan(&payload, &status, &rows); err != nil {
		t.Fatal(err)
	}
	if status != wantStatus || rows != wantRows {
		t.Fatalf("receipt status=%s rows=%d; want %s/%d", status, rows, wantStatus, wantRows)
	}
	var result regionalReceipt
	if err := json.Unmarshal([]byte(payload), &result); err != nil {
		t.Fatal(err)
	}
	return result
}

func regionalAwaitResult(t *testing.T, result <-chan int, expected int) {
	t.Helper()
	select {
	case got := <-result:
		if got != expected {
			t.Fatalf("worker exit=%d; want %d", got, expected)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("worker did not return promptly")
	}
}

func TestRegionalTwoWorkersPublishOneReceipt(t *testing.T) {
	for _, winner := range []regionalWorker{regionalWorkerLocal, regionalWorkerBackup} {
		t.Run(string(winner), func(t *testing.T) {
			loser := regionalWorkerBackup
			if winner == regionalWorkerBackup {
				loser = regionalWorkerLocal
			}
			pool, ctx := replaceTestPool(t)
			seedRegionalFixture(t, ctx, pool)
			at := regionalTestSlot()
			entered, release := make(chan struct{}), make(chan struct{})
			var unblock sync.Once
			defer unblock.Do(func() { close(release) })
			var hits atomic.Int32
			client := regionalFixtureClient(t, func(w http.ResponseWriter, _ *http.Request) {
				if hits.Add(1) == 1 {
					close(entered)
					<-release
				}
				writeRegionalFixtureCSV(w)
			})
			first := make(chan int, 1)
			go func() { first <- regionalFixtureRun(ctx, pool, client, at, winner, false) }()
			select {
			case <-entered:
			case <-time.After(5 * time.Second):
				t.Fatal("winner did not reach the ABS fixture")
			}
			second := make(chan int, 1)
			go func() { second <- regionalFixtureRun(ctx, pool, client, at, loser, false) }()
			regionalAwaitResult(t, second, 0)
			// A status-only call must read the committed snapshot even while
			// another executor holds the source lock and is waiting on ABS.
			statusOutput := &regionalTestLog{}
			originalOutput := log.Writer()
			log.SetOutput(statusOutput)
			defer log.SetOutput(originalOutput)
			go func() { second <- regionalFixtureRun(ctx, pool, client, at, loser, true) }()
			regionalAwaitResult(t, second, 0)
			log.SetOutput(originalOutput)
			if receipt := statusOutput.String(); !strings.Contains(receipt, "status=due ") ||
				!strings.Contains(receipt, "last_attempt=unknown") {
				t.Fatalf("status did not read a committed snapshot during the claim: %q", receipt)
			}
			regionalTestCounts(t, ctx, pool, 0, 0)
			unblock.Do(func() { close(release) })
			regionalAwaitResult(t, first, 0)
			regionalTestCounts(t, ctx, pool, 1500, 1)
			got := regionalTestReceipt(t, ctx, pool, "ok", 1500)
			if got.Worker != winner || got.LastLocalSuccess.IsZero() != (winner != regionalWorkerLocal) ||
				got.LastRemoteSuccess.IsZero() != (winner != regionalWorkerBackup) {
				t.Fatalf("wrong winning role or success attribution: %+v", got)
			}
			for _, duplicate := range []regionalWorker{loser, winner, regionalWorkerManual} {
				if regionalFixtureRun(ctx, pool, client, at.Add(time.Hour), duplicate, false) != 0 {
					t.Fatalf("%s duplicate did not skip", duplicate)
				}
			}
			if hits.Load() != 1 || regionalTestReceipt(t, ctx, pool, "ok", 1500) != got {
				t.Fatal("a losing, status-only, or late worker fetched or touched the receipt")
			}
		})
	}
}

func TestRegionalSessionLossBeforeReceiptThenBackupTakeover(t *testing.T) {
	pool, ctx := replaceTestPool(t)
	seedRegionalFixture(t, ctx, pool)
	const application = "shorted-regional-failover-test-holder"
	cfg := pool.Config()
	cfg.ConnConfig.RuntimeParams["application_name"] = application
	holder, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(holder.Close)
	if _, err := pool.Exec(ctx, `
		CREATE FUNCTION pause_regional_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF current_setting('application_name') = 'shorted-regional-failover-test-holder' THEN
				PERFORM pg_sleep(15);
			END IF;
			RETURN NEW;
		END $$;
		CREATE TRIGGER pause_regional_receipt BEFORE INSERT ON house_price_ingest_runs
		FOR EACH ROW EXECUTE FUNCTION pause_regional_receipt();`); err != nil {
		t.Fatal(err)
	}

	var hits atomic.Int32
	client := regionalFixtureClient(t, func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		writeRegionalFixtureCSV(w)
	})
	at := regionalTestSlot()
	first := make(chan int, 1)
	go func() { first <- regionalFixtureRun(ctx, holder, client, at, regionalWorkerLocal, false) }()
	var pid int
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var candidate int
		err := pool.QueryRow(ctx, `SELECT COALESCE(max(pid),0) FROM pg_stat_activity
			WHERE application_name=$1 AND wait_event='PgSleep'`, application).Scan(&candidate)
		if err != nil {
			t.Fatal(err)
		}
		if candidate != 0 {
			pid = candidate
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if pid == 0 {
		t.Fatal("local worker did not reach the blocked receipt write")
	}
	regionalTestCounts(t, ctx, pool, 0, 0)
	if regionalFixtureRun(ctx, pool, client, at, regionalWorkerBackup, false) != 0 || hits.Load() != 1 {
		t.Fatal("backup fetched before the local transaction was lost")
	}
	var terminated bool
	if err := pool.QueryRow(ctx, "SELECT pg_terminate_backend($1, 5000)", pid).Scan(&terminated); err != nil || !terminated {
		t.Fatalf("failed to terminate the lock holder: %v", err)
	}
	regionalAwaitResult(t, first, 1)
	regionalTestCounts(t, ctx, pool, 0, 0)
	if regionalFixtureRun(ctx, pool, client, at, regionalWorkerBackup, false) != 0 || hits.Load() != 2 {
		t.Fatal("backup did not fetch after the lost transaction released its lock")
	}
	regionalTestCounts(t, ctx, pool, 1500, 1)
	got := regionalTestReceipt(t, ctx, pool, "ok", 1500)
	if got.Worker != regionalWorkerBackup || got.LastRemoteSuccess.IsZero() || !got.LastLocalSuccess.IsZero() {
		t.Fatalf("aborted local worker received success attribution: %+v", got)
	}
}

func TestRegionalCrossRoleCooldownAndManualGuards(t *testing.T) {
	for _, scenario := range []struct {
		status  int
		winner  regionalWorker
		wait    time.Duration
		failure string
	}{
		{http.StatusTooManyRequests, regionalWorkerLocal, 48 * time.Hour, "rate_limited"},
		{http.StatusForbidden, regionalWorkerBackup, 7 * 24 * time.Hour, "access_denied"},
	} {
		t.Run(scenario.failure, func(t *testing.T) {
			pool, ctx := replaceTestPool(t)
			seedRegionalFixture(t, ctx, pool)
			var hits atomic.Int32
			client := regionalFixtureClient(t, func(w http.ResponseWriter, _ *http.Request) {
				if hits.Add(1) == 1 {
					if scenario.status == http.StatusTooManyRequests {
						w.Header().Set("Retry-After", "172800")
					}
					w.WriteHeader(scenario.status)
					return
				}
				writeRegionalFixtureCSV(w)
			})
			at := regionalTestSlot()
			if regionalFixtureRun(ctx, pool, client, at, scenario.winner, false) != 1 {
				t.Fatal("provider error did not fail owning worker")
			}
			failed := regionalTestReceipt(t, ctx, pool, "error", 0)
			if failed.Worker != scenario.winner || failed.Failure != scenario.failure ||
				!failed.CooldownUntil.Equal(at.Add(scenario.wait)) {
				t.Fatalf("unexpected persisted cooldown: %+v", failed)
			}
			for _, contender := range []regionalWorker{regionalWorkerLocal, regionalWorkerManual, regionalWorkerBackup} {
				if regionalFixtureRun(ctx, pool, client, at.Add(scenario.wait-time.Second), contender, false) != 0 {
					t.Fatalf("cooldown did not skip %s", contender)
				}
			}
			regionalTestCounts(t, ctx, pool, 0, 1)
			if hits.Load() != 1 || regionalTestReceipt(t, ctx, pool, "error", 0) != failed {
				t.Fatal("a cooldown contender fetched or overwrote the provider failure")
			}
			if regionalFixtureRun(ctx, pool, client, at.Add(scenario.wait), regionalWorkerManual, false) != 0 || hits.Load() != 2 {
				t.Fatal("manual recovery did not run at cooldown expiry")
			}
			ok := regionalTestReceipt(t, ctx, pool, "ok", 1500)
			if ok.Worker != regionalWorkerManual || !ok.LastLocalSuccess.IsZero() || !ok.LastRemoteSuccess.IsZero() ||
				!ok.CooldownUntil.IsZero() || !ok.RetryAfter.IsZero() {
				t.Fatalf("manual recovery stamped a worker success or left a cooldown: %+v", ok)
			}
		})
	}
}

func TestRegionalBackupGraceAndCloudExclusion(t *testing.T) {
	pool, ctx := replaceTestPool(t)
	seedRegionalFixture(t, ctx, pool)
	slot := regionalTestSlot()
	monthStart := time.Date(slot.Year(), slot.Month(), 1, 0, 0, 0, 0, time.UTC)
	var hits atomic.Int32
	client := regionalFixtureClient(t, func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		writeRegionalFixtureCSV(w)
	})
	if regionalFixtureRun(ctx, pool, client, monthStart.Add(24*time.Hour-time.Second), regionalWorkerBackup, false) != 0 {
		t.Fatal("backup errored during local grace")
	}
	for _, worker := range []regionalWorker{regionalWorkerLocal, regionalWorkerManual, regionalWorkerBackup} {
		if regionalFixtureRun(ctx, pool, client, monthStart.Add(4*24*time.Hour+16*time.Hour), worker, false) != 0 {
			t.Fatalf("%s errored during cloud exclusion", worker)
		}
	}
	regionalTestCounts(t, ctx, pool, 0, 0)
	if hits.Load() != 0 {
		t.Fatal("an ineligible worker reached ABS")
	}
	if regionalFixtureRun(ctx, pool, client, monthStart.Add(24*time.Hour), regionalWorkerBackup, false) != 0 || hits.Load() != 1 {
		t.Fatal("backup could not claim at the start of the second UTC day")
	}
	got := regionalTestReceipt(t, ctx, pool, "ok", 1500)
	if got.Worker != regionalWorkerBackup || !got.LastRemoteSuccess.Equal(monthStart.Add(24*time.Hour)) || !got.LastLocalSuccess.IsZero() {
		t.Fatalf("wrong backup receipt: %+v", got)
	}
}

func TestRegionalManualDoesNotReplaceEarlierRoleSuccess(t *testing.T) {
	pool, ctx := replaceTestPool(t)
	seedRegionalFixture(t, ctx, pool)
	at := regionalTestSlot()
	previousLocal := at.AddDate(0, -1, 0)
	previousRemote := at.AddDate(0, -2, 0)
	receipt := regionalReceipt{
		LastSuccess: previousLocal, LastLocalSuccess: previousLocal,
		LastRemoteSuccess: previousRemote, Worker: regionalWorkerLocal,
	}
	if _, err := pool.Exec(ctx, `INSERT INTO house_price_ingest_runs
		(source, last_period, last_fetched_at, rows_upserted, status, detail)
		VALUES ($1, '2025-06-30', $2, 1500, 'ok', $3)`,
		regionalSource, previousLocal, regionalDetail(receipt)); err != nil {
		t.Fatal(err)
	}
	client := regionalFixtureClient(t, func(w http.ResponseWriter, _ *http.Request) {
		writeRegionalFixtureCSV(w)
	})
	if regionalFixtureRun(ctx, pool, client, at, regionalWorkerManual, false) != 0 {
		t.Fatal("manual recovery failed")
	}
	got := regionalTestReceipt(t, ctx, pool, "ok", 1500)
	if got.Worker != regionalWorkerManual || !got.LastSuccess.Equal(at) ||
		!got.LastLocalSuccess.Equal(previousLocal) || !got.LastRemoteSuccess.Equal(previousRemote) {
		t.Fatalf("manual write lost earlier role attribution: %+v", got)
	}
}
