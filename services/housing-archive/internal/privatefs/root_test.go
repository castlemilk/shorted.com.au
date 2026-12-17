package privatefs

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"syscall"
	"testing"

	"golang.org/x/sys/unix"
)

const testLiveRoot = "/Volumes/gamma-systems-2/shorted-crawl/housing-property-archive"

func privateFSTestSourceFile(t *testing.T, name string) string {
	t.Helper()
	_, callerFile, _, _ := runtime.Caller(0)
	workingDirectory, err := os.Getwd()
	if err != nil {
		t.Fatalf("resolve privatefs working directory: %v", err)
	}
	path, err := resolvePrivateFSTestSourceFile(callerFile, workingDirectory, name)
	if err != nil {
		t.Fatal(err)
	}
	return path
}

func resolvePrivateFSTestSourceFile(callerFile, workingDirectory, name string) (string, error) {
	if filepath.IsAbs(callerFile) {
		candidate := filepath.Join(filepath.Dir(callerFile), name)
		if regularPrivateFSTestFile(candidate) {
			return candidate, nil
		}
	}
	const sourceRoot = "services/housing-archive/internal/privatefs"
	for directory := filepath.Clean(workingDirectory); ; directory = filepath.Dir(directory) {
		candidate := filepath.Join(directory, filepath.FromSlash(sourceRoot), name)
		if regularPrivateFSTestFile(candidate) {
			return candidate, nil
		}
		parent := filepath.Dir(directory)
		if parent == directory {
			break
		}
	}
	return "", fmt.Errorf("resolve privatefs source %q from caller %q and working directory %q", name, callerFile, workingDirectory)
}

func regularPrivateFSTestFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

func TestResolvePrivateFSTestSourceFileWithTrimmedCaller(t *testing.T) {
	root := t.TempDir()
	sourceRoot := filepath.Join(root, "services", "housing-archive", "internal", "privatefs")
	if err := os.MkdirAll(sourceRoot, 0o700); err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(sourceRoot, "root.go")
	if err := os.WriteFile(want, []byte("package privatefs"), 0o600); err != nil {
		t.Fatal(err)
	}
	got, err := resolvePrivateFSTestSourceFile("github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs/root_test.go", sourceRoot, "root.go")
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("privatefs source file = %q, want %q", got, want)
	}
}

func TestLiveRootIsExactAndHasNoConfigurableOverride(t *testing.T) {
	if LiveRoot != testLiveRoot {
		t.Fatalf("LiveRoot = %q, want exact bytes %q", LiveRoot, testLiveRoot)
	}
	typeOfOpen := reflect.TypeOf(OpenLiveRoot)
	if typeOfOpen.NumIn() != 0 {
		t.Fatalf("OpenLiveRoot accepts %d arguments, want zero", typeOfOpen.NumIn())
	}

	contents, err := os.ReadFile(privateFSTestSourceFile(t, "root.go"))
	if err != nil {
		t.Fatal(err)
	}
	for _, forbidden := range []string{"os.Getenv", "os.LookupEnv", "os.UserHomeDir", "flag.", "\"/tmp\"", "filepath.Abs("} {
		if strings.Contains(string(contents), forbidden) {
			t.Fatalf("root.go contains configurable/fallback root mechanism %q", forbidden)
		}
	}
}

func TestEveryDescriptorOpenUsesCloseOnExec(t *testing.T) {
	calls := 0
	for _, name := range []string{"root.go", "atomic.go"} {
		contents, err := os.ReadFile(privateFSTestSourceFile(t, name))
		if err != nil {
			t.Fatal(err)
		}
		for line, text := range strings.Split(string(contents), "\n") {
			if !strings.Contains(text, "unix.Open(") && !strings.Contains(text, "unix.Openat(") {
				continue
			}
			calls++
			if !strings.Contains(text, "unix.O_CLOEXEC") {
				t.Errorf("%s:%d descriptor open lacks O_CLOEXEC: %s", name, line+1, strings.TrimSpace(text))
			}
		}
	}
	if calls != 4 {
		t.Fatalf("descriptor open call count = %d, want 4 so every site is covered", calls)
	}
}

func TestOpenExistingRootNeverCreatesOrSyncs(t *testing.T) {
	base := resolvedTempDir(t)
	rootPath := filepath.Join(base, "archive")
	if _, err := openExistingRoot(rootPath, rootPath); !errors.Is(err, ErrRootNotFound) {
		t.Fatalf("openExistingRoot absent error = %v, want ErrRootNotFound", err)
	}
	if _, err := os.Lstat(rootPath); !os.IsNotExist(err) {
		t.Fatalf("absent root was created: %v", err)
	}
	nestedAbsent := filepath.Join(base, "absent-parent", "archive")
	if _, err := openExistingRoot(nestedAbsent, nestedAbsent); !errors.Is(err, ErrRootNotFound) {
		t.Fatalf("openExistingRoot with absent parent error = %v, want ErrRootNotFound", err)
	}
	root, err := openRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := root.Close(); err != nil {
		t.Fatal(err)
	}
	existing, err := openExistingRootWithDeps(rootPath, rootPath, rootDeps{
		syncDir: func(*directory) error {
			t.Fatal("existing read-only root issued an fsync")
			return nil
		},
	})
	if err != nil {
		t.Fatalf("openExistingRoot: %v", err)
	}
	if err := existing.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestRootCreatesOnlyExactPathWithPrivateModesRegardlessOfUmask(t *testing.T) {
	base := resolvedTempDir(t)
	ancestor := filepath.Join(base, "existing-ancestor")
	if err := os.Mkdir(ancestor, 0o755); err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(ancestor, "housing-property-archive")

	oldUmask := syscall.Umask(0o777)
	root, err := openRoot(rootPath, rootPath)
	if err == nil {
		err = WriteAtomic(root, "objects/sha256/aa/bb/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst", []byte("synthetic"))
	}
	syscall.Umask(oldUmask)
	if err != nil {
		t.Fatalf("create and write private archive under restrictive umask: %v", err)
	}
	t.Cleanup(func() { syscall.Umask(oldUmask) })
	t.Cleanup(func() { _ = root.Close() })

	assertPrivateDir(t, rootPath)
	assertMode(t, ancestor, 0o755)

	relativeDirs := []string{"objects", "objects/sha256", "objects/sha256/aa", "objects/sha256/aa/bb"}
	for _, relative := range relativeDirs {
		assertPrivateDir(t, filepath.Join(rootPath, relative))
	}
	assertPrivateFile(t, filepath.Join(rootPath, "objects/sha256/aa/bb/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst"))

	for _, fallback := range []string{filepath.Join(base, "tmp"), filepath.Join(base, "repo"), filepath.Join(base, "shorted")} {
		if _, err := os.Lstat(fallback); !os.IsNotExist(err) {
			t.Fatalf("unexpected fallback path %q exists or stat failed: %v", fallback, err)
		}
	}
}

func TestRootRejectsRelativeNonCleanAndMismatchedPaths(t *testing.T) {
	base := resolvedTempDir(t)
	expected := filepath.Join(base, "archive")
	tests := []struct {
		name     string
		root     string
		expected string
	}{
		{name: "relative root", root: "relative/archive", expected: expected},
		{name: "relative expected", root: expected, expected: "relative/archive"},
		{name: "non-clean root", root: base + "/other/../archive", expected: expected},
		{name: "non-clean expected", root: expected, expected: base + "/other/../archive"},
		{name: "trailing separator", root: expected + string(os.PathSeparator), expected: expected},
		{name: "different expected", root: expected, expected: filepath.Join(base, "different")},
		{name: "filesystem root", root: string(os.PathSeparator), expected: string(os.PathSeparator)},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if _, err := openRoot(test.root, test.expected); err == nil {
				t.Fatalf("openRoot(%q, %q) succeeded", test.root, test.expected)
			}
		})
	}
	if _, err := os.Lstat(expected); !os.IsNotExist(err) {
		t.Fatalf("rejected root was created or stat failed: %v", err)
	}
}

func TestRootRejectsSymlinkRootAndEveryAncestor(t *testing.T) {
	t.Run("root", func(t *testing.T) {
		base := resolvedTempDir(t)
		target := filepath.Join(base, "target")
		if err := os.Mkdir(target, 0o700); err != nil {
			t.Fatal(err)
		}
		rootPath := filepath.Join(base, "archive")
		if err := os.Symlink(target, rootPath); err != nil {
			t.Fatal(err)
		}
		if _, err := openRoot(rootPath, rootPath); err == nil {
			t.Fatal("openRoot followed a symlink root")
		}
	})

	t.Run("ancestor", func(t *testing.T) {
		base := resolvedTempDir(t)
		target := filepath.Join(base, "target")
		if err := os.Mkdir(target, 0o755); err != nil {
			t.Fatal(err)
		}
		ancestor := filepath.Join(base, "ancestor-link")
		if err := os.Symlink(target, ancestor); err != nil {
			t.Fatal(err)
		}
		rootPath := filepath.Join(ancestor, "archive")
		if _, err := openRoot(rootPath, rootPath); err == nil {
			t.Fatal("openRoot followed a symlink ancestor")
		}
		if _, err := os.Lstat(filepath.Join(target, "archive")); !os.IsNotExist(err) {
			t.Fatalf("archive created through ancestor symlink or stat failed: %v", err)
		}
	})
}

func TestRootRejectsNonDirectoryComponents(t *testing.T) {
	t.Run("ancestor", func(t *testing.T) {
		base := resolvedTempDir(t)
		ancestor := filepath.Join(base, "ordinary-file")
		if err := os.WriteFile(ancestor, []byte("synthetic"), 0o600); err != nil {
			t.Fatal(err)
		}
		rootPath := filepath.Join(ancestor, "archive")
		if _, err := openRoot(rootPath, rootPath); err == nil {
			t.Fatal("openRoot accepted a non-directory ancestor")
		}
	})

	t.Run("root", func(t *testing.T) {
		base := resolvedTempDir(t)
		rootPath := filepath.Join(base, "archive")
		if err := os.WriteFile(rootPath, []byte("synthetic"), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := openRoot(rootPath, rootPath); err == nil {
			t.Fatal("openRoot accepted a non-directory root")
		}
	})
}

func TestRootRejectsForeignOwnership(t *testing.T) {
	base := resolvedTempDir(t)
	rootPath := filepath.Join(base, "archive")
	dependencies := rootDeps{
		fstat: func(file *os.File, stat *unix.Stat_t) error {
			if err := fstatFile(file, stat); err != nil {
				return err
			}
			if file.Name() == rootPath {
				stat.Uid = uint32(os.Getuid() + 1)
			}
			return nil
		},
	}
	if _, err := openRootWithDeps(rootPath, rootPath, dependencies); err == nil {
		t.Fatal("openRoot accepted a foreign-owned archive root")
	}
}

func TestRootRejectsNonPrivateRootAndDescendantModes(t *testing.T) {
	for _, mode := range []os.FileMode{0o755, 0o701, 0o700 | os.ModeSetuid} {
		t.Run("root-"+mode.String(), func(t *testing.T) {
			base := resolvedTempDir(t)
			rootPath := filepath.Join(base, "archive")
			if err := os.Mkdir(rootPath, mode); err != nil {
				t.Fatal(err)
			}
			if err := os.Chmod(rootPath, mode); err != nil {
				t.Fatal(err)
			}
			if _, err := openRoot(rootPath, rootPath); err == nil {
				t.Fatalf("openRoot accepted root mode %v", mode)
			}
			assertMode(t, rootPath, mode)
		})
	}

	t.Run("descendant directory", func(t *testing.T) {
		root, rootPath := newTestRoot(t)
		objects := filepath.Join(rootPath, "objects")
		if err := os.Mkdir(objects, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := WriteAtomic(root, testObjectPath, []byte("synthetic")); err == nil {
			t.Fatal("WriteAtomic accepted a non-private descendant directory")
		}
		assertMode(t, objects, 0o755)
	})

	t.Run("existing destination file", func(t *testing.T) {
		root, rootPath := newTestRoot(t)
		runs := filepath.Join(rootPath, "runs")
		if err := os.Mkdir(runs, 0o700); err != nil {
			t.Fatal(err)
		}
		destination := filepath.Join(runs, "run-1.done")
		if err := os.WriteFile(destination, []byte("synthetic"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := WriteAtomic(root, "runs/run-1.done", []byte("replacement")); err == nil {
			t.Fatal("WriteAtomic accepted a non-private destination file")
		}
		assertMode(t, destination, 0o644)
	})
}

func TestRootAndWriteAtomicRejectSymlinkDescendantsAndFinalFiles(t *testing.T) {
	for _, symlinkComponent := range []string{"objects", "objects/sha256", "objects/sha256/aa", "objects/sha256/aa/bb"} {
		t.Run("directory-"+strings.ReplaceAll(symlinkComponent, "/", "-"), func(t *testing.T) {
			root, rootPath := newTestRoot(t)
			outside := filepath.Join(filepath.Dir(rootPath), "outside")
			if err := os.Mkdir(outside, 0o700); err != nil {
				t.Fatal(err)
			}
			link := filepath.Join(rootPath, symlinkComponent)
			if err := os.MkdirAll(filepath.Dir(link), 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, link); err != nil {
				t.Fatal(err)
			}
			if err := WriteAtomic(root, testObjectPath, []byte("synthetic")); err == nil {
				t.Fatalf("WriteAtomic followed symlink %q", symlinkComponent)
			}
			entries, err := os.ReadDir(outside)
			if err != nil {
				t.Fatal(err)
			}
			if len(entries) != 0 {
				t.Fatalf("write through symlink created %d outside entries", len(entries))
			}
		})
	}

	t.Run("final file", func(t *testing.T) {
		root, rootPath := newTestRoot(t)
		runs := filepath.Join(rootPath, "runs")
		if err := os.Mkdir(runs, 0o700); err != nil {
			t.Fatal(err)
		}
		outside := filepath.Join(filepath.Dir(rootPath), "outside.done")
		if err := os.WriteFile(outside, []byte("unchanged"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(outside, filepath.Join(runs, "run-1.done")); err != nil {
			t.Fatal(err)
		}
		if err := WriteAtomic(root, "runs/run-1.done", []byte("replacement")); err == nil {
			t.Fatal("WriteAtomic followed final symlink")
		}
		contents, err := os.ReadFile(outside)
		if err != nil {
			t.Fatal(err)
		}
		if string(contents) != "unchanged" {
			t.Fatalf("symlink target changed to %q", contents)
		}
	})
}

func TestSafeGeneratedPathsWithoutPathReturningAPI(t *testing.T) {
	root, rootPath := newTestRoot(t)
	accepted := []string{
		testObjectPath,
		"objects/sha256/01/23/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.html.zst",
		"objects/sha256/01/23/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.json.zst",
		"objects/sha256/01/23/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.png.zst",
		"objects/sha256/01/23/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.webp.zst",
		"objects/sha256/01/23/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.gif.zst",
		"objects/sha256/01/23/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.pdf.zst",
		"manifests/run-1.protojson.zst",
		"runs/run-1.done",
	}
	for _, relative := range accepted {
		t.Run("accept-"+relative, func(t *testing.T) {
			if err := WriteAtomic(root, relative, []byte("synthetic")); err != nil {
				t.Fatalf("WriteAtomic(%q): %v", relative, err)
			}
			assertPrivateFile(t, filepath.Join(rootPath, filepath.FromSlash(relative)))
		})
	}

	rejected := []string{
		"",
		".",
		"/objects/sha256/aa/bb/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst",
		"../outside.jpg.zst",
		"objects/../objects/sha256/aa/bb/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst",
		"objects//sha256/aa/bb/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst",
		"objects/sha256/aa/bb/../aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst",
		`objects\sha256\aa\bb\aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst`,
		`runs\run-1.done`,
		"objects/sha256/aa/bb/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.exe.zst",
		"objects/sha256/aa/bb/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg",
		"objects/sha256/aa/bb/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.jpg.zst",
		"objects/sha256/aa/cc/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst",
		"objects/sha256/aa/bb/not-a-hash.jpg.zst",
		"manifests/run-1.json.zst",
		"manifests/run-1.protojson.zst.extra",
		"manifests/nested/run-1.protojson.zst",
		"runs/run-1.json",
		"runs/nested/run-1.done",
		"ledger.sqlite",
		"random/file.txt",
	}
	for _, relative := range rejected {
		t.Run("reject-"+relative, func(t *testing.T) {
			if err := WriteAtomic(root, relative, []byte("synthetic")); err == nil {
				t.Fatalf("WriteAtomic(%q) succeeded, want rejection", relative)
			}
		})
	}
}

func TestRootCreationFsyncsNewRootThenItsParent(t *testing.T) {
	base := resolvedTempDir(t)
	rootPath := filepath.Join(base, "archive")
	var synced []string
	dependencies := rootDeps{
		syncDir: func(directory *directory) error {
			synced = append(synced, directory.name)
			if directory.name == rootPath {
				assertMode(t, rootPath, 0o700)
			}
			return syncDirectory(directory)
		},
	}
	root, err := openRootWithDeps(rootPath, rootPath, dependencies)
	if err != nil {
		t.Fatalf("openRootWithDeps: %v", err)
	}
	t.Cleanup(func() { _ = root.Close() })
	if !reflect.DeepEqual(synced, []string{rootPath, base}) {
		t.Fatalf("root creation sync order = %#v, want root then parent", synced)
	}
}

func TestRootCreationSyncFailuresAreReturned(t *testing.T) {
	injected := errors.New("injected root sync failure")
	for _, failOn := range []string{"root", "parent"} {
		t.Run(failOn, func(t *testing.T) {
			base := resolvedTempDir(t)
			rootPath := filepath.Join(base, "archive")
			var synced []string
			dependencies := rootDeps{
				syncDir: func(directory *directory) error {
					synced = append(synced, directory.name)
					isRoot := directory.name == rootPath
					if (failOn == "root") == isRoot {
						return injected
					}
					return syncDirectory(directory)
				},
			}
			root, err := openRootWithDeps(rootPath, rootPath, dependencies)
			if !errors.Is(err, injected) {
				t.Fatalf("openRootWithDeps error = %v, want injected %s sync failure", err, failOn)
			}
			if root != nil {
				t.Fatal("failed root creation returned an open root")
			}
			assertMode(t, rootPath, 0o700)
			if failOn == "root" && !reflect.DeepEqual(synced, []string{rootPath}) {
				t.Fatalf("sync calls after root failure = %#v", synced)
			}
			if failOn == "parent" && !reflect.DeepEqual(synced, []string{rootPath, base}) {
				t.Fatalf("sync calls after parent failure = %#v", synced)
			}
		})
	}
}

func TestRootReopenRetriesRootAndParentSyncAfterCreationParentFailure(t *testing.T) {
	base := resolvedTempDir(t)
	rootPath := filepath.Join(base, "archive")
	injected := errors.New("injected initial parent sync failure")
	failParent := true
	var opens [][]string
	var current []string
	dependencies := rootDeps{
		syncDir: func(directory *directory) error {
			current = append(current, directory.name)
			if failParent && directory.name == base {
				return injected
			}
			return syncDirectory(directory)
		},
	}
	if root, err := openRootWithDeps(rootPath, rootPath, dependencies); !errors.Is(err, injected) || root != nil {
		t.Fatalf("initial open root = %v, error = %v, want nil and injected parent failure", root, err)
	}
	opens = append(opens, append([]string(nil), current...))
	current = nil
	failParent = false

	root, err := openRootWithDeps(rootPath, rootPath, dependencies)
	if err != nil {
		t.Fatalf("successful reopen did not repair durability: %v", err)
	}
	t.Cleanup(func() { _ = root.Close() })
	opens = append(opens, append([]string(nil), current...))
	want := [][]string{{rootPath, base}, {rootPath, base}}
	if !reflect.DeepEqual(opens, want) {
		t.Fatalf("open sync order = %#v, want root+parent on failed creation and successful reopen", opens)
	}
}

func TestDuplicateRootDescriptorUsesCloseOnExecAndStaysPinned(t *testing.T) {
	root, rootPath := newTestRoot(t)
	duplicate, err := root.Duplicate()
	if err != nil {
		t.Fatalf("Duplicate: %v", err)
	}
	defer func() { _ = duplicate.Close() }()
	assertCloseOnExec(t, duplicate)
	if duplicate.Fd() == root.dir.file.Fd() {
		t.Fatal("Duplicate returned the original descriptor instead of an independent descriptor")
	}

	movedPath := rootPath + "-moved"
	if err := os.Rename(rootPath, movedPath); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	fd, err := unix.Openat(int(duplicate.Fd()), "pinned-marker", unix.O_WRONLY|unix.O_CREAT|unix.O_EXCL|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0o600)
	if err != nil {
		t.Fatalf("write through duplicated descriptor: %v", err)
	}
	if err := unix.Close(fd); err != nil {
		t.Fatal(err)
	}
	assertPrivateFile(t, filepath.Join(movedPath, "pinned-marker"))
	if _, err := os.Lstat(filepath.Join(rootPath, "pinned-marker")); !os.IsNotExist(err) {
		t.Fatalf("duplicated descriptor escaped into replacement root: %v", err)
	}
}

func TestDuplicateRootDescriptorHasIndependentLifetime(t *testing.T) {
	root, _ := newTestRoot(t)
	duplicate, err := root.Duplicate()
	if err != nil {
		t.Fatal(err)
	}
	if err := root.Close(); err != nil {
		t.Fatal(err)
	}
	fd, err := unix.Openat(int(duplicate.Fd()), "after-root-close", unix.O_WRONLY|unix.O_CREAT|unix.O_EXCL|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0o600)
	if err != nil {
		t.Fatalf("duplicate did not survive original close: %v", err)
	}
	_ = unix.Close(fd)
	if err := duplicate.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := root.Duplicate(); err == nil {
		t.Fatal("Duplicate succeeded from a closed root")
	}
}

const testObjectPath = "objects/sha256/aa/bb/aabbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg.zst"

func resolvedTempDir(t *testing.T) string {
	t.Helper()
	resolved, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return resolved
}

func newTestRoot(t *testing.T) (*Root, string) {
	t.Helper()
	rootPath := filepath.Join(resolvedTempDir(t), "archive")
	root, err := openRoot(rootPath, rootPath)
	if err != nil {
		t.Fatalf("openRoot: %v", err)
	}
	t.Cleanup(func() { _ = root.Close() })
	return root, rootPath
}

func assertPrivateDir(t *testing.T, path string) {
	t.Helper()
	assertMode(t, path, 0o700)
	assertCurrentOwner(t, path)
}

func assertPrivateFile(t *testing.T, path string) {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	if !info.Mode().IsRegular() {
		t.Fatalf("%q mode = %v, want regular file", path, info.Mode())
	}
	assertMode(t, path, 0o600)
	assertCurrentOwner(t, path)
}

func assertMode(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode() & (os.ModePerm | os.ModeSetuid | os.ModeSetgid | os.ModeSticky); got != want {
		t.Fatalf("%q mode = %v, want %v", path, got, want)
	}
}

func assertCloseOnExec(t *testing.T, file *os.File) {
	t.Helper()
	flags, err := unix.FcntlInt(file.Fd(), unix.F_GETFD, 0)
	if err != nil {
		t.Fatalf("read descriptor flags for %q: %v", file.Name(), err)
	}
	if flags&unix.FD_CLOEXEC == 0 {
		t.Fatalf("descriptor for %q lacks FD_CLOEXEC", file.Name())
	}
}

func assertCurrentOwner(t *testing.T, path string) {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		t.Fatalf("%q stat has type %T", path, info.Sys())
	}
	if stat.Uid != uint32(os.Getuid()) {
		t.Fatalf("%q uid = %d, want %d", path, stat.Uid, os.Getuid())
	}
}
