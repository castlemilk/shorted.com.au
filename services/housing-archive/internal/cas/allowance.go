package cas

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
)

type allowanceReservation struct {
	id    string
	bytes int64
}

type artifactRecord struct {
	sha256       string
	mediaType    string
	original     int64
	compressed   int64
	codec        string
	relativePath string
}

func (store *Store) reserve(ctx context.Context, request PutRequest) (allowanceReservation, error) {
	id, err := store.randomID()
	if err != nil {
		return allowanceReservation{}, err
	}
	// The hash is not known before streaming, so reserve the per-file maximum.
	// The final fenced transaction replaces this conservative hold with the exact
	// charge for a new exploration artifact, or zero for validated dedup.
	reservation := allowanceReservation{id: id, bytes: request.Limit}
	now := time.Now()
	if store.Now != nil {
		now = store.Now()
	}
	err = store.dependencies().writeTx(ctx, func(tx *sql.Tx) error {
		if err := ledger.CheckOwner(ctx, tx, request.RunID, request.Owner); err != nil {
			return err
		}
		var runExploration string
		if err := tx.QueryRowContext(ctx, `SELECT exploration_id FROM runs WHERE run_id = ?`, request.RunID).Scan(&runExploration); err != nil {
			return fmt.Errorf("check reservation exploration: %w", err)
		}
		if runExploration != request.ExplorationID {
			return ledger.ErrFenced
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO byte_reservations (
			reservation_id, exploration_id, run_id, owner_id, fencing_token, reserved_bytes, created_at_unix_ms
		) VALUES (?, ?, ?, ?, ?, ?, ?)`, reservation.id, request.ExplorationID, request.RunID,
			request.Owner.ID, request.Owner.FencingToken, reservation.bytes, now.UnixMilli()); err != nil {
			return fmt.Errorf("insert exploration byte reservation: %w", err)
		}
		return nil
	})
	if err != nil {
		return allowanceReservation{}, err
	}
	return reservation, nil
}

func (store *Store) releaseReservation(ctx context.Context, request PutRequest, reservationID string) error {
	return store.dependencies().writeTx(ctx, func(tx *sql.Tx) error {
		if err := ledger.CheckOwner(ctx, tx, request.RunID, request.Owner); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM byte_reservations
			WHERE reservation_id = ? AND exploration_id = ? AND run_id = ? AND owner_id = ? AND fencing_token = ?`,
			reservationID, request.ExplorationID, request.RunID, request.Owner.ID, request.Owner.FencingToken); err != nil {
			return fmt.Errorf("release exact CAS reservation: %w", err)
		}
		return nil
	})
}

func (store *Store) readArtifact(ctx context.Context, digest string) (artifactRecord, bool, error) {
	var record artifactRecord
	err := store.DB.QueryRowContext(ctx, `SELECT sha256, media_type, original_size_bytes,
		compressed_size_bytes, codec, relative_path FROM artifacts WHERE sha256 = ?`, digest).
		Scan(&record.sha256, &record.mediaType, &record.original, &record.compressed, &record.codec, &record.relativePath)
	if errors.Is(err, sql.ErrNoRows) {
		return artifactRecord{}, false, nil
	}
	if err != nil {
		return artifactRecord{}, false, fmt.Errorf("read artifact metadata: %w", err)
	}
	return record, true, nil
}

func validateArtifactRecord(record artifactRecord, request PutRequest, result Result) error {
	if record.sha256 != result.SHA256 || record.mediaType != request.MediaType || record.original != result.Original ||
		record.codec != "zstd" || record.relativePath != result.RelativePath || record.compressed < 0 {
		return ErrArtifactMismatch
	}
	return nil
}

func (store *Store) commit(ctx context.Context, request PutRequest, reservationID string, result Result, commit CommitFunc) error {
	return store.dependencies().writeTx(ctx, func(tx *sql.Tx) error {
		if err := ledger.CheckOwner(ctx, tx, request.RunID, request.Owner); err != nil {
			return err
		}
		record, found, err := readArtifactTx(ctx, tx, result.SHA256)
		if err != nil {
			return err
		}
		if found {
			if err := validateArtifactRecord(record, request, result); err != nil {
				return err
			}
			if record.compressed != result.Compressed {
				return ErrArtifactMismatch
			}
		} else {
			if _, err := tx.ExecContext(ctx, `INSERT INTO artifacts (
				sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
			) VALUES (?, ?, ?, ?, 'zstd', ?)`, result.SHA256, request.MediaType, result.Original, result.Compressed, result.RelativePath); err != nil {
				return fmt.Errorf("insert durable artifact: %w", err)
			}
		}

		var original, compressed int64
		err = tx.QueryRowContext(ctx, `SELECT original_size_bytes, compressed_size_bytes
			FROM exploration_artifacts WHERE exploration_id = ? AND artifact_sha256 = ?`, request.ExplorationID, result.SHA256).
			Scan(&original, &compressed)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			if err := checkExactCharge(ctx, tx, request, reservationID, result.Original); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `INSERT INTO exploration_artifacts (
				exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
			) VALUES (?, ?, ?, ?)`, request.ExplorationID, result.SHA256, result.Original, result.Compressed); err != nil {
				return fmt.Errorf("charge exploration artifact: %w", err)
			}
		case err != nil:
			return fmt.Errorf("read exploration artifact accounting: %w", err)
		case original != result.Original || compressed != result.Compressed:
			return ErrArtifactMismatch
		}

		if err := commit(ctx, tx, result); err != nil {
			return err
		}
		released, err := tx.ExecContext(ctx, `DELETE FROM byte_reservations
			WHERE reservation_id = ? AND exploration_id = ? AND run_id = ? AND owner_id = ? AND fencing_token = ?`,
			reservationID, request.ExplorationID, request.RunID, request.Owner.ID, request.Owner.FencingToken)
		if err != nil {
			return fmt.Errorf("release committed CAS reservation: %w", err)
		}
		if changed, err := released.RowsAffected(); err != nil || changed != 1 {
			return errors.New("committed CAS reservation is missing or mismatched")
		}
		return nil
	})
}

// checkExactCharge runs in the final BEGIN IMMEDIATE transaction. Other live
// reservations stay conservative; this attempt's placeholder is excluded and
// replaced by the exact decoded charge. Existing exploration artifacts never
// reach this check and therefore remain reusable at or above the cap.
func checkExactCharge(ctx context.Context, tx *sql.Tx, request PutRequest, reservationID string, charge int64) error {
	if charge == 0 {
		return nil
	}
	var capBytes, committedBytes, otherReservations int64
	if err := tx.QueryRowContext(ctx, `SELECT e.exploration_bytes,
		COALESCE((SELECT sum(ea.original_size_bytes) FROM exploration_artifacts ea WHERE ea.exploration_id = e.exploration_id), 0),
		COALESCE((SELECT sum(br.reserved_bytes) FROM byte_reservations br
			WHERE br.exploration_id = e.exploration_id AND br.reservation_id <> ?), 0)
		FROM explorations e WHERE e.exploration_id = ?`, reservationID, request.ExplorationID).
		Scan(&capBytes, &committedBytes, &otherReservations); err != nil {
		return fmt.Errorf("read final exploration byte allowance: %w", err)
	}
	remaining := capBytes - committedBytes - otherReservations
	if remaining < 0 || charge > remaining {
		return ErrAllowanceExceeded
	}
	return nil
}

func readArtifactTx(ctx context.Context, tx *sql.Tx, digest string) (artifactRecord, bool, error) {
	var record artifactRecord
	err := tx.QueryRowContext(ctx, `SELECT sha256, media_type, original_size_bytes,
		compressed_size_bytes, codec, relative_path FROM artifacts WHERE sha256 = ?`, digest).
		Scan(&record.sha256, &record.mediaType, &record.original, &record.compressed, &record.codec, &record.relativePath)
	if errors.Is(err, sql.ErrNoRows) {
		return artifactRecord{}, false, nil
	}
	if err != nil {
		return artifactRecord{}, false, fmt.Errorf("read fenced artifact metadata: %w", err)
	}
	return record, true, nil
}
