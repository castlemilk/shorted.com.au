package cas

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
)

var errStageComplete = errors.New("durable CAS stage complete")

// StagedPut is an opaque, durable CAS object whose artifact and exploration
// accounting have not been committed. Create one with Store.Stage.
type StagedPut struct {
	request PutRequest
	result  Result
}

// Result returns the content identity and sizes captured before the staged
// transaction was rolled back. The object itself remains durable for dedup.
func (staged *StagedPut) Result() Result {
	if staged == nil {
		return Result{}
	}
	return staged.result
}

// CommitResultsFunc inserts relationships for all staged artifacts in the same
// owner-fenced transaction as their artifact and exploration accounting rows.
type CommitResultsFunc func(context.Context, *sql.Tx, []Result) error

// Stage makes one object and every parent durable without leaving an artifact
// row visible. Put performs the normal reservation, streaming, fsync and exact
// cap checks; the sentinel callback rolls back only its database transaction.
// Ordinary cleanup then releases that stage's reservation. CommitStaged repeats
// exact accounting for the whole batch before exposing any rows.
func (store *Store) Stage(ctx context.Context, src io.Reader, request PutRequest) (*StagedPut, error) {
	staged := &StagedPut{request: request}
	_, err := store.Put(ctx, src, request, func(_ context.Context, _ *sql.Tx, result Result) error {
		staged.result = result
		return errStageComplete
	})
	if errors.Is(err, ErrReservationCleanup) {
		return nil, err
	}
	if errors.Is(err, errStageComplete) && staged.result.SHA256 != "" {
		return staged, nil
	}
	if err == nil {
		return nil, errors.New("CAS stage callback did not run")
	}
	return nil, err
}

// CommitStaged commits every staged artifact and the caller's graph in ONE
// BEGIN IMMEDIATE transaction. It rechecks the complete owner identity and
// combined exact exploration charge, so individually valid stages cannot sum
// past the cap. Durable CAS objects remain available after any rollback.
func (store *Store) CommitStaged(ctx context.Context, stagedPuts []*StagedPut, commit CommitResultsFunc) error {
	if store == nil || store.DB == nil || store.DB.DB == nil || len(stagedPuts) == 0 || commit == nil {
		return errors.New("invalid staged CAS commit")
	}
	first := stagedPuts[0]
	if first == nil {
		return errors.New("nil staged CAS object")
	}
	request := first.request
	results := make([]Result, len(stagedPuts))
	for index, staged := range stagedPuts {
		if staged == nil || staged.result.SHA256 == "" || staged.request.ExplorationID != request.ExplorationID ||
			staged.request.RunID != request.RunID || staged.request.Owner != request.Owner {
			return ledger.ErrFenced
		}
		results[index] = staged.result
	}
	return store.dependencies().writeTx(ctx, func(tx *sql.Tx) error {
		if err := ledger.CheckOwner(ctx, tx, request.RunID, request.Owner); err != nil {
			return err
		}
		var runExploration string
		if err := tx.QueryRowContext(ctx, `SELECT exploration_id FROM runs WHERE run_id = ?`, request.RunID).Scan(&runExploration); err != nil {
			return fmt.Errorf("check staged graph exploration: %w", err)
		}
		if runExploration != request.ExplorationID {
			return ledger.ErrFenced
		}

		var capBytes, committedBytes, reservedBytes int64
		if err := tx.QueryRowContext(ctx, `SELECT e.exploration_bytes,
			COALESCE((SELECT sum(ea.original_size_bytes) FROM exploration_artifacts ea WHERE ea.exploration_id = e.exploration_id), 0),
			COALESCE((SELECT sum(br.reserved_bytes) FROM byte_reservations br WHERE br.exploration_id = e.exploration_id), 0)
			FROM explorations e WHERE e.exploration_id = ?`, request.ExplorationID).
			Scan(&capBytes, &committedBytes, &reservedBytes); err != nil {
			return fmt.Errorf("read staged graph allowance: %w", err)
		}
		remaining := capBytes - committedBytes - reservedBytes
		if remaining < 0 {
			return ErrAllowanceExceeded
		}
		charged := make(map[string]struct{}, len(stagedPuts))
		for _, staged := range stagedPuts {
			result := staged.result
			record, found, err := readArtifactTx(ctx, tx, result.SHA256)
			if err != nil {
				return err
			}
			if found {
				if err := validateArtifactRecord(record, staged.request, result); err != nil {
					return err
				}
				if record.compressed != result.Compressed {
					return ErrArtifactMismatch
				}
			}

			var original, compressed int64
			err = tx.QueryRowContext(ctx, `SELECT original_size_bytes, compressed_size_bytes
				FROM exploration_artifacts WHERE exploration_id = ? AND artifact_sha256 = ?`, request.ExplorationID, result.SHA256).
				Scan(&original, &compressed)
			switch {
			case errors.Is(err, sql.ErrNoRows):
				if _, duplicate := charged[result.SHA256]; !duplicate {
					if result.Original > remaining {
						return ErrAllowanceExceeded
					}
					remaining -= result.Original
					charged[result.SHA256] = struct{}{}
				}
			case err != nil:
				return fmt.Errorf("read staged exploration artifact: %w", err)
			case original != result.Original || compressed != result.Compressed:
				return ErrArtifactMismatch
			default:
				charged[result.SHA256] = struct{}{}
			}

			if !found {
				if _, err := tx.ExecContext(ctx, `INSERT INTO artifacts (
					sha256, media_type, original_size_bytes, compressed_size_bytes, codec, relative_path
				) VALUES (?, ?, ?, ?, 'zstd', ?)`, result.SHA256, staged.request.MediaType, result.Original,
					result.Compressed, result.RelativePath); err != nil {
					return fmt.Errorf("insert staged durable artifact: %w", err)
				}
			}
			if errors.Is(err, sql.ErrNoRows) {
				if _, err := tx.ExecContext(ctx, `INSERT INTO exploration_artifacts (
					exploration_id, artifact_sha256, original_size_bytes, compressed_size_bytes
				) VALUES (?, ?, ?, ?)`, request.ExplorationID, result.SHA256, result.Original, result.Compressed); err != nil {
					return fmt.Errorf("charge staged exploration artifact: %w", err)
				}
			}
		}
		return commit(ctx, tx, results)
	})
}
