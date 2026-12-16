package archive

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/klauspost/compress/zstd"
	"google.golang.org/protobuf/encoding/protojson"
	protobuf "google.golang.org/protobuf/proto"
)

const (
	manifestFirstRunID  = "run-rea-manifest-first"
	manifestSecondRunID = "run-domain-manifest-second"
)

func runManifestPair(t *testing.T, fixture *archiveFixture) (string, string) {
	t.Helper()
	if outcome, err := fixture.run(testREATargetID, manifestFirstRunID); err != nil || outcome.ExitCode != 0 {
		t.Fatalf("first manifest target = %+v, %v", outcome, err)
	}
	fixture.detail.Body = syntheticDomainBody(true)
	if outcome, err := fixture.run(testDomainTargetID, manifestSecondRunID); err != nil || outcome.ExitCode != 0 {
		t.Fatalf("second manifest target = %+v, %v", outcome, err)
	}
	return manifestFirstRunID, manifestSecondRunID
}

func manifestFinalizeRequest(fixture *archiveFixture, runID string, lock WriterExclusion) FinalizeRequest {
	return FinalizeRequest{
		Root: fixture.root, DB: fixture.db, Lock: lock,
		ExplorationID: testExplorationID, RunID: runID,
		Now: func() time.Time { return time.Unix(1_700_000_123, 0) },
	}
}

func readManifestTestFile(t *testing.T, fixture *archiveFixture, runID string) (*proto.RunManifest, string, []byte) {
	t.Helper()
	compressed, err := os.ReadFile(filepath.Join(fixture.rootPath, "manifests", runID+".protojson.zst"))
	if err != nil {
		t.Fatal(err)
	}
	decoder, err := zstd.NewReader(bytes.NewReader(compressed))
	if err != nil {
		t.Fatal(err)
	}
	var encoded bytes.Buffer
	if _, err := encoded.ReadFrom(decoder); err != nil {
		decoder.Close()
		t.Fatal(err)
	}
	decoder.Close()
	manifest := &proto.RunManifest{}
	if err := protojson.Unmarshal(encoded.Bytes(), manifest); err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(compressed)
	return manifest, hex.EncodeToString(digest[:]), compressed
}

func requireNoFinalizationFiles(t *testing.T, fixture *archiveFixture, runID string) {
	t.Helper()
	for _, relative := range []string{"manifests/" + runID + ".protojson.zst", "runs/" + runID + ".done"} {
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, filepath.FromSlash(relative))); !os.IsNotExist(err) {
			t.Fatalf("unexpected finalization file %q: %v", relative, err)
		}
	}
	if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 0 {
		t.Fatalf("run finalizations = %d, want zero", got)
	}
}

func TestManifestFinalizeBindsSecondRunAndPublishesDurableEvidence(t *testing.T) {
	fixture := newArchiveFixture(t)
	firstRun, secondRun := runManifestPair(t, fixture)
	// Acquisition order comes from persisted smoke_sequence, never timestamps.
	if _, err := fixture.db.Exec(`UPDATE runs SET created_at_unix_ms = CASE run_id WHEN ? THEN 9000 ELSE 1 END`, firstRun); err != nil {
		t.Fatal(err)
	}
	lock := &verifyTestLock{}
	var events []string
	request := manifestFinalizeRequest(fixture, secondRun, lock)
	request.AfterPreFinal = func() error {
		events = append(events, "pre-final")
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, "manifests", secondRun+".protojson.zst")); err != nil {
			t.Fatalf("manifest missing at pre-final boundary: %v", err)
		}
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, "runs", secondRun+".done")); !os.IsNotExist(err) {
			t.Fatalf("done exists before finalized state: %v", err)
		}
		return nil
	}
	request.AfterDone = func() error {
		events = append(events, "done")
		if _, err := os.Lstat(filepath.Join(fixture.rootPath, "runs", secondRun+".done")); err != nil {
			t.Fatalf("done missing at post-done boundary: %v", err)
		}
		return nil
	}

	report, err := Finalize(context.Background(), request)
	if err != nil {
		t.Fatalf("Finalize: %v", err)
	}
	if lock.acquired != 1 || lock.released != 1 {
		t.Fatalf("lock acquire/release = %d/%d, want 1/1", lock.acquired, lock.released)
	}
	if !reflect.DeepEqual(events, []string{"pre-final", "done"}) {
		t.Fatalf("finalization events = %v", events)
	}
	if got := fixture.count(`SELECT count(*) FROM runs`); got != 2 {
		t.Fatalf("finalization created a run: runs = %d, want 2", got)
	}

	manifest, manifestSHA, compressed := readManifestTestFile(t, fixture, secondRun)
	if manifest.GetRunId() != secondRun || manifest.GetExplorationId() != testExplorationID ||
		!reflect.DeepEqual(manifest.GetContributingRunIds(), []string{firstRun, secondRun}) || manifest.GetCompletionRevision() != 1 {
		t.Fatalf("manifest binding = run %q exploration %q contributors %v revision %d", manifest.GetRunId(), manifest.GetExplorationId(), manifest.GetContributingRunIds(), manifest.GetCompletionRevision())
	}
	if !protobuf.Equal(manifest.GetCaps(), syntheticExploration().GetCaps()) {
		t.Fatalf("manifest caps = %+v, want fixed seeded caps", manifest.GetCaps())
	}
	if len(manifest.GetTargets()) != 2 || len(manifest.GetTargetOutcomes()) != 2 {
		t.Fatalf("manifest membership/outcomes = %d/%d, want 2/2", len(manifest.GetTargets()), len(manifest.GetTargetOutcomes()))
	}
	seedTargets := make(map[string]*proto.ArchiveTarget)
	for _, target := range syntheticExploration().GetTargets() {
		seedTargets[target.GetTargetId()] = target
	}
	for _, target := range manifest.GetTargets() {
		if !protobuf.Equal(target, seedTargets[target.GetTargetId()]) {
			t.Fatalf("durable target %q differs from seeded membership", target.GetTargetId())
		}
	}
	firstOutcome, secondOutcome := manifest.GetTargetOutcomes()[0], manifest.GetTargetOutcomes()[1]
	if firstOutcome.GetTargetId() != testREATargetID || firstOutcome.GetRunId() != firstRun ||
		secondOutcome.GetTargetId() != testDomainTargetID || secondOutcome.GetRunId() != secondRun ||
		firstOutcome.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_SUCCESS || secondOutcome.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_SUCCESS ||
		firstOutcome.GetSmokeEvidence().GetSmokeSequence() != 1 || secondOutcome.GetSmokeEvidence().GetSmokeSequence() != 2 ||
		firstOutcome.GetSmokeEvidence().GetFloorplanSatisfied() || !secondOutcome.GetSmokeEvidence().GetFloorplanSatisfied() {
		t.Fatalf("target outcomes = first %+v second %+v", firstOutcome, secondOutcome)
	}
	wantFirstCounts := map[string]uint64{"downloaded": 1, "reused": 1, "policy_skip": 1}
	wantSecondCounts := map[string]uint64{"reused": 2}
	wantTotalCounts := map[string]uint64{"downloaded": 1, "reused": 3, "policy_skip": 1}
	if !reflect.DeepEqual(firstOutcome.GetOutcomeCounts(), wantFirstCounts) ||
		!reflect.DeepEqual(secondOutcome.GetOutcomeCounts(), wantSecondCounts) ||
		!reflect.DeepEqual(manifest.GetOutcomeCounts(), wantTotalCounts) {
		t.Fatalf("outcome counts = first %v second %v total %v", firstOutcome.GetOutcomeCounts(), secondOutcome.GetOutcomeCounts(), manifest.GetOutcomeCounts())
	}
	var objects int
	var original, compressedBytes int64
	if err := fixture.db.QueryRow(`SELECT count(*), sum(original_size_bytes), sum(compressed_size_bytes) FROM exploration_artifacts WHERE exploration_id = ?`, testExplorationID).Scan(&objects, &original, &compressedBytes); err != nil {
		t.Fatal(err)
	}
	if manifest.GetObjectCount() != uint64(objects) || manifest.GetOriginalBytes() != original || manifest.GetCompressedBytes() != compressedBytes || report.Artifacts != objects {
		t.Fatalf("manifest bytes/objects = %d/%d/%d, report artifacts %d; want %d/%d/%d", manifest.GetObjectCount(), manifest.GetOriginalBytes(), manifest.GetCompressedBytes(), report.Artifacts, objects, original, compressedBytes)
	}

	doneBytes, err := os.ReadFile(filepath.Join(fixture.rootPath, "runs", secondRun+".done"))
	if err != nil {
		t.Fatal(err)
	}
	var doneFields map[string]any
	if err := json.Unmarshal(doneBytes, &doneFields); err != nil {
		t.Fatal(err)
	}
	if len(doneFields) != 3 || doneFields["run_id"] != secondRun || doneFields["manifest_sha256"] != manifestSHA || doneFields["completion_revision"] != float64(1) {
		t.Fatalf("done fields = %#v, manifest SHA %s", doneFields, manifestSHA)
	}
	var finalRun, firstContributor, secondContributor, storedSHA string
	var revision, finalizedAt int64
	if err := fixture.db.QueryRow(`SELECT final_run_id, first_run_id, second_run_id, manifest_sha256, revision, finalized_at_unix_ms FROM run_finalizations WHERE exploration_id = ?`, testExplorationID).
		Scan(&finalRun, &firstContributor, &secondContributor, &storedSHA, &revision, &finalizedAt); err != nil {
		t.Fatal(err)
	}
	if finalRun != secondRun || firstContributor != firstRun || secondContributor != secondRun || storedSHA != manifestSHA || revision != 1 || finalizedAt != request.Now().UnixMilli() {
		t.Fatalf("finalization row = final %q first %q second %q SHA %q revision %d at %d", finalRun, firstContributor, secondContributor, storedSHA, revision, finalizedAt)
	}
	var explorationRevision, runRevision int64
	if err := fixture.db.QueryRow(`SELECT completion_revision FROM explorations WHERE exploration_id = ?`, testExplorationID).Scan(&explorationRevision); err != nil {
		t.Fatal(err)
	}
	if err := fixture.db.QueryRow(`SELECT completion_revision FROM runs WHERE run_id = ?`, secondRun).Scan(&runRevision); err != nil {
		t.Fatal(err)
	}
	if explorationRevision != 1 || runRevision != 1 {
		t.Fatalf("completion revisions = exploration %d run %d, want 1/1", explorationRevision, runRevision)
	}
	for _, path := range []string{"manifests", "runs"} {
		info, err := os.Stat(filepath.Join(fixture.rootPath, path))
		if err != nil || info.Mode().Perm() != 0o700 {
			t.Fatalf("%s mode = %v, err %v; want 0700", path, info.Mode().Perm(), err)
		}
	}
	for _, path := range []string{"manifests/" + secondRun + ".protojson.zst", "runs/" + secondRun + ".done"} {
		info, err := os.Stat(filepath.Join(fixture.rootPath, filepath.FromSlash(path)))
		if err != nil || info.Mode().Perm() != 0o600 {
			t.Fatalf("%s mode = %v, err %v; want 0600", path, info.Mode().Perm(), err)
		}
	}

	// Every ordinary verification mode is read-only after publication.
	for _, mode := range []VerifyMode{VerifyPartial, VerifyPreFinal, VerifyFinal} {
		if _, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: mode}); err != nil {
			t.Fatalf("ordinary %s verification: %v", mode, err)
		}
		currentManifest, err := os.ReadFile(filepath.Join(fixture.rootPath, "manifests", secondRun+".protojson.zst"))
		if err != nil {
			t.Fatal(err)
		}
		currentDone, err := os.ReadFile(filepath.Join(fixture.rootPath, "runs", secondRun+".done"))
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(currentManifest, compressed) || !bytes.Equal(currentDone, doneBytes) {
			t.Fatalf("ordinary %s verification rewrote completion markers", mode)
		}
	}
}

func TestManifestEncodingIsDeterministicProtojsonZstd(t *testing.T) {
	fixture := newArchiveFixture(t)
	_, secondRun := runManifestPair(t, fixture)
	manifest, err := buildRunManifest(context.Background(), fixture.db, testExplorationID, secondRun)
	if err != nil {
		t.Fatalf("buildRunManifest: %v", err)
	}
	first, err := encodeManifest(manifest)
	if err != nil {
		t.Fatal(err)
	}
	second, err := encodeManifest(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(first, second) {
		t.Fatal("identical durable state produced different compressed manifests")
	}
	decoder, err := zstd.NewReader(bytes.NewReader(first))
	if err != nil {
		t.Fatal(err)
	}
	var decoded bytes.Buffer
	if _, err := decoded.ReadFrom(decoder); err != nil {
		decoder.Close()
		t.Fatal(err)
	}
	decoder.Close()
	roundTrip := &proto.RunManifest{}
	if err := protojson.Unmarshal(decoded.Bytes(), roundTrip); err != nil {
		t.Fatal(err)
	}
	if !protobuf.Equal(roundTrip, manifest) {
		t.Fatal("protojson/zstd round trip changed the manifest")
	}
}

func TestFinalizeRejectsNonSecondOrInvalidContributingRuns(t *testing.T) {
	tests := []struct {
		name   string
		runID  string
		mutate func(*testing.T, *archiveFixture) string
	}{
		{name: "first successful run", runID: manifestFirstRunID},
		{name: "unrelated exploration run", mutate: func(t *testing.T, fixture *archiveFixture) string {
			seedOtherVerifyExploration(t, fixture)
			insertVerifyRunForExploration(t, fixture, otherVerifyExplorationID, "run-unrelated", otherVerifyREATargetID, 1, "succeeded")
			return "run-unrelated"
		}},
		{name: "repeated second run as both contributors", mutate: func(t *testing.T, fixture *archiveFixture) string {
			if _, err := fixture.db.Exec(`UPDATE exploration_targets SET smoke_run_id = ? WHERE exploration_id = ? AND target_id = ?`, manifestSecondRunID, testExplorationID, testREATargetID); err != nil {
				t.Fatal(err)
			}
			return manifestSecondRunID
		}},
		{name: "third finalization-only run", mutate: func(t *testing.T, fixture *archiveFixture) string {
			insertVerifyRun(t, fixture, "run-finalization-only", testDomainTargetID, 3, "succeeded")
			return "run-finalization-only"
		}},
		{name: "second run not successful", mutate: func(t *testing.T, fixture *archiveFixture) string {
			if _, err := fixture.db.Exec(`UPDATE runs SET state = 'failed' WHERE run_id = ?`, manifestSecondRunID); err != nil {
				t.Fatal(err)
			}
			return manifestSecondRunID
		}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			_, secondRun := runManifestPair(t, fixture)
			runID := test.runID
			if test.mutate != nil {
				runID = test.mutate(t, fixture)
			}
			if runID == "" {
				runID = secondRun
			}
			runsBefore := fixture.count(`SELECT count(*) FROM runs`)
			lock := &verifyTestLock{}
			_, err := Finalize(context.Background(), manifestFinalizeRequest(fixture, runID, lock))
			requireVerificationFailure(t, err)
			if lock.acquired != 1 || lock.released != 1 {
				t.Fatalf("lock acquire/release = %d/%d, want 1/1", lock.acquired, lock.released)
			}
			if got := fixture.count(`SELECT count(*) FROM runs`); got != runsBefore {
				t.Fatalf("failed finalization changed runs from %d to %d", runsBefore, got)
			}
			requireNoFinalizationFiles(t, fixture, runID)
		})
	}
}

func TestFinalizeAloneRequiresPairWideSatisfiedFloorplan(t *testing.T) {
	fixture := newArchiveFixture(t)
	if outcome, err := fixture.run(testREATargetID, manifestFirstRunID); err != nil || outcome.ExitCode != 0 {
		t.Fatalf("photos-only first target = %+v, %v", outcome, err)
	}
	// Both target-local passes are valid without a floorplan. Only the pair-wide
	// finalization rule rejects the resulting exploration.
	if _, err := fixture.db.Exec(`UPDATE targets SET expect_floorplan = 0 WHERE target_id = ?`, testDomainTargetID); err != nil {
		t.Fatal(err)
	}
	if _, err := fixture.db.Exec(`UPDATE exploration_targets SET floorplan_expected = 0 WHERE exploration_id = ? AND target_id = ?`, testExplorationID, testDomainTargetID); err != nil {
		t.Fatal(err)
	}
	fixture.detail.Body = syntheticDomainBody(false)
	if outcome, err := fixture.run(testDomainTargetID, manifestSecondRunID); err != nil || outcome.ExitCode != 0 {
		t.Fatalf("photos-only second target = %+v, %v", outcome, err)
	}
	if !fixture.smoke(t, testREATargetID).passed || !fixture.smoke(t, testDomainTargetID).passed {
		t.Fatal("test setup did not produce two target-local passes")
	}
	_, err := Finalize(context.Background(), manifestFinalizeRequest(fixture, manifestSecondRunID, &verifyTestLock{}))
	requireVerificationFailure(t, err)
	requireNoFinalizationFiles(t, fixture, manifestSecondRunID)
}

func TestFinalizeRefusesUntilSecondTargetSuppliesExpectedFloorplan(t *testing.T) {
	fixture := newArchiveFixture(t)
	if outcome, err := fixture.run(testREATargetID, manifestFirstRunID); err != nil || outcome.ExitCode != 0 {
		t.Fatalf("valid photos-only target pass = %+v, %v", outcome, err)
	}
	_, err := Finalize(context.Background(), manifestFinalizeRequest(fixture, manifestFirstRunID, &verifyTestLock{}))
	requireVerificationFailure(t, err)
	requireNoFinalizationFiles(t, fixture, manifestFirstRunID)
}

func TestFinalizePreFinalBoundaryFailureLeavesNoDoneOrFinalizedState(t *testing.T) {
	fixture := newArchiveFixture(t)
	_, secondRun := runManifestPair(t, fixture)
	request := manifestFinalizeRequest(fixture, secondRun, &verifyTestLock{})
	request.AfterPreFinal = func() error { return errSyntheticCrash }
	_, err := Finalize(context.Background(), request)
	requireVerificationFailure(t, err)
	if _, err := os.Lstat(filepath.Join(fixture.rootPath, "manifests", secondRun+".protojson.zst")); err != nil {
		t.Fatalf("pre-final manifest was not published: %v", err)
	}
	if _, err := os.Lstat(filepath.Join(fixture.rootPath, "runs", secondRun+".done")); !os.IsNotExist(err) {
		t.Fatalf("pre-final failure created done: %v", err)
	}
	if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 0 {
		t.Fatalf("pre-final failure persisted %d finalizations", got)
	}
	var explorationRevision, runRevision int64
	if err := fixture.db.QueryRow(`SELECT completion_revision FROM explorations WHERE exploration_id = ?`, testExplorationID).Scan(&explorationRevision); err != nil {
		t.Fatal(err)
	}
	if err := fixture.db.QueryRow(`SELECT completion_revision FROM runs WHERE run_id = ?`, secondRun).Scan(&runRevision); err != nil {
		t.Fatal(err)
	}
	if explorationRevision != 0 || runRevision != 0 {
		t.Fatalf("pre-final failure revisions = %d/%d, want zero", explorationRevision, runRevision)
	}
	for _, mode := range []VerifyMode{VerifyPartial, VerifyPreFinal} {
		if _, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: mode}); err != nil {
			t.Fatalf("unfinalized manifest should pass %s: %v", mode, err)
		}
	}
	_, err = Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: VerifyFinal})
	requireVerificationFailure(t, err)
}

func TestFinalizePostDoneFailureIsNonzeroAndNotHidden(t *testing.T) {
	fixture := newArchiveFixture(t)
	_, secondRun := runManifestPair(t, fixture)
	request := manifestFinalizeRequest(fixture, secondRun, &verifyTestLock{})
	request.AfterDone = func() error { return errSyntheticCrash }
	_, err := Finalize(context.Background(), request)
	requireVerificationFailure(t, err)
	if _, err := os.Lstat(filepath.Join(fixture.rootPath, "runs", secondRun+".done")); err != nil {
		t.Fatalf("post-done failure lost marker: %v", err)
	}
	if _, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: VerifyFinal}); err != nil {
		t.Fatalf("durable post-done state should verify even though invocation failed: %v", err)
	}
}

func TestFinalizeBusyLockAndStaleFencingPublishNothing(t *testing.T) {
	t.Run("busy writer lock", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		_, secondRun := runManifestPair(t, fixture)
		lock := &verifyTestLock{acquireErr: errors.New("synthetic busy lock")}
		_, err := Finalize(context.Background(), manifestFinalizeRequest(fixture, secondRun, lock))
		requireVerificationFailure(t, err)
		if lock.released != 0 {
			t.Fatalf("unowned lock released %d times", lock.released)
		}
		requireNoFinalizationFiles(t, fixture, secondRun)
	})
	t.Run("later run fences second contributor", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		_, secondRun := runManifestPair(t, fixture)
		insertVerifyRun(t, fixture, "run-later", testDomainTargetID, 3, "failed")
		_, err := Finalize(context.Background(), manifestFinalizeRequest(fixture, secondRun, &verifyTestLock{}))
		requireVerificationFailure(t, err)
		requireNoFinalizationFiles(t, fixture, secondRun)
	})
}

func rewriteDoneTestMarker(t *testing.T, fixture *archiveFixture, runID string, fields map[string]any) {
	t.Helper()
	encoded, err := json.Marshal(fields)
	if err != nil {
		t.Fatal(err)
	}
	writeVerifyFile(t, fixture.rootPath, "runs/"+runID+".done", encoded)
}

func rewriteManifestTestMarker(t *testing.T, fixture *archiveFixture, runID string, mutate func(*proto.RunManifest)) {
	t.Helper()
	manifest, _, _ := readManifestTestFile(t, fixture, runID)
	mutate(manifest)
	encoded, err := protojson.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	writeVerifyFile(t, fixture.rootPath, "manifests/"+runID+".protojson.zst", compressVerifyBytes(t, encoded))
}

func TestDoneRejectsStaleMismatchTruncatedAndMissingInEveryMode(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(*testing.T, *archiveFixture, string, string)
	}{
		{name: "stale done run ID", mutate: func(t *testing.T, fixture *archiveFixture, firstRun, secondRun string) {
			_, digest, _ := readManifestTestFile(t, fixture, secondRun)
			rewriteDoneTestMarker(t, fixture, secondRun, map[string]any{"run_id": firstRun, "manifest_sha256": digest, "completion_revision": 1})
		}},
		{name: "mismatched manifest hash", mutate: func(t *testing.T, fixture *archiveFixture, _, secondRun string) {
			rewriteDoneTestMarker(t, fixture, secondRun, map[string]any{"run_id": secondRun, "manifest_sha256": strings.Repeat("0", 64), "completion_revision": 1})
		}},
		{name: "mismatched done revision", mutate: func(t *testing.T, fixture *archiveFixture, _, secondRun string) {
			_, digest, _ := readManifestTestFile(t, fixture, secondRun)
			rewriteDoneTestMarker(t, fixture, secondRun, map[string]any{"run_id": secondRun, "manifest_sha256": digest, "completion_revision": 2})
		}},
		{name: "mismatched manifest run ID", mutate: func(t *testing.T, fixture *archiveFixture, firstRun, secondRun string) {
			rewriteManifestTestMarker(t, fixture, secondRun, func(manifest *proto.RunManifest) { manifest.RunId = firstRun })
		}},
		{name: "mismatched contributing run IDs", mutate: func(t *testing.T, fixture *archiveFixture, firstRun, secondRun string) {
			rewriteManifestTestMarker(t, fixture, secondRun, func(manifest *proto.RunManifest) { manifest.ContributingRunIds = []string{secondRun, firstRun} })
		}},
		{name: "mismatched manifest revision", mutate: func(t *testing.T, fixture *archiveFixture, _, secondRun string) {
			rewriteManifestTestMarker(t, fixture, secondRun, func(manifest *proto.RunManifest) { manifest.CompletionRevision = 2 })
		}},
		{name: "truncated manifest", mutate: func(t *testing.T, fixture *archiveFixture, _, secondRun string) {
			path := filepath.Join(fixture.rootPath, "manifests", secondRun+".protojson.zst")
			info, err := os.Stat(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := os.Truncate(path, info.Size()/2); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "truncated done", mutate: func(t *testing.T, fixture *archiveFixture, _, secondRun string) {
			path := filepath.Join(fixture.rootPath, "runs", secondRun+".done")
			info, err := os.Stat(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := os.Truncate(path, info.Size()/2); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "missing done", mutate: func(t *testing.T, fixture *archiveFixture, _, secondRun string) {
			if err := os.Remove(filepath.Join(fixture.rootPath, "runs", secondRun+".done")); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, test := range tests {
		for _, mode := range []VerifyMode{VerifyPartial, VerifyPreFinal, VerifyFinal} {
			t.Run(test.name+"/"+string(mode), func(t *testing.T) {
				fixture := newArchiveFixture(t)
				firstRun, secondRun := writeVerifyManifestAndDone(t, fixture, true, true)
				test.mutate(t, fixture, firstRun, secondRun)
				_, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: mode})
				requireVerificationFailure(t, err)
			})
		}
	}
}

func TestManifestTargetOrderingDoesNotUseRunIDsOrTimestamps(t *testing.T) {
	fixture := newArchiveFixture(t)
	firstRun, secondRun := runManifestPair(t, fixture)
	manifest, err := buildRunManifest(context.Background(), fixture.db, testExplorationID, secondRun)
	if err != nil {
		t.Fatal(err)
	}
	var targetIDs []string
	for _, target := range manifest.GetTargets() {
		targetIDs = append(targetIDs, target.GetTargetId())
	}
	if !sort.StringsAreSorted(targetIDs) {
		t.Fatalf("membership order is not deterministic: %v", targetIDs)
	}
	if got := []string{manifest.GetTargetOutcomes()[0].GetRunId(), manifest.GetTargetOutcomes()[1].GetRunId()}; !reflect.DeepEqual(got, []string{firstRun, secondRun}) {
		t.Fatalf("outcome acquisition order = %v, want %v", got, []string{firstRun, secondRun})
	}
}

func TestFinalizeValidatesInputsBeforeWriterOrFilesystem(t *testing.T) {
	fixture := newArchiveFixture(t)
	_, secondRun := runManifestPair(t, fixture)
	for _, request := range []FinalizeRequest{
		{},
		{Root: fixture.root, DB: fixture.db, Lock: &verifyTestLock{}, ExplorationID: testExplorationID},
		{Root: fixture.root, DB: fixture.db, Lock: &verifyTestLock{}, RunID: secondRun},
	} {
		_, err := Finalize(context.Background(), request)
		requireVerificationFailure(t, err)
	}
	requireNoFinalizationFiles(t, fixture, secondRun)
}

const (
	manifestHelperProcessEnv = "SHORTED_MANIFEST_ENCODING_HELPER"
	manifestHelperIndentEnv  = "SHORTED_MANIFEST_ENCODING_INDENT"
	manifestHelperOutputEnv  = "SHORTED_MANIFEST_ENCODING_OUTPUT"
)

func crossBuildManifest() *proto.RunManifest {
	return &proto.RunManifest{
		RunId: "run-second", ExplorationId: "exploration-synthetic",
		ContributingRunIds: []string{"run-first", "run-second"},
		Targets: []*proto.ArchiveTarget{{
			TargetId: "target-domain", Source: proto.Source_SOURCE_DOMAIN, ListingId: "synthetic-202",
			RequestedUrl: "https://www.domain.com.au/synthetic-address-202", CanonicalUrl: "https://www.domain.com.au/synthetic-address-202",
			Active: true, AddressKey: "address-202", ExpectPhotos: true, ExpectFloorplan: true,
			MediaHosts: []string{"domain-media.invalid"},
		}},
		Caps: &proto.ArchiveCaps{
			DetailBytes: 10 * 1024 * 1024, MaxRedirects: 5, NavigationTimeoutMs: 120000,
			InvocationTimeoutMs: 3600000, MediaBytes: 25 * 1024 * 1024,
			MaxDiscoveredEntries: 100, ExplorationBytes: 500 * 1024 * 1024,
		},
		TargetOutcomes: []*proto.TargetRunOutcome{{
			TargetId: "target-domain", RunId: "run-second", Outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS,
			OutcomeCounts: map[string]uint64{"reused": 2, "downloaded": 1, "policy_skip": 1},
			SmokeEvidence: &proto.TargetSmokeEvidence{
				TargetId: "target-domain", SmokeRunId: "run-second", SmokeSequence: 2,
				ExactIdentity: true, NonEmptyBody: true, NonEmptyMetadata: true,
				MediaDiscovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
				PhotosExpected: true, PhotosSatisfied: true, FloorplanExpected: true,
				FloorplanSatisfied: true, RequiredAssetsTerminal: true, SmokePassed: true,
			},
		}},
		OutcomeCounts: map[string]uint64{"policy_skip": 1, "downloaded": 1, "reused": 2},
		ObjectCount:   5, OriginalBytes: 12345, CompressedBytes: 6789, CompletionRevision: 1,
	}
}

// TestManifestSeparateBuildEncodingHelper runs only inside the independently
// built test programs. Indentation simulates protojson whitespace differences
// between builds while the durable protobuf state remains identical.
func TestManifestSeparateBuildEncodingHelper(t *testing.T) {
	if os.Getenv(manifestHelperProcessEnv) != "1" {
		return
	}
	options := protojson.MarshalOptions{UseProtoNames: true}
	if os.Getenv(manifestHelperIndentEnv) == "1" {
		options.Indent = "  "
	}
	encoded, err := encodeManifest(crossBuildManifest(), options)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(os.Getenv(manifestHelperOutputEnv), encoded, 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestManifestBytesAndSHAStableAcrossSeparateBuilds(t *testing.T) {
	temporary := t.TempDir()
	outputs := make([][]byte, 2)
	digests := make([][sha256.Size]byte, 2)
	for index, indented := range []bool{false, true} {
		binary := filepath.Join(temporary, "manifest-helper-"+string(rune('a'+index))+".test")
		build := exec.Command("go", "test", "-c", "-o", binary, ".")
		build.Env = append(os.Environ(), "GOWORK=off", "GOPROXY=off")
		if output, err := build.CombinedOutput(); err != nil {
			t.Fatalf("build helper %d: %v\n%s", index, err, output)
		}
		outputPath := filepath.Join(temporary, "manifest-"+string(rune('a'+index))+".zst")
		helper := exec.Command(binary, "-test.run=^TestManifestSeparateBuildEncodingHelper$")
		helper.Env = append(os.Environ(),
			manifestHelperProcessEnv+"=1",
			manifestHelperIndentEnv+"="+map[bool]string{false: "0", true: "1"}[indented],
			manifestHelperOutputEnv+"="+outputPath,
		)
		if output, err := helper.CombinedOutput(); err != nil {
			t.Fatalf("run helper %d: %v\n%s", index, err, output)
		}
		encoded, err := os.ReadFile(outputPath)
		if err != nil {
			t.Fatal(err)
		}
		outputs[index] = encoded
		digests[index] = sha256.Sum256(encoded)
	}
	if !bytes.Equal(outputs[0], outputs[1]) || digests[0] != digests[1] {
		t.Fatalf("separate builds disagree: bytes equal %v, SHA %x != %x", bytes.Equal(outputs[0], outputs[1]), digests[0], digests[1])
	}
}

type recordingIntegrityQuerier struct {
	base    verificationQuerier
	queries []string
}

func (querier *recordingIntegrityQuerier) QueryContext(ctx context.Context, query string, arguments ...any) (*sql.Rows, error) {
	querier.queries = append(querier.queries, strings.TrimSpace(query))
	return querier.base.QueryContext(ctx, query, arguments...)
}

func (querier *recordingIntegrityQuerier) QueryRowContext(ctx context.Context, query string, arguments ...any) *sql.Row {
	querier.queries = append(querier.queries, strings.TrimSpace(query))
	return querier.base.QueryRowContext(ctx, query, arguments...)
}

func requireIntegrityPragmas(t *testing.T, queries []string) {
	t.Helper()
	joined := strings.Join(queries, "\n")
	for _, pragma := range []string{"PRAGMA integrity_check", "PRAGMA foreign_key_check"} {
		if !strings.Contains(joined, pragma) {
			t.Fatalf("integrity queries %q do not contain %q", joined, pragma)
		}
	}
}

func TestFinalizeRunsLedgerIntegrityPreFinalAndAfterDone(t *testing.T) {
	fixture := newArchiveFixture(t)
	_, secondRun := runManifestPair(t, fixture)
	request := manifestFinalizeRequest(fixture, secondRun, &verifyTestLock{})
	var events []string
	var queriesByCall [][]string
	integrityCalls := 0
	dependencies := finalizeDependencies{verifyIntegrity: func(ctx context.Context, querier verificationQuerier) error {
		integrityCalls++
		events = append(events, "integrity")
		if integrityCalls == 1 {
			if _, transaction := querier.(*sql.Tx); !transaction {
				t.Fatalf("pre-final integrity querier = %T, want *sql.Tx", querier)
			}
		} else {
			if querier != request.DB {
				t.Fatalf("post-done integrity querier = %T, want committed ledger", querier)
			}
			if _, err := os.Stat(filepath.Join(fixture.rootPath, "runs", secondRun+".done")); err != nil {
				t.Fatalf("post-done integrity ran before publication: %v", err)
			}
			var finalizations int
			if err := querier.QueryRowContext(ctx, `SELECT count(*) FROM run_finalizations WHERE exploration_id = ?`, testExplorationID).Scan(&finalizations); err != nil {
				t.Fatal(err)
			}
			if finalizations != 1 {
				t.Fatalf("post-done integrity saw %d finalized rows, want committed row", finalizations)
			}
		}
		recorder := &recordingIntegrityQuerier{base: querier}
		if err := verifyManifestLedgerIntegrity(ctx, recorder); err != nil {
			return err
		}
		queriesByCall = append(queriesByCall, append([]string(nil), recorder.queries...))
		return nil
	}}
	request.AfterPreFinal = func() error {
		events = append(events, "after-pre-final")
		return nil
	}
	request.AfterDone = func() error {
		events = append(events, "after-done")
		return nil
	}

	if _, err := finalizeWithDependencies(context.Background(), request, dependencies); err != nil {
		t.Fatalf("finalizeWithDependencies: %v", err)
	}
	if integrityCalls != 2 || !reflect.DeepEqual(events, []string{"integrity", "after-pre-final", "after-done", "integrity"}) {
		t.Fatalf("integrity calls/events = %d/%v, want two checks in publication order", integrityCalls, events)
	}
	if len(queriesByCall) != 2 {
		t.Fatalf("recorded integrity calls = %d, want 2", len(queriesByCall))
	}
	for _, queries := range queriesByCall {
		requireIntegrityPragmas(t, queries)
	}
}

func TestFinalizeIntegrityFailureBoundaries(t *testing.T) {
	t.Run("pre-final failure leaves no done or finalized state", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		_, secondRun := runManifestPair(t, fixture)
		request := manifestFinalizeRequest(fixture, secondRun, &verifyTestLock{})
		calls := 0
		afterPreFinal := false
		afterDone := false
		dependencies := finalizeDependencies{verifyIntegrity: func(context.Context, verificationQuerier) error {
			calls++
			return errSyntheticCrash
		}}
		request.AfterPreFinal = func() error { afterPreFinal = true; return nil }
		request.AfterDone = func() error { afterDone = true; return nil }
		_, err := finalizeWithDependencies(context.Background(), request, dependencies)
		requireVerificationFailure(t, err)
		if calls != 1 || afterPreFinal || afterDone {
			t.Fatalf("pre-final failure calls/hooks = %d/%v/%v, want 1/false/false", calls, afterPreFinal, afterDone)
		}
		if _, err := os.Stat(filepath.Join(fixture.rootPath, "runs", secondRun+".done")); !os.IsNotExist(err) {
			t.Fatalf("pre-final integrity failure created done: %v", err)
		}
		if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 0 {
			t.Fatalf("pre-final integrity failure persisted %d finalizations", got)
		}
	})

	t.Run("post-publication failure is nonzero and durable", func(t *testing.T) {
		fixture := newArchiveFixture(t)
		_, secondRun := runManifestPair(t, fixture)
		request := manifestFinalizeRequest(fixture, secondRun, &verifyTestLock{})
		calls := 0
		afterDone := false
		dependencies := finalizeDependencies{verifyIntegrity: func(ctx context.Context, querier verificationQuerier) error {
			calls++
			if calls == 2 {
				return errSyntheticCrash
			}
			return verifyManifestLedgerIntegrity(ctx, querier)
		}}
		request.AfterDone = func() error { afterDone = true; return nil }
		_, err := finalizeWithDependencies(context.Background(), request, dependencies)
		requireVerificationFailure(t, err)
		if calls != 2 || !afterDone {
			t.Fatalf("post-publication failure calls/afterDone = %d/%v, want 2/true", calls, afterDone)
		}
		if got := fixture.count(`SELECT count(*) FROM run_finalizations`); got != 1 {
			t.Fatalf("post-publication integrity failure finalizations = %d, want durable row", got)
		}
		if _, err := os.Stat(filepath.Join(fixture.rootPath, "runs", secondRun+".done")); err != nil {
			t.Fatalf("post-publication integrity failure lost done: %v", err)
		}
		if _, err := Verify(context.Background(), VerifyRequest{Root: fixture.root, ExplorationID: testExplorationID, RunID: secondRun, Mode: VerifyFinal}); err != nil {
			t.Fatalf("durable final state should verify after injected integrity failure: %v", err)
		}
	})
}
