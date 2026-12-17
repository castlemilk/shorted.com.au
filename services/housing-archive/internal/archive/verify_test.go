package archive

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/klauspost/compress/zstd"
	"google.golang.org/protobuf/encoding/protojson"
)

type verifyArtifact struct {
	digest     string
	path       string
	body       []byte
	compressed []byte
}

func createVerifyArtifact(t *testing.T, fixture *archiveFixture, body []byte, extension string, referenced bool) verifyArtifact {
	t.Helper()
	digestBytes := sha256.Sum256(body)
	digest := hex.EncodeToString(digestBytes[:])
	compressed := compressVerifyBytes(t, body)
	relative := fmt.Sprintf("objects/sha256/%s/%s/%s.%s.zst", digest[:2], digest[2:4], digest, extension)
	writeVerifyFile(t, fixture.rootPath, relative, compressed)
	if referenced {
		if _, err := fixture.db.Exec(`INSERT INTO artifacts (
			sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
		) VALUES (?, 'application/octet-stream', ?, ?, 'zstd', ?)`, digest, len(body), len(compressed), relative); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.db.Exec(`INSERT INTO exploration_artifacts (
			exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
		) VALUES (?, ?, ?, ?)`, testExplorationID, digest, len(body), len(compressed)); err != nil {
			t.Fatal(err)
		}
	}
	return verifyArtifact{digest: digest, path: relative, body: body, compressed: compressed}
}

func writeVerifyFile(t *testing.T, rootPath, relative string, contents []byte) {
	t.Helper()
	absolute := filepath.Join(rootPath, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(absolute), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(filepath.Dir(absolute), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, contents, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(absolute, 0o600); err != nil {
		t.Fatal(err)
	}
}

func compressVerifyBytes(t *testing.T, body []byte) []byte {
	t.Helper()
	var destination bytes.Buffer
	encoder, err := zstd.NewWriter(&destination)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := encoder.Write(body); err != nil {
		t.Fatal(err)
	}
	if err := encoder.Close(); err != nil {
		t.Fatal(err)
	}
	return destination.Bytes()
}

func requireVerificationFailure(t *testing.T, err error) {
	t.Helper()
	if err == nil {
		t.Fatal("verification unexpectedly passed")
	}
	var public fetch.PublicError
	if !errors.As(err, &public) || public.Class() != fetch.ClassVerificationFailed {
		t.Fatalf("verification error = %T %v, want closed verification_failed", err, err)
	}
	if strings.Contains(err.Error(), "objects/") || strings.Contains(err.Error(), "ledger.sqlite") || strings.Contains(err.Error(), "zstd:") {
		t.Fatalf("verification error leaked internal detail: %v", err)
	}
}

func TestVerifyReferencedOrphanAndTemporaryObjects(t *testing.T) {
	fixture := newArchiveFixture(t)
	referenced := createVerifyArtifact(t, fixture, []byte("referenced shared bytes"), "json", true)
	orphan := createVerifyArtifact(t, fixture, []byte("safe orphan bytes"), "json", false)
	writeVerifyFile(t, fixture.rootPath, ".cas-original-reservation-synthetic.tmp", []byte("original temporary"))
	writeVerifyFile(t, fixture.rootPath, "objects/sha256/"+orphan.digest[:2]+"/"+orphan.digest[2:4]+"/."+filepath.Base(orphan.path)+".tmp-0123456789abcdef0123456789abcdef", []byte("compressed temporary"))

	report, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, Mode: VerifyPartial})
	if err != nil {
		t.Fatalf("Verify classified recovery entries: %v", err)
	}
	if report.Artifacts != 1 || report.Orphans != 1 || report.Temporary != 2 || report.Missing != 0 {
		t.Fatalf("report = %+v, want one referenced, one orphan and two temporaries", report)
	}
	if len(report.OrphanArtifactIDs) != 1 || report.OrphanArtifactIDs[0] != orphan.digest {
		t.Fatalf("orphan IDs = %q, want only the orphan digest", report.OrphanArtifactIDs)
	}
	for _, relative := range []string{referenced.path, orphan.path, ".cas-original-reservation-synthetic.tmp"} {
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(relative))); err != nil {
			t.Fatalf("ordinary verification repaired %q: %v", relative, err)
		}
	}
}

func TestVerifyArtifactCorruptionAndUnsafePaths(t *testing.T) {
	tests := []struct {
		name    string
		corrupt func(*testing.T, *archiveFixture, verifyArtifact)
	}{
		{name: "missing object", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			if err := os.Remove(filepath.Join(fixture.rootPath, filepath.FromSlash(artifact.path))); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "wrong database path", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			wrong := strings.Replace(artifact.path, "objects/", "manifests/", 1)
			if _, err := fixture.db.Exec(`UPDATE artifacts SET relative_path = ? WHERE sha256 = ?`, wrong, artifact.digest); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "object symlink", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			path := filepath.Join(fixture.rootPath, filepath.FromSlash(artifact.path))
			if err := os.Remove(path); err != nil {
				t.Fatal(err)
			}
			target := filepath.Join(t.TempDir(), "external-target")
			if err := os.WriteFile(target, artifact.compressed, 0o600); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(target, path); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "wrong object mode", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			if err := os.Chmod(filepath.Join(fixture.rootPath, filepath.FromSlash(artifact.path)), 0o644); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "compressed size mismatch", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			if _, err := fixture.db.Exec(`UPDATE artifacts SET compressed_size_bytes = compressed_size_bytes + 1 WHERE sha256 = ?`, artifact.digest); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "truncated zstd", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			path := filepath.Join(fixture.rootPath, filepath.FromSlash(artifact.path))
			if err := os.Truncate(path, int64(len(artifact.compressed)/2)); err != nil {
				t.Fatal(err)
			}
			if _, err := fixture.db.Exec(`UPDATE artifacts SET compressed_size_bytes = ? WHERE sha256 = ?`, len(artifact.compressed)/2, artifact.digest); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "invalid zstd", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			writeVerifyFile(t, fixture.rootPath, artifact.path, []byte("invalid zstd contents"))
			if _, err := fixture.db.Exec(`UPDATE artifacts SET compressed_size_bytes = ? WHERE sha256 = ?`, len("invalid zstd contents"), artifact.digest); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "decompressed hash mismatch", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			compressed := compressVerifyBytes(t, []byte("different decoded bytes"))
			writeVerifyFile(t, fixture.rootPath, artifact.path, compressed)
			if _, err := fixture.db.Exec(`UPDATE artifacts SET original_size_bytes = ?, compressed_size_bytes = ? WHERE sha256 = ?`, len("different decoded bytes"), len(compressed), artifact.digest); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "original size mismatch", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			if _, err := fixture.db.Exec(`UPDATE artifacts SET original_size_bytes = original_size_bytes + 1 WHERE sha256 = ?`, artifact.digest); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "unexpected extra object path", corrupt: func(t *testing.T, fixture *archiveFixture, artifact verifyArtifact) {
			writeVerifyFile(t, fixture.rootPath, "objects/sha256/"+artifact.digest[:2]+"/"+artifact.digest[2:4]+"/unexpected.zst", artifact.compressed)
		}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			artifact := createVerifyArtifact(t, fixture, []byte("expected decoded bytes"), "json", true)
			test.corrupt(t, fixture, artifact)
			_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, Mode: VerifyPartial})
			requireVerificationFailure(t, err)
		})
	}
}

type recordingVerifyReader struct {
	remaining int
	maxRead   int
}

func (reader *recordingVerifyReader) Read(buffer []byte) (int, error) {
	if len(buffer) > reader.maxRead {
		reader.maxRead = len(buffer)
	}
	if reader.remaining == 0 {
		return 0, io.EOF
	}
	count := len(buffer)
	if count > reader.remaining {
		count = reader.remaining
	}
	for index := 0; index < count; index++ {
		buffer[index] = 'x'
	}
	reader.remaining -= count
	return count, nil
}

func TestVerifyStreamsDecodedObjectsWithBoundedBuffers(t *testing.T) {
	const decodedSize = 4 * 1024 * 1024
	body := bytes.Repeat([]byte{'x'}, decodedSize)
	digest := sha256.Sum256(body)
	reader := &recordingVerifyReader{remaining: decodedSize}
	written, gotDigest, err := hashDecodedStream(context.Background(), reader, decodedSize)
	if err != nil {
		t.Fatal(err)
	}
	if written != decodedSize || gotDigest != hex.EncodeToString(digest[:]) {
		t.Fatalf("stream result = (%d, %s), want (%d, %s)", written, gotDigest, decodedSize, hex.EncodeToString(digest[:]))
	}
	if reader.maxRead == 0 || reader.maxRead > 32*1024 {
		t.Fatalf("maximum decoded read buffer = %d, want bounded <= 32768", reader.maxRead)
	}
}

type verifyTestLock struct {
	acquireErr error
	acquired   int
	released   int
}

func (lock *verifyTestLock) Acquire(context.Context) error {
	lock.acquired++
	return lock.acquireErr
}

func (lock *verifyTestLock) Release() error {
	lock.released++
	return nil
}

func TestOrphanCleanupUsesExclusionAndPreservesReferencedSharedObjects(t *testing.T) {
	t.Run("cleans only confirmed orphans and temporaries", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		referenced := createVerifyArtifact(t, fixture, []byte("shared referenced"), "json", true)
		if _, err := fixture.db.Exec(`INSERT INTO explorations (
			exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects,
			navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
			exploration_bytes, completion_revision, fencing_revision, created_at_unix_ms
		) VALUES ('shared-exploration', '[]', 1, 0, 0, 0, 1, 1, 1000, 0, 0, 1)`); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.db.Exec(`INSERT INTO exploration_artifacts VALUES ('shared-exploration', ?, ?, ?)`, referenced.digest, len(referenced.body), len(referenced.compressed)); err != nil {
			t.Fatal(err)
		}
		orphan := createVerifyArtifact(t, fixture, []byte("unreferenced"), "json", false)
		temporary := ".cas-original-reservation-cleanup.tmp"
		writeVerifyFile(t, fixture.rootPath, temporary, []byte("temporary"))
		lock := &verifyTestLock{}
		report, err := CleanupOrphans(context.Background(), CleanupRequest{Root: fixture.root, DB: fixture.db, Lock: lock})
		if err != nil {
			t.Fatalf("CleanupOrphans: %v", err)
		}
		if lock.acquired != 1 || lock.released != 1 {
			t.Fatalf("lock acquire/release = %d/%d, want 1/1", lock.acquired, lock.released)
		}
		if report.Orphans != 1 || report.Temporary != 1 {
			t.Fatalf("cleanup report = %+v", report)
		}
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(referenced.path))); err != nil {
			t.Fatalf("shared referenced artifact removed: %v", err)
		}
		for _, relative := range []string{orphan.path, temporary} {
			if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(relative))); !os.IsNotExist(err) {
				t.Fatalf("cleanup left %q: %v", relative, err)
			}
		}
	})

	t.Run("busy independent lock prevents unlink", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		orphan := createVerifyArtifact(t, fixture, []byte("busy orphan"), "json", false)
		lock := &verifyTestLock{acquireErr: errors.New("busy private lock detail")}
		_, err := CleanupOrphans(context.Background(), CleanupRequest{Root: fixture.root, DB: fixture.db, Lock: lock})
		requireVerificationFailure(t, err)
		if lock.released != 0 {
			t.Fatalf("unowned lock released %d times", lock.released)
		}
		if _, statErr := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(orphan.path))); statErr != nil {
			t.Fatalf("busy cleanup removed orphan: %v", statErr)
		}
	})

	t.Run("active attempt prevents unlink", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		orphan := createVerifyArtifact(t, fixture, []byte("active orphan"), "json", false)
		insertVerifyRun(t, fixture, "active-run", testREATargetID, 1, "running")
		lock := &verifyTestLock{}
		_, err := CleanupOrphans(context.Background(), CleanupRequest{Root: fixture.root, DB: fixture.db, Lock: lock})
		requireVerificationFailure(t, err)
		if lock.released != 1 {
			t.Fatalf("owned lock released %d times, want 1", lock.released)
		}
		if _, statErr := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(orphan.path))); statErr != nil {
			t.Fatalf("active-attempt cleanup removed orphan: %v", statErr)
		}
	})

	t.Run("fencing mismatch prevents unlink", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		orphan := createVerifyArtifact(t, fixture, []byte("fenced orphan"), "json", false)
		insertVerifyRun(t, fixture, "finished-run", testREATargetID, 1, "succeeded")
		if _, err := fixture.db.Exec(`UPDATE explorations SET fencing_revision = 0 WHERE exploration_id = ?`, testExplorationID); err != nil {
			t.Fatal(err)
		}
		_, err := CleanupOrphans(context.Background(), CleanupRequest{Root: fixture.root, DB: fixture.db, Lock: &verifyTestLock{}})
		requireVerificationFailure(t, err)
		if _, statErr := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(orphan.path))); statErr != nil {
			t.Fatalf("fenced cleanup removed orphan: %v", statErr)
		}
	})
}

func insertVerifyRun(t *testing.T, fixture *archiveFixture, runID, targetID string, token int, state string) {
	t.Helper()
	insertVerifyRunForExploration(t, fixture, testExplorationID, runID, targetID, token, state)
}

func insertVerifyRunForExploration(t *testing.T, fixture *archiveFixture, explorationID, runID, targetID string, token int, state string) {
	t.Helper()
	if _, err := fixture.db.Exec(`INSERT INTO runs (
		run_id, exploration_id, target_id, owner_id, fencing_token, pid,
		process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
		state, completion_revision, created_at_unix_ms, finished_at_unix_ms
	) VALUES (?, ?, ?, ?, ?, 1, 1, 'synthetic-boot', 1, 1000, ?, 0, 1, 1)`,
		runID, explorationID, targetID, "owner-"+runID, token, state); err != nil {
		t.Fatal(err)
	}
}

func writeVerifyManifestAndDone(t *testing.T, fixture *archiveFixture, finalized bool, withDone bool) (string, string) {
	t.Helper()
	firstRun, secondRun := "run-first", "run-second"
	writeVerifyManifestAndDoneForExploration(t, fixture, testExplorationID, testREATargetID, testDomainTargetID, firstRun, secondRun, finalized, withDone)
	return firstRun, secondRun
}

func writeVerifyManifestAndDoneForExploration(t *testing.T, fixture *archiveFixture, explorationID, firstTargetID, secondTargetID, firstRun, secondRun string, finalized, withDone bool) {
	t.Helper()
	insertVerifyRunForExploration(t, fixture, explorationID, firstRun, firstTargetID, 1, "succeeded")
	insertVerifyRunForExploration(t, fixture, explorationID, secondRun, secondTargetID, 2, "succeeded")
	for _, member := range []struct {
		targetID string
		runID    string
		sequence int
	}{{firstTargetID, firstRun, 1}, {secondTargetID, secondRun, 2}} {
		if _, err := fixture.db.Exec(`UPDATE exploration_targets SET smoke_run_id = ?, smoke_sequence = ?, smoke_passed = 1
			WHERE exploration_id = ? AND target_id = ?`, member.runID, member.sequence, explorationID, member.targetID); err != nil {
			t.Fatal(err)
		}
	}
	manifest := &proto.RunManifest{
		RunId: secondRun, ExplorationId: explorationID,
		ContributingRunIds: []string{firstRun, secondRun}, CompletionRevision: 1,
	}
	encoded, err := protojson.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	compressed := compressVerifyBytes(t, encoded)
	writeVerifyFile(t, fixture.rootPath, "manifests/"+secondRun+".protojson.zst", compressed)
	manifestDigest := sha256.Sum256(compressed)
	if finalized {
		if _, err := fixture.db.Exec(`UPDATE explorations SET completion_revision = 1 WHERE exploration_id = ?`, explorationID); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.db.Exec(`INSERT INTO run_finalizations (
			exploration_id, final_run_id, first_run_id, second_run_id,
			manifest_sha256, revision, finalized_at_unix_ms
		) VALUES (?, ?, ?, ?, ?, 1, 1)`, explorationID, secondRun, firstRun, secondRun, hex.EncodeToString(manifestDigest[:])); err != nil {
			t.Fatal(err)
		}
	}
	if withDone {
		done, err := json.Marshal(map[string]any{
			"run_id": secondRun, "manifest_sha256": hex.EncodeToString(manifestDigest[:]), "completion_revision": 1,
		})
		if err != nil {
			t.Fatal(err)
		}
		writeVerifyFile(t, fixture.rootPath, "runs/"+secondRun+".done", done)
	}
}

func TestDoneModePartialPreFinalAndFinal(t *testing.T) {
	t.Run("unfinalized missing done is valid in partial and pre-final only", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		_, secondRun := writeVerifyManifestAndDone(t, fixture, false, false)
		for _, mode := range []VerifyMode{VerifyPartial, VerifyPreFinal} {
			if _, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: mode}); err != nil {
				t.Fatalf("%s without done: %v", mode, err)
			}
		}
		_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: VerifyFinal})
		requireVerificationFailure(t, err)
	})

	t.Run("finalized missing done fails every mode", func(t *testing.T) {
		for _, mode := range []VerifyMode{VerifyPartial, VerifyPreFinal, VerifyFinal} {
			t.Run(string(mode), func(t *testing.T) {
				fixture := newArchiveFixture(t)
				_, secondRun := writeVerifyManifestAndDone(t, fixture, true, false)
				_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: mode})
				requireVerificationFailure(t, err)
			})
		}
	})

	t.Run("valid finalized markers pass every mode", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		_, secondRun := writeVerifyManifestAndDone(t, fixture, true, true)
		for _, mode := range []VerifyMode{VerifyPartial, VerifyPreFinal, VerifyFinal} {
			if _, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: mode}); err != nil {
				t.Fatalf("finalized %s: %v", mode, err)
			}
		}
	})

	t.Run("pre-final requires manifest", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		insertVerifyRun(t, fixture, "run-without-manifest", testREATargetID, 1, "succeeded")
		_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: "run-without-manifest", Mode: VerifyPreFinal})
		requireVerificationFailure(t, err)
	})

	t.Run("exploration-only partial validates present stale marker", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		_, secondRun := writeVerifyManifestAndDone(t, fixture, true, true)
		if _, err := fixture.db.Exec(`UPDATE run_finalizations SET manifest_sha256 = ?`, strings.Repeat("0", 64)); err == nil {
			// The immutable trigger must reject this test setup mutation.
			t.Fatal("test setup unexpectedly mutated immutable finalization")
		}
		donePath := filepath.Join(fixture.rootPath, "runs", secondRun+".done")
		if err := os.WriteFile(donePath, []byte(`{"run_id":"stale-run","manifest_sha256":"`+strings.Repeat("0", 64)+`","completion_revision":1}`), 0o600); err != nil {
			t.Fatal(err)
		}
		_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, Mode: VerifyPartial})
		requireVerificationFailure(t, err)
	})
}

const (
	otherVerifyExplorationID  = "exploration-other"
	otherVerifyREATargetID    = "other-" + testREATargetID
	otherVerifyDomainTargetID = "other-" + testDomainTargetID
)

func seedOtherVerifyExploration(t *testing.T, fixture *archiveFixture) {
	t.Helper()
	exploration := syntheticExploration()
	exploration.ExplorationId = otherVerifyExplorationID
	for _, target := range exploration.GetTargets() {
		target.TargetId = "other-" + target.GetTargetId()
		target.ListingId = "other-" + target.GetListingId()
	}
	if err := ledger.SeedExploration(context.Background(), fixture.db, exploration); err != nil {
		t.Fatal(err)
	}
}

func writeOtherVerifyFinalizedMarkers(t *testing.T, fixture *archiveFixture) {
	t.Helper()
	seedOtherVerifyExploration(t, fixture)
	writeVerifyManifestAndDoneForExploration(t, fixture, otherVerifyExplorationID,
		otherVerifyREATargetID, otherVerifyDomainTargetID, "other-run-first", "other-run-second", true, true)
}

func TestVerifyUsesEachMarkersOwnExplorationInEveryMode(t *testing.T) {
	for _, mode := range []VerifyMode{VerifyPartial, VerifyPreFinal, VerifyFinal} {
		t.Run(string(mode), func(t *testing.T) {
			fixture := newArchiveFixture(t)
			request := VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, Mode: mode}
			switch mode {
			case VerifyPartial:
				// A is a partial exploration with no runs or completion markers.
			case VerifyPreFinal:
				_, request.RunID = writeVerifyManifestAndDone(t, fixture, false, false)
			case VerifyFinal:
				_, request.RunID = writeVerifyManifestAndDone(t, fixture, true, true)
			}
			writeOtherVerifyFinalizedMarkers(t, fixture)
			if _, err := Verify(context.Background(), request); err != nil {
				t.Fatalf("valid finalized exploration B affected A %s verification: %v", mode, err)
			}
		})
	}
}

func TestVerifyPartialRejectsDeletedOtherExplorationStaleMarkers(t *testing.T) {
	fixture := newArchiveFixture(t)
	writeOtherVerifyFinalizedMarkers(t, fixture)
	if _, err := fixture.db.Exec(`DELETE FROM explorations WHERE exploration_id = ?`, otherVerifyExplorationID); err != nil {
		t.Fatal(err)
	}
	_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, Mode: VerifyPartial})
	requireVerificationFailure(t, err)
}

func TestDoneModeFinalRequiresExplicitRunID(t *testing.T) {
	fixture := newArchiveFixture(t)
	writeVerifyManifestAndDone(t, fixture, true, true)
	_, err := Verify(context.Background(), VerifyRequest{
		Root: fixture.root, ExplorationID: testExplorationID, Mode: VerifyFinal,
	})
	requireVerificationFailure(t, err)
}

func TestVerifyEveryModeRejectsPresentMarkersOutsideSelectedRun(t *testing.T) {
	for _, mode := range []VerifyMode{VerifyPartial, VerifyPreFinal, VerifyFinal} {
		t.Run(string(mode), func(t *testing.T) {
			fixture := newArchiveFixture(t)
			_, secondRun := writeVerifyManifestAndDone(t, fixture, true, true)
			manifest, err := os.ReadFile(filepath.Join(fixture.rootPath, "manifests", secondRun+".protojson.zst"))
			if err != nil {
				t.Fatal(err)
			}
			done, err := os.ReadFile(filepath.Join(fixture.rootPath, "runs", secondRun+".done"))
			if err != nil {
				t.Fatal(err)
			}
			writeVerifyFile(t, fixture.rootPath, "manifests/stale-run.protojson.zst", manifest)
			writeVerifyFile(t, fixture.rootPath, "runs/stale-run.done", done)
			_, err = Verify(context.Background(), VerifyRequest{
				Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: mode,
			})
			requireVerificationFailure(t, err)
		})
	}
}

func TestVerifyPartialRejectsCrashLeftoverMarkersAfterTakedown(t *testing.T) {
	fixture := newArchiveFixture(t)
	referenced := createVerifyArtifact(t, fixture, []byte("referenced during marker recovery"), "json", true)
	orphan := createVerifyArtifact(t, fixture, []byte("orphan during marker recovery"), "json", false)
	firstRun, secondRun := writeVerifyManifestAndDone(t, fixture, true, true)
	if _, err := fixture.db.Exec(`DELETE FROM run_finalizations WHERE exploration_id = ?`, testExplorationID); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`DELETE FROM runs WHERE run_id IN (?, ?)`, firstRun, secondRun); err != nil {
		t.Fatal(err)
	}

	_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, Mode: VerifyPartial})
	requireVerificationFailure(t, err)

	lock := &verifyTestLock{}
	cleanupReport, err := CleanupOrphans(context.Background(), CleanupRequest{Root: fixture.root, DB: fixture.db, Lock: lock})
	if err != nil {
		t.Fatalf("CleanupOrphans under fencing: %v", err)
	}
	if lock.acquired != 1 || lock.released != 1 {
		t.Fatalf("cleanup lock acquire/release = %d/%d, want 1/1", lock.acquired, lock.released)
	}
	if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(referenced.path))); err != nil {
		t.Fatalf("cleanup removed referenced artifact: %v", err)
	}
	if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(orphan.path))); !os.IsNotExist(err) {
		t.Fatalf("cleanup left confirmed orphan: %v (report=%+v)", err, cleanupReport)
	}
	for _, relative := range []string{"manifests/" + secondRun + ".protojson.zst", "runs/" + secondRun + ".done"} {
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(relative))); err != nil {
			t.Fatalf("CAS cleanup removed stale completion marker %q: %v", relative, err)
		}
	}
	_, err = Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, Mode: VerifyPartial})
	requireVerificationFailure(t, err)
}

func TestDoneModeRejectsPostTakedownStaleTargetAndMarkerReferences(t *testing.T) {
	fixture := newArchiveFixture(t)
	firstRun, secondRun := writeVerifyManifestAndDone(t, fixture, true, true)
	if _, err := fixture.db.Exec(`DELETE FROM run_finalizations WHERE exploration_id = ?`, testExplorationID); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`DELETE FROM runs WHERE run_id = ?`, firstRun); err != nil {
		t.Fatal(err)
	}
	_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: VerifyPartial})
	requireVerificationFailure(t, err)
}

func TestDoneModeRejectsUnsafeOrMalformedPresentMarkers(t *testing.T) {
	for _, test := range []struct {
		name   string
		mutate func(*testing.T, *archiveFixture, string)
	}{
		{name: "manifest wrong mode", mutate: func(t *testing.T, fixture *archiveFixture, runID string) {
			if err := os.Chmod(filepath.Join(fixture.rootPath, "manifests", runID+".protojson.zst"), 0o644); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "done wrong mode", mutate: func(t *testing.T, fixture *archiveFixture, runID string) {
			if err := os.Chmod(filepath.Join(fixture.rootPath, "runs", runID+".done"), 0o644); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "truncated manifest", mutate: func(t *testing.T, fixture *archiveFixture, runID string) {
			path := filepath.Join(fixture.rootPath, "manifests", runID+".protojson.zst")
			info, err := os.Stat(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := os.Truncate(path, info.Size()/2); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "done unknown field", mutate: func(t *testing.T, fixture *archiveFixture, runID string) {
			if err := os.WriteFile(filepath.Join(fixture.rootPath, "runs", runID+".done"), []byte(`{"run_id":"`+runID+`","manifest_sha256":"`+strings.Repeat("0", 64)+`","completion_revision":1,"private":"unexpected"}`), 0o600); err != nil {
				t.Fatal(err)
			}
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			_, secondRun := writeVerifyManifestAndDone(t, fixture, true, true)
			test.mutate(t, fixture, secondRun)
			_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: VerifyPartial})
			requireVerificationFailure(t, err)
		})
	}
}

func TestTemporaryClassificationRejectsUnsafeTemporaryEntries(t *testing.T) {
	fixture := newArchiveFixture(t)
	target := filepath.Join(t.TempDir(), "external-temp-target")
	if err := os.WriteFile(target, []byte("must not be read"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, filepath.Join(fixture.rootPath, ".cas-original-symlink.tmp")); err != nil {
		t.Fatal(err)
	}
	_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, Mode: VerifyPartial})
	requireVerificationFailure(t, err)
}
