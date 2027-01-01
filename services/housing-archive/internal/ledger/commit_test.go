package ledger

import (
	"context"
	"database/sql"
	"errors"
	"testing"

	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	protobuf "google.golang.org/protobuf/proto"
)

func TestCommitObservationThenExtractionIsAtomic(t *testing.T) {
	db, _, _ := newTestLedger(t)
	ctx := context.Background()
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedArtifact(t, db, hashA)
	seedArtifact(t, db, hashB)

	snapshot := &proto.ListingSnapshot{
		SnapshotId: "observation-1:snapshot", Source: proto.Source_SOURCE_REA,
		ListingId: "listing-target-1", ParserVersion: "parser-test",
		DetailObservationId: "observation-1", RawBodyArtifactSha256: hashA,
		MetadataArtifactSha256: hashB, MediaDiscovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
		ObservedAtUnixMs: 2000, RecognizedMetadata: &proto.RecognizedMetadata{DisplayAddress: "Synthetic", Bedrooms: protobuf.Uint32(0)},
	}
	price := &proto.AskingPriceObservation{
		SnapshotId: snapshot.SnapshotId, ObservedAtUnixMs: 2000,
		Kind: proto.AskingPriceKind_ASKING_PRICE_KIND_FIXED, Display: "$1", Currency: "AUD", Single: protobuf.Uint64(1),
	}
	relations := []*proto.PropertyRelation{{
		SnapshotId: snapshot.SnapshotId, Source: proto.Source_SOURCE_REA, ListingId: snapshot.ListingId,
		AddressKey: "synthetic-address", Exact: true,
	}}
	if err := db.WriteTx(ctx, func(tx *sql.Tx) error {
		return InsertExtraction(ctx, tx, hashA, hashB, snapshot, price, relations)
	}); err != nil {
		t.Fatalf("commit extraction: %v", err)
	}
	var bedrooms sql.NullInt64
	var rawHash, metadataHash string
	if err := db.QueryRow(`SELECT bedrooms, raw_body_artifact_sha256, metadata_artifact_sha256
		FROM listing_snapshots WHERE snapshot_id = ?`, snapshot.SnapshotId).Scan(&bedrooms, &rawHash, &metadataHash); err != nil {
		t.Fatal(err)
	}
	if !bedrooms.Valid || bedrooms.Int64 != 0 || rawHash != hashA || metadataHash != hashB {
		t.Fatalf("snapshot provenance/zero = bedrooms=%v raw=%q metadata=%q", bedrooms, rawHash, metadataHash)
	}
	for _, table := range []string{"detail_observation_artifacts", "asking_price_observations", "property_relations"} {
		var count int
		if err := db.QueryRow(`SELECT count(*) FROM ` + table).Scan(&count); err != nil || count != 1 {
			t.Fatalf("%s count=%d err=%v, want one committed row", table, count, err)
		}
	}

	badRelations := []*proto.PropertyRelation{{
		SnapshotId: "rolled-back:snapshot", Source: proto.Source_SOURCE_DOMAIN, ListingId: "wrong",
	}}
	badSnapshot := protobuf.Clone(snapshot).(*proto.ListingSnapshot)
	badSnapshot.SnapshotId = "rolled-back:snapshot"
	badPrice := protobuf.Clone(price).(*proto.AskingPriceObservation)
	badPrice.SnapshotId = badSnapshot.SnapshotId
	if err := db.WriteTx(ctx, func(tx *sql.Tx) error {
		return InsertExtraction(ctx, tx, hashA, hashB, badSnapshot, badPrice, badRelations)
	}); err == nil {
		t.Fatal("invalid relation unexpectedly committed")
	}
	var rolledBack int
	if err := db.QueryRow(`SELECT count(*) FROM listing_snapshots WHERE snapshot_id = 'rolled-back:snapshot'`).Scan(&rolledBack); err != nil {
		t.Fatal(err)
	}
	if rolledBack != 0 {
		t.Fatal("snapshot survived an extraction transaction rollback")
	}
}

func TestCommitMediaPreservesDuplicateLinksAndSharedState(t *testing.T) {
	db, _, _ := newTestLedger(t)
	ctx := context.Background()
	seedTarget(t, db, "target-1", "rea")
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", "target-1")
	seedRun(t, db, "run-1", "exploration-1", "target-1", 1, "running")
	seedFetchObservation(t, db, "observation-1", "run-1", "target-1")
	seedArtifact(t, db, hashA)
	owner := Owner{ID: "owner-run-1", FencingToken: 1, PID: 101, ProcessStart: 100000, BootID: "boot-test"}
	links := []*proto.MediaLink{
		{DetailObservationId: "observation-1", TargetId: "target-1", MediaKey: "duplicate", Kind: proto.MediaKind_MEDIA_KIND_PHOTO, Ordinal: 0, OriginalUrl: "https://media.invalid/a.jpg", ArtifactSha256: hashA, DownloadOutcome: proto.DownloadOutcome_DOWNLOAD_OUTCOME_DOWNLOADED},
		{DetailObservationId: "observation-1", TargetId: "target-1", MediaKey: "duplicate", Kind: proto.MediaKind_MEDIA_KIND_PHOTO, Ordinal: 1, OriginalUrl: "https://media.invalid/a.jpg", ArtifactSha256: hashA, DownloadOutcome: proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED},
	}
	if err := ReuseMedia(ctx, db, "exploration-1", "run-1", owner, links, 3000); err != nil {
		t.Fatalf("reuse artifact: %v", err)
	}
	var linkCount, stateCount, chargeCount int
	if err := db.QueryRow(`SELECT
		(SELECT count(*) FROM media_links WHERE detail_observation_id = 'observation-1'),
		(SELECT count(*) FROM target_media_state WHERE target_id = 'target-1' AND media_key = 'duplicate'),
		(SELECT count(*) FROM exploration_artifacts WHERE exploration_id = 'exploration-1' AND artifact_sha256 = ?)`, hashA).
		Scan(&linkCount, &stateCount, &chargeCount); err != nil {
		t.Fatal(err)
	}
	if linkCount != 2 || stateCount != 1 || chargeCount != 1 {
		t.Fatalf("links/states/charges = %d/%d/%d, want 2/1/1", linkCount, stateCount, chargeCount)
	}

	if err := db.WriteTx(ctx, func(tx *sql.Tx) error {
		_, err := tx.Exec(`UPDATE media_links SET download_outcome = 'failed' WHERE detail_observation_id = 'observation-1'`)
		return err
	}); err == nil {
		t.Fatal("media links were mutable")
	}
}

func TestReuseMediaHonorsExplorationByteCap(t *testing.T) {
	db, _, _ := newTestLedger(t)
	ctx := context.Background()
	seedTarget(t, db, "target-1", "rea")
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", "target-1")
	seedRun(t, db, "run-1", "exploration-1", "target-1", 1, "running")
	seedFetchObservation(t, db, "observation-1", "run-1", "target-1")
	seedArtifact(t, db, hashA)
	if _, err := db.Exec(`UPDATE explorations SET exploration_bytes = 1 WHERE exploration_id = 'exploration-1'`); err != nil {
		t.Fatal(err)
	}
	owner := Owner{ID: "owner-run-1", FencingToken: 1, PID: 101, ProcessStart: 100000, BootID: "boot-test"}
	links := []*proto.MediaLink{{
		DetailObservationId: "observation-1", TargetId: "target-1", MediaKey: "over-cap",
		Kind: proto.MediaKind_MEDIA_KIND_PHOTO, OriginalUrl: "https://media.invalid/a.jpg",
		ArtifactSha256: hashA, DownloadOutcome: proto.DownloadOutcome_DOWNLOAD_OUTCOME_REUSED,
	}}
	if err := ReuseMedia(ctx, db, "exploration-1", "run-1", owner, links, 3000); !errors.Is(err, ErrReuseAllowanceExceeded) {
		t.Fatalf("reuse over exploration cap error = %v, want ErrReuseAllowanceExceeded", err)
	}
	if got := fixtureCount(t, db, `SELECT count(*) FROM media_links`); got != 0 {
		t.Fatalf("over-cap reuse committed %d media links", got)
	}
}

func fixtureCount(t *testing.T, db *DB, query string) int {
	t.Helper()
	var count int
	if err := db.QueryRow(query).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

func TestCommitSmokeSequenceIsTargetLocalAndFenced(t *testing.T) {
	db, _, _ := newTestLedger(t)
	ctx := context.Background()
	for _, targetID := range []string{"target-1", "target-2"} {
		seedTarget(t, db, targetID, map[string]string{"target-1": "rea", "target-2": "domain"}[targetID])
	}
	// The second member needs a floorplan. The first photos-only member must not
	// inherit that expectation from its pair.
	if _, err := db.Exec(`UPDATE targets SET expect_floorplan = 1 WHERE target_id = 'target-2'`); err != nil {
		t.Fatal(err)
	}
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", "target-1")
	seedMember(t, db, "exploration-1", "target-2")
	if _, err := db.Exec(`UPDATE exploration_targets SET floorplan_expected = 1 WHERE exploration_id = 'exploration-1' AND target_id = 'target-2'`); err != nil {
		t.Fatal(err)
	}
	seedRun(t, db, "run-1", "exploration-1", "target-1", 1, "running")
	owner1 := Owner{ID: "owner-run-1", FencingToken: 1, PID: 101, ProcessStart: 100000, BootID: "boot-test"}
	evidence1 := passingEvidence("target-1", "run-1", true, false)
	if err := Complete(ctx, db, "exploration-1", "run-1", owner1, evidence1, 4000); err != nil {
		t.Fatalf("complete first photos-only target: %v", err)
	}
	var sequence, floorplanExpected, floorplanSatisfied int
	var smokeRun string
	if err := db.QueryRow(`SELECT smoke_sequence, smoke_run_id, floorplan_expected, floorplan_satisfied
		FROM exploration_targets WHERE exploration_id = 'exploration-1' AND target_id = 'target-1'`).
		Scan(&sequence, &smokeRun, &floorplanExpected, &floorplanSatisfied); err != nil {
		t.Fatal(err)
	}
	if sequence != 1 || smokeRun != "run-1" || floorplanExpected != 0 || floorplanSatisfied != 0 {
		t.Fatalf("first target evidence = sequence=%d run=%q floorplan=%d/%d", sequence, smokeRun, floorplanExpected, floorplanSatisfied)
	}

	seedRun(t, db, "run-2", "exploration-1", "target-2", 2, "running")
	owner2 := Owner{ID: "owner-run-2", FencingToken: 2, PID: 101, ProcessStart: 100000, BootID: "boot-test"}
	evidence2 := passingEvidence("target-2", "run-2", true, true)
	if err := Complete(ctx, db, "exploration-1", "run-2", owner2, evidence2, 5000); err != nil {
		t.Fatalf("complete second target: %v", err)
	}
	if err := db.QueryRow(`SELECT smoke_sequence FROM exploration_targets WHERE exploration_id = 'exploration-1' AND target_id = 'target-2'`).Scan(&sequence); err != nil {
		t.Fatal(err)
	}
	if sequence != 2 {
		t.Fatalf("second target sequence = %d, want 2", sequence)
	}
	if err := Complete(ctx, db, "exploration-1", "run-1", owner1, evidence1, 6000); !errors.Is(err, ErrFenced) {
		t.Fatalf("stale evidence commit error = %v, want ErrFenced", err)
	}
	if err := Fail(ctx, db, "run-1", owner1, 6000); !errors.Is(err, ErrFenced) {
		t.Fatalf("stale finalization error = %v, want ErrFenced", err)
	}
	var state string
	if err := db.QueryRow(`SELECT state FROM runs WHERE run_id = 'run-1'`).Scan(&state); err != nil {
		t.Fatal(err)
	}
	if state != "succeeded" {
		t.Fatalf("stale writer changed first run state to %q", state)
	}
}

func TestCommitDelistedCompletesWithoutSmokeEvidence(t *testing.T) {
	db, _, _ := newTestLedger(t)
	ctx := context.Background()
	seedTarget(t, db, "target-1", "rea")
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", "target-1")
	seedRun(t, db, "run-1", "exploration-1", "target-1", 1, "running")
	owner := Owner{ID: "owner-run-1", FencingToken: 1, PID: 101, ProcessStart: 100000, BootID: "boot-test"}
	observation := &proto.FetchObservation{
		ObservationId: "observation-delisted", RunId: "run-1", TargetId: "target-1",
		RequestCorrelationId: "request-delisted", RequestedUrl: "private", FinalUrl: "private",
		StartedAtUnixMs: 1000, FinishedAtUnixMs: 2000, Outcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED,
		BodyKind: proto.BodyKind_BODY_KIND_METADATA_ONLY,
	}
	if err := CommitDelisted(ctx, db, "exploration-1", "run-1", owner, observation, 3000); err != nil {
		t.Fatalf("commit delisted: %v", err)
	}
	var active, smoke, observations int
	var state string
	if err := db.QueryRow(`SELECT
		(SELECT active FROM targets WHERE target_id = 'target-1'),
		(SELECT smoke_passed FROM exploration_targets WHERE exploration_id = 'exploration-1' AND target_id = 'target-1'),
		(SELECT count(*) FROM fetch_observations WHERE observation_id = 'observation-delisted'),
		(SELECT state FROM runs WHERE run_id = 'run-1')`).Scan(&active, &smoke, &observations, &state); err != nil {
		t.Fatal(err)
	}
	if active != 0 || smoke != 0 || observations != 1 || state != "succeeded" {
		t.Fatalf("delisted state = active=%d smoke=%d observations=%d state=%q", active, smoke, observations, state)
	}
}

func passingEvidence(targetID, runID string, photos, floorplan bool) *proto.TargetSmokeEvidence {
	return &proto.TargetSmokeEvidence{
		TargetId: targetID, SmokeRunId: runID, ExactIdentity: true, NonEmptyBody: true,
		NonEmptyMetadata: true, MediaDiscovery: proto.MediaDiscovery_MEDIA_DISCOVERY_COMPLETE,
		PhotosExpected: true, PhotosSatisfied: photos, FloorplanExpected: floorplan,
		FloorplanSatisfied: floorplan, RequiredAssetsTerminal: true, SmokePassed: true,
	}
}
