package app

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/archive"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	_ "unsafe"
)

//go:linkname openAppExistingTestRoot github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs.openExistingRoot
func openAppExistingTestRoot(root, expected string) (*privatefs.Root, error)

type archiveStorageSnapshotEntry struct {
	mode     os.FileMode
	contents string
}

func TestStatusAndDryRunDeleteAbsentRootAreStorageInert(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "absent-archive")
	openRoot := func() (*privatefs.Root, error) { return openAppExistingTestRoot(rootPath, rootPath) }
	_, statusErr := newStatusWithDependencies(context.Background(), "absent-exploration", statusDependencies{
		openRoot: openRoot, openLedger: ledger.OpenReadOnlyInert, freeSpace: statusFreeSpace,
	})
	if statusErr == nil {
		t.Fatal("status succeeded with an absent root")
	}
	_, deleteErr := newDeleteWithDependencies(context.Background(), DeleteRequest{Source: "rea", ListingID: "1"}, deleteDependencies{
		openExistingRoot:   openRoot,
		openReadOnlyLedger: ledger.OpenReadOnlyInert,
	})
	if deleteErr == nil {
		t.Fatal("dry-run delete succeeded with an absent root")
	}
	if _, err := os.Lstat(rootPath); !os.IsNotExist(err) {
		t.Fatalf("status/delete created absent root: %v", err)
	}
}

func TestStatusAndDryRunDeleteMissingLedgerLeaveStorageUnchanged(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive-without-ledger")
	root, err := openAppDeleteTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = root.Close() })
	before := snapshotArchiveStorage(t, rootPath)
	openRoot := func() (*privatefs.Root, error) { return openAppExistingTestRoot(rootPath, rootPath) }
	_, statusErr := newStatusWithDependencies(context.Background(), "missing-ledger-exploration", statusDependencies{
		openRoot: openRoot, openLedger: ledger.OpenReadOnlyInert, freeSpace: statusFreeSpace,
	})
	if statusErr == nil {
		t.Fatal("status succeeded with a missing ledger")
	}
	_, deleteErr := newDeleteWithDependencies(context.Background(), DeleteRequest{Source: "rea", ListingID: "1"}, deleteDependencies{
		openExistingRoot:   openRoot,
		openReadOnlyLedger: ledger.OpenReadOnlyInert,
	})
	if deleteErr == nil {
		t.Fatal("dry-run delete succeeded with a missing ledger")
	}
	assertArchiveStorageSnapshot(t, rootPath, before)
}

func TestStatusAndDryRunDeleteExistingDatabaseLeaveEveryByteAndModeUnchanged(t *testing.T) {
	root, db, rootPath := newAppDeleteCLIFixture(t)
	if err := db.Checkpoint(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	before := snapshotArchiveStorage(t, rootPath)
	openRoot := func() (*privatefs.Root, error) { return openAppExistingTestRoot(rootPath, rootPath) }
	status, err := newStatusWithDependencies(context.Background(), "synthetic-cli-exploration", statusDependencies{
		openRoot: openRoot, openLedger: ledger.OpenReadOnlyInert, freeSpace: statusFreeSpace,
	})
	if err != nil {
		t.Fatalf("read-only status: %v", err)
	}
	if status.Explorations != 1 || status.Targets != 1 {
		t.Fatalf("read-only status summary = %+v", status)
	}
	deleted, err := newDeleteWithDependencies(context.Background(), DeleteRequest{
		Source: "rea", ListingID: "synthetic-cli-listing", Apply: false,
	}, deleteDependencies{
		openExistingRoot:   openRoot,
		openReadOnlyLedger: ledger.OpenReadOnlyInert,
	})
	if err != nil {
		t.Fatalf("read-only dry-run delete: %v", err)
	}
	if deleted.Targets != 1 {
		t.Fatalf("dry-run delete summary = %+v", deleted)
	}
	assertArchiveStorageSnapshot(t, rootPath, before)
	if err := root.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestVerifyAbsentRootFailsClosedWithoutCreatingStorage(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "absent-verify-archive")
	for _, request := range []VerifyRequest{
		{ExplorationID: "absent-exploration", Mode: "partial"},
		{ExplorationID: "absent-exploration", RunID: "second-run", Mode: "final", Finalize: true},
	} {
		dependencies := productionVerifyDependencies()
		dependencies.openRoot = func() (*privatefs.Root, error) { return openAppExistingTestRoot(rootPath, rootPath) }
		if err := newVerifyWithDependencies(context.Background(), request, dependencies); err == nil {
			t.Fatalf("verify request %+v succeeded with absent root", request)
		}
	}
	if _, err := os.Lstat(rootPath); !os.IsNotExist(err) {
		t.Fatalf("ordinary/final verify created absent root: %v", err)
	}
}

func TestVerifyMissingLedgerLeavesStorageUnchanged(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "verify-archive-without-ledger")
	root, err := openAppDeleteTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = root.Close() })
	before := snapshotArchiveStorage(t, rootPath)
	for _, request := range []VerifyRequest{
		{ExplorationID: "missing-ledger-exploration", Mode: "partial"},
		{ExplorationID: "missing-ledger-exploration", RunID: "second-run", Mode: "final", Finalize: true},
	} {
		dependencies := productionVerifyDependencies()
		dependencies.openRoot = func() (*privatefs.Root, error) { return openAppExistingTestRoot(rootPath, rootPath) }
		if err := newVerifyWithDependencies(context.Background(), request, dependencies); err == nil {
			t.Fatalf("verify request %+v succeeded with missing ledger", request)
		}
	}
	assertArchiveStorageSnapshot(t, rootPath, before)
}

func TestProductionReadOnlyCommandsWireExistingRootAndInertLedger(t *testing.T) {
	status := productionStatusDependencies()
	if reflect.ValueOf(status.openRoot).Pointer() != reflect.ValueOf(privatefs.OpenExistingRoot).Pointer() ||
		reflect.ValueOf(status.openLedger).Pointer() != reflect.ValueOf(ledger.OpenReadOnlyInert).Pointer() {
		t.Fatal("status does not use existing-root/inert-ledger opens")
	}
	deletion := productionDeleteDependencies()
	if reflect.ValueOf(deletion.openExistingRoot).Pointer() != reflect.ValueOf(privatefs.OpenExistingRoot).Pointer() ||
		reflect.ValueOf(deletion.openReadOnlyLedger).Pointer() != reflect.ValueOf(ledger.OpenReadOnlyInert).Pointer() {
		t.Fatal("dry-run delete does not use existing-root/inert-ledger opens")
	}
	verification := productionVerifyDependencies()
	if reflect.ValueOf(verification.openRoot).Pointer() != reflect.ValueOf(privatefs.OpenExistingRoot).Pointer() ||
		reflect.ValueOf(verification.openLedger).Pointer() != reflect.ValueOf(ledger.OpenExisting).Pointer() ||
		reflect.ValueOf(verification.verifyReadOnly).Pointer() != reflect.ValueOf(archive.VerifyInert).Pointer() {
		t.Fatal("verify does not use existing-root/inert-read/existing-ledger opens")
	}
}

func snapshotArchiveStorage(t *testing.T, rootPath string) map[string]archiveStorageSnapshotEntry {
	t.Helper()
	snapshot := make(map[string]archiveStorageSnapshotEntry)
	err := filepath.WalkDir(rootPath, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		relative, err := filepath.Rel(rootPath, path)
		if err != nil {
			return err
		}
		item := archiveStorageSnapshotEntry{mode: info.Mode()}
		if info.Mode().IsRegular() {
			contents, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			item.contents = string(contents)
		}
		snapshot[relative] = item
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return snapshot
}

func assertArchiveStorageSnapshot(t *testing.T, rootPath string, want map[string]archiveStorageSnapshotEntry) {
	t.Helper()
	got := snapshotArchiveStorage(t, rootPath)
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("archive storage changed during read-only commands\n got: %#v\nwant: %#v", got, want)
	}
}
