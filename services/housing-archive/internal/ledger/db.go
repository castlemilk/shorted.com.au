// Package ledger owns the archive's private, one-writer SQLite ledger.
package ledger

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"net/url"
	"os"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	_ "github.com/mattn/go-sqlite3"
	"golang.org/x/sys/unix"
)

const ledgerName = "ledger.sqlite"

//go:embed schema.sql
var schemaSQL string

var (
	errUnsafeLedger = errors.New("unsafe private ledger file")
	// ErrLedgerNotFound reports an absent existing-ledger read-only open.
	ErrLedgerNotFound = errors.New("private archive ledger not found")
	// ErrLedgerNotReady refuses an immutable read that could ignore committed WAL data.
	ErrLedgerNotReady = errors.New("private archive ledger requires checkpoint")
)

var (
	duplicateRoot = (*privatefs.Root).Duplicate
	openSQLite    = sql.Open
	openLedgerAt  = unix.Openat
)

// DB is a native SQLite handle using the relative ledgerName. While open, the
// guarded process cwd is the pinned private root. rootDir remains a duplicated
// descriptor owned by this handle; it is never used for flock exclusion.
type DB struct {
	*sql.DB
	rootDir  *os.File
	identity fileIdentity
	cwdOwned bool
}

// Open creates or opens ledger.sqlite through native SQLite. Entry is
// serialized with other ledger opens/closes, and the pinned root becomes process
// cwd before SQLite starts. Relative native opens therefore remain in that
// directory through root rename/replacement, including WAL and SHM operations.
func Open(root *privatefs.Root) (*DB, error) {
	return open(root, false)
}

// OpenExisting opens a read-write ledger only when its main file already
// exists. It retains ordinary WAL/schema behavior but never creates a ledger.
func OpenExisting(root *privatefs.Root) (*DB, error) {
	return open(root, true)
}

func open(root *privatefs.Root, requireExisting bool) (_ *DB, resultErr error) {
	rootDir, err := duplicateRoot(root)
	if err != nil {
		return nil, err
	}
	rootFD := int(rootDir.Fd())
	if requireExisting {
		if err := checkLedgerFiles(rootFD); err != nil {
			_ = rootDir.Close()
			return nil, err
		}
	}
	if err := prepareLedger(rootFD); err != nil {
		_ = rootDir.Close()
		return nil, err
	}
	if err := checkLedgerFiles(rootFD); err != nil {
		_ = rootDir.Close()
		return nil, err
	}

	ledgerCWD.mu.Lock()
	defer ledgerCWD.mu.Unlock()
	identity, err := ledgerCWD.enterLocked(rootDir)
	if err != nil {
		_ = rootDir.Close()
		return nil, err
	}
	var sqlDB *sql.DB
	defer func() {
		if resultErr == nil {
			return
		}
		if sqlDB != nil {
			_ = sqlDB.Close()
		}
		resultErr = unwindFailedOpen(identity, rootDir, resultErr)
	}()

	query := make(url.Values)
	query.Set("_txlock", "immediate")
	query.Set("_foreign_keys", "on")
	query.Set("_busy_timeout", "5000")
	query.Set("_secure_delete", "on")
	query.Set("_journal_mode", "wal")
	sqlDB, err = openSQLite("sqlite3", ledgerName+"?"+query.Encode())
	if err != nil {
		return nil, fmt.Errorf("open private SQLite ledger: %w", err)
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)
	closeOnError := func(err error) (*DB, error) { return nil, err }

	ctx := context.Background()
	if err := sqlDB.PingContext(ctx); err != nil {
		return closeOnError(fmt.Errorf("open private SQLite connection: %w", err))
	}
	// Ping is the first point at which the driver can create its journal/WAL
	// files. Recheck entries without opening or closing files SQLite may lock.
	if err := checkLedgerFiles(rootFD); err != nil {
		return closeOnError(err)
	}

	conn, err := sqlDB.Conn(ctx)
	if err != nil {
		return closeOnError(fmt.Errorf("pin private SQLite connection: %w", err))
	}
	defer func() { _ = conn.Close() }()
	if _, err := conn.ExecContext(ctx, `PRAGMA foreign_keys = ON`); err != nil {
		return closeOnError(fmt.Errorf("enable SQLite foreign keys: %w", err))
	}
	if _, err := conn.ExecContext(ctx, `PRAGMA busy_timeout = 5000`); err != nil {
		return closeOnError(fmt.Errorf("set SQLite busy timeout: %w", err))
	}
	if _, err := conn.ExecContext(ctx, `PRAGMA secure_delete = ON`); err != nil {
		return closeOnError(fmt.Errorf("enable SQLite secure delete: %w", err))
	}
	var journalMode string
	if err := conn.QueryRowContext(ctx, `PRAGMA journal_mode = WAL`).Scan(&journalMode); err != nil {
		return closeOnError(fmt.Errorf("enable SQLite WAL: %w", err))
	}
	if err := checkLedgerFiles(rootFD); err != nil {
		return closeOnError(err)
	}
	if _, err := conn.ExecContext(ctx, schemaSQL); err != nil {
		return closeOnError(fmt.Errorf("initialize private SQLite schema: %w", err))
	}
	if err := verifyPragmas(ctx, conn); err != nil {
		return closeOnError(err)
	}
	if err := checkLedgerFiles(rootFD); err != nil {
		return closeOnError(err)
	}

	return &DB{DB: sqlDB, rootDir: rootDir, identity: identity, cwdOwned: true}, nil
}

// unwindFailedOpen requires ledgerCWD.mu. Retry a transient restore failure
// once. Persistent failure transfers the open root to cwdLifecycle, which owns
// the next retry; the root is never closed while cwd still depends on it.
func unwindFailedOpen(identity fileIdentity, rootDir *os.File, openErr error) error {
	released, leaveErr := ledgerCWD.leaveLocked(identity)
	if !released {
		var retryErr error
		released, retryErr = ledgerCWD.leaveLocked(identity)
		leaveErr = errors.Join(leaveErr, retryErr)
		if !released {
			ledgerCWD.failedRoot = rootDir
			ledgerCWD.cleanupOnly = true
			return errors.Join(openErr, leaveErr)
		}
	}
	return errors.Join(openErr, leaveErr, rootDir.Close())
}

// WriteTx runs one BEGIN IMMEDIATE transaction. Native SQLite owns all database,
// WAL and SHM locking. Files are checked with fstatat while the transaction is
// active, never by opening and closing a main database or SHM file.
func (db *DB) WriteTx(ctx context.Context, fn func(*sql.Tx) error) error {
	if db == nil || db.DB == nil || fn == nil {
		return errors.New("invalid ledger write transaction")
	}
	if err := db.checkLedgerFiles(); err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin immediate ledger write: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	if err := db.checkLedgerFiles(); err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		return err
	}
	if err := db.checkLedgerFiles(); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit ledger write: %w", err)
	}
	return db.checkLedgerFiles()
}

// Checkpoint checkpoints and truncates the WAL using native SQLite. An absent
// post-checkpoint WAL/SHM is valid; any present file must pass fstatat checks.
func (db *DB) Checkpoint(ctx context.Context) error {
	if db == nil || db.DB == nil {
		return errors.New("invalid ledger checkpoint")
	}
	if err := db.checkLedgerFiles(); err != nil {
		return err
	}
	var busy, logFrames, checkpointed int
	if err := db.QueryRowContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`).Scan(&busy, &logFrames, &checkpointed); err != nil {
		return fmt.Errorf("checkpoint private ledger: %w", err)
	}
	if busy != 0 {
		return errors.New("private ledger checkpoint busy")
	}
	return db.checkLedgerFiles()
}

// Close serializes with entry/other closes. Closing a shared-Root sibling does
// not restore cwd; only the last handle restores the saved prior directory.
func (db *DB) Close() error {
	if db == nil {
		return nil
	}
	ledgerCWD.mu.Lock()
	defer ledgerCWD.mu.Unlock()
	var err error
	if db.DB != nil {
		err = db.DB.Close()
		db.DB = nil
	}
	if db.cwdOwned {
		released, closeErr := ledgerCWD.leaveLocked(db.identity)
		if released {
			db.cwdOwned = false
		}
		if closeErr != nil {
			err = errors.Join(err, closeErr)
		}
		if !released {
			return err
		}
	}
	if db.rootDir != nil {
		if closeErr := db.rootDir.Close(); err == nil && closeErr != nil {
			err = closeErr
		}
		db.rootDir = nil
	}
	return err
}

func verifyPragmas(ctx context.Context, conn *sql.Conn) error {
	for _, pragma := range []string{"foreign_keys", "secure_delete"} {
		var enabled int
		if err := conn.QueryRowContext(ctx, `PRAGMA `+pragma).Scan(&enabled); err != nil {
			return fmt.Errorf("verify SQLite %s: %w", pragma, err)
		}
		if enabled != 1 {
			return fmt.Errorf("SQLite %s is not enabled", pragma)
		}
	}
	var busyTimeout int
	if err := conn.QueryRowContext(ctx, `PRAGMA busy_timeout`).Scan(&busyTimeout); err != nil {
		return fmt.Errorf("verify SQLite busy timeout: %w", err)
	}
	if busyTimeout != 5000 {
		return fmt.Errorf("SQLite busy timeout = %d, want 5000", busyTimeout)
	}
	var journalMode string
	if err := conn.QueryRowContext(ctx, `PRAGMA journal_mode`).Scan(&journalMode); err != nil {
		return fmt.Errorf("verify SQLite journal mode: %w", err)
	}
	if journalMode != "wal" {
		return fmt.Errorf("SQLite journal mode = %q, want wal", journalMode)
	}
	return nil
}

func prepareLedger(rootFD int) error {
	// Check sidecars even when the main ledger does not exist yet. Otherwise a
	// fresh open could create a database and only then discover a hostile WAL.
	if err := checkLedgerFilesAt(rootFD, false); err != nil {
		return err
	}
	var before unix.Stat_t
	statErr := unix.Fstatat(rootFD, ledgerName, &before, unix.AT_SYMLINK_NOFOLLOW)
	created := os.IsNotExist(statErr)
	if statErr != nil && !created {
		return fmt.Errorf("inspect private ledger: %w", statErr)
	}
	if !created {
		return requirePrivateLedgerStat(&before)
	}

	fd, err := openLedgerAt(rootFD, ledgerName, unix.O_RDWR|unix.O_CREAT|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0o600)
	if err != nil {
		return fmt.Errorf("open private ledger without following links: %w", err)
	}
	file := os.NewFile(uintptr(fd), ledgerName)
	if file == nil {
		_ = unix.Close(fd)
		return errors.New("wrap private ledger descriptor")
	}
	defer func() { _ = file.Close() }()
	if created {
		if err := unix.Fchmod(fd, 0o600); err != nil {
			return fmt.Errorf("set new private ledger mode: %w", err)
		}
	}
	var stat unix.Stat_t
	if err := unix.Fstat(fd, &stat); err != nil {
		return fmt.Errorf("inspect private ledger descriptor: %w", err)
	}
	if err := requirePrivateLedgerStat(&stat); err != nil {
		return err
	}
	return nil
}

func (db *DB) checkLedgerFiles() error {
	if db == nil || db.rootDir == nil {
		return errors.New("private ledger is closed")
	}
	return checkLedgerFiles(int(db.rootDir.Fd()))
}

func checkLedgerFiles(rootFD int) error {
	return checkLedgerFilesAt(rootFD, true)
}

func checkLedgerFilesAt(rootFD int, ledgerRequired bool) error {
	for _, name := range []string{ledgerName, ledgerName + "-wal", ledgerName + "-shm"} {
		required := ledgerRequired && name == ledgerName
		if err := checkLedgerFile(rootFD, name, required); err != nil {
			return err
		}
	}
	return nil
}

func checkLedgerFile(rootFD int, name string, required bool) error {
	var stat unix.Stat_t
	err := unix.Fstatat(rootFD, name, &stat, unix.AT_SYMLINK_NOFOLLOW)
	if os.IsNotExist(err) && !required {
		return nil
	}
	if os.IsNotExist(err) && name == ledgerName {
		return ErrLedgerNotFound
	}
	if err != nil {
		return fmt.Errorf("inspect private ledger file %s: %w", name, err)
	}
	if err := requirePrivateLedgerStat(&stat); err != nil {
		return fmt.Errorf("%w: %s", errUnsafeLedger, name)
	}
	return nil
}

func requirePrivateLedgerStat(stat *unix.Stat_t) error {
	if stat.Mode&unix.S_IFMT != unix.S_IFREG || stat.Mode&0o7777 != 0o600 || stat.Uid != uint32(os.Getuid()) {
		return errUnsafeLedger
	}
	return nil
}
