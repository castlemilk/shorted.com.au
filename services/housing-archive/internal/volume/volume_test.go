package volume

import (
	"os"
	"path/filepath"
	"testing"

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
	newSyntheticVolumeHarnessAtRoot(t, rootPath).run()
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
