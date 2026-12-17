package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"sort"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/archive"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
)

type dedicatedPurgeFunc func(context.Context, browser.DedicatedPurgeRequest) (browser.DedicatedPurgeSummary, error)

// deleteWriterAlreadyHeld adapts archive cleanup to ledger.Delete's outer lock.
// It must never be used as a standalone writer-exclusion lock.
type deleteWriterAlreadyHeld struct{}

func (deleteWriterAlreadyHeld) Acquire(context.Context) error { return nil }
func (deleteWriterAlreadyHeld) Release() error                { return nil }

type deleteDependencies struct {
	openRoot           func() (*privatefs.Root, error)
	openLedger         func(*privatefs.Root) (*ledger.DB, error)
	openExistingRoot   func() (*privatefs.Root, error)
	openReadOnlyLedger func(*privatefs.Root) (*ledger.DB, error)
	closeLedger        func(*ledger.DB) error
	closeRoot          func(*privatefs.Root) error
	newLock            func() ledger.DeleteExclusion
	newPurge           func() dedicatedPurgeFunc
}

// NewDelete is the concrete CLI dependency. Dry-run opens only archive storage;
// browser/CDP/process adapters are constructed exclusively after an applied and
// verified ledger/CAS takedown.
func NewDelete(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
	return newDeleteWithDependencies(ctx, request, productionDeleteDependencies())
}

func productionDeleteDependencies() deleteDependencies {
	return deleteDependencies{
		openRoot:           privatefs.OpenLiveRoot,
		openLedger:         ledger.Open,
		openExistingRoot:   privatefs.OpenExistingRoot,
		openReadOnlyLedger: ledger.OpenReadOnlyInert,
		newLock:            func() ledger.DeleteExclusion { return browser.NewArchiveLock("") },
		newPurge:           newProductionDeletePurge,
	}
}

func newDeleteWithDependencies(ctx context.Context, request DeleteRequest, dependencies deleteDependencies) (summary DeleteSummary, resultErr error) {
	openRoot := dependencies.openRoot
	openLedger := dependencies.openLedger
	if !request.Apply && dependencies.openExistingRoot != nil {
		openRoot = dependencies.openExistingRoot
		openLedger = dependencies.openReadOnlyLedger
	}
	if openRoot == nil || openLedger == nil || request.Apply && (dependencies.newLock == nil || dependencies.newPurge == nil) {
		return summary, errors.New("delete dependencies unavailable")
	}
	root, err := openRoot()
	if err != nil || root == nil {
		return summary, errors.New("open delete archive root")
	}
	defer func() {
		if dependencies.closeRoot != nil {
			resultErr = errors.Join(resultErr, dependencies.closeRoot(root))
		} else {
			resultErr = errors.Join(resultErr, root.Close())
		}
	}()
	db, err := openLedger(root)
	if err != nil || db == nil {
		return summary, errors.New("open delete archive ledger")
	}
	defer func() {
		if dependencies.closeLedger != nil {
			resultErr = errors.Join(resultErr, dependencies.closeLedger(db))
		} else {
			resultErr = errors.Join(resultErr, db.Close())
		}
	}()

	if !request.Apply {
		result, err := ledger.Delete(ctx, ledger.DeleteRequest{
			Root: root, DB: db, Source: request.Source, ListingID: request.ListingID, Apply: false,
		})
		return appDeleteSummary(result), err
	}

	sourceHosts, cdnHosts, err := loadDeletePurgeHosts(ctx, db, request.Source, request.ListingID)
	if err != nil {
		return summary, err
	}
	result, err := ledger.Delete(ctx, ledger.DeleteRequest{
		Root: root, DB: db, Lock: dependencies.newLock(), Source: request.Source, ListingID: request.ListingID, Apply: true,
		Verify: func(ctx context.Context) error { return verifyDeleteExplorations(ctx, root, db) },
		CleanupOrphans: func(ctx context.Context) error {
			// ledger.Delete still owns the independent writer lock. The nested
			// cleanup therefore uses only its SQLite/active-attempt fencing checks.
			_, err := archive.CleanupOrphans(ctx, archive.CleanupRequest{Root: root, DB: db, Lock: deleteWriterAlreadyHeld{}})
			return err
		},
	})
	summary = appDeleteSummary(result)
	if err != nil {
		return summary, err
	}
	purge := dependencies.newPurge()
	if purge == nil {
		return summary, errors.New("dedicated purge unavailable")
	}
	_, err = purge(ctx, browser.DedicatedPurgeRequest{
		ProfileDir: liveChromeProfile(), SourceHosts: sourceHosts, CDNHosts: cdnHosts,
		Lock: dependencies.newLock(), Writer: io.Discard,
	})
	if err != nil {
		// Archive takedown is already durable and is deliberately not restored.
		// pending_browser remains so the next exact CLI retry purges again.
		return summary, err
	}
	if err := ledger.CompleteDeleteRecovery(ctx, db, dependencies.newLock(), request.Source, request.ListingID, func(ctx context.Context) error {
		return verifyDeleteExplorations(ctx, root, db)
	}); err != nil {
		return summary, err
	}
	return summary, nil
}

func appDeleteSummary(summary ledger.DeleteSummary) DeleteSummary {
	return DeleteSummary{Targets: summary.Targets, Observations: summary.Observations, Artifacts: summary.Artifacts}
}

func verifyDeleteExplorations(ctx context.Context, root *privatefs.Root, db *ledger.DB) error {
	rows, err := db.QueryContext(ctx, `SELECT exploration_id FROM explorations ORDER BY exploration_id`)
	if err != nil {
		return err
	}
	var explorationIDs []string
	for rows.Next() {
		var explorationID string
		if err := rows.Scan(&explorationID); err != nil {
			_ = rows.Close()
			return err
		}
		explorationIDs = append(explorationIDs, explorationID)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return err
	}
	if len(explorationIDs) == 0 {
		return errors.New("no archive exploration for partial verification")
	}
	for _, explorationID := range explorationIDs {
		report, err := archive.Verify(ctx, archive.VerifyRequest{Root: root, ExplorationID: explorationID, Mode: archive.VerifyPartial})
		if err != nil {
			return err
		}
		if report.Orphans != 0 {
			// Takedown cleanup must finish its durable candidate list, not advance
			// merely because partial verification classified leftovers as orphans.
			return errors.New("archive deletion left unreferenced objects")
		}
	}
	return nil
}

func loadDeletePurgeHosts(ctx context.Context, db *ledger.DB, source, listingID string) ([]string, []string, error) {
	var sourceHost string
	switch source {
	case "rea":
		sourceHost = reaProductionHost
	case "domain":
		sourceHost = domainProductionHost
	default:
		return nil, nil, errors.New("invalid delete source")
	}
	var raw string
	err := db.QueryRowContext(ctx, `SELECT media_hosts_json FROM targets WHERE source = ? AND listing_id = ?`, source, listingID).Scan(&raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, nil, err
	}
	hostSet := make(map[string]struct{})
	if err == nil {
		if err := addDeleteCDNHosts(hostSet, raw); err != nil {
			return nil, nil, err
		}
	} else {
		// A recovery retry no longer has the target row. Restrict history cleanup
		// to hosts durably allowlisted by the remaining archive explorations.
		rows, queryErr := db.QueryContext(ctx, `SELECT allowed_media_hosts_json FROM explorations ORDER BY exploration_id`)
		if queryErr != nil {
			return nil, nil, queryErr
		}
		for rows.Next() {
			if err := rows.Scan(&raw); err != nil {
				_ = rows.Close()
				return nil, nil, err
			}
			if err := addDeleteCDNHosts(hostSet, raw); err != nil {
				_ = rows.Close()
				return nil, nil, err
			}
		}
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return nil, nil, err
		}
	}
	cdnHosts := make([]string, 0, len(hostSet))
	for host := range hostSet {
		cdnHosts = append(cdnHosts, host)
	}
	sort.Strings(cdnHosts)
	return []string{sourceHost}, cdnHosts, nil
}

func addDeleteCDNHosts(destination map[string]struct{}, raw string) error {
	var hosts []string
	if err := json.Unmarshal([]byte(raw), &hosts); err != nil {
		return err
	}
	for _, host := range hosts {
		if !validSelectionMediaHost(host) {
			return errors.New("invalid persisted delete CDN host")
		}
		destination[host] = struct{}{}
	}
	return nil
}
