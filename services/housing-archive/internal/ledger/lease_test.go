package ledger

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
)

type fakeProcessInspector struct {
	mu        sync.Mutex
	processes map[int]browser.ProcessIdentity
	errors    map[int]error
}

func (f *fakeProcessInspector) InspectProcess(ctx context.Context, pid int) (browser.ProcessIdentity, bool, error) {
	if err := ctx.Err(); err != nil {
		return browser.ProcessIdentity{}, false, err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.errors[pid]; err != nil {
		return browser.ProcessIdentity{}, false, err
	}
	identity, found := f.processes[pid]
	return identity, found, nil
}

func (f *fakeProcessInspector) put(identity browser.ProcessIdentity) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.processes[identity.PID] = identity
	delete(f.errors, identity.PID)
}

func (f *fakeProcessInspector) remove(pid int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	delete(f.processes, pid)
}

func (f *fakeProcessInspector) fail(pid int, err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.errors[pid] = err
}

type leaseTestFixture struct {
	db        *DB
	lease     *Lease
	inspector *fakeProcessInspector
	now       time.Time
}

func newLeaseTestFixture(t *testing.T) *leaseTestFixture {
	t.Helper()
	db, _, _ := newTestLedger(t)
	seedTarget(t, db, "target-1", "rea")
	seedTarget(t, db, "target-2", "domain")
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", "target-1")
	seedMember(t, db, "exploration-1", "target-2")

	fixture := &leaseTestFixture{
		db:  db,
		now: time.Unix(1_700_000_000, 0),
		inspector: &fakeProcessInspector{
			processes: make(map[int]browser.ProcessIdentity),
			errors:    make(map[int]error),
		},
	}
	fixture.inspector.put(browser.ProcessIdentity{
		PID: 101, ProcessStart: 1_600_000_000_123_456_000, BootID: "boot-a",
	})
	random := make([]byte, 256)
	for index := range random {
		random[index] = byte(index)
	}
	fixture.lease = &Lease{
		DB:                db,
		Now:               func() time.Time { return fixture.now },
		HeartbeatInterval: time.Second,
		Expiry:            10 * time.Second,
		Random:            bytes.NewReader(random),
		Inspector:         fixture.inspector,
		PID:               101,
	}
	return fixture
}

func (f *leaseTestFixture) replaceCurrentProcess(identity browser.ProcessIdentity) {
	f.inspector.put(identity)
	f.lease.PID = identity.PID
}

func TestLeaseHeartbeatAndLiveOwner(t *testing.T) {
	fixture := newLeaseTestFixture(t)
	ctx := context.Background()
	owner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-1", "run-1")
	if err != nil {
		t.Fatalf("acquire: %v", err)
	}
	if owner.ID == "" || owner.FencingToken != 1 || owner.PID != 101 || owner.ProcessStart != 1_600_000_000_123_456_000 || owner.BootID != "boot-a" {
		t.Fatalf("owner identity = %+v", owner)
	}

	fixture.now = fixture.now.Add(2 * time.Second)
	if err := fixture.lease.Heartbeat(ctx, "run-1", owner); err != nil {
		t.Fatalf("heartbeat live owner: %v", err)
	}
	var heartbeat, expiry int64
	if err := fixture.db.QueryRow(`SELECT heartbeat_at_unix_ms, expires_at_unix_ms FROM runs WHERE run_id = 'run-1'`).Scan(&heartbeat, &expiry); err != nil {
		t.Fatal(err)
	}
	if heartbeat != fixture.now.UnixMilli() || expiry != fixture.now.Add(fixture.lease.Expiry).UnixMilli() {
		t.Fatalf("heartbeat/expiry = %d/%d, want %d/%d", heartbeat, expiry, fixture.now.UnixMilli(), fixture.now.Add(fixture.lease.Expiry).UnixMilli())
	}

	if _, err := fixture.lease.Acquire(ctx, "exploration-1", "target-2", "run-2"); !errors.Is(err, ErrLeaseHeld) {
		t.Fatalf("acquire during live lease error = %v, want ErrLeaseHeld", err)
	}
	assertRunState(t, fixture.db, "run-1", "running", 1)
}

func TestLeaseRecoveryForDeadExpiredRebootAndPIDReuse(t *testing.T) {
	for _, test := range []struct {
		name      string
		interrupt func(*leaseTestFixture, Owner)
	}{
		{
			name: "dead owner",
			interrupt: func(f *leaseTestFixture, old Owner) {
				f.inspector.remove(old.PID)
				f.replaceCurrentProcess(browser.ProcessIdentity{PID: 102, ProcessStart: old.ProcessStart + 1, BootID: old.BootID})
			},
		},
		{
			name: "expired lease",
			interrupt: func(f *leaseTestFixture, _ Owner) {
				f.now = f.now.Add(11 * time.Second)
			},
		},
		{
			name: "reboot",
			interrupt: func(f *leaseTestFixture, old Owner) {
				f.replaceCurrentProcess(browser.ProcessIdentity{PID: old.PID, ProcessStart: old.ProcessStart, BootID: "boot-b"})
			},
		},
		{
			name: "PID reuse",
			interrupt: func(f *leaseTestFixture, old Owner) {
				f.replaceCurrentProcess(browser.ProcessIdentity{PID: old.PID, ProcessStart: old.ProcessStart + 1_000_000_000, BootID: old.BootID})
			},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newLeaseTestFixture(t)
			ctx := context.Background()
			oldOwner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-1", "run-1")
			if err != nil {
				t.Fatal(err)
			}
			test.interrupt(fixture, oldOwner)

			newOwner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-2", "run-2")
			if err != nil {
				t.Fatalf("recover and acquire: %v", err)
			}
			if newOwner.FencingToken != oldOwner.FencingToken+1 || newOwner.ID == oldOwner.ID {
				t.Fatalf("recovery owner = %+v, old = %+v", newOwner, oldOwner)
			}
			assertRunState(t, fixture.db, "run-1", "interrupted", oldOwner.FencingToken)
			assertRunState(t, fixture.db, "run-2", "running", newOwner.FencingToken)
			if err := fixture.lease.Heartbeat(ctx, "run-1", oldOwner); !errors.Is(err, ErrFenced) {
				t.Fatalf("old owner heartbeat error = %v, want ErrFenced", err)
			}
		})
	}
}

func TestLeaseProcessLookupUnknownFailsClosed(t *testing.T) {
	fixture := newLeaseTestFixture(t)
	ctx := context.Background()
	oldOwner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-1", "run-1")
	if err != nil {
		t.Fatal(err)
	}
	insertReservation(t, fixture.db, "reservation-old", "exploration-1", "run-1", oldOwner, 100)
	fixture.inspector.fail(oldOwner.PID, errors.New("synthetic sysctl failure"))
	fixture.replaceCurrentProcess(browser.ProcessIdentity{PID: 102, ProcessStart: oldOwner.ProcessStart + 1, BootID: oldOwner.BootID})
	fixture.inspector.fail(oldOwner.PID, errors.New("synthetic sysctl failure"))

	if _, err := fixture.lease.Acquire(ctx, "exploration-1", "target-2", "run-2"); !errors.Is(err, browser.ErrProcessUnknown) {
		t.Fatalf("unknown process inspection error = %v, want process_unknown", err)
	}
	assertRunState(t, fixture.db, "run-1", "running", oldOwner.FencingToken)
	assertReservationCount(t, fixture.db, "reservation-old", 1)
}

func TestLeaseExpiredOwnerCannotRenew(t *testing.T) {
	fixture := newLeaseTestFixture(t)
	owner, err := fixture.lease.Acquire(context.Background(), "exploration-1", "target-1", "run-1")
	if err != nil {
		t.Fatal(err)
	}
	fixture.now = fixture.now.Add(fixture.lease.Expiry)
	if err := fixture.lease.Heartbeat(context.Background(), "run-1", owner); !errors.Is(err, ErrLeaseExpired) {
		t.Fatalf("expired heartbeat error = %v, want ErrLeaseExpired", err)
	}
}

func TestFenceOldOwnerCannotHeartbeatMediaFinalizeOrDelete(t *testing.T) {
	fixture := newLeaseTestFixture(t)
	ctx := context.Background()
	oldOwner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-1", "run-1")
	if err != nil {
		t.Fatal(err)
	}
	fixture.now = fixture.now.Add(11 * time.Second)
	newOwner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-2", "run-2")
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.lease.Heartbeat(ctx, "run-1", oldOwner); !errors.Is(err, ErrFenced) {
		t.Fatalf("old heartbeat error = %v, want ErrFenced", err)
	}

	err = fixture.db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, "run-1", oldOwner); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO target_media_state (
			target_id, media_key, download_outcome, updated_at_unix_ms
		) VALUES ('target-1', 'media-old', 'downloaded', 1)`)
		return err
	})
	if !errors.Is(err, ErrFenced) {
		t.Fatalf("old media commit error = %v, want ErrFenced", err)
	}
	var mediaRows int
	if err := fixture.db.QueryRow(`SELECT count(*) FROM target_media_state WHERE media_key = 'media-old'`).Scan(&mediaRows); err != nil || mediaRows != 0 {
		t.Fatalf("old media commit rows = %d, err = %v", mediaRows, err)
	}

	err = fixture.db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, "run-1", oldOwner); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `UPDATE explorations SET completion_revision = 99 WHERE exploration_id = 'exploration-1'`)
		return err
	})
	if !errors.Is(err, ErrFenced) {
		t.Fatalf("old finalization error = %v, want ErrFenced", err)
	}
	var completion int64
	if err := fixture.db.QueryRow(`SELECT completion_revision FROM explorations WHERE exploration_id = 'exploration-1'`).Scan(&completion); err != nil || completion != 0 {
		t.Fatalf("old finalization completion = %d, err = %v", completion, err)
	}

	err = fixture.db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, "run-1", oldOwner); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM targets WHERE target_id = 'target-1'`)
		return err
	})
	if !errors.Is(err, ErrFenced) {
		t.Fatalf("old delete error = %v, want ErrFenced", err)
	}
	var targets int
	if err := fixture.db.QueryRow(`SELECT count(*) FROM targets WHERE target_id = 'target-1'`).Scan(&targets); err != nil || targets != 1 {
		t.Fatalf("old delete target count = %d, err = %v", targets, err)
	}

	if err := fixture.db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := CheckOwner(ctx, tx, "run-2", newOwner); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `UPDATE runs SET state = 'succeeded', finished_at_unix_ms = ? WHERE run_id = 'run-2'`, fixture.now.UnixMilli())
		return err
	}); err != nil {
		t.Fatalf("new owner fenced transition: %v", err)
	}
	assertRunState(t, fixture.db, "run-2", "succeeded", newOwner.FencingToken)
}

func TestFenceCheckOwnerComparesRunOwnerTokenAndProcessIdentity(t *testing.T) {
	fixture := newLeaseTestFixture(t)
	ctx := context.Background()
	owner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-1", "run-1")
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name   string
		runID  string
		mutate func(Owner) Owner
	}{
		{name: "run", runID: "missing-run", mutate: func(owner Owner) Owner { return owner }},
		{name: "owner ID", runID: "run-1", mutate: func(owner Owner) Owner { owner.ID = "other"; return owner }},
		{name: "fencing token", runID: "run-1", mutate: func(owner Owner) Owner { owner.FencingToken++; return owner }},
		{name: "PID", runID: "run-1", mutate: func(owner Owner) Owner { owner.PID++; return owner }},
		{name: "process start", runID: "run-1", mutate: func(owner Owner) Owner { owner.ProcessStart++; return owner }},
		{name: "boot", runID: "run-1", mutate: func(owner Owner) Owner { owner.BootID = "other"; return owner }},
	} {
		t.Run(test.name, func(t *testing.T) {
			err := fixture.db.WriteTx(ctx, func(tx *sql.Tx) error {
				return CheckOwner(ctx, tx, test.runID, test.mutate(owner))
			})
			if !errors.Is(err, ErrFenced) {
				t.Fatalf("CheckOwner error = %v, want ErrFenced", err)
			}
		})
	}
}

func TestRecoveryReservationReleasesOnlyInterruptedOwner(t *testing.T) {
	fixture := newLeaseTestFixture(t)
	ctx := context.Background()
	oldOwner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-1", "run-1")
	if err != nil {
		t.Fatal(err)
	}
	insertReservation(t, fixture.db, "reservation-old-1", "exploration-1", "run-1", oldOwner, 100)
	insertReservation(t, fixture.db, "reservation-old-2", "exploration-1", "run-1", oldOwner, 200)
	seedFetchObservation(t, fixture.db, "observation-old", "run-1", "target-1")
	seedArtifact(t, fixture.db, hashA)
	mustExec(t, fixture.db, `INSERT INTO exploration_artifacts (
		exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
	) VALUES ('exploration-1', ?, 100, 50)`, hashA)

	liveOwner := Owner{ID: "owner-live", FencingToken: 1, PID: 909, ProcessStart: 123456, BootID: "boot-live"}
	seedTarget(t, fixture.db, "target-live", "rea")
	seedExploration(t, fixture.db, "exploration-live")
	seedMember(t, fixture.db, "exploration-live", "target-live")
	insertOwnerRun(t, fixture.db, "run-live", "exploration-live", "target-live", liveOwner, "running", fixture.now, fixture.now.Add(time.Hour))
	insertReservation(t, fixture.db, "reservation-live", "exploration-live", "run-live", liveOwner, 300)

	fixture.inspector.remove(oldOwner.PID)
	fixture.replaceCurrentProcess(browser.ProcessIdentity{PID: 102, ProcessStart: oldOwner.ProcessStart + 1, BootID: oldOwner.BootID})
	newOwner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-2", "run-2")
	if err != nil {
		t.Fatalf("recovery acquire: %v", err)
	}
	insertReservation(t, fixture.db, "reservation-new", "exploration-1", "run-2", newOwner, 400)

	assertReservationCount(t, fixture.db, "reservation-old-1", 0)
	assertReservationCount(t, fixture.db, "reservation-old-2", 0)
	assertReservationCount(t, fixture.db, "reservation-live", 1)
	assertReservationCount(t, fixture.db, "reservation-new", 1)
	assertRunState(t, fixture.db, "run-live", "running", liveOwner.FencingToken)

	var outcome, requestedURL, hash string
	var started, finished int64
	if err := fixture.db.QueryRow(`SELECT outcome, requested_url, decoded_sha256, started_at_unix_ms, finished_at_unix_ms
		FROM fetch_observations WHERE observation_id = 'observation-old'`).Scan(&outcome, &requestedURL, &hash, &started, &finished); err != nil {
		t.Fatal(err)
	}
	if outcome != "success" || requestedURL != "private-request" || hash != hashA || started != 1000 || finished != 2000 {
		t.Fatalf("immutable observation changed: outcome=%q requested=%q hash=%q started=%d finished=%d", outcome, requestedURL, hash, started, finished)
	}
	var artifacts int
	if err := fixture.db.QueryRow(`SELECT count(*) FROM exploration_artifacts WHERE exploration_id = 'exploration-1' AND artifact_sha256 = ?`, hashA).Scan(&artifacts); err != nil || artifacts != 1 {
		t.Fatalf("classified CAS metadata count = %d, err = %v", artifacts, err)
	}

	if err := fixture.lease.ReleaseReservation(ctx, "exploration-1", "run-2", "reservation-new", oldOwner); !errors.Is(err, ErrFenced) {
		t.Fatalf("suspended old owner release error = %v, want ErrFenced", err)
	}
	assertReservationCount(t, fixture.db, "reservation-new", 1)
	assertReservationCount(t, fixture.db, "reservation-live", 1)

	if err := fixture.lease.ReleaseReservation(ctx, "exploration-1", "run-2", "reservation-new", newOwner); err != nil {
		t.Fatalf("new owner release: %v", err)
	}
	assertReservationCount(t, fixture.db, "reservation-new", 0)
	assertReservationCount(t, fixture.db, "reservation-live", 1)
}

func TestRecoveryReservationCleanupRollsBackWithFailedAcquire(t *testing.T) {
	fixture := newLeaseTestFixture(t)
	ctx := context.Background()
	oldOwner, err := fixture.lease.Acquire(ctx, "exploration-1", "target-1", "run-1")
	if err != nil {
		t.Fatal(err)
	}
	insertReservation(t, fixture.db, "reservation-old", "exploration-1", "run-1", oldOwner, 100)

	otherOwner := Owner{ID: "owner-other", FencingToken: 1, PID: 909, ProcessStart: 123456, BootID: "boot-other"}
	seedTarget(t, fixture.db, "target-other", "rea")
	seedExploration(t, fixture.db, "exploration-other")
	seedMember(t, fixture.db, "exploration-other", "target-other")
	insertOwnerRun(t, fixture.db, "duplicate-run", "exploration-other", "target-other", otherOwner, "succeeded", fixture.now, fixture.now.Add(time.Hour))

	fixture.inspector.remove(oldOwner.PID)
	fixture.replaceCurrentProcess(browser.ProcessIdentity{PID: 102, ProcessStart: oldOwner.ProcessStart + 1, BootID: oldOwner.BootID})
	if _, err := fixture.lease.Acquire(ctx, "exploration-1", "target-2", "duplicate-run"); err == nil {
		t.Fatal("acquire with duplicate run ID succeeded")
	}
	assertRunState(t, fixture.db, "run-1", "running", oldOwner.FencingToken)
	assertReservationCount(t, fixture.db, "reservation-old", 1)
	assertRunState(t, fixture.db, "duplicate-run", "succeeded", otherOwner.FencingToken)
}

func assertRunState(t *testing.T, db *DB, runID, wantState string, wantToken int64) {
	t.Helper()
	var state string
	var token int64
	if err := db.QueryRow(`SELECT state, fencing_token FROM runs WHERE run_id = ?`, runID).Scan(&state, &token); err != nil {
		t.Fatalf("read run %q: %v", runID, err)
	}
	if state != wantState || token != wantToken {
		t.Fatalf("run %q state/token = %s/%d, want %s/%d", runID, state, token, wantState, wantToken)
	}
}

func insertOwnerRun(t *testing.T, db *DB, runID, explorationID, targetID string, owner Owner, state string, heartbeat time.Time, expiry time.Time) {
	t.Helper()
	mustExec(t, db, `INSERT INTO runs (
		run_id, exploration_id, target_id, owner_id, fencing_token, pid,
		process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
		state, completion_revision, created_at_unix_ms, finished_at_unix_ms
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, CASE WHEN ? = 'succeeded' THEN ? ELSE NULL END)`,
		runID, explorationID, targetID, owner.ID, owner.FencingToken, owner.PID,
		owner.ProcessStart, owner.BootID, heartbeat.UnixMilli(), expiry.UnixMilli(),
		state, heartbeat.UnixMilli(), state, heartbeat.UnixMilli())
}

func insertReservation(t *testing.T, db *DB, reservationID, explorationID, runID string, owner Owner, reservedBytes int64) {
	t.Helper()
	mustExec(t, db, `INSERT INTO byte_reservations (
		reservation_id, exploration_id, run_id, owner_id, fencing_token, reserved_bytes, created_at_unix_ms
	) VALUES (?, ?, ?, ?, ?, ?, 1000)`, reservationID, explorationID, runID, owner.ID, owner.FencingToken, reservedBytes)
}

func assertReservationCount(t *testing.T, db *DB, reservationID string, want int) {
	t.Helper()
	var count int
	if err := db.QueryRow(`SELECT count(*) FROM byte_reservations WHERE reservation_id = ?`, reservationID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != want {
		t.Fatalf("reservation %q count = %d, want %d", reservationID, count, want)
	}
}
