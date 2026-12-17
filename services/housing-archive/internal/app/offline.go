package app

import (
	"context"
	"errors"
	"os"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/archive"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
)

type seedDependencies struct {
	openRoot    func() (*privatefs.Root, error)
	openLedger  func(*privatefs.Root) (*ledger.DB, error)
	closeRoot   func(*privatefs.Root) error
	closeLedger func(*ledger.DB) error
}

// NewSeed parses the exact local selection before opening storage, then commits
// its fixed-cap pair through the ordinary ledger seed transaction.
func NewSeed(ctx context.Context, request SelectionRequest) error {
	return newSeedWithDependencies(ctx, request, seedDependencies{
		openRoot:   privatefs.OpenLiveRoot,
		openLedger: ledger.Open,
	})
}

func newSeedWithDependencies(ctx context.Context, request SelectionRequest, dependencies seedDependencies) (resultErr error) {
	if request.SelectionPath == "" || dependencies.openRoot == nil || dependencies.openLedger == nil {
		return errors.New("seed dependencies unavailable")
	}
	selection, err := os.Open(request.SelectionPath)
	if err != nil {
		return errors.New("open archive selection")
	}
	exploration, parseErr := ParseSelection(selection)
	closeErr := selection.Close()
	if parseErr != nil || closeErr != nil {
		return errors.Join(parseErr, closeErr)
	}
	root, err := dependencies.openRoot()
	if err != nil || root == nil {
		return errors.New("open seed archive root")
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
		return errors.New("open seed archive ledger")
	}
	defer func() {
		if dependencies.closeLedger != nil {
			resultErr = errors.Join(resultErr, dependencies.closeLedger(db))
		} else {
			resultErr = errors.Join(resultErr, db.Close())
		}
	}()
	return ledger.SeedExploration(ctx, db, exploration)
}

type verifyDependencies struct {
	openRoot       func() (*privatefs.Root, error)
	openLedger     func(*privatefs.Root) (*ledger.DB, error)
	verifyReadOnly func(context.Context, archive.VerifyRequest) (archive.VerifyReport, error)
	closeRoot      func(*privatefs.Root) error
	closeLedger    func(*ledger.DB) error
	newLock        func() archive.WriterExclusion
}

// NewVerify performs storage-inert ordinary verification, or constructs the
// writer lock and existing read-write ledger only for explicit finalization.
func NewVerify(ctx context.Context, request VerifyRequest) error {
	return newVerifyWithDependencies(ctx, request, productionVerifyDependencies())
}

func productionVerifyDependencies() verifyDependencies {
	return verifyDependencies{
		openRoot:       privatefs.OpenExistingRoot,
		openLedger:     ledger.OpenExisting,
		verifyReadOnly: archive.VerifyInert,
		newLock:        func() archive.WriterExclusion { return browser.NewArchiveLock("") },
	}
}

func newVerifyWithDependencies(ctx context.Context, request VerifyRequest, dependencies verifyDependencies) (resultErr error) {
	if dependencies.openRoot == nil || request.ExplorationID == "" || request.Finalize &&
		(request.Mode != string(archive.VerifyFinal) || request.RunID == "" || dependencies.openLedger == nil || dependencies.newLock == nil) {
		return errors.New("verify dependencies unavailable")
	}
	root, err := dependencies.openRoot()
	if err != nil || root == nil {
		return errors.New("open verify archive root")
	}
	defer func() {
		if dependencies.closeRoot != nil {
			resultErr = errors.Join(resultErr, dependencies.closeRoot(root))
		} else {
			resultErr = errors.Join(resultErr, root.Close())
		}
	}()
	if !request.Finalize {
		verify := dependencies.verifyReadOnly
		if verify == nil {
			verify = archive.VerifyInert
		}
		_, err := verify(ctx, archive.VerifyRequest{
			Root: root, ExplorationID: request.ExplorationID, RunID: request.RunID, Mode: archive.VerifyMode(request.Mode),
		})
		return err
	}
	db, err := dependencies.openLedger(root)
	if err != nil || db == nil {
		return errors.New("open finalization archive ledger")
	}
	defer func() {
		if dependencies.closeLedger != nil {
			resultErr = errors.Join(resultErr, dependencies.closeLedger(db))
		} else {
			resultErr = errors.Join(resultErr, db.Close())
		}
	}()
	_, err = archive.Finalize(ctx, archive.FinalizeRequest{
		Root: root, DB: db, Lock: dependencies.newLock(), ExplorationID: request.ExplorationID, RunID: request.RunID,
	})
	return err
}
