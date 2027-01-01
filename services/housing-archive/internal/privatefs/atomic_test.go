package privatefs

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
)

func TestWriteAtomicPinsModeWriteSyncCloseRenameAndDirectorySyncOrder(t *testing.T) {
	root, rootPath := newTestRoot(t)
	contents := []byte("synthetic durable object")
	destination := filepath.Join(rootPath, filepath.FromSlash(testObjectPath))

	var events []string
	var temporary *os.File
	var temporaryPath string
	dependencies := atomicDeps{
		syncFile: func(file *os.File) error {
			temporary = file
			temporaryPath = file.Name()
			info, err := file.Stat()
			if err != nil {
				t.Fatal(err)
			}
			if got := info.Mode() & os.ModePerm; got != 0o600 {
				t.Fatalf("temporary mode at sync = %v, want 0600", got)
			}
			if filepath.Dir(temporaryPath) != filepath.Dir(destination) {
				t.Fatalf("temporary directory = %q, want destination directory %q", filepath.Dir(temporaryPath), filepath.Dir(destination))
			}
			if !isClassifiedTemporary(temporaryPath, destination) {
				t.Fatalf("temporary file %q is not classified for %q", temporaryPath, destination)
			}
			offset, err := file.Seek(0, io.SeekCurrent)
			if err != nil {
				t.Fatal(err)
			}
			if offset != int64(len(contents)) {
				t.Fatalf("offset at sync = %d, want completed write offset %d", offset, len(contents))
			}
			got := make([]byte, len(contents))
			if _, err := file.ReadAt(got, 0); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, contents) {
				t.Fatalf("contents at sync = %q, want %q", got, contents)
			}
			if _, err := os.Lstat(destination); !os.IsNotExist(err) {
				t.Fatalf("destination exists before rename or stat failed: %v", err)
			}
			events = append(events, "file-sync")
			return file.Sync()
		},
		rename: func(parent *directory, oldName, newName string) error {
			if parent.name != filepath.Dir(destination) || oldName != filepath.Base(temporaryPath) || newName != filepath.Base(destination) {
				t.Fatalf("renameat(%q, %q, %q), want parent %q and names (%q, %q)", parent.name, oldName, newName, filepath.Dir(destination), filepath.Base(temporaryPath), filepath.Base(destination))
			}
			if temporary == nil {
				t.Fatal("rename happened before file sync")
			}
			if _, err := temporary.Write([]byte("must be closed")); err == nil {
				t.Fatal("temporary file was still open at rename")
			}
			if _, err := os.Lstat(destination); !os.IsNotExist(err) {
				t.Fatalf("destination exists before rename or stat failed: %v", err)
			}
			events = append(events, "rename")
			return renameFile(parent, oldName, newName)
		},
		validateDestination: func(parent *directory, name string) error {
			events = append(events, "validate")
			assertPrivateFile(t, destination)
			return validateDestination(parent, name)
		},
		syncDir: func(directory *directory) error {
			relative, err := filepath.Rel(rootPath, directory.name)
			if err != nil {
				t.Fatal(err)
			}
			events = append(events, "dir-sync:"+filepath.ToSlash(relative))
			assertPrivateFile(t, destination)
			got, err := os.ReadFile(destination)
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, contents) {
				t.Fatalf("destination contents during directory sync = %q", got)
			}
			return syncDirectory(directory)
		},
	}

	if err := writeAtomic(root, testObjectPath, contents, dependencies); err != nil {
		t.Fatalf("writeAtomic: %v", err)
	}
	wantEvents := []string{
		"file-sync",
		"rename",
		"validate",
		"dir-sync:objects/sha256/aa/bb",
		"dir-sync:objects/sha256/aa",
		"dir-sync:objects/sha256",
		"dir-sync:objects",
		"dir-sync:.",
	}
	if !reflect.DeepEqual(events, wantEvents) {
		t.Fatalf("durability events = %#v, want %#v", events, wantEvents)
	}
	assertPrivateFile(t, destination)
	if _, err := os.Lstat(temporaryPath); !os.IsNotExist(err) {
		t.Fatalf("temporary remains after successful rename or stat failed: %v", err)
	}
}

func TestWriteAtomicSyncsFullChainWhenNoParentsAreNew(t *testing.T) {
	root, rootPath := newTestRoot(t)
	runs := filepath.Join(rootPath, "runs")
	if err := os.Mkdir(runs, 0o700); err != nil {
		t.Fatal(err)
	}
	var synced []string
	dependencies := atomicDeps{
		syncDir: func(directory *directory) error {
			synced = append(synced, directory.name)
			return syncDirectory(directory)
		},
	}
	if err := writeAtomic(root, "runs/run-1.done", []byte("synthetic"), dependencies); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(synced, []string{runs, rootPath}) {
		t.Fatalf("directory syncs = %#v, want destination parent and root", synced)
	}
}

func TestWriteAtomicDescriptorsAreCloseOnExec(t *testing.T) {
	root, rootPath := newTestRoot(t)
	assertCloseOnExec(t, root.dir.file)
	dependencies := atomicDeps{
		syncFile: func(file *os.File) error {
			assertCloseOnExec(t, file)
			return file.Sync()
		},
		syncDir: func(directory *directory) error {
			assertCloseOnExec(t, directory.file)
			return syncDirectory(directory)
		},
	}
	if err := writeAtomic(root, "runs/run-1.done", []byte("synthetic"), dependencies); err != nil {
		t.Fatal(err)
	}
	parent, err := openDirectoryAt(root.dir, "runs")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = parent.file.Close() }()
	assertCloseOnExec(t, parent.file)
	destination, err := openFileAt(parent, "run-1.done")
	if err != nil {
		t.Fatal(err)
	}
	assertCloseOnExec(t, destination)
	if err := destination.Close(); err != nil {
		t.Fatal(err)
	}
	assertPrivateFile(t, filepath.Join(rootPath, "runs", "run-1.done"))
}

func TestWriteAtomicFailureLeavesNoDestinationAndOnlyClassifiedTemporaryFile(t *testing.T) {
	injected := errors.New("injected durability failure")
	tests := []struct {
		name string
		wire func(*atomicDeps)
	}{
		{
			name: "file sync",
			wire: func(dependencies *atomicDeps) {
				dependencies.syncFile = func(*os.File) error { return injected }
			},
		},
		{
			name: "rename",
			wire: func(dependencies *atomicDeps) {
				dependencies.rename = func(*directory, string, string) error { return injected }
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			root, rootPath := newTestRoot(t)
			dependencies := atomicDeps{}
			test.wire(&dependencies)
			if err := writeAtomic(root, testObjectPath, []byte("synthetic"), dependencies); !errors.Is(err, injected) {
				t.Fatalf("writeAtomic error = %v, want injected failure", err)
			}

			parent := filepath.Join(rootPath, "objects/sha256/aa/bb")
			destination := filepath.Join(parent, "aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst")
			if _, err := os.Lstat(destination); !os.IsNotExist(err) {
				t.Fatalf("destination exists after failure or stat failed: %v", err)
			}
			entries, err := os.ReadDir(parent)
			if err != nil {
				t.Fatal(err)
			}
			if len(entries) != 1 {
				t.Fatalf("parent entries after failure = %d, want only one temporary file", len(entries))
			}
			temporary := filepath.Join(parent, entries[0].Name())
			if !isClassifiedTemporary(temporary, destination) {
				t.Fatalf("remaining file %q is not a classified temporary", temporary)
			}
			assertPrivateFile(t, temporary)
		})
	}
}

func TestWriteAtomicRejectsUnsafePathBeforeCreatingAnything(t *testing.T) {
	root, rootPath := newTestRoot(t)
	for _, relative := range []string{"../outside", "/absolute", `runs\run-1.done`, "runs/run-1.txt"} {
		if err := WriteAtomic(root, relative, []byte("synthetic")); err == nil {
			t.Fatalf("WriteAtomic accepted unsafe path %q", relative)
		}
	}
	entries, err := os.ReadDir(rootPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("unsafe writes created %d root entries", len(entries))
	}
}

func TestWriteAtomicCreatesRegularFilesWith0600UnderPermissiveUmask(t *testing.T) {
	root, rootPath := newTestRoot(t)
	oldUmask := syscall.Umask(0)
	err := WriteAtomic(root, "manifests/run-1.protojson.zst", []byte("synthetic"))
	syscall.Umask(oldUmask)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { syscall.Umask(oldUmask) })
	assertPrivateFile(t, filepath.Join(rootPath, "manifests/run-1.protojson.zst"))
	assertPrivateDir(t, filepath.Join(rootPath, "manifests"))
}

func TestWriteAtomicRetryAfterDirectorySyncFailureSyncsFullAncestorChain(t *testing.T) {
	injected := errors.New("injected first-attempt directory sync failure")
	assertWriteAtomicRetrySyncsFullAncestorChain(t, atomicDeps{
		syncDir: func(*directory) error { return injected },
	}, injected)
}

func TestWriteAtomicRetryAfterPostRenameValidationFailureSyncsFullAncestorChain(t *testing.T) {
	injected := errors.New("injected first-attempt post-rename validation failure")
	assertWriteAtomicRetrySyncsFullAncestorChain(t, atomicDeps{
		validateDestination: func(*directory, string) error { return injected },
	}, injected)
}

func assertWriteAtomicRetrySyncsFullAncestorChain(t *testing.T, firstAttempt atomicDeps, injected error) {
	t.Helper()
	root, rootPath := newTestRoot(t)
	if err := writeAtomic(root, testObjectPath, []byte("first synthetic attempt"), firstAttempt); !errors.Is(err, injected) {
		t.Fatalf("first writeAtomic error = %v, want injected failure", err)
	}
	destination := filepath.Join(rootPath, filepath.FromSlash(testObjectPath))
	assertPrivateFile(t, destination)

	var synced []string
	retry := atomicDeps{
		syncDir: func(directory *directory) error {
			synced = append(synced, directory.name)
			return syncDirectory(directory)
		},
	}
	if err := writeAtomic(root, testObjectPath, []byte("successful synthetic retry"), retry); err != nil {
		t.Fatalf("successful retry after incomplete durability: %v", err)
	}
	want := []string{
		filepath.Join(rootPath, "objects/sha256/aa/bb"),
		filepath.Join(rootPath, "objects/sha256/aa"),
		filepath.Join(rootPath, "objects/sha256"),
		filepath.Join(rootPath, "objects"),
		rootPath,
	}
	if !reflect.DeepEqual(synced, want) {
		t.Fatalf("retry directory sync order = %#v, want every ancestor %#v", synced, want)
	}
	contents, err := os.ReadFile(destination)
	if err != nil {
		t.Fatal(err)
	}
	if string(contents) != "successful synthetic retry" {
		t.Fatalf("retry destination contents = %q", contents)
	}
	entries, err := os.ReadDir(filepath.Dir(destination))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != filepath.Base(destination) {
		t.Fatalf("retry left entries besides destination: %#v", entries)
	}
}

func TestWriteAtomicDirectorySyncFailureLeavesCompleteDestinationAndNoTemporary(t *testing.T) {
	root, rootPath := newTestRoot(t)
	injected := errors.New("injected directory sync failure")
	dependencies := atomicDeps{
		syncDir: func(*directory) error { return injected },
	}
	if err := writeAtomic(root, "runs/run-1.done", []byte("synthetic"), dependencies); !errors.Is(err, injected) {
		t.Fatalf("writeAtomic error = %v, want injected directory sync failure", err)
	}
	parent := filepath.Join(rootPath, "runs")
	destination := filepath.Join(parent, "run-1.done")
	assertPrivateFile(t, destination)
	got, err := os.ReadFile(destination)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "synthetic" {
		t.Fatalf("destination contents = %q", got)
	}
	entries, err := os.ReadDir(parent)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "run-1.done" {
		t.Fatalf("parent entries after directory-sync failure = %#v, want destination only", entries)
	}
}

func TestWriteAtomicPostRenameValidationFailureLeavesCompleteDestinationAndNoTemporary(t *testing.T) {
	root, rootPath := newTestRoot(t)
	injected := errors.New("injected post-rename validation failure")
	directorySyncCalled := false
	dependencies := atomicDeps{
		validateDestination: func(*directory, string) error { return injected },
		syncDir: func(*directory) error {
			directorySyncCalled = true
			return nil
		},
	}
	if err := writeAtomic(root, "runs/run-1.done", []byte("synthetic"), dependencies); !errors.Is(err, injected) {
		t.Fatalf("writeAtomic error = %v, want injected validation failure", err)
	}
	if directorySyncCalled {
		t.Fatal("directory synced after post-rename validation failed")
	}
	parent := filepath.Join(rootPath, "runs")
	destination := filepath.Join(parent, "run-1.done")
	assertPrivateFile(t, destination)
	got, err := os.ReadFile(destination)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "synthetic" {
		t.Fatalf("destination contents = %q", got)
	}
	entries, err := os.ReadDir(parent)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "run-1.done" {
		t.Fatalf("parent entries after validation failure = %#v, want destination only", entries)
	}
}

func TestWriteAtomicRootReplacementAfterOpenCannotRedirectRename(t *testing.T) {
	root, rootPath := newTestRoot(t)
	base := filepath.Dir(rootPath)
	pinnedRoot := filepath.Join(base, "pinned-root")
	outside := filepath.Join(base, "outside")
	if err := os.Mkdir(outside, 0o700); err != nil {
		t.Fatal(err)
	}
	outsideRuns := filepath.Join(outside, "runs")
	if err := os.Mkdir(outsideRuns, 0o700); err != nil {
		t.Fatal(err)
	}
	contents := []byte("synthetic pinned contents")
	attackerContents := []byte("attacker-controlled outside contents")
	var attackerTemporary string
	dependencies := atomicDeps{
		syncFile: func(file *os.File) error {
			if err := os.Rename(rootPath, pinnedRoot); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, rootPath); err != nil {
				t.Fatal(err)
			}
			attackerTemporary = filepath.Join(outsideRuns, filepath.Base(file.Name()))
			if err := os.WriteFile(attackerTemporary, attackerContents, 0o600); err != nil {
				t.Fatal(err)
			}
			return file.Sync()
		},
	}

	err := writeAtomic(root, "runs/run-1.done", contents, dependencies)
	assertOutsideUnchanged := func() {
		t.Helper()
		if _, statErr := os.Lstat(filepath.Join(outsideRuns, "run-1.done")); !os.IsNotExist(statErr) {
			t.Fatalf("root swap created an outside destination or stat failed: %v", statErr)
		}
		got, readErr := os.ReadFile(attackerTemporary)
		if readErr != nil {
			t.Fatalf("root swap consumed attacker temporary: %v", readErr)
		}
		if !reflect.DeepEqual(got, attackerContents) {
			t.Fatalf("attacker temporary changed to %q", got)
		}
		assertMode(t, attackerTemporary, 0o600)
	}
	assertOutsideUnchanged()
	if err != nil {
		return // Refusal is safe; success must remain in the originally opened root.
	}
	got, err := os.ReadFile(filepath.Join(pinnedRoot, "runs", "run-1.done"))
	if err != nil {
		t.Fatalf("successful write was not retained in pinned root: %v", err)
	}
	if !reflect.DeepEqual(got, contents) {
		t.Fatalf("pinned destination contents = %q, want %q", got, contents)
	}
}

func TestWriteAtomicDescendantReplacementDuringWriteCannotRedirectRename(t *testing.T) {
	root, rootPath := newTestRoot(t)
	runs := filepath.Join(rootPath, "runs")
	if err := os.Mkdir(runs, 0o700); err != nil {
		t.Fatal(err)
	}
	pinnedRuns := filepath.Join(rootPath, "pinned-runs")
	outside := filepath.Join(filepath.Dir(rootPath), "outside")
	if err := os.Mkdir(outside, 0o700); err != nil {
		t.Fatal(err)
	}
	contents := []byte("synthetic pinned contents")
	attackerContents := []byte("attacker-controlled outside contents")
	var attackerTemporary string
	dependencies := atomicDeps{
		syncFile: func(file *os.File) error {
			if err := os.Rename(runs, pinnedRuns); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, runs); err != nil {
				t.Fatal(err)
			}
			attackerTemporary = filepath.Join(outside, filepath.Base(file.Name()))
			if err := os.WriteFile(attackerTemporary, attackerContents, 0o600); err != nil {
				t.Fatal(err)
			}
			return file.Sync()
		},
	}

	err := writeAtomic(root, "runs/run-1.done", contents, dependencies)
	if _, statErr := os.Lstat(filepath.Join(outside, "run-1.done")); !os.IsNotExist(statErr) {
		t.Fatalf("descendant swap created an outside destination or stat failed: %v", statErr)
	}
	got, readErr := os.ReadFile(attackerTemporary)
	if readErr != nil {
		t.Fatalf("descendant swap consumed attacker temporary: %v", readErr)
	}
	if !reflect.DeepEqual(got, attackerContents) {
		t.Fatalf("attacker temporary changed to %q", got)
	}
	assertMode(t, attackerTemporary, 0o600)
	if err != nil {
		return // Refusal is safe; success must remain in the originally opened parent.
	}
	got, err = os.ReadFile(filepath.Join(pinnedRuns, "run-1.done"))
	if err != nil {
		t.Fatalf("successful write was not retained in pinned parent: %v", err)
	}
	if !reflect.DeepEqual(got, contents) {
		t.Fatalf("pinned destination contents = %q, want %q", got, contents)
	}
}

func isClassifiedTemporary(path, destination string) bool {
	base := filepath.Base(path)
	return filepath.Dir(path) == filepath.Dir(destination) &&
		strings.HasPrefix(base, "."+filepath.Base(destination)+".tmp-") &&
		len(base) > len(filepath.Base(destination))+len(".tmp-")+1
}
