package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/testpostgres"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/oauth2"
)

// Integration tests for crawl_server.go against a live Postgres. Each test runs in its
// own schema, which it drops afterwards. Run with a throwaway database, e.g.:
//
//	docker run -d --name pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=sptest -p 55439:5432 postgres:16
//	HOUSING_TEST_DB_URL='postgres://postgres:test@localhost:55439/sptest' \
//	  GOWORK=off go test ./house-price-collector/ -run 'Server|Finalize' -v
//
// Or with a testcontainers Postgres, as CI does (CGO off: gopsutil crashes a macOS test
// binary at init when cgo is on):
//
//	HOUSING_TESTCONTAINERS=1 CGO_ENABLED=0 GOWORK=off go test -tags=testcontainers ./house-price-collector/ -run 'Server|Finalize'
//
// Skips when neither is set, so `make test` stays offline.

// serverTestDDL mirrors the columns and constraints the server jobs touch, from
// migrations 000150 (crawl_dispatch, crawl_ingest_receipts), 000151
// (crawl_finalize_state) and 000089 (crawl_run_status).
const serverTestDDL = `
CREATE TABLE crawl_dispatch (
    job_id      TEXT PRIMARY KEY,
    run_id      TEXT,
    selection   TEXT,
    suburb      TEXT NOT NULL,
    state       TEXT NOT NULL,
    postcode    TEXT NOT NULL,
    source      TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '72 hours'),
    closed_at   TIMESTAMPTZ,
    CONSTRAINT crawl_dispatch_source_chk CHECK (source IN ('rea', 'domain'))
);
CREATE TABLE crawl_ingest_receipts (
    key          TEXT PRIMARY KEY,
    rig_subject  TEXT NOT NULL,
    body_sha256  BYTEA NOT NULL,
    response     JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_crawl_ingest_receipts_created_at ON crawl_ingest_receipts (created_at);
CREATE TABLE housing_mv_refresh (
    mv_name      TEXT PRIMARY KEY,
    refreshed_at TIMESTAMPTZ NOT NULL,
    data_through TIMESTAMPTZ
);
INSERT INTO housing_mv_refresh VALUES ('mv_fixture', now(), NULL);
CREATE TABLE crawl_finalize_state (
    name        TEXT PRIMARY KEY,
    watermark   TIMESTAMPTZ NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE crawl_finalize_lease (
    name        TEXT PRIMARY KEY,
    holder      TEXT NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL
);
CREATE TABLE property_listings (
    id           BIGSERIAL PRIMARY KEY,
    suburb       TEXT,
    state_code   TEXT,
    postcode     TEXT,
    last_seen_at TIMESTAMPTZ,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE property_price_events (
    listing_pk  BIGINT REFERENCES property_listings(id),
    observed_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE crawl_run_status (
    run_type                TEXT NOT NULL,
    host                    TEXT NOT NULL,
    run_id                  TEXT,
    started_at              TIMESTAMPTZ,
    finished_at             TIMESTAMPTZ,
    status                  TEXT,
    suburbs_selected        INT     NOT NULL DEFAULT 0,
    suburbs_done            INT     NOT NULL DEFAULT 0,
    listings_touched        INT     NOT NULL DEFAULT 0,
    events_written          INT     NOT NULL DEFAULT 0,
    blocked_count           INT     NOT NULL DEFAULT 0,
    rewarm_needed           BOOLEAN NOT NULL DEFAULT FALSE,
    freshness_oldest_hours  NUMERIC,
    detail                  TEXT,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (run_type, host),
    CONSTRAINT crawl_run_status_run_type_chk CHECK (run_type IN ('delta', 'full', 'agent', 'freshness')),
    CONSTRAINT crawl_run_status_status_chk CHECK (status IS NULL OR status IN ('ok', 'blocked', 'rewarm', 'partial', 'error'))
);`

// openServerTestPool gives the test a pool on a private schema with the production
// connection settings (simple protocol, as connect() sets it).
func openServerTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dbURL, err := testpostgres.Admin("HOUSING_TEST_DB_URL", "HOUSING_TESTCONTAINERS")
	if err != nil {
		t.Fatalf("start the test Postgres: %v", err)
	}
	if dbURL == "" {
		t.Skip("set HOUSING_TEST_DB_URL, or HOUSING_TESTCONTAINERS=1 with -tags=testcontainers, to run the server-job integration tests")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	schema := fmt.Sprintf("srv_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		admin.Close()
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		admin.Close()
	})

	cfg, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	cfg.ConnConfig.OnNotice = housingNotices.handle
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	cfg.MaxConns = 4
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	t.Cleanup(pool.Close)
	if _, err := pool.Exec(ctx, serverTestDDL); err != nil {
		t.Fatalf("create test tables: %v", err)
	}
	return pool
}

// fakeBrandbrain stands in for BrandBrain's enqueue and targeted purge routes. It answers
// in request order. A target listed in existing is deduplicated onto that job id, as
// BrandBrain does for a pending job. statusFor, when set and non-zero for an enqueue call
// (1-based), refuses it. purgeStatusFor does the same for purge calls.
type fakeBrandbrain struct {
	srv            *httptest.Server
	mu             sync.Mutex
	calls          int
	purgeCalls     int
	operations     []string
	purges         []crawlPurgeRequest
	authHeaders    []string
	agentHeader    []string
	existing       map[string]string
	purgeStatusFor func(call int) int

	// lockProbePool makes every fake request check the real Postgres advisory lock with
	// pg_try_advisory_xact_lock. No sleeps or assumptions about goroutine scheduling.
	lockProbePool *pgxpool.Pool
	lockProbeFree []bool
	lockProbeErr  error

	// mangle, when set before a call, rewrites the reply's targets: a short, reordered or
	// otherwise wrong answer from BrandBrain. Set it before the request is made.
	mangle func([]enqueueTargetItem) []enqueueTargetItem
}

func newFakeBrandbrain(t *testing.T, existing map[string]string, statusFor func(call int) int) *fakeBrandbrain {
	t.Helper()
	fb := &fakeBrandbrain{existing: existing}
	fb.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		op := "enqueue"
		if r.Method == http.MethodGet {
			op = "auth-check"
		} else if r.URL.Path == "/api/v1/agent/crawl-jobs/purge" {
			op = "purge"
		}

		fb.mu.Lock()
		fb.operations = append(fb.operations, op)
		fb.authHeaders = append(fb.authHeaders, r.Header.Get("Authorization"))
		fb.agentHeader = append(fb.agentHeader, r.Header.Get("X-Agent-ID"))
		call := 0
		switch op {
		case "enqueue":
			fb.calls++
			call = fb.calls
		case "purge":
			fb.purgeCalls++
			call = fb.purgeCalls
		}
		fb.mu.Unlock()

		if fb.lockProbePool != nil {
			free, err := serverEnqueueLockFree(fb.lockProbePool)
			fb.mu.Lock()
			fb.lockProbeFree = append(fb.lockProbeFree, free)
			if err != nil {
				fb.lockProbeErr = err
			}
			fb.mu.Unlock()
		}

		if op == "auth-check" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{}`))
			return
		}
		if op == "purge" {
			var req crawlPurgeRequest
			if err := json.Unmarshal(raw, &req); err != nil {
				http.Error(w, "bad purge body", http.StatusBadRequest)
				return
			}
			fb.mu.Lock()
			fb.purges = append(fb.purges, req)
			fb.mu.Unlock()
			if fb.purgeStatusFor != nil {
				if code := fb.purgeStatusFor(call); code != 0 {
					http.Error(w, "purge refused by the fake", code)
					return
				}
			}
			purged := 0
			fb.mu.Lock()
			for key, id := range fb.existing {
				for _, purgeID := range req.JobIDs {
					if id == purgeID {
						delete(fb.existing, key)
						purged++
						break
					}
				}
			}
			fb.mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(crawlPurgeResponse{Purged: purged, DryRun: req.DryRun})
			return
		}

		if statusFor != nil {
			if code := statusFor(call); code != 0 {
				http.Error(w, "refused by the fake", code)
				return
			}
		}
		var req struct {
			Jobs []crawlEnqueueInput `json:"jobs"`
		}
		if err := json.Unmarshal(raw, &req); err != nil {
			http.Error(w, "bad body", http.StatusBadRequest)
			return
		}
		resp := enqueueTargetsResponse{Targets: []enqueueTargetItem{}, JobIDs: []string{}}
		for _, j := range req.Jobs {
			key := dedupKey(j.Suburb, j.State, j.Postcode, j.Source)
			item := enqueueTargetItem{Suburb: j.Suburb, State: j.State, Postcode: j.Postcode, Source: j.Source}
			if id, ok := fb.existing[key]; ok {
				item.JobID, item.Created = id, false
			} else {
				item.JobID = fakeJobID(j)
				item.Created = true
				resp.JobIDs = append(resp.JobIDs, item.JobID)
				resp.Enqueued++
			}
			resp.Targets = append(resp.Targets, item)
		}
		if fb.mangle != nil {
			resp.Targets = fb.mangle(resp.Targets)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(resp)
	}))
	t.Cleanup(fb.srv.Close)
	return fb
}

// serverEnqueueLockFree probes the shared lock in its own transaction. It returns false
// while runServerEnqueue holds the lock, without waiting for that run to finish.
func serverEnqueueLockFree(pool *pgxpool.Pool) (bool, error) {
	ctx := context.Background()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var free bool
	if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock("+serverEnqueueAdvisoryLock+")").Scan(&free); err != nil {
		return false, err
	}
	return free, nil
}

// useFakeServerIDTokenClient routes the production factory seam to fb and counts calls.
func useFakeServerIDTokenClient(t *testing.T, fb *fakeBrandbrain) *int {
	t.Helper()
	previous := serverIDTokenClientFactory
	calls := 0
	serverIDTokenClientFactory = func(_ context.Context, cfg serverEnqueueConfig) (*brandbrainAgentClient, error) {
		calls++
		if cfg.brandbrainURL != fb.srv.URL {
			return nil, errors.New("factory received the wrong BrandBrain URL")
		}
		return newBrandbrainIDTokenClient(cfg.brandbrainURL, testIDTokens()), nil
	}
	t.Cleanup(func() { serverIDTokenClientFactory = previous })
	t.Setenv("BRANDBRAIN_AGENT_URL", fb.srv.URL)
	return &calls
}

func dedupKey(suburb, state, postcode, source string) string {
	return strings.ToLower(strings.TrimSpace(suburb)) + "|" + strings.ToUpper(strings.TrimSpace(state)) + "|" +
		strings.TrimSpace(postcode) + "|" + strings.ToLower(strings.TrimSpace(source))
}

func fakeJobID(j crawlEnqueueInput) string {
	return "job-" + strings.ToLower(strings.ReplaceAll(j.Suburb, " ", "-")) + "-" +
		strings.ToLower(j.State) + "-" + j.Postcode + "-" + strings.ToLower(j.Source)
}

func (fb *fakeBrandbrain) callCount() int {
	fb.mu.Lock()
	defer fb.mu.Unlock()
	return fb.calls
}

// dispatchRow is one ledger row, read back.
type dispatchRow struct {
	Suburb, State, Postcode, Source, RunID, Selection string
	Expires                                           time.Time
	Closed                                            *time.Time
}

func readDispatch(t *testing.T, pool *pgxpool.Pool, jobID string) (dispatchRow, bool) {
	t.Helper()
	var d dispatchRow
	err := pool.QueryRow(context.Background(), `
		SELECT suburb, state, postcode, source, COALESCE(run_id,''), COALESCE(selection,''), expires_at, closed_at
		FROM crawl_dispatch WHERE job_id = $1`, jobID).
		Scan(&d.Suburb, &d.State, &d.Postcode, &d.Source, &d.RunID, &d.Selection, &d.Expires, &d.Closed)
	if errors.Is(err, pgx.ErrNoRows) {
		return dispatchRow{}, false
	}
	if err != nil {
		t.Fatalf("read dispatch %s: %v", jobID, err)
	}
	return d, true
}

func countRows(t *testing.T, pool *pgxpool.Pool, table string) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(), "SELECT count(*) FROM "+table).Scan(&n); err != nil {
		t.Fatalf("count %s: %v", table, err)
	}
	return n
}

// serverTestTargets are three jobs across two suburbs. The state is lowercase on
// purpose, because the ledger must store it uppercase.
func serverTestJobs() []crawlEnqueueInput {
	return []crawlEnqueueInput{
		{Kind: "housing", Suburb: "St Kilda", State: "vic", Postcode: "3182", Source: "rea", Tier: "listings"},
		{Kind: "housing", Suburb: "St Kilda", State: "vic", Postcode: "3182", Source: "domain", Tier: "listings"},
		{Kind: "housing", Suburb: "Richmond", State: "VIC", Postcode: "3121", Source: "rea", Tier: "listings"},
	}
}

func testRun(selection string, batch int, ttl time.Duration) serverRun {
	now := time.Now().UTC()
	return serverRun{Selection: selection, RunID: serverRunID(selection, now), Now: now, TTL: ttl, Batch: batch}
}

// TestServerEnqueue_LedgerRowPerTarget_Integration: created and deduplicated targets both
// get a ledger row, with the display name, an uppercase state, the run's id, and an expiry
// from the configured TTL. The request carries the ID token and no agent id.
func TestServerEnqueue_LedgerRowPerTarget_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()

	// Richmond rea is already pending at BrandBrain under an older job id.
	fb := newFakeBrandbrain(t, map[string]string{dedupKey("Richmond", "VIC", "3121", "rea"): "job-pending-richmond"}, nil)
	client := newBrandbrainIDTokenClient(fb.srv.URL, oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake-token"}))

	run := testRun("delta", 2, 2*time.Hour) // batch 2 forces two calls for three jobs
	res, err := enqueueServer(ctx, pool, client, serverTestJobs(), run)
	if err != nil {
		t.Fatalf("enqueueServer: %v", err)
	}
	recordServerRun(pool, run, 2, res, nil)

	if res.Created != 2 || res.Existing != 1 {
		t.Fatalf("created=%d existing=%d, want 2 and 1", res.Created, res.Existing)
	}
	if fb.callCount() != 2 {
		t.Fatalf("BrandBrain calls = %d, want 2 batches", fb.callCount())
	}
	for i, h := range fb.authHeaders {
		if h != "Bearer fake-token" {
			t.Fatalf("call %d Authorization = %q, want the ID token bearer", i+1, h)
		}
	}
	for i, h := range fb.agentHeader {
		if h != "" {
			t.Fatalf("call %d sent X-Agent-ID %q on the Google-token path", i+1, h)
		}
	}

	if got := countRows(t, pool, "crawl_dispatch"); got != 3 {
		t.Fatalf("dispatch rows = %d, want 3 (the deduplicated target is in the ledger too)", got)
	}
	created, ok := readDispatch(t, pool, fakeJobID(serverTestJobs()[0]))
	if !ok {
		t.Fatal("created St Kilda rea job has no ledger row")
	}
	if created.Suburb != "St Kilda" {
		t.Errorf("suburb = %q, want the catalog display name", created.Suburb)
	}
	if created.State != "VIC" {
		t.Errorf("state = %q, want VIC (uppercased)", created.State)
	}
	if created.Postcode != "3182" || created.Source != "rea" {
		t.Errorf("postcode/source = %q/%q", created.Postcode, created.Source)
	}
	if created.RunID != run.RunID || created.Selection != "delta" {
		t.Errorf("run = %q selection = %q, want %q delta", created.RunID, created.Selection, run.RunID)
	}
	if d := time.Until(created.Expires); d < 110*time.Minute || d > 121*time.Minute {
		t.Errorf("expires_at is %s from now, want the 2h TTL", d.Round(time.Minute))
	}
	if created.Closed != nil {
		t.Error("a new job must not be closed")
	}

	dedup, ok := readDispatch(t, pool, "job-pending-richmond")
	if !ok {
		t.Fatal("the deduplicated target has no ledger row")
	}
	if dedup.Suburb != "Richmond" || dedup.Source != "rea" {
		t.Errorf("dedup row = %q/%q, want Richmond/rea", dedup.Suburb, dedup.Source)
	}

	// The status row is keyed by the run id, so the ingest's per-run bumps find it.
	var status, runType, host string
	var selected int
	if err := pool.QueryRow(ctx, `SELECT run_type, host, status, suburbs_selected FROM crawl_run_status WHERE run_id = $1`, run.RunID).
		Scan(&runType, &host, &status, &selected); err != nil {
		t.Fatalf("crawl_run_status row for the run: %v", err)
	}
	if runType != "delta" || host != "server" || status != "ok" || selected != 2 {
		t.Errorf("status row = %s/%s/%s selected=%d, want delta/server/ok/2", runType, host, status, selected)
	}
	if _, err := pool.Exec(ctx, `UPDATE crawl_run_status SET listings_touched = listings_touched + 5 WHERE run_id = $1`, run.RunID); err != nil {
		t.Fatalf("ingest-style bump: %v", err)
	}
}

// TestServerEnqueue_ClosedJobNeverReopened_Integration: re-enqueueing a closed job must
// not reopen it or extend its expiry, while an open job's expiry is extended.
func TestServerEnqueue_ClosedJobNeverReopened_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	closedAt := time.Now().Add(-time.Hour)
	if _, err := pool.Exec(ctx, `
		INSERT INTO crawl_dispatch (job_id, run_id, selection, suburb, state, postcode, source, expires_at, closed_at)
		VALUES ('job-closed', 'delta-old', 'delta', 'Richmond', 'VIC', '3121', 'rea', now() + interval '1 hour', $1),
		       ('job-open', 'delta-old', 'delta', 'Richmond', 'VIC', '3121', 'domain', now() - interval '1 hour', NULL)`, closedAt); err != nil {
		t.Fatalf("seed: %v", err)
	}
	before, _ := readDispatch(t, pool, "job-closed")

	fb := newFakeBrandbrain(t, map[string]string{
		dedupKey("Richmond", "VIC", "3121", "rea"):    "job-closed",
		dedupKey("Richmond", "VIC", "3121", "domain"): "job-open",
	}, nil)
	client := newBrandbrainIDTokenClient(fb.srv.URL, oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake-token"}))
	jobs := []crawlEnqueueInput{
		{Kind: "housing", Suburb: "Richmond", State: "VIC", Postcode: "3121", Source: "rea", Tier: "listings"},
		{Kind: "housing", Suburb: "Richmond", State: "VIC", Postcode: "3121", Source: "domain", Tier: "listings"},
	}
	if _, err := enqueueServer(ctx, pool, client, jobs, testRun("delta", 40, 72*time.Hour)); err != nil {
		t.Fatalf("enqueueServer: %v", err)
	}

	after, _ := readDispatch(t, pool, "job-closed")
	if after.Closed == nil {
		t.Fatal("a closed job was reopened by re-enqueue")
	}
	if !after.Expires.Equal(before.Expires) {
		t.Fatalf("closed job's expiry moved from %s to %s", before.Expires, after.Expires)
	}
	open, _ := readDispatch(t, pool, "job-open")
	if open.Expires.Before(time.Now()) {
		t.Fatalf("open job's expiry was not refreshed (still %s)", open.Expires)
	}
	if open.Closed != nil {
		t.Fatal("the open job must stay open")
	}
}

// TestExpiredOpenDispatchIDs_Integration: only expired open jobs are selected, in job id
// order so the caller's purge batches are deterministic.
func TestExpiredOpenDispatchIDs_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `
		INSERT INTO crawl_dispatch (job_id, run_id, selection, suburb, state, postcode, source, expires_at, closed_at) VALUES
		('expired-z', 'r', 'delta', 'A', 'VIC', '3000', 'rea', now() - interval '2 hours', NULL),
		('expired-a', 'r', 'delta', 'A', 'VIC', '3000', 'rea', now() - interval '1 hour', NULL),
		('closed',    'r', 'delta', 'A', 'VIC', '3000', 'rea', now() - interval '3 hours', now() - interval '2 hours'),
		('unexpired', 'r', 'delta', 'A', 'VIC', '3000', 'rea', now() + interval '1 hour', NULL)`); err != nil {
		t.Fatalf("seed: %v", err)
	}

	ids, err := expiredOpenDispatchIDs(ctx, pool)
	if err != nil {
		t.Fatalf("expiredOpenDispatchIDs: %v", err)
	}
	if got, want := strings.Join(ids, ","), "expired-a,expired-z"; got != want {
		t.Fatalf("ids = %v, want [%s]", ids, want)
	}
}

func TestExpiredOpenDispatchIDs_EmptyIsNonNil_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ids, err := expiredOpenDispatchIDs(context.Background(), pool)
	if err != nil {
		t.Fatalf("expiredOpenDispatchIDs: %v", err)
	}
	if ids == nil || len(ids) != 0 {
		t.Fatalf("ids = %#v, want a non-nil empty slice", ids)
	}
}

// TestServerEnqueueLock_SerializesDeltaFullSmoke_Integration: all enqueue selections use
// one transaction-scoped lock. A contender times out while the first transaction holds it,
// then succeeds after the first commits or rolls back.
func TestServerEnqueueLock_SerializesDeltaFullSmoke_Integration(t *testing.T) {
	for _, tc := range []struct {
		selection string
		rollback  bool
	}{
		{selection: "delta", rollback: false},
		{selection: "full", rollback: true},
		{selection: "smoke", rollback: false},
	} {
		t.Run(tc.selection, func(t *testing.T) {
			pool := openServerTestPool(t)
			ctx := context.Background()
			first, err := lockServerEnqueue(ctx, pool)
			if err != nil {
				t.Fatalf("first lock: %v", err)
			}
			defer func() { _ = first.Rollback(context.Background()) }()

			blockedCtx, cancelBlocked := context.WithTimeout(ctx, 250*time.Millisecond)
			defer cancelBlocked()
			started := make(chan struct{})
			blocked := make(chan error, 1)
			go func() {
				close(started)
				tx, err := lockServerEnqueue(blockedCtx, pool)
				if err == nil {
					_ = tx.Rollback(context.Background())
				}
				blocked <- err
			}()
			<-started
			select {
			case err := <-blocked:
				if !errors.Is(err, context.DeadlineExceeded) {
					t.Fatalf("second lock error = %v, want context deadline while first holds the lock", err)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("second lock did not return after its context deadline")
			}

			if tc.rollback {
				err = first.Rollback(ctx)
			} else {
				err = first.Commit(ctx)
			}
			if err != nil {
				t.Fatalf("release first lock: %v", err)
			}

			retryCtx, cancelRetry := context.WithTimeout(ctx, 5*time.Second)
			defer cancelRetry()
			second, err := lockServerEnqueue(retryCtx, pool)
			if err != nil {
				t.Fatalf("second lock after release: %v", err)
			}
			if err := second.Rollback(context.Background()); err != nil {
				t.Fatalf("release second lock: %v", err)
			}
		})
	}
}

// extendDispatchUnderServerLock models another delta/full writer. The lock transaction
// holds only the advisory lock; the ledger write uses the normal per-batch pool path.
func extendDispatchUnderServerLock(ctx context.Context, pool *pgxpool.Pool) error {
	tx, err := lockServerEnqueue(ctx, pool)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	jobs := []crawlEnqueueInput{{Kind: "housing", Suburb: "Richmond", State: "VIC", Postcode: "3121", Source: "rea", Tier: "listings"}}
	got := []enqueueTargetItem{{JobID: "job-expired", Suburb: "Richmond", State: "VIC", Postcode: "3121", Source: "rea"}}
	run := testRun("delta", 40, 72*time.Hour)
	if err := writeDispatchRows(ctx, pool, jobs, got, run, run.Now.Add(run.TTL)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// TestServerEnqueueLock_ExpiryReadToPruneExcludesWriter_Integration: once an enqueue has
// locked and read the expired snapshot, another writer cannot refresh one of those rows
// while the prune request is still in flight.
func TestServerEnqueueLock_ExpiryReadToPruneExcludesWriter_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	expires := time.Now().UTC().Add(-time.Hour).Truncate(time.Microsecond)
	if _, err := pool.Exec(ctx, `
		INSERT INTO crawl_dispatch (job_id, run_id, selection, suburb, state, postcode, source, expires_at)
		VALUES ('job-expired', 'delta-old', 'delta', 'Richmond', 'VIC', '3121', 'rea', $1)`, expires); err != nil {
		t.Fatalf("seed: %v", err)
	}

	first, err := lockServerEnqueue(ctx, pool)
	if err != nil {
		t.Fatalf("first lock: %v", err)
	}
	defer func() { _ = first.Rollback(context.Background()) }()
	ids, err := expiredOpenDispatchIDs(ctx, pool)
	if err != nil || strings.Join(ids, ",") != "job-expired" {
		t.Fatalf("expiry read ids = %v, err = %v; want job-expired", ids, err)
	}

	pruneStarted := make(chan struct{})
	finishPrune := make(chan struct{})
	pruneDone := make(chan struct{})
	go func() {
		close(pruneStarted)
		<-finishPrune // stands in for the blocking targeted prune HTTP request
		close(pruneDone)
	}()
	<-pruneStarted

	writerCtx, cancelWriter := context.WithTimeout(ctx, 250*time.Millisecond)
	defer cancelWriter()
	writerStarted := make(chan struct{})
	writerResult := make(chan error, 1)
	go func() {
		close(writerStarted)
		writerResult <- extendDispatchUnderServerLock(writerCtx, pool)
	}()
	<-writerStarted
	var writerErr error
	select {
	case writerErr = <-writerResult:
	case <-time.After(5 * time.Second):
		t.Fatal("expiry writer did not return after its context deadline")
	}
	unchanged, _ := readDispatch(t, pool, "job-expired")

	close(finishPrune)
	select {
	case <-pruneDone:
	case <-time.After(5 * time.Second):
		t.Fatal("simulated prune did not finish")
	}
	if !errors.Is(writerErr, context.DeadlineExceeded) {
		t.Fatalf("writer error = %v, want context deadline while prune holds the enqueue lock", writerErr)
	}
	if !unchanged.Expires.Equal(expires) {
		t.Fatalf("writer changed expiry during prune from %s to %s", expires, unchanged.Expires)
	}

	if err := first.Rollback(ctx); err != nil {
		t.Fatalf("release prune lock: %v", err)
	}
	retryCtx, cancelRetry := context.WithTimeout(ctx, 5*time.Second)
	defer cancelRetry()
	if err := extendDispatchUnderServerLock(retryCtx, pool); err != nil {
		t.Fatalf("writer after prune lock release: %v", err)
	}
	refreshed, _ := readDispatch(t, pool, "job-expired")
	if !refreshed.Expires.After(expires) {
		t.Fatalf("expiry = %s after lock release, want a refresh past %s", refreshed.Expires, expires)
	}
}

// seedExpiredPendingDispatch adds one expired open ledger row and tells the fake that the
// same job is still pending remotely. The fake's purge must remove it before an enqueue can
// create fresh work. The dummy catalog key is deliberately not a real crawl target.
func seedExpiredPendingDispatch(t *testing.T, pool *pgxpool.Pool, id string) map[string]string {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `
		INSERT INTO crawl_dispatch (job_id, run_id, selection, suburb, state, postcode, source, expires_at)
		VALUES ($1, 'delta-old', 'delta', 'Expired Pending', 'VIC', '3000', 'rea', now() - interval '1 hour')`, id); err != nil {
		t.Fatalf("seed expired dispatch: %v", err)
	}
	return map[string]string{dedupKey("Expired Pending", "VIC", "3000", "rea"): id}
}

func seedFreshCatalog(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	for _, target := range crawlTargets {
		if _, err := pool.Exec(context.Background(), `
			INSERT INTO property_listings (suburb, state_code, postcode, last_seen_at, is_active)
			VALUES ($1, $2, $3, now(), true)`, target.Display, target.State, target.Postcode); err != nil {
			t.Fatalf("seed fresh catalog target %s: %v", target.Suburb, err)
		}
	}
	t.Setenv("CRAWL_DELTA_TTL_HOURS", "24")
	t.Setenv("CRAWL_DELTA_CHURN_MIN", "0")
	t.Setenv("CRAWL_DELTA_CHURN_DAYS", "7")
}

type serverStatusRow struct {
	RunID    string
	Status   string
	Selected int
	Detail   string
}

func readServerStatus(t *testing.T, pool *pgxpool.Pool, selection string) serverStatusRow {
	t.Helper()
	var row serverStatusRow
	if err := pool.QueryRow(context.Background(), `
		SELECT COALESCE(run_id, ''), status, suburbs_selected, COALESCE(detail, '')
		FROM crawl_run_status WHERE run_type = $1 AND host = 'server'`, selection).
		Scan(&row.RunID, &row.Status, &row.Selected, &row.Detail); err != nil {
		t.Fatalf("read %s status: %v", selection, err)
	}
	return row
}

func captureServerEnqueueLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	previous := log.Writer()
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(previous) })
	return &buf
}

func assertFakeOperationOrder(t *testing.T, fb *fakeBrandbrain, want string) {
	t.Helper()
	if got := strings.Join(fb.operations, ","); got != want {
		t.Fatalf("BrandBrain operation order = %q, want %q", got, want)
	}
	if fb.lockProbeErr != nil {
		t.Fatalf("advisory-lock probe: %v", fb.lockProbeErr)
	}
	if len(fb.lockProbeFree) != len(fb.operations) {
		t.Fatalf("lock probes = %d for %d operation(s)", len(fb.lockProbeFree), len(fb.operations))
	}
	for i, free := range fb.lockProbeFree {
		if free {
			t.Errorf("%s request %d did not hold the shared enqueue lock", fb.operations[i], i+1)
		}
	}
}

// TestRunServerEnqueue_PrunesBeforeEnqueue_Integration exercises the real delta/full paths.
// Selection and the expiry read happen under the shared lock; the exact-ID purge completes
// before enqueue, whose per-batch ledger commit remains visible after the run returns.
func TestRunServerEnqueue_PrunesBeforeEnqueue_Integration(t *testing.T) {
	for _, selection := range []string{"delta", "full"} {
		t.Run(selection, func(t *testing.T) {
			pool := openServerTestPool(t)
			existing := seedExpiredPendingDispatch(t, pool, "expired-"+selection)
			fb := newFakeBrandbrain(t, existing, nil)
			fb.lockProbePool = pool
			factoryCalls := useFakeServerIDTokenClient(t, fb)
			t.Setenv("CRAWL_ENQUEUE_SOURCE", "split")
			t.Setenv("CRAWL_DELTA_MAX_SUBURBS", "1")

			if rc := runServerEnqueue(context.Background(), pool, serverEnqueueOpts{Selection: selection, Limit: 1}); rc != 0 {
				t.Fatalf("runServerEnqueue exit = %d, want 0", rc)
			}
			assertFakeOperationOrder(t, fb, "purge,enqueue")
			if *factoryCalls != 1 || fb.purgeCalls != 1 || fb.callCount() != 1 {
				t.Fatalf("factory/purge/enqueue calls = %d/%d/%d, want 1/1/1", *factoryCalls, fb.purgeCalls, fb.callCount())
			}
			if len(fb.purges) != 1 {
				t.Fatalf("purge requests = %d, want 1", len(fb.purges))
			}
			purge := fb.purges[0]
			if strings.Join(purge.JobIDs, ",") != "expired-"+selection || purge.Kind != "housing" ||
				strings.Join(purge.Statuses, ",") != "pending" || purge.DryRun {
				t.Fatalf("purge request = %+v, want exact expired pending housing ID", purge)
			}
			if got := countRows(t, pool, "crawl_dispatch"); got != 3 {
				t.Fatalf("dispatch rows = %d, want the expired row plus two committed target rows", got)
			}
			status := readServerStatus(t, pool, selection)
			if status.Status != "ok" || status.Selected != 1 {
				t.Fatalf("status = %+v, want ok with one selected target", status)
			}
			for _, want := range []string{"selected=1", "expired-found=1", "pruned=1"} {
				if !strings.Contains(status.Detail, want) {
					t.Errorf("status detail %q does not contain %q", status.Detail, want)
				}
			}
		})
	}
}

// TestRunServerEnqueue_EmptyDeltaPrunesAndRecordsSuccess_Integration: pruning is not gated
// on selecting work. An empty delta still purges expired pending jobs and records a healthy
// empty selection with the expired/pruned counts.
func TestRunServerEnqueue_EmptyDeltaPrunesAndRecordsSuccess_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	seedFreshCatalog(t, pool)
	existing := seedExpiredPendingDispatch(t, pool, "expired-empty-delta")
	fb := newFakeBrandbrain(t, existing, nil)
	fb.lockProbePool = pool
	factoryCalls := useFakeServerIDTokenClient(t, fb)

	if rc := runServerEnqueue(context.Background(), pool, serverEnqueueOpts{Selection: "delta"}); rc != 0 {
		t.Fatalf("empty delta exit = %d, want 0", rc)
	}
	assertFakeOperationOrder(t, fb, "purge")
	if *factoryCalls != 1 || fb.callCount() != 0 {
		t.Fatalf("factory/enqueue calls = %d/%d, want 1/0", *factoryCalls, fb.callCount())
	}
	status := readServerStatus(t, pool, "delta")
	if status.Status != "ok" || status.Selected != 0 {
		t.Fatalf("status = %+v, want ok empty delta", status)
	}
	for _, want := range []string{"selected=0", "expired-found=1", "pruned=1"} {
		if !strings.Contains(status.Detail, want) {
			t.Errorf("status detail %q does not contain %q", status.Detail, want)
		}
	}
}

// TestRunServerEnqueue_EmptyDeltaWithoutExpiredSkipsPurgeAndEnqueue_Integration: no expired
// jobs means no client construction or HTTP request, while the empty success is still written.
func TestRunServerEnqueue_EmptyDeltaWithoutExpiredSkipsPurgeAndEnqueue_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	seedFreshCatalog(t, pool)
	fb := newFakeBrandbrain(t, nil, nil)
	factoryCalls := useFakeServerIDTokenClient(t, fb)
	buf := captureServerEnqueueLog(t)

	if rc := runServerEnqueue(context.Background(), pool, serverEnqueueOpts{Selection: "delta"}); rc != 0 {
		t.Fatalf("empty delta exit = %d, want 0", rc)
	}
	if *factoryCalls != 0 || len(fb.operations) != 0 {
		t.Fatalf("factory/BrandBrain calls = %d/%v, want no client and no requests", *factoryCalls, fb.operations)
	}
	status := readServerStatus(t, pool, "delta")
	if status.Status != "ok" || status.Selected != 0 {
		t.Fatalf("status = %+v, want ok empty delta", status)
	}
	if !strings.Contains(buf.String(), "selected=0") || !strings.Contains(buf.String(), "expired-found=0") {
		t.Fatalf("empty delta log %q does not report selected/expired counts", buf.String())
	}
}

// TestRunServerEnqueue_PurgeFailureWritesPreflightError_Integration: purge failure is a
// pre-enqueue failure even when zero batches were accepted. The dedicated recorder must not
// use recordServerRun's first-batch-refusal guard, and must work for an empty delta too.
func TestRunServerEnqueue_PurgeFailureWritesPreflightError_Integration(t *testing.T) {
	for _, tc := range []struct {
		name         string
		selection    string
		emptyDelta   bool
		wantSelected int
	}{
		{name: "selected targets", selection: "full", wantSelected: 1},
		{name: "empty delta", selection: "delta", emptyDelta: true, wantSelected: 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			pool := openServerTestPool(t)
			if tc.emptyDelta {
				seedFreshCatalog(t, pool)
			}
			existing := seedExpiredPendingDispatch(t, pool, "expired-preflight-failure")
			fb := newFakeBrandbrain(t, existing, nil)
			fb.purgeStatusFor = func(int) int { return http.StatusUnauthorized }
			fb.lockProbePool = pool
			useFakeServerIDTokenClient(t, fb)

			rc := runServerEnqueue(context.Background(), pool, serverEnqueueOpts{Selection: tc.selection, Limit: 1})
			if rc != 7 {
				t.Fatalf("purge failure exit = %d, want 7", rc)
			}
			assertFakeOperationOrder(t, fb, "purge")
			if fb.callCount() != 0 {
				t.Fatalf("enqueue calls = %d after purge failure, want 0", fb.callCount())
			}
			if got := countRows(t, pool, "crawl_dispatch"); got != 1 {
				t.Fatalf("dispatch rows = %d, want only the seeded expired row", got)
			}
			status := readServerStatus(t, pool, tc.selection)
			if status.Status != "error" || status.Selected != tc.wantSelected {
				t.Fatalf("preflight status = %+v, want error with selected=%d", status, tc.wantSelected)
			}
			for _, want := range []string{fmt.Sprintf("selected=%d", tc.wantSelected), "expired-found=1", "pruned=0"} {
				if !strings.Contains(status.Detail, want) {
					t.Errorf("preflight detail %q does not contain %q", status.Detail, want)
				}
			}
		})
	}
}

// TestRunServerEnqueue_DryRunDoesNotLockPruneOrWrite_Integration holds the shared lock in
// another transaction. A dry run that tried to take it would block and fail its context.
// It still reads and logs the expired count, but constructs no client and writes nothing.
func TestRunServerEnqueue_DryRunDoesNotLockPruneOrWrite_Integration(t *testing.T) {
	for _, selection := range []string{"full", "smoke"} {
		t.Run(selection, func(t *testing.T) {
			pool := openServerTestPool(t)
			seedExpiredPendingDispatch(t, pool, "expired-dry-run")
			fb := newFakeBrandbrain(t, nil, nil)
			factoryCalls := useFakeServerIDTokenClient(t, fb)
			buf := captureServerEnqueueLog(t)
			held, err := lockServerEnqueue(context.Background(), pool)
			if err != nil {
				t.Fatalf("hold enqueue lock: %v", err)
			}
			defer func() { _ = held.Rollback(context.Background()) }()

			ctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			opts := serverEnqueueOpts{Selection: selection, DryRun: true, Limit: 1}
			if selection == "smoke" {
				opts.Suburb = "st-kilda"
				opts.RunID = "smoke-20261204T000000Z"
			}
			if rc := runServerEnqueue(ctx, pool, opts); rc != 0 {
				t.Fatalf("dry run exit = %d while another transaction held the lock, want 0", rc)
			}
			if *factoryCalls != 0 || len(fb.operations) != 0 {
				t.Fatalf("dry run factory/operations = %d/%v, want none", *factoryCalls, fb.operations)
			}
			if got := countRows(t, pool, "crawl_dispatch"); got != 1 {
				t.Fatalf("dry run dispatch rows = %d, want only the seeded row", got)
			}
			if got := countRows(t, pool, "crawl_run_status"); got != 0 {
				t.Fatalf("dry run status rows = %d, want 0", got)
			}
			if !strings.Contains(buf.String(), "expired-found=1") || !strings.Contains(buf.String(), "DRY RUN") {
				t.Fatalf("dry run log %q does not report the expired count", buf.String())
			}
		})
	}
}

// TestRunServerEnqueue_AuthCheckDoesNotTakeEnqueueLock_Integration: auth-check is a read-only
// preflight and must not contend with a real enqueue holding the shared lock.
func TestRunServerEnqueue_AuthCheckDoesNotTakeEnqueueLock_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	fb := newFakeBrandbrain(t, nil, nil)
	factoryCalls := useFakeServerIDTokenClient(t, fb)
	held, err := lockServerEnqueue(context.Background(), pool)
	if err != nil {
		t.Fatalf("hold enqueue lock: %v", err)
	}
	defer func() { _ = held.Rollback(context.Background()) }()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	if rc := runServerEnqueue(ctx, pool, serverEnqueueOpts{Selection: "full", AuthCheck: true}); rc != 0 {
		t.Fatalf("auth-check exit = %d while enqueue lock was held, want 0", rc)
	}
	if *factoryCalls != 1 || strings.Join(fb.operations, ",") != "auth-check" {
		t.Fatalf("auth-check factory/operations = %d/%v", *factoryCalls, fb.operations)
	}
	if got := countRows(t, pool, "crawl_dispatch") + countRows(t, pool, "crawl_run_status"); got != 0 {
		t.Fatalf("auth-check wrote %d row(s)", got)
	}
}

// TestRunSmokeEnqueue_PrunesExpiredPendingBeforeSelection_Integration: the remote exact-ID
// purge removes expired pending duplicates before selectSmokeTarget reads queuedSuburbSlugs.
// Both portals therefore return newly-created jobs, which get fresh 6h smoke ledger rows.
func TestRunSmokeEnqueue_PrunesExpiredPendingBeforeSelection_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	existing := map[string]string{
		dedupKey("St Kilda", "VIC", "3182", "rea"):    "expired-smoke-rea",
		dedupKey("St Kilda", "VIC", "3182", "domain"): "expired-smoke-domain",
	}
	if _, err := pool.Exec(context.Background(), `
		INSERT INTO crawl_dispatch (job_id, run_id, selection, suburb, state, postcode, source, expires_at) VALUES
		('expired-smoke-rea', 'delta-old', 'delta', 'St Kilda', 'VIC', '3182', 'rea', now() - interval '1 hour'),
		('expired-smoke-domain', 'delta-old', 'delta', 'St Kilda', 'VIC', '3182', 'domain', now() - interval '1 hour')`); err != nil {
		t.Fatalf("seed expired smoke jobs: %v", err)
	}
	fb := newFakeBrandbrain(t, existing, nil)
	fb.lockProbePool = pool
	factoryCalls := useFakeServerIDTokenClient(t, fb)
	t.Setenv("CRAWL_ENQUEUE_SOURCE", "split")
	buf := captureServerEnqueueLog(t)
	runID := "smoke-20261204T000000Z"

	rc := runServerEnqueue(context.Background(), pool, serverEnqueueOpts{Selection: "smoke", Suburb: "st-kilda", RunID: runID})
	if rc != 0 {
		t.Fatalf("smoke exit = %d, want 0", rc)
	}
	assertFakeOperationOrder(t, fb, "purge,enqueue")
	if *factoryCalls != 1 || len(fb.purges) != 1 {
		t.Fatalf("factory/purge requests = %d/%d, want 1/1", *factoryCalls, len(fb.purges))
	}
	if got := strings.Join(fb.purges[0].JobIDs, ","); got != "expired-smoke-domain,expired-smoke-rea" {
		t.Fatalf("smoke purge IDs = %q, want both exact IDs in ledger order", got)
	}
	for _, source := range []string{"rea", "domain"} {
		jobID := fakeJobID(crawlEnqueueInput{Suburb: "St Kilda", State: "VIC", Postcode: "3182", Source: source})
		row, ok := readDispatch(t, pool, jobID)
		if !ok {
			t.Fatalf("fresh smoke %s job %s has no ledger row; enqueue deduplicated instead of pruning", source, jobID)
		}
		if row.RunID != runID || row.Selection != "smoke" {
			t.Errorf("fresh %s ledger run = %q/%q, want %q/smoke", source, row.RunID, row.Selection, runID)
		}
		if remaining := time.Until(row.Expires); remaining < 5*time.Hour || remaining > 6*time.Hour+time.Minute {
			t.Errorf("fresh %s smoke expiry is %s away, want about 6h", source, remaining)
		}
	}
	if !strings.Contains(buf.String(), "expired-found=2") || !strings.Contains(buf.String(), "pruned=2") ||
		!strings.Contains(buf.String(), "2 job(s) created") {
		t.Fatalf("smoke log %q does not report prune and fresh-create counts", buf.String())
	}
}

// TestServerEnqueue_RefusedWritesNothing_Integration: a refusal from BrandBrain (401 or a
// persistent 5xx) exits with an error, writes no ledger row and no status row.
func TestServerEnqueue_RefusedWritesNothing_Integration(t *testing.T) {
	for _, code := range []int{http.StatusUnauthorized, http.StatusServiceUnavailable} {
		t.Run(fmt.Sprint(code), func(t *testing.T) {
			pool := openServerTestPool(t)
			fb := newFakeBrandbrain(t, nil, func(int) int { return code })
			client := newBrandbrainIDTokenClient(fb.srv.URL, oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake-token"}))
			run := testRun("full", 40, 72*time.Hour)

			res, err := enqueueServer(context.Background(), pool, client, serverTestJobs(), run)
			recordServerRun(pool, run, 2, res, err)
			if err == nil {
				t.Fatalf("a %d from BrandBrain must be an error", code)
			}
			if n := countRows(t, pool, "crawl_dispatch"); n != 0 {
				t.Fatalf("dispatch rows = %d after a refusal, want 0", n)
			}
			if n := countRows(t, pool, "crawl_run_status"); n != 0 {
				t.Fatalf("status rows = %d after a refusal that wrote nothing, want 0", n)
			}
		})
	}
}

// TestServerEnqueue_LaterBatchRefused_KeepsEarlierBatch_Integration: a batch BrandBrain
// answers is committed even if a later batch is refused. The refused batch writes nothing,
// and the run's status row records the error.
func TestServerEnqueue_LaterBatchRefused_KeepsEarlierBatch_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	fb := newFakeBrandbrain(t, nil, func(call int) int {
		if call == 2 {
			return http.StatusUnauthorized
		}
		return 0
	})
	client := newBrandbrainIDTokenClient(fb.srv.URL, oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake-token"}))
	run := testRun("delta", 2, 72*time.Hour)

	res, err := enqueueServer(context.Background(), pool, client, serverTestJobs(), run)
	recordServerRun(pool, run, 3, res, err)
	if err == nil {
		t.Fatal("the refused second batch must be an error")
	}
	if fb.callCount() != 2 {
		t.Fatalf("BrandBrain calls = %d, want 2 (the refused batch was sent once)", fb.callCount())
	}
	if n := countRows(t, pool, "crawl_dispatch"); n != 2 {
		t.Fatalf("dispatch rows = %d, want the first batch's 2 and none from the refused one", n)
	}
	var status string
	if err := pool.QueryRow(context.Background(), `SELECT status FROM crawl_run_status WHERE run_id = $1`, run.RunID).Scan(&status); err != nil {
		t.Fatalf("status row: %v", err)
	}
	if status != "error" {
		t.Fatalf("status = %q, want error for a run stopped part way", status)
	}
}

// finalizeRecorder records the order of the finalize steps without a database.
type finalizeRecorder struct {
	calls  []string
	failMV error
}

func (r *finalizeRecorder) ops() finalizeOps {
	return finalizeOps{
		linkSuburb:     func(context.Context) error { r.calls = append(r.calls, "suburb"); return nil },
		linkListing:    func(context.Context) error { r.calls = append(r.calls, "listing"); return nil },
		linkPriceEvent: func(context.Context) error { r.calls = append(r.calls, "price-event"); return nil },
		refreshMV: func(context.Context) error {
			r.calls = append(r.calls, "mv")
			return r.failMV
		},
		revalidate: func(reason string) { r.calls = append(r.calls, "revalidate:"+reason) },
	}
}

func insertReceipt(t *testing.T, pool *pgxpool.Pool, key string, at time.Time) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `
		INSERT INTO crawl_ingest_receipts (key, rig_subject, body_sha256, response, created_at)
		VALUES ($1, 'rig:test', '\x00', '{}', $2)`, key, at); err != nil {
		t.Fatalf("insert receipt %s: %v", key, err)
	}
}

func watermarkOf(t *testing.T, pool *pgxpool.Pool) (time.Time, bool) {
	t.Helper()
	var wm time.Time
	err := pool.QueryRow(context.Background(), `SELECT watermark FROM crawl_finalize_state WHERE name = $1`, crawlFinalizeCursor).Scan(&wm)
	if errors.Is(err, pgx.ErrNoRows) {
		return time.Time{}, false
	}
	if err != nil {
		t.Fatalf("read watermark: %v", err)
	}
	return wm, true
}

// TestCrawlFinalize_NoOpWhenNothingChanged_Integration: with no receipt newer than the
// cursor, finalize does none of its work and leaves the cursor where it was.
func TestCrawlFinalize_NoOpWhenNothingChanged_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	now := time.Now().UTC()
	insertReceipt(t, pool, "old-1", now.Add(-2*time.Hour))
	cursor := now.Add(-time.Hour)
	if err := saveFinalizeWatermark(ctx, pool, cursor); err != nil {
		t.Fatalf("seed watermark: %v", err)
	}

	var rec finalizeRecorder
	ran, err := crawlFinalize(ctx, pool, rec.ops(), now)
	if err != nil {
		t.Fatalf("crawlFinalize: %v", err)
	}
	if ran || len(rec.calls) != 0 {
		t.Fatalf("ran=%v calls=%v, want no work when nothing changed", ran, rec.calls)
	}
	if wm, _ := watermarkOf(t, pool); !wm.Equal(cursor.Truncate(time.Microsecond)) {
		t.Fatalf("watermark moved to %s, want it unchanged at %s", wm, cursor)
	}
}

// Exercise the scheduled entry point against a real rolling view and a local cache endpoint.
func TestCrawlFinalize_IdleRollingView_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Microsecond)
	cursor := now.Add(-24 * time.Hour)
	if err := saveFinalizeWatermark(ctx, pool, cursor); err != nil {
		t.Fatal(err)
	}
	insertReceipt(t, pool, "retain", now.Add(-30*24*time.Hour))
	_, err := pool.Exec(ctx, `
        CREATE TABLE observations (seen timestamptz);
        INSERT INTO observations VALUES (now());
        CREATE MATERIALIZED VIEW rolling AS SELECT count(*) AS n FROM observations WHERE seen >= now() - interval '14 days';
        UPDATE observations SET seen = now() - interval '20 days';
        INSERT INTO housing_mv_refresh SELECT 'rolling', $1, seen FROM observations;
        CREATE FUNCTION refresh_housing_materialized_views() RETURNS void LANGUAGE plpgsql AS $$
        BEGIN
          REFRESH MATERIALIZED VIEW rolling;
          UPDATE housing_mv_refresh SET refreshed_at = now();
        END $$;`, now.Add(-idleViewRefreshInterval))
	if err != nil {
		t.Fatal(err)
	}

	hits := make(chan bool, 4)
	endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits <- r.Method == http.MethodPost && r.Header.Get("X-Revalidate-Secret") == "fixture" && r.URL.Query().Encode() == crawlRevalidateQuery().Encode()
		w.WriteHeader(http.StatusOK)
	}))
	defer endpoint.Close()
	t.Setenv("REVALIDATION_URL", endpoint.URL)
	t.Setenv("REVALIDATION_SECRET", "fixture")
	for i := 0; i < 2; i++ {
		if code := runCrawlFinalize(pool); code != 0 {
			t.Fatalf("idle run %d exited %d", i+1, code)
		}
	}
	if len(hits) != 1 || !<-hits {
		t.Fatal("expected one crawl-scoped cache request over both scheduled runs")
	}
	var count, receipts int
	var sameDataThrough bool
	if err := pool.QueryRow(ctx, `SELECT n, (SELECT count(*) FROM crawl_ingest_receipts),
        (SELECT data_through = seen FROM housing_mv_refresh, observations WHERE mv_name='rolling') FROM rolling`).Scan(&count, &receipts, &sameDataThrough); err != nil {
		t.Fatal(err)
	}
	if count != 0 || receipts != 1 || !sameDataThrough {
		t.Fatalf("rolling count=%d receipts=%d observation preserved=%v", count, receipts, sameDataThrough)
	}
	if wm, ok := watermarkOf(t, pool); !ok || !wm.Equal(cursor) {
		t.Fatalf("idle refresh moved cursor to %s", wm)
	}
}

func TestCrawlFinalize_EmptyRefreshHistoryRetriesSkippedView_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	_, err := pool.Exec(ctx, `DELETE FROM housing_mv_refresh;
        CREATE FUNCTION refresh_housing_materialized_views() RETURNS void LANGUAGE plpgsql AS $$
        BEGIN RAISE WARNING 'Skipping mv_example: busy'; END $$;`)
	if err != nil {
		t.Fatal(err)
	}
	ops := productionFinalizeOps(pool)
	ops.revalidate = func(string) { t.Fatal("revalidated after skipped refresh") }
	for i := 0; i < 2; i++ {
		if code := runCrawlFinalizeWith(ctx, pool, ops, "test-holder", time.Now().UTC()); code != 1 {
			t.Fatalf("attempt %d exited %d", i+1, code)
		}
	}
	if _, ok := watermarkOf(t, pool); ok {
		t.Fatal("idle refresh created an ingest cursor")
	}
}

// TestCrawlFinalize_RunsStepsInOrderAndAdvances_Integration: after ingest writes, the steps
// run in dependency order, the cache is busted once, and the cursor moves to the newest
// receipt. A second run is then a no-op.
func TestCrawlFinalize_RunsStepsInOrderAndAdvances_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	now := time.Now().UTC()
	insertReceipt(t, pool, "a", now.Add(-30*time.Minute))
	insertReceipt(t, pool, "b", now.Add(-10*time.Minute))

	var rec finalizeRecorder
	ran, err := crawlFinalize(ctx, pool, rec.ops(), now)
	if err != nil {
		t.Fatalf("crawlFinalize: %v", err)
	}
	if !ran {
		t.Fatal("finalize must run when the ingest has written")
	}
	want := []string{"suburb", "listing", "price-event", "mv", "revalidate:crawl-finalize"}
	if strings.Join(rec.calls, ",") != strings.Join(want, ",") {
		t.Fatalf("steps = %v, want %v", rec.calls, want)
	}
	var newest time.Time
	if err := pool.QueryRow(ctx, `SELECT max(created_at) FROM crawl_ingest_receipts`).Scan(&newest); err != nil {
		t.Fatalf("newest receipt: %v", err)
	}
	// The cursor is the newest receipt, held crawlWatermarkMargin behind the run start.
	wantCursor := newest
	if floor := now.Add(-crawlWatermarkMargin); wantCursor.After(floor) {
		wantCursor = floor
	}
	if wm, ok := watermarkOf(t, pool); !ok || !closeTo(wm, wantCursor) {
		t.Fatalf("watermark = %s (ok=%v), want %s (newest receipt %s, held behind the run start)", wm, ok, wantCursor, newest)
	}

	rec.calls = nil
	if ran, err := crawlFinalize(ctx, pool, rec.ops(), now); err != nil || ran || len(rec.calls) != 0 {
		t.Fatalf("second run: ran=%v err=%v calls=%v, want a no-op", ran, err, rec.calls)
	}
}

// TestCrawlFinalize_MVFailureHoldsCursorAndBust_Integration: a failed MV refresh stops the
// run before the cache bust, and the cursor stays put so the next run retries the same data.
func TestCrawlFinalize_MVFailureHoldsCursorAndBust_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	now := time.Now().UTC()
	insertReceipt(t, pool, "a", now.Add(-5*time.Minute))

	rec := finalizeRecorder{failMV: errors.New("refresh blocked")}
	if _, err := crawlFinalize(ctx, pool, rec.ops(), now); err == nil {
		t.Fatal("a failed MV refresh must fail the run")
	}
	for _, c := range rec.calls {
		if strings.HasPrefix(c, "revalidate") {
			t.Fatalf("cache bust ran after a failed refresh: %v", rec.calls)
		}
	}
	if _, ok := watermarkOf(t, pool); ok {
		t.Fatal("the cursor moved although the refresh failed")
	}
}

// TestCrawlFinalize_PrunesOldReceipts_Integration: receipts older than 14 days are removed,
// and newer ones are kept.
func TestCrawlFinalize_PrunesOldReceipts_Integration(t *testing.T) {
	pool := openServerTestPool(t)
	ctx := context.Background()
	now := time.Now().UTC()
	insertReceipt(t, pool, "day-20", now.Add(-20*24*time.Hour))
	insertReceipt(t, pool, "day-15", now.Add(-15*24*time.Hour))
	insertReceipt(t, pool, "day-13", now.Add(-13*24*time.Hour))
	insertReceipt(t, pool, "day-1", now.Add(-24*time.Hour))

	var rec finalizeRecorder
	if _, err := crawlFinalize(ctx, pool, rec.ops(), now); err != nil {
		t.Fatalf("crawlFinalize: %v", err)
	}
	rows, err := pool.Query(ctx, `SELECT key FROM crawl_ingest_receipts ORDER BY key`)
	if err != nil {
		t.Fatalf("list receipts: %v", err)
	}
	defer rows.Close()
	var kept []string
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			t.Fatalf("scan: %v", err)
		}
		kept = append(kept, k)
	}
	if strings.Join(kept, ",") != "day-1,day-13" {
		t.Fatalf("receipts kept = %v, want day-1 and day-13 (the 14-day window), older ones pruned", kept)
	}
}
