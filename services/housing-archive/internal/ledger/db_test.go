package ledger

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"golang.org/x/sys/unix"
	_ "unsafe"
)

// Task 3 deliberately keeps configurable roots package-private. Reuse its test
// entry point rather than opening the live archive root from ledger tests.
//
//go:linkname openTestRoot github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs.openRoot
func openTestRoot(root, expected string) (*privatefs.Root, error)

const (
	hashA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	hashB = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	hashC = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
)

func TestOpenConfiguresPrivateOneWriterSQLite(t *testing.T) {
	db, _, _ := newTestLedger(t)

	for _, test := range []struct {
		pragma string
		want   int
	}{
		{pragma: "foreign_keys", want: 1},
		{pragma: "busy_timeout", want: 5000},
		{pragma: "secure_delete", want: 1},
	} {
		var got int
		if err := db.QueryRow("PRAGMA " + test.pragma).Scan(&got); err != nil {
			t.Fatalf("PRAGMA %s: %v", test.pragma, err)
		}
		if test.pragma == "busy_timeout" {
			if got <= 0 {
				t.Errorf("busy_timeout = %d, want nonzero", got)
			}
		} else if got != test.want {
			t.Errorf("%s = %d, want %d", test.pragma, got, test.want)
		}
	}
	var journalMode string
	if err := db.QueryRow("PRAGMA journal_mode").Scan(&journalMode); err != nil {
		t.Fatal(err)
	}
	if journalMode != "wal" {
		t.Errorf("journal_mode = %q, want wal", journalMode)
	}
	if got := db.Stats().MaxOpenConnections; got != 1 {
		t.Errorf("MaxOpenConnections = %d, want 1", got)
	}

	if err := db.WriteTx(context.Background(), func(tx *sql.Tx) error {
		_, err := tx.Exec(`INSERT INTO targets (
			target_id, source, listing_id, requested_url, canonical_url,
			active, expect_photos, expect_floorplan
		) VALUES ('immediate-target', 'rea', 'immediate-listing', 'https://example.invalid/requested', 'https://example.invalid/canonical', 1, 1, 0)`)
		return err
	}); err != nil {
		t.Fatalf("BEGIN IMMEDIATE write transaction: %v", err)
	}
}

func TestOpenSecondWriterHasBoundedBusyError(t *testing.T) {
	first, _, rootPath := newTestLedger(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	second, err := Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatalf("open second writer: %v", err)
	}
	t.Cleanup(func() {
		_ = second.Close()
		_ = root.Close()
	})

	if err := first.WriteTx(context.Background(), func(_ *sql.Tx) error {
		ctx, cancel := context.WithTimeout(context.Background(), 7*time.Second)
		defer cancel()
		started := time.Now()
		err := second.WriteTx(ctx, func(_ *sql.Tx) error { return nil })
		elapsed := time.Since(started)
		if err == nil {
			t.Error("second writer acquired the write lock while the first writer was active")
		}
		if elapsed > 7*time.Second {
			t.Errorf("second writer blocked for %s, want the configured five-second bounded busy/fenced failure", elapsed)
		}
		return nil
	}); err != nil {
		t.Fatalf("release first writer: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if err := second.WriteTx(ctx, func(_ *sql.Tx) error { return nil }); err != nil {
		t.Fatalf("second writer did not recover after lock release: %v", err)
	}
}

func TestOpenSharedRootReaderWriterAndCloseOneWhileOtherActive(t *testing.T) {
	rootPath := newPrivateRootPath(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	first, err := Open(root)
	if err != nil {
		t.Fatal(err)
	}
	second, err := Open(root)
	if err != nil {
		_ = first.Close()
		t.Fatal(err)
	}
	seedTarget(t, first, "target-reader-1", "rea")

	tx, err := first.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(`INSERT INTO targets (
		target_id, source, listing_id, requested_url, canonical_url, active, expect_photos, expect_floorplan
	) VALUES ('target-reader-2', 'domain', 'target-reader-2', 'private', 'private', 1, 1, 0)`); err != nil {
		t.Fatal(err)
	}
	var visible int
	if err := second.QueryRow(`SELECT count(*) FROM targets`).Scan(&visible); err != nil {
		t.Fatalf("same-process reader during writer: %v", err)
	}
	if visible != 1 {
		t.Fatalf("reader saw %d committed rows during writer, want 1", visible)
	}
	if err := second.Close(); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if err := first.Checkpoint(context.Background()); err != nil {
		t.Fatalf("checkpoint after closing sibling handle: %v", err)
	}

	// Force a fresh native connection after the sibling close. A premature cwd
	// restore would make this relative open escape or fail.
	first.SetMaxIdleConns(0)
	if _, err := first.Exec(`SELECT 1`); err != nil {
		t.Fatal(err)
	}
	first.SetMaxIdleConns(1)
	if err := first.QueryRow(`SELECT count(*) FROM targets`).Scan(&visible); err != nil {
		t.Fatal(err)
	}
	if visible != 2 {
		t.Fatalf("surviving handle count = %d, want 2", visible)
	}
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestOpenRejectsConcurrentDifferentRootsAndRestoresCWD(t *testing.T) {
	originalCWD, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	firstRootPath := newPrivateRootPath(t)
	secondRootPath := newPrivateRootPath(t)
	firstRoot, err := openTestRoot(firstRootPath, firstRootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = firstRoot.Close() }()
	secondRoot, err := openTestRoot(secondRootPath, secondRootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = secondRoot.Close() }()
	first, err := Open(firstRoot)
	if err != nil {
		t.Fatal(err)
	}
	second, err := Open(secondRoot)
	if err == nil {
		_ = second.Close()
		t.Error("opened concurrent ledgers on different roots")
	}
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	if cwd, err := os.Getwd(); err != nil || cwd != originalCWD {
		t.Fatalf("cwd after last close = %q, %v; want %q", cwd, err, originalCWD)
	}
	second, err = Open(secondRoot)
	if err != nil {
		t.Fatalf("root remained locked after close: %v", err)
	}
	if err := second.Close(); err != nil {
		t.Fatal(err)
	}
	if cwd, err := os.Getwd(); err != nil || cwd != originalCWD {
		t.Fatalf("cwd after replacement root close = %q, %v; want %q", cwd, err, originalCWD)
	}
}

func TestOpenErrorRestoresCWDAndReleasesRoot(t *testing.T) {
	originalCWD, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	badPath := newPrivateRootPath(t)
	badRoot, err := openTestRoot(badPath, badPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = badRoot.Close() }()
	sentinel := filepath.Join(badPath, "sentinel")
	if err := os.WriteFile(sentinel, []byte("unchanged"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(sentinel, filepath.Join(badPath, "ledger.sqlite")); err != nil {
		t.Fatal(err)
	}
	if db, err := Open(badRoot); err == nil {
		_ = db.Close()
		t.Fatal("unsafe open succeeded")
	}
	if cwd, err := os.Getwd(); err != nil || cwd != originalCWD {
		t.Fatalf("cwd after open error = %q, %v; want %q", cwd, err, originalCWD)
	}

	goodPath := newPrivateRootPath(t)
	goodRoot, err := openTestRoot(goodPath, goodPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = goodRoot.Close() }()
	db, err := Open(goodRoot)
	if err != nil {
		t.Fatalf("open after error retained root/cwd ownership: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestCloseReleasesOwnedRootDescriptor(t *testing.T) {
	db, _, _ := newTestLedger(t)
	fd := int(db.rootDir.Fd())
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	if db.rootDir != nil || db.cwdOwned {
		t.Fatalf("close retained root/cwd ownership: root=%v cwd=%v", db.rootDir, db.cwdOwned)
	}
	var stat unix.Stat_t
	if err := unix.Fstat(fd, &stat); !errors.Is(err, unix.EBADF) {
		t.Fatalf("root descriptor after close = %v, want EBADF", err)
	}
}

func TestSchemaCreatesAllArchiveTables(t *testing.T) {
	db, _, _ := newTestLedger(t)
	want := []string{
		"targets", "explorations", "exploration_targets", "runs",
		"fetch_observations", "listing_snapshots", "asking_price_observations",
		"artifacts", "detail_observation_artifacts", "media_links", "property_relations", "target_media_state",
		"exploration_artifacts", "byte_reservations", "run_finalizations", "deletion_recovery", "deletion_recovery_artifacts",
	}
	for _, table := range want {
		var got string
		if err := db.QueryRow(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, table).Scan(&got); err != nil {
			t.Errorf("table %s: %v", table, err)
		}
	}
}

func TestSchemaUsesTextIDsIntegerTimesNullableNumericsAndEnums(t *testing.T) {
	db, _, _ := newTestLedger(t)
	for _, test := range []struct {
		table, column, declaredType string
		notNull                     bool
	}{
		{table: "targets", column: "target_id", declaredType: "TEXT", notNull: true},
		{table: "fetch_observations", column: "started_at_unix_ms", declaredType: "INTEGER", notNull: true},
		{table: "fetch_observations", column: "http_status", declaredType: "INTEGER", notNull: false},
		{table: "listing_snapshots", column: "bedrooms", declaredType: "INTEGER", notNull: false},
		{table: "listing_snapshots", column: "land_size_sqm", declaredType: "REAL", notNull: false},
		{table: "asking_price_observations", column: "low", declaredType: "INTEGER", notNull: false},
		{table: "runs", column: "fencing_token", declaredType: "INTEGER", notNull: true},
		{table: "artifacts", column: "original_size_bytes", declaredType: "INTEGER", notNull: true},
	} {
		var cid int
		var name, declaredType string
		var notNull bool
		var defaultValue any
		var primaryKey bool
		err := db.QueryRow(fmt.Sprintf(`SELECT cid, name, type, "notnull", dflt_value, pk FROM pragma_table_info('%s') WHERE name = '%s'`, test.table, test.column)).
			Scan(&cid, &name, &declaredType, &notNull, &defaultValue, &primaryKey)
		if err != nil {
			t.Errorf("inspect %s.%s: %v", test.table, test.column, err)
			continue
		}
		if declaredType != test.declaredType || notNull != test.notNull {
			t.Errorf("%s.%s = (%s, notnull=%v), want (%s, notnull=%v)", test.table, test.column, declaredType, notNull, test.declaredType, test.notNull)
		}
	}

	seedTarget(t, db, "target-1", "rea")
	expectExecError(t, db, `INSERT INTO targets (
		target_id, source, listing_id, requested_url, canonical_url, active, expect_photos, expect_floorplan
	) VALUES ('target-2', 'unknown-source', 'listing-2', 'private', 'private', 1, 1, 0)`)
	expectExecError(t, db, `INSERT INTO targets (
		target_id, source, listing_id, requested_url, canonical_url, active, expect_photos, expect_floorplan
	) VALUES ('target-2', 'rea', 'listing-2', 'private', 'private', 2, 1, 0)`)
}

func TestSchemaForeignKeysAndUniqueExplorationMembership(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedTarget(t, db, "target-1", "rea")
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", "target-1")

	expectExecError(t, db, `INSERT INTO exploration_targets (exploration_id, target_id) VALUES ('missing', 'target-1')`)
	expectExecError(t, db, `INSERT INTO exploration_targets (exploration_id, target_id) VALUES ('exploration-1', 'missing')`)
	expectExecError(t, db, `INSERT INTO exploration_targets (exploration_id, target_id) VALUES ('exploration-1', 'target-1')`)
}

func TestSchemaRunsCarryOwnerProcessIdentityAndIncreasingFencing(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedTarget(t, db, "target-1", "rea")
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", "target-1")
	seedRun(t, db, "run-1", "exploration-1", "target-1", 2, "succeeded")

	var ownerID string
	var token, pid, processStart, heartbeat, expiry, revision int64
	var bootID, state string
	if err := db.QueryRow(`SELECT owner_id, fencing_token, pid, process_start_unix_ns,
		boot_id, heartbeat_at_unix_ms, expires_at_unix_ms, state, completion_revision
		FROM runs WHERE run_id = 'run-1'`).Scan(&ownerID, &token, &pid, &processStart, &bootID, &heartbeat, &expiry, &state, &revision); err != nil {
		t.Fatal(err)
	}
	if ownerID != "owner-run-1" || token != 2 || pid <= 0 || processStart <= 0 || bootID == "" || heartbeat <= 0 || expiry <= heartbeat || state != "succeeded" || revision != 0 {
		t.Fatalf("run identity/state not preserved: owner=%q token=%d pid=%d start=%d boot=%q heartbeat=%d expiry=%d state=%q revision=%d", ownerID, token, pid, processStart, bootID, heartbeat, expiry, state, revision)
	}
	expectExecError(t, db, `INSERT INTO runs (
		run_id, exploration_id, target_id, owner_id, fencing_token, pid,
		process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
		state, completion_revision, created_at_unix_ms
	) VALUES ('run-stale', 'exploration-1', 'target-1', 'owner-stale', 1, 101,
		100, 'boot-test', 1000, 2000, 'running', 0, 1000)`)
	expectExecError(t, db, `UPDATE runs SET fencing_token = 3 WHERE run_id = 'run-1'`)
}

func TestSchemaRunFinalizationBindsSecondSuccessfulRunAndCascades(t *testing.T) {
	for _, deleteRun := range []string{"run-1", "run-2"} {
		t.Run("delete-"+deleteRun, func(t *testing.T) {
			db, _, _ := newTestLedger(t)
			seedFinalizationPair(t, db)
			expectExecError(t, db, `INSERT INTO run_finalizations (
				exploration_id, final_run_id, first_run_id, second_run_id,
				manifest_sha256, revision, finalized_at_unix_ms
			) VALUES ('exploration-1', 'run-1', 'run-1', 'run-2', ?, 8, 5001)`, hashC)
			mustExec(t, db, `INSERT INTO run_finalizations (
				exploration_id, final_run_id, first_run_id, second_run_id,
				manifest_sha256, revision, finalized_at_unix_ms
			) VALUES ('exploration-1', 'run-2', 'run-1', 'run-2', ?, 7, 5000)`, hashC)

			mustExec(t, db, `DELETE FROM runs WHERE run_id = ?`, deleteRun)
			var count int
			if err := db.QueryRow(`SELECT count(*) FROM run_finalizations`).Scan(&count); err != nil {
				t.Fatal(err)
			}
			if count != 0 {
				t.Fatalf("run_finalizations survived contributing run %s deletion", deleteRun)
			}
		})
	}
}

func TestSchemaByteReservationsAndExplorationArtifactMembership(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedArtifact(t, db, hashA)
	mustExec(t, db, `INSERT INTO exploration_artifacts (
		exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
	) VALUES ('exploration-1', ?, 100, 50)`, hashA)
	expectExecError(t, db, `INSERT INTO exploration_artifacts (
		exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
	) VALUES ('exploration-1', ?, 100, 50)`, hashA)

	mustExec(t, db, `INSERT INTO byte_reservations (
		reservation_id, exploration_id, run_id, owner_id, fencing_token,
		reserved_bytes, created_at_unix_ms
	) VALUES ('reservation-1', 'exploration-1', 'run-1', 'owner-run-1', 1, 4096, 1500)`)
	expectExecError(t, db, `INSERT INTO byte_reservations (
		reservation_id, exploration_id, run_id, owner_id, fencing_token,
		reserved_bytes, created_at_unix_ms
	) VALUES ('reservation-stale', 'exploration-1', 'run-1', 'owner-run-1', 0, 4096, 1501)`)
	expectExecError(t, db, `INSERT INTO byte_reservations (
		reservation_id, exploration_id, run_id, owner_id, fencing_token,
		reserved_bytes, created_at_unix_ms
	) VALUES ('reservation-other-owner', 'exploration-1', 'run-1', 'other-owner', 1, 4096, 1501)`)
}

func TestObservationArtifactProvenanceRejectsArbitraryOrMismatchedArtifacts(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	for _, hash := range []string{hashA, hashB, hashC} {
		seedArtifact(t, db, hash)
	}

	// observation-1 decoded hashA. Raw hashB is arbitrary even though both
	// artifacts exist in CAS.
	expectExecError(t, db, `INSERT INTO detail_observation_artifacts (
		detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256
	) VALUES ('observation-1', 'target-1', ?, ?)`, hashB, hashB)
	mustExec(t, db, `INSERT INTO detail_observation_artifacts (
		detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256
	) VALUES ('observation-1', 'target-1', ?, ?)`, hashA, hashB)

	insertSnapshot := func(snapshotID, observationID, targetID, rawHash, metadataHash string) error {
		_, err := db.Exec(`INSERT INTO listing_snapshots (
			snapshot_id, target_id, source, listing_id, parser_version, detail_observation_id,
			raw_body_artifact_sha256, metadata_artifact_sha256, media_discovery, observed_at_unix_ms
		) VALUES (?, ?, 'rea', 'listing-target-1', 'parser-v1', ?, ?, ?, 'complete', 2000)`,
			snapshotID, targetID, observationID, rawHash, metadataHash)
		return err
	}
	if err := insertSnapshot("snapshot-wrong-metadata", "observation-1", "target-1", hashA, hashC); err == nil {
		t.Fatal("snapshot paired observation-1 with arbitrary metadata artifact")
	}

	// Metadata hashC is valid for a different observation, but that must not make
	// it valid for observation-1.
	seedRun(t, db, "run-2", "exploration-1", "target-1", 2, "succeeded")
	seedFetchObservation(t, db, "observation-2", "run-2", "target-1")
	mustExec(t, db, `INSERT INTO detail_observation_artifacts (
		detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256
	) VALUES ('observation-2', 'target-1', ?, ?)`, hashA, hashC)
	if err := insertSnapshot("snapshot-other-observation-metadata", "observation-1", "target-1", hashA, hashC); err == nil {
		t.Fatal("snapshot reused metadata linked only to another detail observation")
	}
}

func TestSchemaSnapshotAndPropertyIdentityMatchesObservationTarget(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedTarget(t, db, "target-2", "domain")
	seedArtifact(t, db, hashA)
	seedArtifact(t, db, hashB)
	mustExec(t, db, `INSERT INTO detail_observation_artifacts (
		detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256
	) VALUES ('observation-1', 'target-1', ?, ?)`, hashA, hashB)

	insertSnapshot := func(snapshotID, targetID, source, listingID string) error {
		_, err := db.Exec(`INSERT INTO listing_snapshots (
			snapshot_id, target_id, source, listing_id, parser_version, detail_observation_id,
			raw_body_artifact_sha256, metadata_artifact_sha256, media_discovery, observed_at_unix_ms
		) VALUES (?, ?, ?, ?, 'parser-v1', 'observation-1', ?, ?, 'complete', 2000)`,
			snapshotID, targetID, source, listingID, hashA, hashB)
		return err
	}
	if err := insertSnapshot("snapshot-1", "target-1", "rea", "listing-target-1"); err != nil {
		t.Fatalf("valid target/source/listing snapshot: %v", err)
	}
	if err := insertSnapshot("snapshot-wrong-source", "target-1", "domain", "listing-target-1"); err == nil {
		t.Fatal("snapshot source disagreed with the detail observation's target")
	}
	if err := insertSnapshot("snapshot-wrong-listing", "target-1", "rea", "other-listing"); err == nil {
		t.Fatal("snapshot listing disagreed with the detail observation's target")
	}
	if err := insertSnapshot("snapshot-wrong-target", "target-2", "domain", "listing-target-2"); err == nil {
		t.Fatal("snapshot used a different target from its detail observation")
	}

	for _, relation := range []struct{ source, listing string }{{"domain", "listing-target-1"}, {"rea", "other-listing"}} {
		expectExecError(t, db, `INSERT INTO property_relations (
			snapshot_id, source, listing_id, address_key, profile_url, ambiguous, exact, building
		) VALUES ('snapshot-1', ?, ?, 'address-key', 'private-profile', 0, 1, 0)`, relation.source, relation.listing)
	}
}

func TestObservationMediaStateRejectsCrossTargetLatestObservation(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedObservationGraph(t, db, "target-2", "run-2", "observation-2")
	expectExecError(t, db, `INSERT INTO target_media_state (
		target_id, media_key, download_outcome, latest_observation_id, updated_at_unix_ms
	) VALUES ('target-1', 'stable-media', 'pending', 'observation-2', 3000)`)
	mustExec(t, db, `INSERT INTO target_media_state (
		target_id, media_key, download_outcome, latest_observation_id, updated_at_unix_ms
	) VALUES ('target-1', 'stable-media', 'pending', 'observation-1', 3000)`)
}

func TestObservationPreservesAbsentVersusZeroAndHashesShareOneDetail(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedArtifact(t, db, hashA)
	seedArtifact(t, db, hashB)
	seedSnapshot(t, db, "snapshot-1", "observation-1", hashA, hashB)
	mustExec(t, db, `INSERT INTO listing_snapshots (
		snapshot_id, target_id, source, listing_id, listing_pk, parser_version, detail_observation_id,
		bedrooms, bathrooms, car_spaces, land_size_sqm, building_size_sqm, latitude, longitude,
		raw_body_artifact_sha256, metadata_artifact_sha256, media_discovery, observed_at_unix_ms
	) VALUES ('snapshot-zero', 'target-1', 'rea', 'listing-target-1', NULL, 'parser-v1', 'observation-1',
		0, 0, 0, 0, 0, 0, 0, ?, ?, 'complete', 2001)`, hashA, hashB)

	var bedrooms sql.NullInt64
	var landSize sql.NullFloat64
	if err := db.QueryRow(`SELECT bedrooms, land_size_sqm FROM listing_snapshots WHERE snapshot_id = 'snapshot-1'`).Scan(&bedrooms, &landSize); err != nil {
		t.Fatal(err)
	}
	if bedrooms.Valid || landSize.Valid {
		t.Fatalf("absent optional numerics became present: bedrooms=%v land=%v", bedrooms, landSize)
	}
	if err := db.QueryRow(`SELECT bedrooms, land_size_sqm FROM listing_snapshots WHERE snapshot_id = 'snapshot-zero'`).Scan(&bedrooms, &landSize); err != nil {
		t.Fatal(err)
	}
	if !bedrooms.Valid || bedrooms.Int64 != 0 || !landSize.Valid || landSize.Float64 != 0 {
		t.Fatalf("present zero optional numerics were erased: bedrooms=%v land=%v", bedrooms, landSize)
	}

	var observationID, decodedHash, rawHash, metadataHash string
	if err := db.QueryRow(`SELECT f.observation_id, f.decoded_sha256,
		link.raw_body_artifact_sha256, link.metadata_artifact_sha256
		FROM listing_snapshots s
		JOIN detail_observation_artifacts link
			ON link.detail_observation_id = s.detail_observation_id
			AND link.raw_body_artifact_sha256 = s.raw_body_artifact_sha256
			AND link.metadata_artifact_sha256 = s.metadata_artifact_sha256
		JOIN fetch_observations f ON f.observation_id = link.detail_observation_id
		JOIN artifacts raw ON raw.sha256 = link.raw_body_artifact_sha256
		JOIN artifacts metadata ON metadata.sha256 = link.metadata_artifact_sha256
		WHERE s.snapshot_id = 'snapshot-1'`).Scan(&observationID, &decodedHash, &rawHash, &metadataHash); err != nil {
		t.Fatal(err)
	}
	if observationID != "observation-1" || rawHash != decodedHash || rawHash != hashA || metadataHash != hashB {
		t.Fatalf("wrong observation/artifact provenance: observation=%q decoded=%q raw=%q metadata=%q", observationID, decodedHash, rawHash, metadataHash)
	}
}

func TestObservationAndSnapshotUpdatesAreImmutable(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedArtifact(t, db, hashA)
	seedArtifact(t, db, hashB)
	seedSnapshot(t, db, "snapshot-1", "observation-1", hashA, hashB)
	mustExec(t, db, `INSERT INTO asking_price_observations (
		snapshot_id, observed_at_unix_ms, display, price_range, kind, currency, low, high, single
	) VALUES ('snapshot-1', 2000, 'private', '', 'fixed', 'AUD', NULL, NULL, 900000)`)
	mustExec(t, db, `INSERT INTO property_relations (
		snapshot_id, source, listing_id, address_key, profile_url, ambiguous, exact, building
	) VALUES ('snapshot-1', 'rea', 'listing-target-1', 'address-key', 'private-profile', 0, 1, 0)`)

	expectExecError(t, db, `UPDATE fetch_observations SET outcome = 'failed' WHERE observation_id = 'observation-1'`)
	expectExecError(t, db, `UPDATE listing_snapshots SET parser_version = 'changed' WHERE snapshot_id = 'snapshot-1'`)
	expectExecError(t, db, `UPDATE asking_price_observations SET single = 1 WHERE snapshot_id = 'snapshot-1'`)
}

func TestArtifactHashUniquenessAndRepeatedByteReferences(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedArtifact(t, db, hashA)
	expectExecError(t, db, `INSERT INTO artifacts (
		sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
	) VALUES (?, 'image/jpeg', 1, 1, 'zstd', 'objects/sha256/aa/aa/`+hashA+`.jpg.zst')`, hashA)
	expectExecError(t, db, `INSERT INTO artifacts (
		sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
	) VALUES (?, 'image/jpeg', 1, 1, 'zstd', 'private')`, strings.ToUpper(hashB))

	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	mustExec(t, db, `INSERT INTO media_links (
		detail_observation_id, target_id, media_key, kind, ordinal, original_url,
		caption, variant, width, height, artifact_sha256, download_outcome
	) VALUES
		('observation-1', 'target-1', 'photo-original', 'photo', 0, 'private-1', '', 'original', NULL, NULL, ?, 'downloaded'),
		('observation-1', 'target-1', 'photo-thumbnail', 'photo', 1, 'private-2', '', 'thumbnail', 100, 100, ?, 'reused')`, hashA, hashA)
	var count int
	if err := db.QueryRow(`SELECT count(*) FROM media_links WHERE artifact_sha256 = ?`, hashA).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("repeated-byte references = %d, want 2", count)
	}
	expectExecError(t, db, `DELETE FROM artifacts WHERE sha256 = ?`, hashA)
}

func TestArtifactTargetDeletionCascadesWithoutAutomaticSharedArtifactDelete(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedObservationGraph(t, db, "target-2", "run-2", "observation-2")
	seedArtifact(t, db, hashA)
	seedArtifact(t, db, hashB)
	seedArtifact(t, db, hashC)
	seedSnapshot(t, db, "snapshot-1", "observation-1", hashA, hashB)
	seedSnapshot(t, db, "snapshot-2", "observation-2", hashA, hashC)
	for _, row := range []struct{ observation, target, key, hash string }{
		{"observation-1", "target-1", "shared-photo", hashA},
		{"observation-1", "target-1", "target-only-photo", hashB},
		{"observation-2", "target-2", "shared-photo", hashA},
	} {
		mustExec(t, db, `INSERT INTO media_links (
			detail_observation_id, target_id, media_key, kind, ordinal, original_url,
			artifact_sha256, download_outcome
		) VALUES (?, ?, ?, 'photo', 0, 'private', ?, 'downloaded')`, row.observation, row.target, row.key, row.hash)
		mustExec(t, db, `INSERT INTO target_media_state (
			target_id, media_key, artifact_sha256, download_outcome, latest_observation_id, updated_at_unix_ms
		) VALUES (?, ?, ?, 'downloaded', ?, 3000)`, row.target, row.key, row.hash, row.observation)
	}
	mustExec(t, db, `INSERT INTO exploration_artifacts (exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes)
		VALUES ('exploration-1', ?, 100, 50)`, hashA)

	mustExec(t, db, `DELETE FROM targets WHERE target_id = 'target-1'`)
	for _, table := range []string{"targets", "exploration_targets", "runs", "fetch_observations", "detail_observation_artifacts", "listing_snapshots", "media_links", "target_media_state"} {
		var count int
		query := fmt.Sprintf(`SELECT count(*) FROM %s WHERE %s = 'target-1'`, table, map[string]string{
			"targets": "target_id", "exploration_targets": "target_id", "runs": "target_id",
			"fetch_observations": "target_id", "detail_observation_artifacts": "target_id", "listing_snapshots": "source",
			"media_links": "target_id", "target_media_state": "target_id",
		}[table])
		if table == "listing_snapshots" {
			query = `SELECT count(*) FROM listing_snapshots WHERE snapshot_id = 'snapshot-1'`
		}
		if err := db.QueryRow(query).Scan(&count); err != nil {
			t.Fatalf("count %s after takedown: %v", table, err)
		}
		if count != 0 {
			t.Errorf("%s retained %d target-owned rows after takedown", table, count)
		}
	}
	for _, hash := range []string{hashA, hashB, hashC} {
		var count int
		if err := db.QueryRow(`SELECT count(*) FROM artifacts WHERE sha256 = ?`, hash).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 1 {
			t.Errorf("artifact %.8s was automatically deleted; CAS reclamation must be separate", hash)
		}
	}
}

func TestExactDuplicateMediaLinksCommitWithSharedTargetState(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedArtifact(t, db, hashA)

	if err := db.WriteTx(context.Background(), func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT INTO media_links (
			detail_observation_id, target_id, media_key, kind, ordinal, original_url,
			caption, variant, width, height, artifact_sha256, download_outcome
		) VALUES
			('observation-1', 'target-1', 'shared-duplicate', 'photo', 0, 'https://rea-media.invalid/duplicate.jpg', 'Synthetic duplicate', 'large', 1200, 800, ?, 'downloaded'),
			('observation-1', 'target-1', 'shared-duplicate', 'photo', 1, 'https://rea-media.invalid/duplicate.jpg', 'Synthetic duplicate', 'large', 1200, 800, ?, 'reused')`, hashA, hashA); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO target_media_state (
			target_id, media_key, artifact_sha256, download_outcome, latest_observation_id, updated_at_unix_ms
		) VALUES ('target-1', 'shared-duplicate', ?, 'downloaded', 'observation-1', 2000)`, hashA)
		return err
	}); err != nil {
		t.Fatalf("commit exact duplicate links with shared resume state: %v", err)
	}

	rows, err := db.Query(`SELECT ordinal, media_key, caption, variant, width, height, artifact_sha256, download_outcome
		FROM media_links WHERE detail_observation_id = 'observation-1' AND media_key = 'shared-duplicate' ORDER BY ordinal`)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rows.Close() }()
	type persistedLink struct {
		ordinal         int
		mediaKey        string
		caption         string
		variant         string
		width           int
		height          int
		artifactSHA256  string
		downloadOutcome string
	}
	var links []persistedLink
	for rows.Next() {
		var link persistedLink
		if err := rows.Scan(&link.ordinal, &link.mediaKey, &link.caption, &link.variant, &link.width, &link.height, &link.artifactSHA256, &link.downloadOutcome); err != nil {
			t.Fatal(err)
		}
		links = append(links, link)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if len(links) != 2 {
		t.Fatalf("persisted exact duplicate links = %d, want 2", len(links))
	}
	for index, link := range links {
		if link.ordinal != index || link.mediaKey != "shared-duplicate" || link.caption != "Synthetic duplicate" ||
			link.variant != "large" || link.width != 1200 || link.height != 800 || link.artifactSHA256 != hashA {
			t.Errorf("persisted link %d = %+v", index, link)
		}
	}
	if links[0].downloadOutcome != "downloaded" || links[1].downloadOutcome != "reused" {
		t.Errorf("relationship outcomes = %q / %q", links[0].downloadOutcome, links[1].downloadOutcome)
	}

	var stateCount int
	if err := db.QueryRow(`SELECT count(*) FROM target_media_state WHERE target_id = 'target-1' AND media_key = 'shared-duplicate'`).Scan(&stateCount); err != nil {
		t.Fatal(err)
	}
	if stateCount != 1 {
		t.Fatalf("shared target media states = %d, want 1", stateCount)
	}
	var stateArtifact, stateOutcome, latestObservation string
	if err := db.QueryRow(`SELECT artifact_sha256, download_outcome, latest_observation_id FROM target_media_state
		WHERE target_id = 'target-1' AND media_key = 'shared-duplicate'`).Scan(&stateArtifact, &stateOutcome, &latestObservation); err != nil {
		t.Fatal(err)
	}
	if stateArtifact != hashA || stateOutcome != "downloaded" || latestObservation != "observation-1" {
		t.Fatalf("shared resume state = artifact %q outcome %q observation %q", stateArtifact, stateOutcome, latestObservation)
	}
}

func TestObservationMediaStateIsStableAcrossImmutableObservationLinks(t *testing.T) {
	db, _, _ := newTestLedger(t)
	seedObservationGraph(t, db, "target-1", "run-1", "observation-1")
	seedRun(t, db, "run-2", "exploration-1", "target-1", 2, "succeeded")
	seedFetchObservation(t, db, "observation-2", "run-2", "target-1")
	seedArtifact(t, db, hashA)
	for _, observation := range []string{"observation-1", "observation-2"} {
		mustExec(t, db, `INSERT INTO media_links (
			detail_observation_id, target_id, media_key, kind, ordinal, original_url,
			artifact_sha256, download_outcome
		) VALUES (?, 'target-1', 'stable-media', 'photo', 0, 'private', ?, 'reused')`, observation, hashA)
	}
	mustExec(t, db, `INSERT INTO target_media_state (
		target_id, media_key, artifact_sha256, download_outcome, latest_observation_id, updated_at_unix_ms
	) VALUES ('target-1', 'stable-media', ?, 'downloaded', 'observation-1', 2000)`, hashA)
	mustExec(t, db, `UPDATE target_media_state SET latest_observation_id = 'observation-2', updated_at_unix_ms = 3000
		WHERE target_id = 'target-1' AND media_key = 'stable-media'`)

	var links, states int
	if err := db.QueryRow(`SELECT (SELECT count(*) FROM media_links WHERE target_id = 'target-1' AND media_key = 'stable-media'),
		(SELECT count(*) FROM target_media_state WHERE target_id = 'target-1' AND media_key = 'stable-media')`).Scan(&links, &states); err != nil {
		t.Fatal(err)
	}
	if links != 2 || states != 1 {
		t.Fatalf("stable resume identity lost: links=%d states=%d, want 2 and 1", links, states)
	}
}

func TestLedgerNativeMultiRegionWALReadsEarlierRegions(t *testing.T) {
	db, _, rootPath := newTestLedger(t)
	if _, err := db.Exec(`PRAGMA wal_autocheckpoint = 0`); err != nil {
		t.Fatal(err)
	}
	if err := db.WriteTx(context.Background(), func(tx *sql.Tx) error {
		for index := 0; index < 48; index++ {
			id := fmt.Sprintf("wal-target-%02d", index)
			if _, err := tx.Exec(`INSERT INTO targets (
				target_id, source, listing_id, requested_url, canonical_url,
				active, licence_warning, expect_photos, expect_floorplan
			) VALUES (?, 'rea', ?, ?, 'private', 1, '', 1, 0)`,
				id, id, strings.Repeat(fmt.Sprintf("payload-%02d-", index), 700)); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for round := 1; round <= 6; round++ {
		round := round
		if err := db.WriteTx(context.Background(), func(tx *sql.Tx) error {
			_, err := tx.Exec(`UPDATE targets SET licence_warning = ? WHERE target_id = 'wal-target-00'`, strings.Repeat(fmt.Sprintf("round-%d-", round), 1000))
			return err
		}); err != nil {
			t.Fatal(err)
		}
		var firstURL, lastURL, warningLength int
		if err := db.QueryRow(`SELECT length(requested_url), length(licence_warning) FROM targets WHERE target_id = 'wal-target-00'`).Scan(&firstURL, &warningLength); err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRow(`SELECT length(requested_url) FROM targets WHERE target_id = 'wal-target-47'`).Scan(&lastURL); err != nil {
			t.Fatal(err)
		}
		if firstURL <= 4096 || lastURL <= 4096 || warningLength != 1000*len(fmt.Sprintf("round-%d-", round)) {
			t.Fatalf("round %d read lengths: first=%d last=%d warning=%d", round, firstURL, lastURL, warningLength)
		}
	}
	walInfo, err := os.Stat(filepath.Join(rootPath, "ledger.sqlite-wal"))
	if err != nil {
		t.Fatal(err)
	}
	if walInfo.Size() <= 32*1024 {
		t.Fatalf("WAL size = %d, want multi-region >32KiB", walInfo.Size())
	}

	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	reader, err := Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatal(err)
	}
	var count, firstWarning int
	if err := reader.QueryRow(`SELECT count(*) FROM targets`).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if err := reader.QueryRow(`SELECT length(licence_warning) FROM targets WHERE target_id = 'wal-target-00'`).Scan(&firstWarning); err != nil {
		t.Fatal(err)
	}
	if count != 48 || firstWarning != 1000*len("round-6-") {
		t.Fatalf("sibling WAL read count=%d warning=%d", count, firstWarning)
	}
	if err := reader.Close(); err != nil {
		t.Fatal(err)
	}
	_ = root.Close()
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(`SELECT length(licence_warning) FROM targets WHERE target_id = 'wal-target-00'`).Scan(&firstWarning); err != nil {
		t.Fatal(err)
	}
	if firstWarning != 1000*len("round-6-") {
		t.Fatalf("post-checkpoint early-region length = %d", firstWarning)
	}
}

func TestLedgerSafetyChecksPreserveCrossProcessBeginImmediate(t *testing.T) {
	db, _, rootPath := newTestLedger(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestLedgerNativeLockHelperProcess$")
	cmd.Env = append(os.Environ(), "SHORTARCHIVE_LEDGER_HELPER=1", "SHORTARCHIVE_LEDGER_ROOT="+rootPath)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = stdin.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	}()
	reader := bufio.NewReader(stdout)
	line, err := reader.ReadString('\n')
	if err != nil || strings.TrimSpace(line) != "ready" {
		t.Fatalf("helper ready = %q, %v; stderr=%s", line, err, stderr.String())
	}
	probe := func(want string) {
		t.Helper()
		if _, err := io.WriteString(stdin, "begin\n"); err != nil {
			t.Fatal(err)
		}
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("helper probe: %v; stderr=%s", err, stderr.String())
		}
		if got := strings.TrimSpace(line); got != want {
			t.Errorf("helper BEGIN IMMEDIATE = %q, want %q; stderr=%s", got, want, stderr.String())
		}
	}

	tx, err := db.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for check := 0; check < 4; check++ {
		if err := db.checkLedgerFiles(); err != nil {
			t.Fatalf("active safety check %d: %v", check, err)
		}
		probe("busy")
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	probe("acquired")
	_ = stdin.Close()
	if err := cmd.Wait(); err != nil {
		t.Fatalf("helper exit: %v; stderr=%s", err, stderr.String())
	}
}

func TestLedgerNativeLockHelperProcess(t *testing.T) {
	if os.Getenv("SHORTARCHIVE_LEDGER_HELPER") != "1" {
		return
	}
	rootPath := os.Getenv("SHORTARCHIVE_LEDGER_ROOT")
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	db, err := Open(root)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	if _, err := db.Exec(`PRAGMA busy_timeout = 100`); err != nil {
		t.Fatal(err)
	}
	writer := bufio.NewWriter(os.Stdout)
	_, _ = fmt.Fprintln(writer, "ready")
	_ = writer.Flush()
	scanner := bufio.NewScanner(os.Stdin)
	for scanner.Scan() {
		if scanner.Text() != "begin" {
			continue
		}
		tx, err := db.BeginTx(context.Background(), nil)
		if err == nil {
			_ = tx.Rollback()
			_, _ = fmt.Fprintln(writer, "acquired")
		} else if strings.Contains(strings.ToLower(err.Error()), "locked") || strings.Contains(strings.ToLower(err.Error()), "busy") {
			_, _ = fmt.Fprintln(writer, "busy")
		} else {
			_, _ = fmt.Fprintln(writer, "error")
		}
		_ = writer.Flush()
	}
}

func TestOpenRootReplacementNeverCreatesOutsideLedger(t *testing.T) {
	rootPath := newPrivateRootPath(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	movedPath := replaceLedgerRoot(t, rootPath)

	db, err := Open(root)
	if err != nil {
		t.Fatalf("Open with renamed root: %v", err)
	}
	defer func() { _ = db.Close() }()
	if err := db.WriteTx(context.Background(), func(tx *sql.Tx) error {
		_, err := tx.Exec(`INSERT INTO targets (
			target_id, source, listing_id, requested_url, canonical_url, active, expect_photos, expect_floorplan
		) VALUES ('pinned-open', 'rea', 'pinned-open', 'private', 'private', 1, 1, 0)`)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatal(err)
	}
	assertReplacementRootEmpty(t, rootPath)
	assertPrivateRegularFile(t, filepath.Join(movedPath, "ledger.sqlite"))
}

func TestLedgerRootReplacementDuringActiveWriteAndCheckpointStaysPinned(t *testing.T) {
	db, _, rootPath := newTestLedger(t)
	if err := db.WriteTx(context.Background(), func(tx *sql.Tx) error {
		movedPath := replaceLedgerRoot(t, rootPath)
		if _, err := tx.Exec(`INSERT INTO targets (
			target_id, source, listing_id, requested_url, canonical_url, active, expect_photos, expect_floorplan
		) VALUES ('pinned-active', 'rea', 'pinned-active', 'private', 'private', 1, 1, 0)`); err != nil {
			return err
		}
		assertReplacementRootEmpty(t, rootPath)
		assertPrivateRegularFile(t, filepath.Join(movedPath, "ledger.sqlite-wal"))
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatal(err)
	}
	assertReplacementRootEmpty(t, rootPath)
}

func TestLedgerRootReplacementBeforeReopenAndCheckpointStaysPinned(t *testing.T) {
	db, _, rootPath := newTestLedger(t)
	seedTarget(t, db, "target-before-replacement", "rea")

	// Force the next operation to construct a new SQLite connection. Otherwise
	// an already-open descriptor could hide a path/root split in this test.
	db.SetMaxIdleConns(0)
	if _, err := db.Exec(`SELECT 1`); err != nil {
		t.Fatal(err)
	}
	movedPath := replaceLedgerRoot(t, rootPath)
	db.SetMaxIdleConns(1)
	if err := db.WriteTx(context.Background(), func(tx *sql.Tx) error {
		_, err := tx.Exec(`INSERT INTO targets (
			target_id, source, listing_id, requested_url, canonical_url, active, expect_photos, expect_floorplan
		) VALUES ('target-after-replacement', 'domain', 'target-after-replacement', 'private', 'private', 1, 1, 0)`)
		return err
	}); err != nil {
		t.Fatalf("reopened SQLite connection escaped the pinned root: %v", err)
	}
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatal(err)
	}
	assertReplacementRootEmpty(t, rootPath)
	var count int
	if err := db.QueryRow(`SELECT count(*) FROM targets`).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("pinned ledger target count = %d, want 2", count)
	}
	assertPrivateRegularFile(t, filepath.Join(movedPath, "ledger.sqlite"))
}

func replaceLedgerRoot(t *testing.T, rootPath string) string {
	t.Helper()
	movedPath := rootPath + "-original"
	if err := os.Rename(rootPath, movedPath); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	return movedPath
}

func assertReplacementRootEmpty(t *testing.T, rootPath string) {
	t.Helper()
	entries, err := os.ReadDir(rootPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		names := make([]string, 0, len(entries))
		for _, entry := range entries {
			names = append(names, entry.Name())
		}
		t.Fatalf("replacement root was read or modified: %v", names)
	}
}

func TestLedgerSidecarActiveWriteAndCheckpointArePrivate(t *testing.T) {
	db, _, rootPath := newTestLedger(t)
	if err := db.WriteTx(context.Background(), func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT INTO targets (
			target_id, source, listing_id, requested_url, canonical_url, active, expect_photos, expect_floorplan
		) VALUES ('target-wal', 'rea', 'listing-wal', 'private', 'private', 1, 1, 0)`); err != nil {
			return err
		}
		for _, suffix := range []string{"", "-wal", "-shm"} {
			path := filepath.Join(rootPath, "ledger.sqlite"+suffix)
			assertPrivateRegularFile(t, path)
		}
		if err := db.checkLedgerFiles(); err != nil {
			t.Errorf("active-write ledger check: %v", err)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.checkLedgerFiles(); err != nil {
		t.Fatalf("post-write ledger check: %v", err)
	}
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatalf("checkpoint/truncate: %v", err)
	}
	if err := db.checkLedgerFiles(); err != nil {
		t.Fatalf("post-checkpoint ledger check: %v", err)
	}
	for _, suffix := range []string{"-wal", "-shm"} {
		path := filepath.Join(rootPath, "ledger.sqlite"+suffix)
		if _, err := os.Lstat(path); err == nil {
			assertPrivateRegularFile(t, path)
		} else if !os.IsNotExist(err) {
			t.Fatalf("inspect post-checkpoint sidecar %s: %v", path, err)
		}
	}
}

func TestLedgerSidecarSymlinksRefuseOpenWithoutTouchingTarget(t *testing.T) {
	for _, suffix := range []string{"", "-wal", "-shm"} {
		t.Run("open"+suffix, func(t *testing.T) {
			rootPath := newPrivateRootPath(t)
			target := filepath.Join(rootPath, "sentinel-target")
			if err := os.WriteFile(target, []byte("must-not-change"), 0o600); err != nil {
				t.Fatal(err)
			}
			path := filepath.Join(rootPath, "ledger.sqlite"+suffix)
			if err := os.Symlink(target, path); err != nil {
				t.Fatal(err)
			}
			root, err := openTestRoot(rootPath, rootPath)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = root.Close() }()
			if db, err := Open(root); err == nil {
				_ = db.Close()
				t.Fatal("Open followed an unsafe ledger/sidecar symlink")
			}
			assertSymlinkTargetUnchanged(t, path, target)
		})
	}
}

func TestLedgerSidecarSymlinksRefuseCheckpointWithoutTouchingTarget(t *testing.T) {
	for _, suffix := range []string{"-wal", "-shm"} {
		t.Run("checkpoint"+suffix, func(t *testing.T) {
			db, _, rootPath := newTestLedger(t)
			path := filepath.Join(rootPath, "ledger.sqlite"+suffix)
			if _, err := os.Lstat(path); err == nil {
				// WAL mode creates both sidecars during Open. Replace only this
				// test's verified-safe temporary sidecar; production checkpoint
				// code must never remove the unsafe symlink installed below.
				assertPrivateRegularFile(t, path)
				if err := os.Remove(path); err != nil {
					t.Fatal(err)
				}
			} else if !os.IsNotExist(err) {
				t.Fatalf("inspect fresh ledger sidecar %s: %v", path, err)
			}
			target := filepath.Join(rootPath, "checkpoint-sentinel"+suffix)
			if err := os.WriteFile(target, []byte("must-not-change"), 0o600); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(target, path); err != nil {
				t.Fatal(err)
			}
			if err := db.Checkpoint(context.Background()); err == nil {
				t.Fatal("Checkpoint followed an unsafe sidecar symlink")
			}
			assertSymlinkTargetUnchanged(t, path, target)
		})
	}
}

func newTestLedger(t *testing.T) (*DB, *privatefs.Root, string) {
	t.Helper()
	rootPath := newPrivateRootPath(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatalf("open temporary private root: %v", err)
	}
	db, err := Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatalf("Open private ledger: %v", err)
	}
	t.Cleanup(func() {
		_ = db.Close()
		_ = root.Close()
	})
	return db, root, rootPath
}

func newPrivateRootPath(t *testing.T) string {
	t.Helper()
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(base, "archive")
	if err := os.Mkdir(path, 0o700); err != nil {
		t.Fatal(err)
	}
	return path
}

func assertPrivateRegularFile(t *testing.T, path string) {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatalf("required active ledger path %s: %v", path, err)
	}
	if !info.Mode().IsRegular() || info.Mode().Perm() != 0o600 {
		t.Fatalf("%s mode = %v, want regular 0600", path, info.Mode())
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok || stat.Uid != uint32(os.Getuid()) {
		t.Fatalf("%s is not owned by current UID %d", path, os.Getuid())
	}
}

func assertSymlinkTargetUnchanged(t *testing.T, path, target string) {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("unsafe path %s was removed or replaced: info=%v err=%v", path, info, err)
	}
	contents, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if string(contents) != "must-not-change" {
		t.Fatalf("symlink target was modified: %q", contents)
	}
}

func seedTarget(t *testing.T, db *DB, targetID, source string) {
	t.Helper()
	mustExec(t, db, `INSERT INTO targets (
		target_id, source, listing_id, listing_pk, address_key, requested_url, canonical_url,
		active, licence_warning, identity_warning, expect_photos, expect_floorplan
	) VALUES (?, ?, ?, NULL, 'address-'||?, 'private-request', 'private-canonical', 1, '', '', 1, 0)`,
		targetID, source, "listing-"+targetID, targetID)
}

func seedExploration(t *testing.T, db *DB, explorationID string) {
	t.Helper()
	mustExec(t, db, `INSERT OR IGNORE INTO explorations (
		exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects,
		navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
		exploration_bytes, completion_revision, fencing_revision, created_at_unix_ms
	) VALUES (?, '[]', 10485760, 5, 120000, 3600000, 26214400, 100, 52428800, 0, 0, 1000)`, explorationID)
}

func seedMember(t *testing.T, db *DB, explorationID, targetID string) {
	t.Helper()
	mustExec(t, db, `INSERT INTO exploration_targets (
		exploration_id, target_id, media_discovery, photos_expected, photos_satisfied,
		floorplan_expected, floorplan_satisfied
	) VALUES (?, ?, 'uncertain', 1, 0, 0, 0)`, explorationID, targetID)
}

func seedRun(t *testing.T, db *DB, runID, explorationID, targetID string, fencingToken int64, state string) {
	t.Helper()
	mustExec(t, db, `INSERT INTO runs (
		run_id, exploration_id, target_id, owner_id, fencing_token, pid,
		process_start_unix_ns, boot_id, heartbeat_at_unix_ms, expires_at_unix_ms,
		state, completion_revision, created_at_unix_ms, finished_at_unix_ms
	) VALUES (?, ?, ?, 'owner-'||?, ?, 101, 100000, 'boot-test', 1000, 60000, ?, 0, 1000,
		CASE WHEN ? = 'succeeded' THEN 2000 ELSE NULL END)`,
		runID, explorationID, targetID, runID, fencingToken, state, state)
}

func seedObservationGraph(t *testing.T, db *DB, targetID, runID, observationID string) {
	t.Helper()
	source := "rea"
	if targetID == "target-2" {
		source = "domain"
	}
	seedTarget(t, db, targetID, source)
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", targetID)
	fencingToken := int64(1)
	if runID == "run-2" {
		fencingToken = 2
	}
	seedRun(t, db, runID, "exploration-1", targetID, fencingToken, "succeeded")
	seedFetchObservation(t, db, observationID, runID, targetID)
}

func seedFetchObservation(t *testing.T, db *DB, observationID, runID, targetID string) {
	t.Helper()
	mustExec(t, db, `INSERT INTO fetch_observations (
		observation_id, run_id, target_id, request_correlation_id, requested_url, final_url,
		started_at_unix_ms, finished_at_unix_ms, http_status, outcome, body_kind,
		content_encoding, cdp_base64_encoded, cdp_from_cache, decoded_sha256, error_class
	) VALUES (?, ?, ?, 'correlation-'||?, 'private-request', 'private-final',
		1000, 2000, 200, 'success', 'http_entity', 'identity', 0, 0, ?, '')`,
		observationID, runID, targetID, observationID, hashA)
}

func seedArtifact(t *testing.T, db *DB, hash string) {
	t.Helper()
	mustExec(t, db, `INSERT INTO artifacts (
		sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
	) VALUES (?, 'application/octet-stream', 100, 50, 'zstd', 'objects/sha256/'||substr(?,1,2)||'/'||substr(?,3,2)||'/'||?||'.html.zst')`,
		hash, hash, hash, hash)
}

func seedSnapshot(t *testing.T, db *DB, snapshotID, observationID, rawHash, metadataHash string) {
	t.Helper()
	var targetID, source, listingID string
	if err := db.QueryRow(`SELECT f.target_id, target.source, target.listing_id
		FROM fetch_observations f JOIN targets target ON target.target_id = f.target_id
		WHERE f.observation_id = ?`, observationID).Scan(&targetID, &source, &listingID); err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, `INSERT INTO detail_observation_artifacts (
		detail_observation_id, target_id, raw_body_artifact_sha256, metadata_artifact_sha256
	) VALUES (?, ?, ?, ?)`, observationID, targetID, rawHash, metadataHash)
	mustExec(t, db, `INSERT INTO listing_snapshots (
		snapshot_id, target_id, source, listing_id, listing_pk, parser_version, detail_observation_id,
		display_address, suburb, state, postcode, property_type,
		bedrooms, bathrooms, car_spaces, land_size_sqm, building_size_sqm, latitude, longitude,
		raw_body_artifact_sha256, metadata_artifact_sha256, media_discovery, observed_at_unix_ms
	) VALUES (?, ?, ?, ?, NULL, 'parser-v1', ?,
		'private-address', 'private-suburb', 'VIC', '3000', 'house',
		NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, 'complete', 2000)`,
		snapshotID, targetID, source, listingID, observationID, rawHash, metadataHash)
}

func seedFinalizationPair(t *testing.T, db *DB) {
	t.Helper()
	seedTarget(t, db, "target-1", "rea")
	seedTarget(t, db, "target-2", "domain")
	seedExploration(t, db, "exploration-1")
	seedMember(t, db, "exploration-1", "target-1")
	seedMember(t, db, "exploration-1", "target-2")
	seedRun(t, db, "run-1", "exploration-1", "target-1", 1, "succeeded")
	seedRun(t, db, "run-2", "exploration-1", "target-2", 2, "succeeded")
	mustExec(t, db, `UPDATE exploration_targets SET smoke_run_id = 'run-1', smoke_sequence = 1,
		smoke_passed = 1, exact_identity = 1, non_empty_body = 1, non_empty_metadata = 1,
		media_discovery = 'complete', photos_satisfied = 1, required_assets_terminal = 1
		WHERE exploration_id = 'exploration-1' AND target_id = 'target-1'`)
	mustExec(t, db, `UPDATE exploration_targets SET smoke_run_id = 'run-2', smoke_sequence = 2,
		smoke_passed = 1, exact_identity = 1, non_empty_body = 1, non_empty_metadata = 1,
		media_discovery = 'complete', photos_satisfied = 1, required_assets_terminal = 1
		WHERE exploration_id = 'exploration-1' AND target_id = 'target-2'`)
}

func mustExec(t *testing.T, db *DB, query string, args ...any) {
	t.Helper()
	if _, err := db.Exec(query, args...); err != nil {
		t.Fatalf("exec %s: %v", query, err)
	}
}

func expectExecError(t *testing.T, db *DB, query string, args ...any) {
	t.Helper()
	if _, err := db.Exec(query, args...); err == nil {
		t.Fatalf("exec unexpectedly succeeded: %s", query)
	} else if errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("constraint check timed out instead of failing closed: %s: %v", query, err)
	}
}
