package ledger

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

const (
	DeleteRecoveryPendingArchive = "pending_archive"
	DeleteRecoveryPendingBrowser = "pending_browser"
)

type deleteRecoveryRecord struct {
	targetID       string
	explorationIDs []string
	markerRunIDs   []string
	stage          string
}

// insertDeleteRecovery runs in the exact target deletion transaction. The row
// deliberately has no target FK: it must survive the target and every marker.
func insertDeleteRecovery(ctx context.Context, tx *sql.Tx, targetID, source, listingID string, explorationIDs, markerRunIDs []string) error {
	explorations, err := encodeDeleteRecoveryIDs(explorationIDs)
	if err != nil {
		return err
	}
	markers, err := encodeDeleteRecoveryIDs(markerRunIDs)
	if err != nil {
		return err
	}
	now := time.Now().UTC().UnixMilli()
	_, err = tx.ExecContext(ctx, `INSERT INTO deletion_recovery (
		target_id, source, listing_id, exploration_ids_json, marker_run_ids_json,
		stage, created_at_unix_ms, updated_at_unix_ms
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, targetID, source, listingID, explorations, markers,
		DeleteRecoveryPendingArchive, now, now)
	return err
}

func encodeDeleteRecoveryIDs(identifiers []string) (string, error) {
	if identifiers == nil {
		identifiers = []string{}
	}
	encoded, err := json.Marshal(identifiers)
	return string(encoded), err
}

// recoverDelete uses only the exact durable recovery row. Manifests may be
// absent or already removed; a missing target without this row is not found.
func recoverDelete(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
	recovery, found, err := loadDeleteRecovery(ctx, request.DB, request.Source, request.ListingID)
	if err != nil {
		return DeleteSummary{}, err
	}
	if !found {
		return DeleteSummary{}, ErrDeleteTargetNotFound
	}
	switch recovery.stage {
	case DeleteRecoveryPendingBrowser:
		if err := request.Verify(ctx); err != nil {
			return DeleteSummary{}, err
		}
		// The app invokes the dedicated browser purge next. The recovery row is
		// removed only by CompleteDeleteRecovery after that purge succeeds.
		return DeleteSummary{Targets: 1}, nil
	case DeleteRecoveryPendingArchive:
		mutation := deleteMutation{
			targetID: recovery.targetID, explorationIDs: recovery.explorationIDs, markerRunIDs: recovery.markerRunIDs,
		}
		if err := request.DB.Checkpoint(ctx); err != nil {
			return DeleteSummary{}, err
		}
		return cleanupDeleteMutation(ctx, request, mutation, DeleteSummary{Targets: 1}, true)
	default:
		return DeleteSummary{}, errors.New("invalid deletion recovery stage")
	}
}

func loadDeleteRecovery(ctx context.Context, db deleteQuerier, source, listingID string) (deleteRecoveryRecord, bool, error) {
	var record deleteRecoveryRecord
	var explorations, markers string
	err := db.QueryRowContext(ctx, `SELECT target_id, exploration_ids_json, marker_run_ids_json, stage
		FROM deletion_recovery WHERE source = ? AND listing_id = ?`, source, listingID).
		Scan(&record.targetID, &explorations, &markers, &record.stage)
	if errors.Is(err, sql.ErrNoRows) {
		return deleteRecoveryRecord{}, false, nil
	}
	if err != nil {
		return deleteRecoveryRecord{}, false, err
	}
	if record.targetID == "" {
		return deleteRecoveryRecord{}, false, errors.New("invalid deletion recovery target")
	}
	if err := json.Unmarshal([]byte(explorations), &record.explorationIDs); err != nil {
		return deleteRecoveryRecord{}, false, err
	}
	if err := json.Unmarshal([]byte(markers), &record.markerRunIDs); err != nil {
		return deleteRecoveryRecord{}, false, err
	}
	for _, runID := range record.markerRunIDs {
		if !validDeleteRunID(runID) {
			return deleteRecoveryRecord{}, false, errors.New("unsafe deletion recovery marker")
		}
	}
	return record, true, nil
}

func advanceDeleteRecoveryToBrowser(ctx context.Context, db *DB, targetID, source, listingID string) error {
	err := db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := checkDeleteExclusion(ctx, tx); err != nil {
			return err
		}
		result, err := tx.ExecContext(ctx, `UPDATE deletion_recovery SET stage = ?, updated_at_unix_ms = ?
			WHERE target_id = ? AND source = ? AND listing_id = ? AND stage = ?`,
			DeleteRecoveryPendingBrowser, time.Now().UTC().UnixMilli(), targetID, source, listingID, DeleteRecoveryPendingArchive)
		if err != nil {
			return err
		}
		if changed, err := result.RowsAffected(); err != nil || changed != 1 {
			return errors.New("deletion recovery archive stage changed unexpectedly")
		}
		return nil
	})
	if err != nil {
		return err
	}
	return db.Checkpoint(ctx)
}

// CompleteDeleteRecovery runs only after dedicated browser cleanup succeeds.
// Partial archive verification and fenced row deletion precede lock release.
func CompleteDeleteRecovery(ctx context.Context, db *DB, lock DeleteExclusion, source, listingID string, verify func(context.Context) error) (resultErr error) {
	if db == nil || db.DB == nil || lock == nil || verify == nil ||
		(source != "rea" && source != "domain") || listingID == "" {
		return errors.New("invalid deletion recovery completion")
	}
	if err := lock.Acquire(ctx); err != nil {
		return err
	}
	owned := true
	defer func() {
		if owned {
			resultErr = errors.Join(resultErr, lock.Release())
		}
	}()
	if err := verify(ctx); err != nil {
		return err
	}
	err := db.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := checkDeleteExclusion(ctx, tx); err != nil {
			return err
		}
		result, err := tx.ExecContext(ctx, `DELETE FROM deletion_recovery
			WHERE source = ? AND listing_id = ? AND stage = ?`, source, listingID, DeleteRecoveryPendingBrowser)
		if err != nil {
			return err
		}
		if changed, err := result.RowsAffected(); err != nil || changed != 1 {
			return errors.New("pending browser recovery was not completed")
		}
		return nil
	})
	if err != nil {
		return err
	}
	if err := db.Checkpoint(ctx); err != nil {
		return err
	}
	if err := lock.Release(); err != nil {
		owned = false
		return err
	}
	owned = false
	return nil
}

type deleteRecoveryArtifact struct {
	digest   string
	relative string
}

func recordDeleteRecoveryArtifact(ctx context.Context, tx *sql.Tx, targetID, source, listingID, digest, relative string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO deletion_recovery_artifacts (
		target_id, source, listing_id, artifact_sha256, relative_path
	) VALUES (?, ?, ?, ?, ?)
	ON CONFLICT(target_id, artifact_sha256) DO UPDATE SET
		source = excluded.source, listing_id = excluded.listing_id, relative_path = excluded.relative_path`,
		targetID, source, listingID, digest, relative)
	return err
}

func loadDeleteRecoveryArtifacts(ctx context.Context, db deleteQuerier, source, listingID string) ([]deleteRecoveryArtifact, error) {
	rows, err := db.QueryContext(ctx, `SELECT artifact_sha256, relative_path FROM deletion_recovery_artifacts
		WHERE source = ? AND listing_id = ? ORDER BY relative_path`, source, listingID)
	if err != nil {
		return nil, err
	}
	var artifacts []deleteRecoveryArtifact
	for rows.Next() {
		var artifact deleteRecoveryArtifact
		if err := rows.Scan(&artifact.digest, &artifact.relative); err != nil {
			_ = rows.Close()
			return nil, err
		}
		if !validDeleteObjectPath(artifact.relative, artifact.digest) {
			_ = rows.Close()
			return nil, errors.New("unsafe deletion recovery artifact path")
		}
		artifacts = append(artifacts, artifact)
	}
	return artifacts, errors.Join(rows.Err(), rows.Close())
}

func unreferencedDeleteArtifactIDs(ctx context.Context, tx *sql.Tx) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `SELECT sha256 FROM artifacts ORDER BY sha256`)
	if err != nil {
		return nil, err
	}
	var candidates []string
	for rows.Next() {
		var digest string
		if err := rows.Scan(&digest); err != nil {
			_ = rows.Close()
			return nil, err
		}
		candidates = append(candidates, digest)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, err
	}
	var unreferenced []string
	for _, digest := range candidates {
		references, err := artifactDeleteDataReferences(ctx, tx, digest)
		if err != nil {
			return nil, err
		}
		if references == 0 {
			unreferenced = append(unreferenced, digest)
		}
	}
	return unreferenced, nil
}
