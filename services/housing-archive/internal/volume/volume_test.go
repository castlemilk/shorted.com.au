package volume

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	_ "unsafe"
)

//go:linkname openSyntheticVolumeTestRoot github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs.openRoot
func openSyntheticVolumeTestRoot(root, expected string) (*privatefs.Root, error)

func TestSyntheticVolumeFixtureScriptOffline(t *testing.T) {
	newSyntheticVolumeHarness(t).proveFixtureScript()
}

func TestSyntheticVolumeCleanupAllowsMissingParentsOffline(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	root, err := openSyntheticVolumeTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	relative := syntheticVolumeObjectPath(syntheticVolumeDigest([]byte("absent synthetic object")), "jpg")
	if err := removeSyntheticVolumeFile(root, relative); err != nil {
		t.Fatalf("remove file with missing parents: %v", err)
	}
	if err := removeSyntheticVolumeDir(root, filepath.ToSlash(filepath.Dir(relative))); err != nil {
		t.Fatalf("remove directory with missing parents: %v", err)
	}
}

func TestOfflineSyntheticVolumeHarness(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	foreign := []byte("foreign non-ledger bytes must survive first-use cleanup")
	if err := os.WriteFile(filepath.Join(rootPath, "foreign.sentinel"), foreign, 0o600); err != nil {
		t.Fatal(err)
	}
	h := newSyntheticVolumeHarnessAtRoot(t, rootPath)
	probe := &offlineVolumeLockProbe{ArchiveLock: h.writerLock.(*browser.ArchiveLock), rootPath: rootPath}
	h.writerLock = probe
	h.run()
	if probe.releasedEarly || probe.Owned() {
		t.Fatal("writer exclusion was released before cleanup or left owned")
	}
	for _, name := range []string{"ledger.sqlite", "ledger.sqlite-wal", "ledger.sqlite-shm"} {
		if _, err := os.Lstat(filepath.Join(rootPath, name)); !os.IsNotExist(err) {
			t.Fatalf("first-use ledger sidecar remains: %s", name)
		}
	}
	after, err := os.ReadFile(filepath.Join(rootPath, "foreign.sentinel"))
	if err != nil || !bytes.Equal(after, foreign) {
		t.Fatal("first-use cleanup deleted or changed foreign bytes")
	}
}

func TestOfflineSyntheticVolumePreservesPreexistingSidecars(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	root, err := openSyntheticVolumeTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	h := newSyntheticVolumeHarnessAtRoot(t, rootPath)
	h.root = root
	foreign := map[string][]byte{
		"ledger.sqlite-wal": []byte("pre-existing WAL without a main ledger"),
		"ledger.sqlite-shm": []byte("pre-existing SHM without a main ledger"),
	}
	for name, contents := range foreign {
		if err := os.WriteFile(filepath.Join(rootPath, name), contents, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	h.capturePreexistingState()
	h.finish()
	for name, want := range foreign {
		got, err := os.ReadFile(filepath.Join(rootPath, name))
		if err != nil || !bytes.Equal(got, want) {
			t.Fatalf("pre-existing sidecar was deleted or changed: %s", name)
		}
	}
}

func TestOfflineSyntheticVolumePreservesReplacedLedgerIdentity(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	root, err := openSyntheticVolumeTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	h := newSyntheticVolumeHarnessAtRoot(t, rootPath)
	h.root = root
	h.capturePreexistingState()
	name := "ledger.sqlite-wal"
	absolute := filepath.Join(rootPath, name)
	if err := os.WriteFile(absolute, []byte("harness-created contents"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := h.recordHarnessLedgerFiles(); err != nil {
		t.Fatal(err)
	}
	foreign := []byte("foreign replacement with a new inode")
	replacement := absolute + ".replacement"
	if err := os.WriteFile(replacement, foreign, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(replacement, absolute); err != nil {
		t.Fatal(err)
	}
	if err := h.cleanupLedgerFiles(); err == nil {
		t.Fatal("replaced ledger identity was not reported")
	}
	got, err := os.ReadFile(absolute)
	if err != nil || !bytes.Equal(got, foreign) {
		t.Fatal("replaced ledger file was deleted or changed")
	}
}

func TestOfflineSyntheticVolumeConcurrentWriterRefused(t *testing.T) {
	rootPath := filepath.Join(t.TempDir(), "archive")
	h := newSyntheticVolumeHarnessAtRoot(t, rootPath)
	lock := h.writerLock.(*browser.ArchiveLock)
	h.inspector.put(browser.ProcessIdentity{PID: volumeSecondPID, ProcessStart: 2, BootID: "synthetic-volume-boot"})
	competitor := &browser.ArchiveLock{Dir: lock.Dir, PID: volumeSecondPID, ParentPID: 1, Inspector: h.inspector}
	if err := competitor.Acquire(context.Background()); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = competitor.Release() }()
	if err := h.acquireWriter(context.Background()); !errors.Is(err, browser.ErrArchiveLockBusy) {
		t.Fatalf("concurrent writer acquisition error = %v, want archive lock busy", err)
	}
	if _, err := os.Lstat(rootPath); !os.IsNotExist(err) {
		t.Fatal("concurrent writer refusal touched the archive root")
	}
	if h.root != nil || h.db != nil {
		t.Fatal("concurrent writer refusal opened storage or scheduled cleanup")
	}
}

type offlineVolumeLockProbe struct {
	*browser.ArchiveLock
	rootPath      string
	releasedEarly bool
}

func (lock *offlineVolumeLockProbe) Release() error {
	if _, err := os.Lstat(filepath.Join(lock.rootPath, "ledger.sqlite")); !os.IsNotExist(err) {
		lock.releasedEarly = true
	}
	return lock.ArchiveLock.Release()
}

func TestSyntheticVolumeRecovery(t *testing.T) {
	if os.Getenv("HOUSING_ARCHIVE_VOLUME_TEST") != "1" {
		t.Skip("actual-volume synthetic recovery is disabled; ordinary tests use temporary roots")
	}
	if root := os.Getenv("HOUSING_ARCHIVE_VOLUME_TEST_ROOT"); root != privatefs.LiveRoot {
		t.Fatal("refusing actual-volume synthetic recovery without the exact approved root")
	}
	newSyntheticVolumeHarness(t).run()
}
