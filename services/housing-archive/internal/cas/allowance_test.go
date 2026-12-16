package cas

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
)

var (
	errInjectedRead   = errors.New("injected mid-read failure")
	errInjectedWrite  = errors.New("injected zstd write failure")
	errInjectedSync   = errors.New("injected zstd sync failure")
	errInjectedRename = errors.New("injected rename failure")
	errInjectedCommit = errors.New("injected SQLite commit failure")
)

type failingReader struct {
	reader io.Reader
	err    error
}

func (r *failingReader) Read(buffer []byte) (int, error) {
	n, err := r.reader.Read(buffer)
	if err != nil {
		return n, err
	}
	if n > 0 {
		return n, r.err
	}
	return 0, r.err
}

type cancelingReader struct {
	ctx    context.Context
	cancel context.CancelFunc
	data   []byte
	done   bool
}

func (r *cancelingReader) Read(buffer []byte) (int, error) {
	if r.done {
		return 0, io.EOF
	}
	r.done = true
	n := copy(buffer, r.data)
	r.cancel()
	return n, nil
}

func TestAllowanceIdenticalPutAtOrNearCapReusesChargedArtifact(t *testing.T) {
	contents := []byte("externally supplied identical artifact bytes")
	for _, remaining := range []int64{0, 1} {
		t.Run(fmt.Sprintf("remaining_%d", remaining), func(t *testing.T) {
			fixture := newStoreFixture(t, int64(len(contents))+remaining)
			request := fixture.request()
			first, err := fixture.put(context.Background(), contents, request)
			if err != nil {
				t.Fatalf("initial Put: %v", err)
			}
			if got := fixture.committedBytes(); got != int64(len(contents)) {
				t.Fatalf("initial committed bytes = %d, want %d", got, len(contents))
			}

			identical, err := fixture.put(context.Background(), contents, request)
			if err != nil {
				t.Fatalf("identical external Put with %d bytes remaining: %v", remaining, err)
			}
			if !identical.Reused || identical.SHA256 != first.SHA256 || identical.Original != first.Original || identical.Compressed != first.Compressed {
				t.Fatalf("identical Result = %+v, first = %+v", identical, first)
			}
			if got := fixture.committedBytes(); got != int64(len(contents)) {
				t.Fatalf("dedup committed bytes = %d, want unchanged %d", got, len(contents))
			}
			if got := fixture.reservationCount(); got != 0 {
				t.Fatalf("reservations after identical Put = %d, want zero", got)
			}
			var artifactRows, explorationRows int
			if err := fixture.db.QueryRow(`SELECT count(*) FROM artifacts`).Scan(&artifactRows); err != nil {
				t.Fatal(err)
			}
			if err := fixture.db.QueryRow(`SELECT count(*) FROM exploration_artifacts`).Scan(&explorationRows); err != nil {
				t.Fatal(err)
			}
			if artifactRows != 1 || explorationRows != 1 {
				t.Fatalf("artifact/exploration rows = %d/%d, want exactly one of each", artifactRows, explorationRows)
			}
		})
	}
}

func TestAllowanceDedupAtCapSkipsChargeButPreservesLiveReservation(t *testing.T) {
	contents := []byte("dedup with a concurrent live reservation")
	fixture := newStoreFixture(t, int64(len(contents)))
	request := fixture.request()
	if _, err := fixture.put(context.Background(), contents, request); err != nil {
		t.Fatal(err)
	}
	fixture.insertReservation("live-reservation", fixture.runID, fixture.owner, 19)
	identical, err := fixture.put(context.Background(), contents, request)
	if err != nil {
		t.Fatalf("dedup at cap with live reservation: %v", err)
	}
	if !identical.Reused || fixture.committedBytes() != int64(len(contents)) {
		t.Fatalf("dedup Result/bytes = %+v/%d", identical, fixture.committedBytes())
	}
	assertLiveReservation(t, fixture)

	newRequest := fixture.request()
	newRequest.SafeExt = "json"
	newRequest.MediaType = "application/json"
	if result, err := fixture.put(context.Background(), []byte("distinct new bytes"), newRequest); !errors.Is(err, ErrAllowanceExceeded) || result != (Result{}) {
		t.Fatalf("new artifact over cap = %+v, %v; want zero Result and ErrAllowanceExceeded", result, err)
	}
	if fixture.committedBytes() != int64(len(contents)) {
		t.Fatalf("failed new artifact changed committed bytes to %d", fixture.committedBytes())
	}
	assertLiveReservation(t, fixture)
}

func TestAllowanceCumulative500MiBAcrossKindsAndRuns(t *testing.T) {
	const explorationCap = int64(500 * 1024 * 1024)
	fixture := newStoreFixture(t, explorationCap)
	ctx := context.Background()
	detail := []byte("synthetic detail bytes")
	metadata := []byte("synthetic metadata bytes")
	media := []byte("synthetic media bytes")

	first, err := fixture.put(ctx, detail, fixture.request())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.put(ctx, detail, fixture.request()); err != nil {
		t.Fatalf("same-run duplicate: %v", err)
	}
	if got := fixture.committedBytes(); got != int64(len(detail)) {
		t.Fatalf("same-run dedup bytes = %d, want %d", got, len(detail))
	}

	// Move to a later successful run without weakening the fencing schema.
	fixture.exec(`UPDATE runs SET state = 'succeeded', finished_at_unix_ms = 2000 WHERE run_id = ?`, fixture.runID)
	fixture.runID = "run-cas-2"
	fixture.owner = ledger.Owner{ID: "owner-cas-2", FencingToken: 2, PID: 102, ProcessStart: fixture.owner.ProcessStart + 1, BootID: "boot-cas"}
	fixture.exec(`INSERT INTO runs (
		run_id, exploration_id, target_id, owner_id, fencing_token, pid,
		process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
		state, completion_revision, created_at_unix_ms
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 2000, 60000, 'running', 0, 2000)`,
		fixture.runID, fixture.explorationID, fixture.targetID, fixture.owner.ID, fixture.owner.FencingToken,
		fixture.owner.PID, fixture.owner.ProcessStart, fixture.owner.BootID)
	metadataRequest := fixture.request()
	metadataRequest.SafeExt = "json"
	metadataRequest.MediaType = "application/json"
	if _, err := fixture.put(ctx, metadata, metadataRequest); err != nil {
		t.Fatalf("metadata Put: %v", err)
	}
	if _, err := fixture.put(ctx, metadata, metadataRequest); err != nil {
		t.Fatalf("cross-observation metadata duplicate: %v", err)
	}

	// Existing committed accounting represents earlier detail/metadata/media
	// artifacts without allocating hundreds of MiB in this unit test.
	accounted := int64(len(detail) + len(metadata))
	for index, size := range []int64{200 * 1024 * 1024, 100 * 1024 * 1024, explorationCap - int64(len(media)) - accounted - 300*1024*1024} {
		hash := strings.Repeat(string(rune('a'+index)), 64)
		path := fmt.Sprintf("objects/sha256/%s/%s/%s.json.zst", hash[:2], hash[2:4], hash)
		fixture.exec(`INSERT INTO artifacts (
			sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
		) VALUES (?, 'application/json', ?, 1, 'zstd', ?)`, hash, size, path)
		fixture.exec(`INSERT INTO exploration_artifacts (
			exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
		) VALUES (?, ?, ?, 1)`, fixture.explorationID, hash, size)
	}
	mediaRequest := fixture.request()
	mediaRequest.SafeExt = "jpg"
	mediaRequest.MediaType = "image/jpeg"
	if _, err := fixture.put(ctx, media, mediaRequest); err != nil {
		t.Fatalf("Put at exact 500 MiB allowance: %v", err)
	}
	if got := fixture.committedBytes(); got != explorationCap {
		t.Fatalf("committed bytes = %d, want exactly 500 MiB (%d)", got, explorationCap)
	}
	resumedMedia, err := fixture.put(ctx, media, mediaRequest)
	if err != nil {
		t.Fatalf("identical media Put at exact 500 MiB: %v", err)
	}
	if !resumedMedia.Reused || fixture.committedBytes() != explorationCap {
		t.Fatalf("exact-cap dedup Result/bytes = %+v/%d", resumedMedia, fixture.committedBytes())
	}

	unrelated := filepath.Join(fixture.rootPath, ".cas-original-unrelated.tmp")
	if err := os.WriteFile(unrelated, []byte("other attempt"), 0o600); err != nil {
		t.Fatal(err)
	}
	over := fixture.request()
	over.SafeExt = "png"
	over.MediaType = "image/png"
	result, err := fixture.put(ctx, []byte("one byte beyond the cap"), over)
	if !errors.Is(err, ErrAllowanceExceeded) {
		t.Fatalf("over-cap error = %v, want ErrAllowanceExceeded", err)
	}
	if result != (Result{}) {
		t.Fatalf("over-cap Result = %+v, want zero/non-zero outcome", result)
	}
	if got := fixture.committedBytes(); got != explorationCap {
		t.Fatalf("over-cap changed committed bytes to %d", got)
	}
	if got := fixture.reservationCount(); got != 0 {
		t.Fatalf("over-cap reservations = %d, want zero", got)
	}
	if got, err := os.ReadFile(unrelated); err != nil || string(got) != "other attempt" {
		t.Fatalf("unrelated temporary file was removed or changed: %q, %v", got, err)
	}
	if first.SHA256 == "" {
		t.Fatal("prior artifact identity was lost")
	}
	var priorObjects int
	if err := fixture.db.QueryRow(`SELECT count(*) FROM artifacts WHERE sha256 = ?`, first.SHA256).Scan(&priorObjects); err != nil || priorObjects != 1 {
		t.Fatalf("prior artifact count = %d, err = %v", priorObjects, err)
	}
}

func TestAllowancePerFileOversizeIsDistinctFromExplorationCap(t *testing.T) {
	fixture := newStoreFixture(t, 1<<20)
	request := fixture.request()
	request.Limit = 4
	result, err := fixture.put(context.Background(), []byte("12345"), request)
	if !errors.Is(err, ErrFileTooLarge) || errors.Is(err, ErrAllowanceExceeded) {
		t.Fatalf("per-file oversize = result %+v err %v, want only ErrFileTooLarge", result, err)
	}
	if result != (Result{}) || fixture.artifactCount() != 0 || fixture.reservationCount() != 0 {
		t.Fatalf("per-file oversize left result/artifacts/reservations = %+v/%d/%d", result, fixture.artifactCount(), fixture.reservationCount())
	}
}

func TestAllowanceOverCapRemovesOnlyCurrentTemporaryAndPreservesPriorWork(t *testing.T) {
	prior := []byte("committed synthetic prior artifact")
	fixture := newStoreFixture(t, int64(len(prior))+4)
	first, err := fixture.put(context.Background(), prior, fixture.request())
	if err != nil {
		t.Fatal(err)
	}
	objectPath := filepath.Join(fixture.rootPath, filepath.FromSlash(first.RelativePath))
	before, err := os.ReadFile(objectPath)
	if err != nil {
		t.Fatal(err)
	}
	unrelated := filepath.Join(fixture.rootPath, ".cas-original-unrelated.tmp")
	if err := os.WriteFile(unrelated, []byte("another live attempt"), 0o600); err != nil {
		t.Fatal(err)
	}
	result, err := fixture.put(context.Background(), []byte("more than four remaining bytes"), fixture.request())
	if !errors.Is(err, ErrAllowanceExceeded) || result != (Result{}) {
		t.Fatalf("over-cap Put = %+v, %v; want zero Result and ErrAllowanceExceeded", result, err)
	}
	if got := fixture.reservationCount(); got != 0 {
		t.Fatalf("over-cap reservation count = %d, want zero", got)
	}
	entries, err := os.ReadDir(fixture.rootPath)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".cas-original-") && entry.Name() != filepath.Base(unrelated) {
			t.Errorf("current or unrelated temporary %q remains/was mishandled", entry.Name())
		}
	}
	if got, err := os.ReadFile(unrelated); err != nil || string(got) != "another live attempt" {
		t.Fatalf("unrelated live temporary changed: %q, %v", got, err)
	}
	after, err := os.ReadFile(objectPath)
	if err != nil || !bytes.Equal(after, before) {
		t.Fatalf("prior CAS object changed after over-cap attempt: %v", err)
	}
}

func TestAllowanceOrdinaryFailureReleasesReservationAndIdenticalRetrySucceeds(t *testing.T) {
	contents := []byte("small-cap synthetic payload used for failure and retry")
	const liveReserved = int64(17)
	tests := []struct {
		name string
		put  func(*testing.T, *storeFixture, PutRequest) (Result, error)
	}{
		{
			name: "mid-read failure",
			put: func(t *testing.T, fixture *storeFixture, request PutRequest) (Result, error) {
				reader := &failingReader{reader: bytes.NewReader(contents), err: errInjectedRead}
				return fixture.store.Put(context.Background(), reader, request, noCommit)
			},
		},
		{
			name: "caller cancellation",
			put: func(t *testing.T, fixture *storeFixture, request PutRequest) (Result, error) {
				ctx, cancel := context.WithCancel(context.Background())
				reader := &cancelingReader{ctx: ctx, cancel: cancel, data: contents}
				return fixture.store.Put(ctx, reader, request, noCommit)
			},
		},
		{
			name: "zstd write",
			put: func(t *testing.T, fixture *storeFixture, request PutRequest) (Result, error) {
				fixture.store.deps.compress = func(context.Context, io.Writer, io.Reader) error { return errInjectedWrite }
				return fixture.store.Put(context.Background(), bytes.NewReader(contents), request, noCommit)
			},
		},
		{
			name: "zstd sync",
			put: func(t *testing.T, fixture *storeFixture, request PutRequest) (Result, error) {
				var syncs atomic.Int32
				fixture.store.deps.syncFile = func(file *os.File) error {
					if syncs.Add(1) == 2 {
						return errInjectedSync
					}
					return file.Sync()
				}
				return fixture.store.Put(context.Background(), bytes.NewReader(contents), request, noCommit)
			},
		},
		{
			name: "atomic rename",
			put: func(t *testing.T, fixture *storeFixture, request PutRequest) (Result, error) {
				fixture.store.deps.rename = func(*os.File, string, string) error { return errInjectedRename }
				return fixture.store.Put(context.Background(), bytes.NewReader(contents), request, noCommit)
			},
		},
		{
			name: "SQLite commit",
			put: func(t *testing.T, fixture *storeFixture, request PutRequest) (Result, error) {
				var transactions atomic.Int32
				fixture.store.deps.writeTx = func(ctx context.Context, fn func(*sql.Tx) error) error {
					if transactions.Add(1) != 2 {
						return fixture.db.WriteTx(ctx, fn)
					}
					return fixture.db.WriteTx(ctx, func(tx *sql.Tx) error {
						if err := fn(tx); err != nil {
							return err
						}
						return errInjectedCommit
					})
				}
				return fixture.store.Put(context.Background(), bytes.NewReader(contents), request, noCommit)
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newStoreFixture(t, int64(len(contents))+liveReserved)
			fixture.insertReservation("live-reservation", fixture.runID, fixture.owner, liveReserved)
			request := fixture.request()
			result, err := test.put(t, fixture, request)
			if err == nil {
				t.Fatalf("injected failure returned success: %+v", result)
			}
			if result != (Result{}) {
				t.Fatalf("failed Put returned Result %+v", result)
			}
			if got := fixture.reservationCountFor(fixture.runID); got != 1 {
				t.Fatalf("reservations after failure = %d, want only concurrent live reservation", got)
			}
			assertLiveReservation(t, fixture)

			// Reset every injected hook, then retry the identical owner/content/cap.
			fixture.store.deps = storeDeps{}
			retried, err := fixture.put(context.Background(), contents, request)
			if err != nil {
				t.Fatalf("identical retry under unchanged small cap: %v", err)
			}
			if retried.Original != int64(len(contents)) {
				t.Fatalf("retry original size = %d, want %d", retried.Original, len(contents))
			}
			if got := fixture.committedBytes(); got != int64(len(contents)) {
				t.Fatalf("retry committed bytes = %d, want %d with no double charge", got, len(contents))
			}
			assertLiveReservation(t, fixture)
			if got := fixture.reservationCount(); got != 1 {
				t.Fatalf("reservations after retry = %d, want only live reservation", got)
			}
		})
	}
}

func TestReservationCrashRemainsForNewerTokenRecoveryAndRetryDoesNotDoubleCharge(t *testing.T) {
	contents := []byte("synthetic crash recovery payload")
	const recoveredLiveReservation = int64(11)
	for _, test := range []struct {
		name       string
		crash      func(*Store)
		wantObject bool
	}{
		{
			name: "immediately before rename",
			crash: func(store *Store) {
				store.deps.rename = func(*os.File, string, string) error { return errSimulatedCrash }
			},
			wantObject: false,
		},
		{
			name: "after rename before SQLite commit",
			crash: func(store *Store) {
				store.deps.beforeCommit = func() error { return errSimulatedCrash }
			},
			wantObject: true,
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newStoreFixture(t, int64(len(contents))+recoveredLiveReservation)
			request := fixture.request()
			test.crash(fixture.store)
			result, err := fixture.put(context.Background(), contents, request)
			if !errors.Is(err, errSimulatedCrash) {
				t.Fatalf("crash Put error = %v, want simulated crash", err)
			}
			if result != (Result{}) {
				t.Fatalf("crashed Put returned success Result: %+v", result)
			}
			if got := fixture.reservationCountFor(fixture.runID); got != 1 {
				t.Fatalf("crashed owner reservations = %d, want retained for Task 6 recovery", got)
			}
			digestPath := expectedObjectPath(t, fixture, contents, request.SafeExt)
			_, statErr := os.Stat(digestPath)
			if test.wantObject && statErr != nil {
				t.Fatalf("crash after rename left no durable orphan: %v", statErr)
			}
			if !test.wantObject && !os.IsNotExist(statErr) {
				t.Fatalf("crash before rename left destination or unexpected stat error: %v", statErr)
			}
			var artifactRows int
			if err := fixture.db.QueryRow(`SELECT count(*) FROM artifacts`).Scan(&artifactRows); err != nil || artifactRows != 0 {
				t.Fatalf("crashed artifact rows = %d, err = %v; want no SQLite commit", artifactRows, err)
			}

			fixture.recoverOwner(t)
			if got := fixture.reservationCount(); got != 0 {
				t.Fatalf("newer-token recovery reservations = %d, want crashed reservation released", got)
			}
			// A separate active operation under the recovered owner must survive both
			// the retry's cleanup and its successful same-transaction release.
			fixture.insertReservation("recovered-live-reservation", fixture.runID, fixture.owner, recoveredLiveReservation)
			fixture.store.deps = storeDeps{}
			retryRequest := fixture.request()
			retried, err := fixture.put(context.Background(), contents, retryRequest)
			if err != nil {
				t.Fatalf("recovered retry: %v", err)
			}
			if retried.Original != int64(len(contents)) || retried.Reused != test.wantObject {
				t.Fatalf("recovered retry Result = %+v, want Reused=%v", retried, test.wantObject)
			}
			if got := fixture.committedBytes(); got != int64(len(contents)) {
				t.Fatalf("recovered retry charged %d bytes, want exactly %d", got, len(contents))
			}
			assertLiveReservation(t, fixture)
		})
	}
}

func TestReservationFencedCleanupHasNoBroadFallback(t *testing.T) {
	contents := []byte("fenced cleanup payload")
	fixture := newStoreFixture(t, int64(len(contents))+23)
	request := fixture.request()
	oldRun := fixture.runID
	oldOwner := fixture.owner
	reader := &fencingReader{
		data: contents,
		fence: func() error {
			return fixture.db.WriteTx(context.Background(), func(tx *sql.Tx) error {
				if _, err := tx.Exec(`UPDATE runs SET state = 'interrupted', finished_at_unix_ms = 2000 WHERE run_id = ?`, oldRun); err != nil {
					return err
				}
				newOwner := ledger.Owner{ID: "newer-live-owner", FencingToken: 2, PID: 102, ProcessStart: oldOwner.ProcessStart + 1, BootID: oldOwner.BootID}
				_, err := tx.Exec(`INSERT INTO runs (
					run_id, exploration_id, target_id, owner_id, fencing_token, pid,
					process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
					state, completion_revision, created_at_unix_ms
				) VALUES ('newer-live-run', ?, ?, ?, 2, ?, ?, ?, 2000, 60000, 'running', 0, 2000)`,
					fixture.explorationID, fixture.targetID, newOwner.ID, newOwner.PID, newOwner.ProcessStart, newOwner.BootID)
				if err != nil {
					return err
				}
				_, err = tx.Exec(`INSERT INTO byte_reservations (
					reservation_id, exploration_id, run_id, owner_id, fencing_token, reserved_bytes, created_at_unix_ms
				) VALUES ('newer-live-reservation', ?, 'newer-live-run', ?, 2, 23, 2000)`, fixture.explorationID, newOwner.ID)
				return err
			})
		},
	}
	_, err := fixture.store.Put(context.Background(), reader, request, noCommit)
	if !errors.Is(err, errInjectedRead) || !errors.Is(err, ledger.ErrFenced) {
		var cleanup *reservationCleanupError
		errors.As(err, &cleanup)
		t.Fatalf("fenced cleanup error = %v (original=%v fenced=%v cause=%v reason=%v), want original read failure and ErrFenced", err, errors.Is(err, errInjectedRead), errors.Is(err, ledger.ErrFenced), cleanup.cause, cleanup.reason)
	}
	if !errors.Is(err, ErrReservationCleanup) {
		t.Fatalf("fenced cleanup error = %v, want closed ErrReservationCleanup", err)
	}
	for _, id := range []string{"newer-live-reservation"} {
		var count int
		if err := fixture.db.QueryRow(`SELECT count(*) FROM byte_reservations WHERE reservation_id = ?`, id).Scan(&count); err != nil || count != 1 {
			t.Fatalf("live reservation %q count = %d, err = %v; broad cleanup suspected", id, count, err)
		}
	}
	var oldCount int
	if err := fixture.db.QueryRow(`SELECT count(*) FROM byte_reservations WHERE run_id = ?`, oldRun).Scan(&oldCount); err != nil || oldCount != 1 {
		t.Fatalf("interrupted reservation count = %d, err = %v; newer recovery must own it", oldCount, err)
	}
}

func TestReservationCleanupFailureIsClosedRetryableAndPreservesOriginal(t *testing.T) {
	contents := []byte("cleanup failure payload")
	fixture := newStoreFixture(t, int64(len(contents)))
	var transactions atomic.Int32
	fixture.store.deps.writeTx = func(ctx context.Context, fn func(*sql.Tx) error) error {
		if transactions.Add(1) == 2 {
			return errInjectedCommit
		}
		return fixture.db.WriteTx(ctx, fn)
	}
	_, err := fixture.store.Put(context.Background(), &failingReader{reader: bytes.NewReader(contents), err: errInjectedRead}, fixture.request(), noCommit)
	if !errors.Is(err, errInjectedRead) {
		t.Fatalf("cleanup failure hid original read outcome: %v", err)
	}
	if !errors.Is(err, ErrReservationCleanup) || !errors.Is(err, errInjectedCommit) {
		var cleanup *reservationCleanupError
		errors.As(err, &cleanup)
		t.Fatalf("cleanup error = %v (cleanup=%v commit=%v cause=%v reason=%v), want closed retryable cleanup and cause", err, errors.Is(err, ErrReservationCleanup), errors.Is(err, errInjectedCommit), cleanup.cause, cleanup.reason)
	}
	var retryable RetryableError
	if !errors.As(err, &retryable) || !retryable.Retryable() {
		t.Fatalf("cleanup error does not expose closed retryable classification: %v", err)
	}
}

type fencingReader struct {
	data  []byte
	fence func() error
	done  bool
}

func (r *fencingReader) Read(buffer []byte) (int, error) {
	if r.done {
		return 0, io.EOF
	}
	r.done = true
	if err := r.fence(); err != nil {
		return 0, err
	}
	n := copy(buffer, r.data)
	return n, errInjectedRead
}

func noCommit(context.Context, *sql.Tx, Result) error { return nil }

func assertLiveReservation(t *testing.T, fixture *storeFixture) {
	t.Helper()
	var count int
	if err := fixture.db.QueryRow(`SELECT count(*) FROM byte_reservations
		WHERE reservation_id IN ('live-reservation', 'recovered-live-reservation')`).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("live reservations = %d, want exactly one unchanged reservation", count)
	}
}

func expectedObjectPath(t *testing.T, fixture *storeFixture, contents []byte, safeExt string) string {
	t.Helper()
	digestBytes := sha256.Sum256(contents)
	digest := hex.EncodeToString(digestBytes[:])
	return filepath.Join(fixture.rootPath, "objects", "sha256", digest[:2], digest[2:4], digest+"."+safeExt+".zst")
}
