package ledger

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path"
	"sort"
	"strings"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"golang.org/x/sys/unix"
)

// ErrDeleteTargetNotFound distinguishes an exact target with no pending
// manifest-guided takedown recovery from a successfully recovered deletion.
var ErrDeleteTargetNotFound = errors.New("delete_target_not_found")

// DeleteExclusion is the independent archive lock held across ledger, CAS and
// completion-marker mutation. SQLite BEGIN IMMEDIATE remains the second writer
// exclusion layer.
type DeleteExclusion interface {
	Acquire(context.Context) error
	Release() error
}

// DeleteRequest identifies exactly one source/listing target. Verify is required
// for an applied deletion and is called after object and marker cleanup so callers
// supply the archive's partial ledger/CAS verifier without a ledger/archive import cycle.
type DeleteRequest struct {
	Root           *privatefs.Root
	DB             *DB
	Lock           DeleteExclusion
	Source         string
	ListingID      string
	Apply          bool
	Verify         func(context.Context) error
	CleanupOrphans func(context.Context) error

	// Crash boundaries run after durable SQLite state, after artifact-row commit,
	// after each object unlink, and after all object unlinks. Production leaves them nil.
	AfterSQLiteCommit     func() error
	AfterArtifactCommit   func() error
	AfterEachObjectUnlink func(int) error
	AfterObjectUnlink     func() error
}

// DeleteSummary contains counts only. Artifacts is the number of newly
// unreferenced objects removed (or that would be removed by a dry run).
type DeleteSummary struct {
	Targets      int
	Observations int
	Artifacts    int
}

type deleteMutation struct {
	targetID       string
	artifactIDs    []string
	markerRunIDs   []string
	objectPaths    []string
	explorationIDs []string
	targetFound    bool
}

// Delete performs an inert exact-match dry run by default. Applied deletion
// clears affected finalization state in the target-deletion transaction, then
// removes newly unreferenced CAS rows/objects and affected completion markers.
// SQLite secure_delete and WAL truncation are used; no filesystem physical-
// erasure guarantee (including APFS) is claimed.
func Delete(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
	if request.Root == nil || request.DB == nil || request.DB.DB == nil ||
		(request.Source != "rea" && request.Source != "domain") || request.ListingID == "" {
		return DeleteSummary{}, errors.New("invalid exact target deletion")
	}
	if !request.Apply {
		return dryRunDelete(ctx, request)
	}
	if request.Lock == nil {
		return DeleteSummary{}, errors.New("target deletion requires independent writer exclusion")
	}
	if err := request.Lock.Acquire(ctx); err != nil {
		return DeleteSummary{}, err
	}
	owned := true
	defer func() {
		if owned {
			_ = request.Lock.Release()
		}
	}()

	summary, err := applyDelete(ctx, request)
	releaseErr := request.Lock.Release()
	owned = false
	if err != nil || releaseErr != nil {
		return summary, errors.Join(err, releaseErr)
	}
	return summary, nil
}

func dryRunDelete(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
	var summary DeleteSummary
	targetID, found, err := findDeleteTarget(ctx, request.DB, request.Source, request.ListingID)
	if err != nil {
		return summary, err
	}
	if !found {
		return summary, ErrDeleteTargetNotFound
	}
	summary.Targets = 1
	if err := request.DB.QueryRowContext(ctx, `SELECT count(*) FROM fetch_observations WHERE target_id = ?`, targetID).
		Scan(&summary.Observations); err != nil {
		return DeleteSummary{}, fmt.Errorf("count dry-run target observations: %w", err)
	}
	artifactIDs, err := targetDeleteArtifactIDs(ctx, request.DB, targetID)
	if err != nil {
		return DeleteSummary{}, err
	}
	for _, digest := range artifactIDs {
		references, err := otherTargetArtifactReferences(ctx, request.DB, digest, targetID)
		if err != nil {
			return DeleteSummary{}, err
		}
		if references == 0 {
			summary.Artifacts++
		}
	}
	return summary, nil
}

func applyDelete(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
	var summary DeleteSummary
	mutation := deleteMutation{}
	if _, err := request.DB.ExecContext(ctx, `PRAGMA secure_delete = ON`); err != nil {
		return summary, fmt.Errorf("enable secure deletion: %w", err)
	}
	var secureDelete int
	if err := request.DB.QueryRowContext(ctx, `PRAGMA secure_delete`).Scan(&secureDelete); err != nil || secureDelete != 1 {
		return summary, errors.New("SQLite secure_delete is not enabled")
	}
	err := request.DB.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := checkDeleteExclusion(ctx, tx); err != nil {
			return err
		}
		if request.Verify == nil {
			return errors.New("applied deletion requires archive partial verification")
		}
		targetID, found, err := findDeleteTarget(ctx, tx, request.Source, request.ListingID)
		if err != nil || !found {
			return err
		}
		mutation.targetID = targetID
		mutation.targetFound = true
		summary.Targets = 1
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM fetch_observations WHERE target_id = ?`, targetID).
			Scan(&summary.Observations); err != nil {
			return fmt.Errorf("count target observations for deletion: %w", err)
		}
		mutation.artifactIDs, err = targetDeleteArtifactIDs(ctx, tx, targetID)
		if err != nil {
			return err
		}
		affectedExplorations, err := deleteAffectedExplorations(ctx, tx, targetID)
		if err != nil {
			return err
		}
		mutation.markerRunIDs, err = deleteAffectedMarkerRuns(ctx, tx, request.Root, targetID, request.Source, request.ListingID)
		if err != nil {
			return err
		}

		// Explicitly delete either-contributor finalizations before deleting the
		// target/runs, and clear all completion revisions in this same transaction.
		if _, err := tx.ExecContext(ctx, `DELETE FROM run_finalizations
			WHERE exploration_id IN (SELECT exploration_id FROM runs WHERE target_id = ?)
			OR first_run_id IN (SELECT run_id FROM runs WHERE target_id = ?)
			OR second_run_id IN (SELECT run_id FROM runs WHERE target_id = ?)
			OR final_run_id IN (SELECT run_id FROM runs WHERE target_id = ?)`,
			targetID, targetID, targetID, targetID); err != nil {
			return fmt.Errorf("delete affected run finalizations: %w", err)
		}
		if _, err := tx.ExecContext(ctx, `UPDATE runs SET completion_revision = 0
			WHERE exploration_id IN (SELECT exploration_id FROM exploration_targets WHERE target_id = ?)`, targetID); err != nil {
			return fmt.Errorf("clear affected run completion: %w", err)
		}
		if _, err := tx.ExecContext(ctx, `UPDATE explorations SET completion_revision = 0
			WHERE exploration_id IN (SELECT exploration_id FROM exploration_targets WHERE target_id = ?)`, targetID); err != nil {
			return fmt.Errorf("clear affected exploration completion: %w", err)
		}
		result, err := tx.ExecContext(ctx, `DELETE FROM targets WHERE target_id = ? AND source = ? AND listing_id = ?`,
			targetID, request.Source, request.ListingID)
		if err != nil {
			return fmt.Errorf("delete exact source and listing target: %w", err)
		}
		if changed, err := result.RowsAffected(); err != nil || changed != 1 {
			return errors.New("exact target deletion did not remove one target")
		}
		if err := renumberSurvivingDeleteMember(ctx, tx, affectedExplorations); err != nil {
			return err
		}
		if err := insertDeleteRecovery(ctx, tx, targetID, request.Source, request.ListingID, affectedExplorations, mutation.markerRunIDs); err != nil {
			return fmt.Errorf("persist exact target deletion recovery: %w", err)
		}
		return nil
	})
	if err != nil {
		return summary, err
	}
	if !mutation.targetFound {
		return recoverDelete(ctx, request)
	}
	if err := request.DB.Checkpoint(ctx); err != nil {
		return summary, err
	}
	if request.AfterSQLiteCommit != nil {
		if err := request.AfterSQLiteCommit(); err != nil {
			return summary, err
		}
	}

	return cleanupDeleteMutation(ctx, request, mutation, summary, false)
}

func cleanupDeleteMutation(ctx context.Context, request DeleteRequest, mutation deleteMutation, summary DeleteSummary, recovery bool) (DeleteSummary, error) {
	candidatePaths := make(map[string]struct{})
	if recovery {
		durable, err := loadDeleteRecoveryArtifacts(ctx, request.DB, request.Source, request.ListingID)
		if err != nil {
			return summary, err
		}
		for _, artifact := range durable {
			candidatePaths[artifact.relative] = struct{}{}
			mutation.objectPaths = append(mutation.objectPaths, artifact.relative)
		}
	}
	// Artifact rows are removed in a committed transaction before any object
	// unlink. A crash can therefore leave harmless orphans, never a referenced
	// artifact row whose object has already disappeared.
	err := request.DB.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := checkDeleteExclusion(ctx, tx); err != nil {
			return err
		}
		if recovery {
			for _, explorationID := range mutation.explorationIDs {
				if _, err := tx.ExecContext(ctx, `DELETE FROM run_finalizations WHERE exploration_id = ?`, explorationID); err != nil {
					return err
				}
				if _, err := tx.ExecContext(ctx, `UPDATE runs SET completion_revision = 0 WHERE exploration_id = ?`, explorationID); err != nil {
					return err
				}
				if _, err := tx.ExecContext(ctx, `UPDATE explorations SET completion_revision = 0 WHERE exploration_id = ?`, explorationID); err != nil {
					return err
				}
			}
			var err error
			mutation.artifactIDs, err = unreferencedDeleteArtifactIDs(ctx, tx)
			if err != nil {
				return err
			}
		}
		for _, digest := range mutation.artifactIDs {
			references, err := artifactDeleteDataReferences(ctx, tx, digest)
			if err != nil {
				return err
			}
			if references != 0 {
				continue
			}
			var relative string
			err = tx.QueryRowContext(ctx, `SELECT relative_path FROM artifacts WHERE sha256 = ?`, digest).Scan(&relative)
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil {
				return fmt.Errorf("read newly unreferenced artifact path: %w", err)
			}
			if !validDeleteObjectPath(relative, digest) {
				return errors.New("unsafe newly unreferenced artifact path")
			}
			// The exact object identity becomes durable before its artifact row can
			// disappear. Retry therefore never depends on remaining rows or orphans.
			if err := recordDeleteRecoveryArtifact(ctx, tx, mutation.targetID, request.Source, request.ListingID, digest, relative); err != nil {
				return fmt.Errorf("persist deletion recovery artifact: %w", err)
			}
			if _, err := tx.ExecContext(ctx, `DELETE FROM exploration_artifacts WHERE artifact_sha256 = ?`, digest); err != nil {
				return fmt.Errorf("delete unreferenced exploration artifact accounting: %w", err)
			}
			result, err := tx.ExecContext(ctx, `DELETE FROM artifacts WHERE sha256 = ?`, digest)
			if err != nil {
				return fmt.Errorf("delete newly unreferenced artifact row: %w", err)
			}
			if changed, err := result.RowsAffected(); err != nil || changed != 1 {
				return errors.New("newly unreferenced artifact row changed during deletion")
			}
			if _, recorded := candidatePaths[relative]; !recorded {
				candidatePaths[relative] = struct{}{}
				mutation.objectPaths = append(mutation.objectPaths, relative)
			}
			summary.Artifacts++
		}
		sort.Strings(mutation.objectPaths)
		return nil
	})
	if err != nil {
		return summary, err
	}
	if err := request.DB.Checkpoint(ctx); err != nil {
		return summary, err
	}
	if !recovery && request.AfterArtifactCommit != nil {
		if err := request.AfterArtifactCommit(); err != nil {
			return summary, err
		}
	}

	for index, relative := range mutation.objectPaths {
		digest := deletePathDigest(relative)
		var artifactRows int
		if err := request.DB.QueryRowContext(ctx, `SELECT count(*) FROM artifacts WHERE sha256 = ?`, digest).Scan(&artifactRows); err != nil {
			return summary, err
		}
		references, err := artifactDeleteDataReferences(ctx, request.DB, digest)
		if err != nil {
			return summary, err
		}
		if artifactRows != 0 || references != 0 {
			return summary, errors.New("artifact became referenced before object unlink")
		}
		if err := unlinkDeleteGenerated(request.Root, relative); err != nil {
			return summary, err
		}
		if !recovery && request.AfterEachObjectUnlink != nil {
			if err := request.AfterEachObjectUnlink(index + 1); err != nil {
				return summary, err
			}
		}
	}
	if !recovery && request.AfterObjectUnlink != nil {
		if err := request.AfterObjectUnlink(); err != nil {
			return summary, err
		}
	}

	sort.Strings(mutation.markerRunIDs)
	for _, runID := range mutation.markerRunIDs {
		// Done is removed first. A later interruption leaves the manifest, whose
		// durable target membership is sufficient to identify the retry cleanup.
		for _, relative := range []string{"runs/" + runID + ".done", "manifests/" + runID + ".protojson.zst"} {
			if err := unlinkDeleteGenerated(request.Root, relative); err != nil {
				return summary, err
			}
		}
	}
	if request.CleanupOrphans != nil {
		if err := request.CleanupOrphans(ctx); err != nil {
			return summary, err
		}
	}
	if err := request.Verify(ctx); err != nil {
		return summary, err
	}
	if err := advanceDeleteRecoveryToBrowser(ctx, request.DB, mutation.targetID, request.Source, request.ListingID); err != nil {
		return summary, err
	}
	return summary, nil
}

type deleteQuerier interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func findDeleteTarget(ctx context.Context, db deleteQuerier, source, listingID string) (string, bool, error) {
	var targetID string
	err := db.QueryRowContext(ctx, `SELECT target_id FROM targets WHERE source = ? AND listing_id = ?`, source, listingID).Scan(&targetID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	if err != nil {
		return "", false, fmt.Errorf("find exact deletion target: %w", err)
	}
	return targetID, true, nil
}

func targetDeleteArtifactIDs(ctx context.Context, db deleteQuerier, targetID string) ([]string, error) {
	rows, err := db.QueryContext(ctx, `SELECT DISTINCT artifact_sha256 FROM (
		SELECT raw_body_artifact_sha256 AS artifact_sha256 FROM detail_observation_artifacts WHERE target_id = ?
		UNION SELECT metadata_artifact_sha256 FROM detail_observation_artifacts WHERE target_id = ?
		UNION SELECT raw_body_artifact_sha256 FROM listing_snapshots WHERE target_id = ?
		UNION SELECT metadata_artifact_sha256 FROM listing_snapshots WHERE target_id = ?
		UNION SELECT artifact_sha256 FROM media_links WHERE target_id = ? AND artifact_sha256 IS NOT NULL
		UNION SELECT artifact_sha256 FROM target_media_state WHERE target_id = ? AND artifact_sha256 IS NOT NULL
	) ORDER BY artifact_sha256`, targetID, targetID, targetID, targetID, targetID, targetID)
	if err != nil {
		return nil, fmt.Errorf("read target artifact identities: %w", err)
	}
	var artifacts []string
	for rows.Next() {
		var digest string
		if err := rows.Scan(&digest); err != nil {
			_ = rows.Close()
			return nil, err
		}
		artifacts = append(artifacts, digest)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, err
	}
	return artifacts, nil
}

func otherTargetArtifactReferences(ctx context.Context, db deleteQuerier, digest, excludedTarget string) (int, error) {
	var references int
	err := db.QueryRowContext(ctx, `SELECT
		(SELECT count(*) FROM detail_observation_artifacts WHERE target_id <> ? AND (raw_body_artifact_sha256 = ? OR metadata_artifact_sha256 = ?)) +
		(SELECT count(*) FROM listing_snapshots WHERE target_id <> ? AND (raw_body_artifact_sha256 = ? OR metadata_artifact_sha256 = ?)) +
		(SELECT count(*) FROM media_links WHERE target_id <> ? AND artifact_sha256 = ?) +
		(SELECT count(*) FROM target_media_state WHERE target_id <> ? AND artifact_sha256 = ?)`,
		excludedTarget, digest, digest, excludedTarget, digest, digest, excludedTarget, digest, excludedTarget, digest).Scan(&references)
	return references, err
}

func artifactDeleteDataReferences(ctx context.Context, db deleteQuerier, digest string) (int, error) {
	var references int
	err := db.QueryRowContext(ctx, `SELECT
		(SELECT count(*) FROM detail_observation_artifacts WHERE raw_body_artifact_sha256 = ? OR metadata_artifact_sha256 = ?) +
		(SELECT count(*) FROM listing_snapshots WHERE raw_body_artifact_sha256 = ? OR metadata_artifact_sha256 = ?) +
		(SELECT count(*) FROM media_links WHERE artifact_sha256 = ?) +
		(SELECT count(*) FROM target_media_state WHERE artifact_sha256 = ?)`,
		digest, digest, digest, digest, digest, digest).Scan(&references)
	return references, err
}

func deleteAffectedExplorations(ctx context.Context, tx *sql.Tx, targetID string) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `SELECT exploration_id FROM exploration_targets WHERE target_id = ? ORDER BY exploration_id`, targetID)
	if err != nil {
		return nil, err
	}
	var explorations []string
	for rows.Next() {
		var explorationID string
		if err := rows.Scan(&explorationID); err != nil {
			_ = rows.Close()
			return nil, err
		}
		explorations = append(explorations, explorationID)
	}
	return explorations, errors.Join(rows.Err(), rows.Close())
}

func deleteAffectedMarkerRuns(ctx context.Context, tx *sql.Tx, root *privatefs.Root, targetID, source, listingID string) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `SELECT run_id FROM runs WHERE target_id = ?
		UNION SELECT final_run_id FROM run_finalizations WHERE exploration_id IN (SELECT exploration_id FROM runs WHERE target_id = ?)
		ORDER BY run_id`, targetID, targetID)
	if err != nil {
		return nil, err
	}
	seen := make(map[string]struct{})
	for rows.Next() {
		var runID string
		if err := rows.Scan(&runID); err != nil {
			_ = rows.Close()
			return nil, err
		}
		if !validDeleteRunID(runID) {
			_ = rows.Close()
			return nil, errors.New("unsafe affected completion marker identity")
		}
		seen[runID] = struct{}{}
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, err
	}
	manifestMarkers, err := discoverDeleteManifestRuns(root, source, listingID)
	if err != nil {
		return nil, err
	}
	for _, runID := range manifestMarkers {
		seen[runID] = struct{}{}
	}
	markers := make([]string, 0, len(seen))
	for runID := range seen {
		markers = append(markers, runID)
	}
	sort.Strings(markers)
	return markers, nil
}

func renumberSurvivingDeleteMember(ctx context.Context, tx *sql.Tx, explorations []string) error {
	if len(explorations) == 0 {
		return nil
	}
	placeholders := make([]string, len(explorations))
	arguments := make([]any, len(explorations))
	for index, explorationID := range explorations {
		placeholders[index] = "?"
		arguments[index] = explorationID
	}
	_, err := tx.ExecContext(ctx, `UPDATE exploration_targets SET smoke_sequence = 1
		WHERE smoke_sequence = 2 AND exploration_id IN (`+strings.Join(placeholders, ",")+`)
		AND NOT EXISTS (
			SELECT 1 FROM exploration_targets AS first_member
			WHERE first_member.exploration_id = exploration_targets.exploration_id AND first_member.smoke_sequence = 1
		)`, arguments...)
	return err
}

func checkDeleteExclusion(ctx context.Context, tx *sql.Tx) error {
	var active int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM runs WHERE state = 'running'`).Scan(&active); err != nil {
		return err
	}
	if active != 0 {
		return ErrLeaseHeld
	}
	var stale int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM runs r
		JOIN explorations e ON e.exploration_id = r.exploration_id
		WHERE r.fencing_token > e.fencing_revision`).Scan(&stale); err != nil {
		return err
	}
	if stale != 0 {
		return ErrFenced
	}
	return nil
}

func validDeleteRunID(runID string) bool {
	if runID == "" || len(runID) > 128 {
		return false
	}
	for _, character := range runID {
		if (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') ||
			(character >= '0' && character <= '9') || character == '-' || character == '_' {
			continue
		}
		return false
	}
	return true
}

func validDeleteObjectPath(relative, digest string) bool {
	components := strings.Split(relative, "/")
	if len(components) != 5 || len(digest) != 64 || !lowerDeleteHex(digest) ||
		components[0] != "objects" || components[1] != "sha256" || components[2] != digest[:2] || components[3] != digest[2:4] ||
		path.Clean(relative) != relative {
		return false
	}
	for _, extension := range []string{"html", "json", "jpg", "jpeg", "png", "webp", "gif", "pdf"} {
		if components[4] == digest+"."+extension+".zst" {
			return true
		}
	}
	return false
}

func lowerDeleteHex(value string) bool {
	for _, character := range value {
		if (character < '0' || character > '9') && (character < 'a' || character > 'f') {
			return false
		}
	}
	return true
}

func deletePathDigest(relative string) string {
	name := path.Base(relative)
	if len(name) < 64 {
		return ""
	}
	return name[:64]
}

// unlinkDeleteGenerated unlinks only a validated generated file beneath pinned
// no-follow private directories. Missing files are idempotent recovery state.
func unlinkDeleteGenerated(root *privatefs.Root, relative string) error {
	components := strings.Split(relative, "/")
	switch components[0] {
	case "objects":
		if !validDeleteObjectPath(relative, deletePathDigest(relative)) {
			return errors.New("unsafe deletion object path")
		}
	case "manifests":
		if len(components) != 2 || !strings.HasSuffix(components[1], ".protojson.zst") ||
			!validDeleteRunID(strings.TrimSuffix(components[1], ".protojson.zst")) {
			return errors.New("unsafe deletion manifest path")
		}
	case "runs":
		if len(components) != 2 || !strings.HasSuffix(components[1], ".done") ||
			!validDeleteRunID(strings.TrimSuffix(components[1], ".done")) {
			return errors.New("unsafe deletion done path")
		}
	default:
		return errors.New("unsupported generated deletion path")
	}

	directory, err := root.Duplicate()
	if err != nil {
		return err
	}
	owned := []*os.File{directory}
	defer func() {
		for index := len(owned) - 1; index >= 0; index-- {
			_ = owned[index].Close()
		}
	}()
	parent := directory
	for _, component := range components[:len(components)-1] {
		if component == "" || component == "." || component == ".." || strings.ContainsAny(component, "/\\\x00") {
			return errors.New("unsafe deletion directory component")
		}
		var stat unix.Stat_t
		if err := unix.Fstatat(int(parent.Fd()), component, &stat, unix.AT_SYMLINK_NOFOLLOW); err != nil {
			return err
		}
		if !deletePrivateStat(&stat, unix.S_IFDIR, 0o700) {
			return errors.New("unsafe deletion parent directory")
		}
		fd, err := unix.Openat(int(parent.Fd()), component, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
		if err != nil {
			return err
		}
		child := os.NewFile(uintptr(fd), component)
		if child == nil {
			_ = unix.Close(fd)
			return errors.New("wrap deletion parent directory")
		}
		owned = append(owned, child)
		parent = child
	}
	name := components[len(components)-1]
	var stat unix.Stat_t
	if err := unix.Fstatat(int(parent.Fd()), name, &stat, unix.AT_SYMLINK_NOFOLLOW); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if !deletePrivateStat(&stat, unix.S_IFREG, 0o600) {
		return errors.New("unsafe generated deletion file")
	}
	if err := unix.Unlinkat(int(parent.Fd()), name, 0); err != nil && !os.IsNotExist(err) {
		return err
	}
	return unix.Fsync(int(parent.Fd()))
}

func deletePrivateStat(stat *unix.Stat_t, fileType uint16, mode uint16) bool {
	return uint32(stat.Mode)&uint32(unix.S_IFMT) == uint32(fileType) &&
		uint32(stat.Mode)&0o7777 == uint32(mode) && stat.Uid == uint32(os.Getuid())
}
