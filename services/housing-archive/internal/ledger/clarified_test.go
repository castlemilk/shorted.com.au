package ledger

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"errors"
	"io"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"golang.org/x/sys/unix"
)

func TestOpenExistingLedgerDoesNotReleaseActiveSiblingLocks(t *testing.T) {
	rootPath := newPrivateRootPath(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	writerA, err := Open(root)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = writerA.Close() }()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestLedgerNativeLockHelperProcess$")
	cmd.Env = append(os.Environ(), "SHORTARCHIVE_LEDGER_HELPER=1", "SHORTARCHIVE_LEDGER_ROOT="+rootPath)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = stdin.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	}()
	reader := bufio.NewReader(stdout)
	line, err := reader.ReadString('\n')
	if err != nil || strings.TrimSpace(line) != "ready" {
		t.Fatalf("helper ready = %q, %v; stderr=%s", line, err, stderr.String())
	}
	probe := func(want string) {
		t.Helper()
		if _, err := io.WriteString(stdin, "begin\n"); err != nil {
			t.Fatal(err)
		}
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("helper probe: %v; stderr=%s", err, stderr.String())
		}
		if got := strings.TrimSpace(line); got != want {
			t.Errorf("helper BEGIN IMMEDIATE = %q, want %q; stderr=%s", got, want, stderr.String())
		}
	}

	txA, err := writerA.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := txA.Exec(`INSERT INTO targets (
		target_id, source, listing_id, requested_url, canonical_url, active, expect_photos, expect_floorplan
	) VALUES ('active-writer-a', 'rea', 'active-writer-a', 'private', 'private', 1, 1, 0)`); err != nil {
		t.Fatal(err)
	}
	probe("busy")
	writerB, err := Open(root)
	if err != nil {
		t.Fatalf("sibling Open while A active: %v", err)
	}
	defer func() { _ = writerB.Close() }()
	probe("busy")
	if err := txA.Commit(); err != nil {
		t.Fatal(err)
	}
	probe("acquired")
	_ = stdin.Close()
	if err := cmd.Wait(); err != nil {
		t.Fatalf("helper exit: %v; stderr=%s", err, stderr.String())
	}
}

func TestOpenExistingLedgerPreparationIsMetadataOnly(t *testing.T) {
	rootPath := newPrivateRootPath(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	first, err := Open(root)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = first.Close() }()

	originalOpen := openLedgerAt
	calls := 0
	openLedgerAt = func(fd int, name string, flags int, mode uint32) (int, error) {
		calls++
		return unix.Openat(fd, name, flags, mode)
	}
	defer func() { openLedgerAt = originalOpen }()
	second, err := Open(root)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = second.Close() }()
	if calls != 0 {
		t.Fatalf("existing ledger preparation performed %d Openat/close cycles, want 0", calls)
	}
}

func TestOpenFailureRetriesRestoreAndClosesOwnership(t *testing.T) {
	originalCWD, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	badPath := newPrivateRootPath(t)
	badRoot, err := openTestRoot(badPath, badPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = badRoot.Close() }()
	goodPath := newPrivateRootPath(t)
	goodRoot, err := openTestRoot(goodPath, goodPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = goodRoot.Close() }()

	originalDuplicate := duplicateRoot
	duplicatedFD := -1
	duplicateRoot = func(root *privatefs.Root) (*os.File, error) {
		file, err := root.Duplicate()
		if err == nil {
			duplicatedFD = int(file.Fd())
		}
		return file, err
	}
	defer func() { duplicateRoot = originalDuplicate }()
	originalOpenSQLite := openSQLite
	injectedOpen := errors.New("injected post-entry SQLite failure")
	previousFD := -1
	openSQLite = func(string, string) (*sql.DB, error) {
		previousFD = int(ledgerCWD.previous.Fd())
		return nil, injectedOpen
	}
	defer func() { openSQLite = originalOpenSQLite }()
	restoreFailure := errors.New("injected one-time restore failure")
	failures := 1
	ledgerCWD.chdir = func(fd int) error {
		if fd == previousFD && failures > 0 {
			failures--
			return restoreFailure
		}
		return unix.Fchdir(fd)
	}
	defer func() { ledgerCWD.chdir = nil }()

	if db, err := Open(badRoot); !errors.Is(err, injectedOpen) || db != nil {
		t.Fatalf("Open error = %v, db=%v, want injected failure", err, db)
	}
	if failures != 0 {
		t.Fatal("one-time restore failure was not exercised")
	}
	if cwd, err := os.Getwd(); err != nil || cwd != originalCWD {
		t.Fatalf("cwd after retry = %q, %v; want %q", cwd, err, originalCWD)
	}
	if ledgerCWD.refs != 0 || ledgerCWD.previous != nil || ledgerCWD.failedRoot != nil || ledgerCWD.cleanupOnly {
		t.Fatalf("failed open retained ownership: refs=%d previous=%p failedRoot=%p cleanupOnly=%v", ledgerCWD.refs, ledgerCWD.previous, ledgerCWD.failedRoot, ledgerCWD.cleanupOnly)
	}
	var stat unix.Stat_t
	if err := unix.Fstat(duplicatedFD, &stat); !errors.Is(err, unix.EBADF) {
		t.Fatalf("failed-open root descriptor close = %v, want EBADF", err)
	}
	if err := unix.Fstat(previousFD, &stat); !errors.Is(err, unix.EBADF) {
		t.Fatalf("previous cwd descriptor close = %v, want EBADF", err)
	}

	openSQLite = originalOpenSQLite
	ledgerCWD.chdir = nil
	db, err := Open(goodRoot)
	if err != nil {
		t.Fatalf("different root after cleanup retry: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestCloseAfterPreviousCloseErrorReleasesOwnership(t *testing.T) {
	originalCWD, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	rootPath := newPrivateRootPath(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	db, err := Open(root)
	if err != nil {
		t.Fatal(err)
	}
	previous := ledgerCWD.previous
	previousFD := int(previous.Fd())
	rootFD := int(db.rootDir.Fd())
	injectedClose := errors.New("injected previous descriptor close failure")
	ledgerCWD.closeFile = func(file *os.File) error {
		if file == previous {
			closeErr := file.Close()
			return errors.Join(closeErr, injectedClose)
		}
		return file.Close()
	}
	defer func() { ledgerCWD.closeFile = nil }()
	if err := db.Close(); !errors.Is(err, injectedClose) {
		t.Fatalf("Close error = %v, want injected previous close failure", err)
	}
	if cwd, err := os.Getwd(); err != nil || cwd != originalCWD {
		t.Fatalf("cwd after restored close error = %q, %v; want %q", cwd, err, originalCWD)
	}
	if db.cwdOwned || db.rootDir != nil || ledgerCWD.refs != 0 || ledgerCWD.previous != nil {
		t.Fatalf("close retained ownership: cwdOwned=%v root=%p refs=%d previous=%p", db.cwdOwned, db.rootDir, ledgerCWD.refs, ledgerCWD.previous)
	}
	var stat unix.Stat_t
	if err := unix.Fstat(rootFD, &stat); !errors.Is(err, unix.EBADF) {
		t.Fatalf("root descriptor close = %v, want EBADF", err)
	}
	if err := unix.Fstat(previousFD, &stat); !errors.Is(err, unix.EBADF) {
		t.Fatalf("previous descriptor close = %v, want EBADF", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("repeat Close: %v", err)
	}

	otherRootPath := newPrivateRootPath(t)
	otherRoot, err := openTestRoot(otherRootPath, otherRootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = otherRoot.Close() }()
	other, err := Open(otherRoot)
	if err != nil {
		t.Fatalf("open after previous close failure: %v", err)
	}
	if err := other.Close(); err != nil {
		t.Fatal(err)
	}
}
