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
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"github.com/klauspost/compress/zstd"
	_ "unsafe"
)

// Reuse the private filesystem's package-internal test entry point. Tests never
// open or write the live archive root.
//
//go:linkname openTestRoot github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs.openRoot
func openTestRoot(root, expected string) (*privatefs.Root, error)

type testProcessInspector struct {
	mu        sync.Mutex
	processes map[int]browser.ProcessIdentity
}

func (f *testProcessInspector) InspectProcess(ctx context.Context, pid int) (browser.ProcessIdentity, bool, error) {
	if err := ctx.Err(); err != nil {
		return browser.ProcessIdentity{}, false, err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	identity, found := f.processes[pid]
	return identity, found, nil
}

func (f *testProcessInspector) put(identity browser.ProcessIdentity) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.processes[identity.PID] = identity
}

func (f *testProcessInspector) remove(pid int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	delete(f.processes, pid)
}

type storeFixture struct {
	t             *testing.T
	store         *Store
	db            *ledger.DB
	root          *privatefs.Root
	rootPath      string
	lease         *ledger.Lease
	inspector     *testProcessInspector
	now           time.Time
	explorationID string
	targetID      string
	runID         string
	owner         ledger.Owner
}

func newStoreFixture(t *testing.T, allowance int64) *storeFixture {
	t.Helper()
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatalf("open temporary root: %v", err)
	}
	db, err := ledger.Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatalf("open temporary ledger: %v", err)
	}
	fixture := &storeFixture{
		t:             t,
		db:            db,
		root:          root,
		rootPath:      rootPath,
		now:           time.Unix(1_700_000_000, 0),
		explorationID: "exploration-cas",
		targetID:      "target-cas",
		runID:         "run-cas-1",
		inspector:     &testProcessInspector{processes: make(map[int]browser.ProcessIdentity)},
	}
	t.Cleanup(func() {
		_ = db.Close()
		_ = root.Close()
	})
	fixture.exec(`INSERT INTO targets (
		target_id, source, listing_id, requested_url, canonical_url,
		active, expect_photos, expect_floorplan
	) VALUES (?, 'rea', 'listing-cas', 'private-request', 'private-canonical', 1, 1, 0)`, fixture.targetID)
	fixture.exec(`INSERT INTO explorations (
		exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects,
		navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
		exploration_bytes, completion_revision, fencing_revision, created_at_unix_ms
	) VALUES (?, '[]', 10485760, 5, 120000, 3600000, 26214400, 100, ?, 0, 0, 1000)`, fixture.explorationID, allowance)
	fixture.exec(`INSERT INTO exploration_targets (
		exploration_id, target_id, media_discovery, photos_expected, photos_satisfied,
		floorplan_expected, floorplan_satisfied
	) VALUES (?, ?, 'uncertain', 1, 0, 0, 0)`, fixture.explorationID, fixture.targetID)
	fixture.inspector.put(browser.ProcessIdentity{PID: 101, ProcessStart: 1_600_000_000_123_456_000, BootID: "boot-cas"})
	random := make([]byte, 4096)
	for index := range random {
		random[index] = byte(index*31 + 7)
	}
	fixture.lease = &ledger.Lease{
		DB: db, Now: func() time.Time { return fixture.now },
		HeartbeatInterval: time.Second, Expiry: 10 * time.Second,
		Random: bytes.NewReader(random), Inspector: fixture.inspector, PID: 101,
	}
	fixture.owner, err = fixture.lease.Acquire(context.Background(), fixture.explorationID, fixture.targetID, fixture.runID)
	if err != nil {
		t.Fatalf("acquire test owner: %v", err)
	}
	fixture.store = &Store{
		Root: root,
		DB:   db,
		Now:  func() time.Time { return fixture.now },
	}
	return fixture
}

func (f *storeFixture) exec(query string, args ...any) {
	f.t.Helper()
	if _, err := f.db.Exec(query, args...); err != nil {
		f.t.Fatalf("execute test SQL: %v", err)
	}
}

func (f *storeFixture) request() PutRequest {
	return PutRequest{
		ExplorationID: f.explorationID,
		RunID:         f.runID,
		SafeExt:       "html",
		MediaType:     "text/html",
		Owner:         f.owner,
		Limit:         1 << 20,
	}
}

func (f *storeFixture) put(ctx context.Context, contents []byte, request PutRequest) (Result, error) {
	return f.store.Put(ctx, bytes.NewReader(contents), request, func(context.Context, *sql.Tx, Result) error {
		return nil
	})
}

func (f *storeFixture) recoverOwner(t *testing.T) {
	t.Helper()
	f.inspector.remove(f.owner.PID)
	f.inspector.put(browser.ProcessIdentity{PID: 102, ProcessStart: f.owner.ProcessStart + 1, BootID: f.owner.BootID})
	f.lease.PID = 102
	f.runID += "-recovered"
	f.owner, _ = f.recoverOwnerWithError(t)
}

func (f *storeFixture) recoverOwnerWithError(t *testing.T) (ledger.Owner, error) {
	t.Helper()
	owner, err := f.lease.Acquire(context.Background(), f.explorationID, f.targetID, f.runID)
	if err != nil {
		t.Fatalf("recover owner: %v", err)
	}
	return owner, nil
}

func (f *storeFixture) reservationCount() int {
	var count int
	if err := f.db.QueryRow(`SELECT count(*) FROM byte_reservations`).Scan(&count); err != nil {
		return -1
	}
	return count
}

func (f *storeFixture) reservationCountFor(runID string) int {
	var count int
	if err := f.db.QueryRow(`SELECT count(*) FROM byte_reservations WHERE run_id = ?`, runID).Scan(&count); err != nil {
		return -1
	}
	return count
}

func (f *storeFixture) committedBytes() int64 {
	var bytes int64
	if err := f.db.QueryRow(`SELECT COALESCE(sum(original_size_bytes), 0) FROM exploration_artifacts WHERE exploration_id = ?`, f.explorationID).Scan(&bytes); err != nil {
		return -1
	}
	return bytes
}

func (f *storeFixture) insertReservation(id, runID string, owner ledger.Owner, bytes int64) {
	f.exec(`INSERT INTO byte_reservations (
		reservation_id, exploration_id, run_id, owner_id, fencing_token, reserved_bytes, created_at_unix_ms
	) VALUES (?, ?, ?, ?, ?, ?, 1000)`, id, f.explorationID, runID, owner.ID, owner.FencingToken, bytes)
}

func TestStorePutSHA256ZstdRoundTripAndDuplicateObservations(t *testing.T) {
	fixture := newStoreFixture(t, 1<<20)
	contents := bytes.Repeat([]byte("synthetic decoded detail body\n"), 128)
	request := fixture.request()
	commits := 0
	commit := func(_ context.Context, tx *sql.Tx, result Result) error {
		commits++
		_, err := tx.Exec(`INSERT INTO target_media_state (
			target_id, media_key, artifact_sha256, download_outcome, updated_at_unix_ms
		) VALUES (?, ?, ?, 'downloaded', 1000)`, fixture.targetID, fmt.Sprintf("observation-%d", commits), result.SHA256)
		return err
	}
	first, err := fixture.store.Put(context.Background(), bytes.NewReader(contents), request, commit)
	if err != nil {
		t.Fatalf("first Put: %v", err)
	}
	digest := sha256.Sum256(contents)
	wantHash := hex.EncodeToString(digest[:])
	wantPath := "objects/sha256/" + wantHash[:2] + "/" + wantHash[2:4] + "/" + wantHash + ".html.zst"
	if first.SHA256 != wantHash || first.RelativePath != wantPath {
		t.Fatalf("first identity/path = %q, %q; want %q, %q", first.SHA256, first.RelativePath, wantHash, wantPath)
	}
	if first.Original != int64(len(contents)) || first.Compressed <= 0 || first.Reused {
		t.Fatalf("first Result = %+v, want original=%d compressed>0 Reused=false", first, len(contents))
	}
	objectPath := filepath.Join(fixture.rootPath, filepath.FromSlash(wantPath))
	info, err := os.Lstat(objectPath)
	if err != nil {
		t.Fatal(err)
	}
	if !info.Mode().IsRegular() || info.Mode().Perm() != 0o600 || info.Size() != first.Compressed {
		t.Fatalf("object mode/size = %v/%d, want regular 0600/%d", info.Mode(), info.Size(), first.Compressed)
	}
	compressed, err := os.ReadFile(objectPath)
	if err != nil {
		t.Fatal(err)
	}
	decoder, err := zstd.NewReader(bytes.NewReader(compressed))
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := io.ReadAll(decoder)
	decoder.Close()
	if err != nil || !bytes.Equal(decoded, contents) {
		t.Fatalf("zstd round trip length = %d, err = %v; want %d", len(decoded), err, len(contents))
	}

	second, err := fixture.store.Put(context.Background(), bytes.NewReader(contents), request, commit)
	if err != nil {
		t.Fatalf("duplicate Put: %v", err)
	}
	if !second.Reused || second.SHA256 != first.SHA256 || second.RelativePath != first.RelativePath || second.Original != first.Original || second.Compressed != first.Compressed {
		t.Fatalf("duplicate Result = %+v, first = %+v", second, first)
	}
	if commits != 2 {
		t.Fatalf("commit callbacks = %d, want one per observation", commits)
	}
	for table, want := range map[string]int{"artifacts": 1, "exploration_artifacts": 1, "target_media_state": 2, "byte_reservations": 0} {
		var got int
		if err := fixture.db.QueryRow(`SELECT count(*) FROM ` + table).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("%s count = %d, want %d", table, got, want)
		}
	}
	if got := fixture.committedBytes(); got != int64(len(contents)) {
		t.Fatalf("committed original bytes = %d, want one charge of %d", got, len(contents))
	}
}

func TestStoreDurabilityOrderPrecedesLedgerCommit(t *testing.T) {
	fixture := newStoreFixture(t, 1<<20)
	contents := []byte("synthetic crash ordered body")
	request := fixture.request()
	var events []string
	var originalName, compressedName string
	fixture.store.deps.syncFile = func(file *os.File) error {
		switch {
		case strings.Contains(file.Name(), ".cas-original-"):
			events = append(events, "original-fsync")
			originalName = file.Name()
			original := make([]byte, len(contents))
			_, err := file.ReadAt(original, 0)
			if err != nil || !bytes.Equal(original, contents) {
				t.Fatalf("original temp at fsync length=%d err=%v", len(original), err)
			}
		default:
			events = append(events, "zstd-fsync")
			compressedName = file.Name()
			if originalName == "" {
				t.Fatal("zstd fsync preceded original fsync")
			}
		}
		return file.Sync()
	}
	fixture.store.deps.validateOriginal = func(gotHash string, gotSize int64) error {
		events = append(events, "validate-original")
		digest := sha256.Sum256(contents)
		if gotHash != hex.EncodeToString(digest[:]) || gotSize != int64(len(contents)) {
			t.Fatalf("validated hash/size = %q/%d", gotHash, gotSize)
		}
		return nil
	}
	fixture.store.deps.compress = func(ctx context.Context, dst io.Writer, src io.Reader) error {
		events = append(events, "zstd-write")
		return compressZstd(ctx, dst, src)
	}
	fixture.store.deps.rename = func(parent *os.File, oldName, newName string) error {
		events = append(events, "rename")
		if compressedName == "" || oldName != filepath.Base(compressedName) {
			t.Fatalf("rename temp = %q, want synced zstd temp %q", oldName, compressedName)
		}
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, "objects")); err != nil {
			t.Fatal(err)
		}
		return renameNoReplace(parent, oldName, newName)
	}
	fixture.store.deps.syncDir = func(directory *os.File) error {
		relative := strings.TrimPrefix(directory.Name(), "private-archive-root")
		relative = strings.TrimPrefix(relative, string(os.PathSeparator))
		if relative == "" {
			relative = "."
		}
		events = append(events, "dir-fsync:"+filepath.ToSlash(relative))
		return directory.Sync()
	}
	fixture.store.deps.writeTx = func(ctx context.Context, fn func(*sql.Tx) error) error {
		if err := fixture.db.WriteTx(ctx, fn); err != nil {
			return err
		}
		if len(events) == 0 {
			events = append(events, "reservation-commit")
		} else {
			events = append(events, "sqlite-commit")
		}
		return nil
	}
	result, err := fixture.store.Put(context.Background(), bytes.NewReader(contents), request, func(_ context.Context, _ *sql.Tx, got Result) error {
		events = append(events, "commit-callback")
		if got.RelativePath == "" || got.Compressed == 0 {
			t.Fatalf("durable Result passed to commit = %+v", got)
		}
		if _, err := os.Stat(filepath.Join(fixture.rootPath, filepath.FromSlash(got.RelativePath))); err != nil {
			t.Fatalf("object absent before ledger callback: %v", err)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("Put: %v", err)
	}
	digest := sha256.Sum256(contents)
	prefix := fmt.Sprintf("objects/sha256/%x/%x", digest[:1], digest[1:2])
	want := []string{
		"reservation-commit", "original-fsync", "validate-original", "zstd-write", "zstd-fsync", "rename",
		"dir-fsync:" + prefix, "dir-fsync:objects/sha256/" + fmt.Sprintf("%x", digest[:1]),
		"dir-fsync:objects/sha256", "dir-fsync:objects", "dir-fsync:.",
		"commit-callback", "sqlite-commit",
	}
	if !reflect.DeepEqual(events, want) {
		t.Fatalf("durability events =\n%#v\nwant\n%#v", events, want)
	}
	if result.Compressed <= 0 || fixture.committedBytes() != int64(len(contents)) {
		t.Fatalf("result/accounting = %+v/%d", result, fixture.committedBytes())
	}
}

func TestStoreKnownArtifactResumeValidatesAndChargesOnce(t *testing.T) {
	fixture := newStoreFixture(t, 1<<20)
	contents := []byte("known synthetic artifact for resume")
	request := fixture.request()
	first, err := fixture.put(context.Background(), contents, request)
	if err != nil {
		t.Fatal(err)
	}
	fixture.exec(`DELETE FROM exploration_artifacts WHERE exploration_id = ? AND artifact_sha256 = ?`, fixture.explorationID, first.SHA256)
	fixture.exec(`DELETE FROM artifacts WHERE sha256 = ?`, first.SHA256)
	compressCalled := false
	fixture.store.deps.compress = func(context.Context, io.Writer, io.Reader) error {
		compressCalled = true
		return errors.New("known valid destination must not be recompressed")
	}
	resumed, err := fixture.put(context.Background(), contents, request)
	if err != nil {
		t.Fatalf("resume known destination: %v", err)
	}
	if !resumed.Reused || resumed.SHA256 != first.SHA256 || resumed.Compressed != first.Compressed || compressCalled {
		t.Fatalf("resume Result = %+v, recompress = %v", resumed, compressCalled)
	}
	if got := fixture.committedBytes(); got != int64(len(contents)) {
		t.Fatalf("resume charged %d bytes, want exactly %d", got, len(contents))
	}
	if got := fixture.reservationCount(); got != 0 {
		t.Fatalf("reservations after dedup resume = %d, want zero", got)
	}
}

func TestStoreExistingDestinationMismatchIsFatalAndPreserved(t *testing.T) {
	tests := []struct {
		name    string
		corrupt func(*testing.T, *storeFixture, Result, []byte)
	}{
		{
			name: "decoded content hash and size",
			corrupt: func(t *testing.T, fixture *storeFixture, result Result, _ []byte) {
				writeTestZstd(t, filepath.Join(fixture.rootPath, filepath.FromSlash(result.RelativePath)), []byte("different synthetic content"))
			},
		},
		{
			name: "compressed size",
			corrupt: func(t *testing.T, fixture *storeFixture, result Result, _ []byte) {
				path := filepath.Join(fixture.rootPath, filepath.FromSlash(result.RelativePath))
				file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0)
				if err != nil {
					t.Fatal(err)
				}
				_, writeErr := file.Write([]byte("trailing corruption"))
				closeErr := file.Close()
				if writeErr != nil || closeErr != nil {
					t.Fatalf("append corruption: %v / %v", writeErr, closeErr)
				}
			},
		},
		{
			name: "ledger original size",
			corrupt: func(t *testing.T, fixture *storeFixture, result Result, _ []byte) {
				fixture.exec(`UPDATE artifacts SET original_size_bytes = original_size_bytes + 1 WHERE sha256 = ?`, result.SHA256)
			},
		},
		{
			name: "ledger path",
			corrupt: func(t *testing.T, fixture *storeFixture, result Result, _ []byte) {
				fixture.exec(`UPDATE artifacts SET relative_path = ? WHERE sha256 = ?`, result.RelativePath+".other", result.SHA256)
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newStoreFixture(t, 1<<20)
			contents := []byte("original synthetic contents")
			request := fixture.request()
			first, err := fixture.put(context.Background(), contents, request)
			if err != nil {
				t.Fatal(err)
			}
			test.corrupt(t, fixture, first, contents)
			objectPath := filepath.Join(fixture.rootPath, filepath.FromSlash(first.RelativePath))
			before, err := os.ReadFile(objectPath)
			if err != nil {
				t.Fatal(err)
			}
			result, err := fixture.put(context.Background(), contents, request)
			if !errors.Is(err, ErrArtifactMismatch) {
				t.Fatalf("Put mismatch error = %v, want ErrArtifactMismatch", err)
			}
			if result != (Result{}) {
				t.Fatalf("mismatch returned non-zero Result: %+v", result)
			}
			after, readErr := os.ReadFile(objectPath)
			if readErr != nil || !bytes.Equal(after, before) {
				t.Fatalf("existing destination changed after fatal mismatch: %v", readErr)
			}
			if got := fixture.reservationCount(); got != 0 {
				t.Fatalf("mismatch reservations = %d, want zero", got)
			}
		})
	}
}

func TestStoreCreateTemporaryFailureUnlinksOnlyCurrentFile(t *testing.T) {
	injected := errors.New("injected temporary setup failure")
	tests := []struct {
		name string
		wire func(*Store)
	}{
		{
			name: "os NewFile",
			wire: func(store *Store) {
				store.deps.newFile = func(uintptr, string) *os.File { return nil }
			},
		},
		{
			name: "Fchmod",
			wire: func(store *Store) {
				store.deps.fchmod = func(int, uint32) error { return injected }
			},
		},
		{
			name: "private file validation",
			wire: func(store *Store) {
				store.deps.requirePrivateFile = func(*os.File) error { return injected }
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newStoreFixture(t, 1<<20)
			unrelatedTemporary := filepath.Join(fixture.rootPath, ".cas-original-unrelated.tmp")
			unrelatedContents := []byte("unrelated live temporary")
			if err := os.WriteFile(unrelatedTemporary, unrelatedContents, 0o600); err != nil {
				t.Fatal(err)
			}
			objects := filepath.Join(fixture.rootPath, "objects")
			if err := os.Mkdir(objects, 0o700); err != nil {
				t.Fatal(err)
			}
			nestedContents := []byte("unrelated nested file")
			if err := os.WriteFile(filepath.Join(objects, "keep.json"), nestedContents, 0o600); err != nil {
				t.Fatal(err)
			}
			test.wire(fixture.store)
			root, err := fixture.root.Duplicate()
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = root.Close() }()
			reservationID := strings.ReplaceAll(test.name, " ", "-")
			temporary, err := fixture.store.createOriginal(root, reservationID)
			if err == nil || temporary != nil {
				t.Fatalf("createOriginal = %+v, %v; want nil temporary and injected setup failure", temporary, err)
			}
			if test.name != "os NewFile" && !errors.Is(err, injected) {
				t.Fatalf("createOriginal error = %v, want injected cause", err)
			}
			current := filepath.Join(fixture.rootPath, ".cas-original-"+reservationID+".tmp")
			if _, statErr := os.Lstat(current); !os.IsNotExist(statErr) {
				t.Fatalf("current temporary remains after setup failure or stat failed: %v", statErr)
			}
			if got, readErr := os.ReadFile(unrelatedTemporary); readErr != nil || !bytes.Equal(got, unrelatedContents) {
				t.Fatalf("unrelated temporary changed: %q, %v", got, readErr)
			}
			if got, readErr := os.ReadFile(filepath.Join(objects, "keep.json")); readErr != nil || !bytes.Equal(got, nestedContents) {
				t.Fatalf("unrelated nested file changed: %q, %v", got, readErr)
			}
		})
	}
}

func writeTestZstd(t *testing.T, path string, contents []byte) {
	t.Helper()
	var compressed bytes.Buffer
	encoder, err := zstd.NewWriter(&compressed)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := encoder.Write(contents); err != nil {
		t.Fatal(err)
	}
	if err := encoder.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, compressed.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
}
