package app

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sort"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"golang.org/x/sys/unix"
)

var errStatusUnavailable = errors.New("archive status unavailable")

type statusDependencies struct {
	openRoot    func() (*privatefs.Root, error)
	openLedger  func(*privatefs.Root) (*ledger.DB, error)
	closeRoot   func(*privatefs.Root) error
	closeLedger func(*ledger.DB) error
	freeSpace   func(*privatefs.Root) (int64, error)
}

// NewStatus reads only aggregate counts for one persisted exploration. It does
// not select listing identity, addresses, URLs, text, paths or credentials.
func NewStatus(ctx context.Context, explorationID string) (StatusSummary, error) {
	return newStatusWithDependencies(ctx, explorationID, statusDependencies{
		openRoot:   privatefs.OpenLiveRoot,
		openLedger: ledger.Open,
		freeSpace:  statusFreeSpace,
	})
}

func newStatusWithDependencies(ctx context.Context, explorationID string, dependencies statusDependencies) (summary StatusSummary, resultErr error) {
	if dependencies.openRoot == nil || dependencies.openLedger == nil || dependencies.freeSpace == nil || explorationID == "" {
		return summary, errStatusUnavailable
	}
	root, err := dependencies.openRoot()
	if err != nil || root == nil {
		return summary, errStatusUnavailable
	}
	defer func() {
		if dependencies.closeRoot != nil {
			resultErr = errors.Join(resultErr, dependencies.closeRoot(root))
		} else {
			resultErr = errors.Join(resultErr, root.Close())
		}
	}()
	db, err := dependencies.openLedger(root)
	if err != nil || db == nil {
		return summary, errStatusUnavailable
	}
	defer func() {
		if dependencies.closeLedger != nil {
			resultErr = errors.Join(resultErr, dependencies.closeLedger(db))
		} else {
			resultErr = errors.Join(resultErr, db.Close())
		}
	}()

	summary, err = readStatusSummary(ctx, db, explorationID)
	if err != nil {
		return StatusSummary{}, errStatusUnavailable
	}
	free, err := dependencies.freeSpace(root)
	if err != nil || free < 0 {
		return StatusSummary{}, errStatusUnavailable
	}
	summary.FreeBytes = free
	return summary, nil
}

func readStatusSummary(ctx context.Context, db *ledger.DB, explorationID string) (StatusSummary, error) {
	summary := StatusSummary{Outcomes: make(map[string]int)}
	var reservedBytes int64
	var capBytes int64
	err := db.QueryRowContext(ctx, `SELECT
		(SELECT count(*) FROM explorations WHERE exploration_id = ?),
		(SELECT count(*) FROM exploration_targets WHERE exploration_id = ?),
		(SELECT count(*) FROM runs WHERE exploration_id = ?),
		e.exploration_bytes,
		(SELECT count(*) FROM exploration_artifacts WHERE exploration_id = ?),
		COALESCE((SELECT sum(original_size_bytes) FROM exploration_artifacts WHERE exploration_id = ?), 0),
		COALESCE((SELECT sum(compressed_size_bytes) FROM exploration_artifacts WHERE exploration_id = ?), 0),
		COALESCE((SELECT sum(reserved_bytes) FROM byte_reservations WHERE exploration_id = ?), 0)
		FROM explorations e WHERE e.exploration_id = ?`,
		explorationID, explorationID, explorationID, explorationID, explorationID,
		explorationID, explorationID, explorationID).
		Scan(&summary.Explorations, &summary.Targets, &summary.Runs, &capBytes, &summary.Artifacts,
			&summary.OriginalBytes, &summary.CompressedBytes, &reservedBytes)
	if err != nil {
		return StatusSummary{}, errStatusUnavailable
	}
	summary.RemainingBytes = capBytes - summary.OriginalBytes - reservedBytes

	rows, err := db.QueryContext(ctx, `SELECT outcome_class, count(*) FROM (
		SELECT 'run_' || state AS outcome_class FROM runs WHERE exploration_id = ?
		UNION ALL
		SELECT 'fetch_' || fo.outcome FROM fetch_observations fo
		JOIN runs r ON r.run_id = fo.run_id AND r.target_id = fo.target_id
		WHERE r.exploration_id = ?
		UNION ALL
		SELECT 'media_' || ml.download_outcome FROM media_links ml
		JOIN fetch_observations fo ON fo.observation_id = ml.detail_observation_id AND fo.target_id = ml.target_id
		JOIN runs r ON r.run_id = fo.run_id AND r.target_id = fo.target_id
		WHERE r.exploration_id = ?
	) GROUP BY outcome_class ORDER BY outcome_class`, explorationID, explorationID, explorationID)
	if err != nil {
		return StatusSummary{}, errStatusUnavailable
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var class string
		var count int
		if err := rows.Scan(&class, &count); err != nil {
			return StatusSummary{}, errStatusUnavailable
		}
		summary.Outcomes[class] = count
	}
	if err := rows.Err(); err != nil {
		return StatusSummary{}, errStatusUnavailable
	}
	return summary, nil
}

func formatStatusSummary(writer io.Writer, summary StatusSummary) error {
	if writer == nil {
		return errStatusUnavailable
	}
	if _, err := fmt.Fprintf(writer, "explorations=%d targets=%d runs=%d artifacts=%d original_bytes=%d compressed_bytes=%d remaining_bytes=%d free_bytes=%d\n",
		summary.Explorations, summary.Targets, summary.Runs, summary.Artifacts, summary.OriginalBytes,
		summary.CompressedBytes, summary.RemainingBytes, summary.FreeBytes); err != nil {
		return err
	}
	classes := make([]string, 0, len(summary.Outcomes))
	for class := range summary.Outcomes {
		classes = append(classes, class)
	}
	sort.Strings(classes)
	for _, class := range classes {
		if _, err := fmt.Fprintf(writer, "outcome.%s=%d\n", class, summary.Outcomes[class]); err != nil {
			return err
		}
	}
	return nil
}

func statusFreeSpace(root *privatefs.Root) (int64, error) {
	directory, err := root.Duplicate()
	if err != nil {
		return 0, err
	}
	defer func() { _ = directory.Close() }()
	var stat unix.Statfs_t
	if err := unix.Fstatfs(int(directory.Fd()), &stat); err != nil || stat.Bsize <= 0 {
		return 0, errStatusUnavailable
	}
	blockSize := uint64(stat.Bsize)
	if stat.Bavail > uint64(1<<63-1)/blockSize {
		return 0, errStatusUnavailable
	}
	return int64(stat.Bavail * blockSize), nil
}
