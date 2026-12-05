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

var errUnsafeLedger = errors.New("unsafe private ledger file")

// DB is a SQLite handle pinned to a private archive root descriptor. The root
// descriptor is duplicated by Open, so its lifetime does not depend on a caller
// leaving the privatefs.Root open.
type DB struct {
	*sql.DB
	rootDir *os.File
	vfs     *privateVFS
}

// Open creates or opens ledger.sqlite without following ledger or sidecar
// symlinks. SQLite uses only virtual ledger names resolved by a VFS relative to
// this duplicated root descriptor; diagnostic root paths never reach SQLite.
func Open(root *privatefs.Root) (_ *DB, resultErr error) {
	rootDir, err := root.Duplicate()
	if err != nil {
		return nil, err
	}
	rootFD := int(rootDir.Fd())
	var sqlDB *sql.DB
	var vfs *privateVFS
	defer func() {
		if resultErr == nil {
			return
		}
		if sqlDB != nil {
			_ = sqlDB.Close()
		}
		if vfs != nil {
			_ = vfs.close()
		}
		_ = rootDir.Close()
	}()

	if err := prepareLedger(rootFD); err != nil {
		return nil, err
	}
	if err := checkLedgerFiles(rootFD); err != nil {
		return nil, err
	}
	vfs, err = registerPrivateVFS(rootFD)
	if err != nil {
		return nil, err
	}

	ledgerURI := &url.URL{Scheme: "file", Path: "/" + ledgerName}
	query := ledgerURI.Query()
	query.Set("_txlock", "immediate")
	query.Set("_foreign_keys", "on")
	query.Set("_busy_timeout", "5000")
	query.Set("_secure_delete", "on")
	query.Set("_journal_mode", "wal")
	query.Set("vfs", vfs.name)
	ledgerURI.RawQuery = query.Encode()
	sqlDB, err = sql.Open("sqlite3", ledgerURI.String())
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
	// files. Recheck every present path before issuing schema statements.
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

	return &DB{DB: sqlDB, rootDir: rootDir, vfs: vfs}, nil
}

// WriteTx runs one BEGIN IMMEDIATE transaction. The mattn driver's _txlock
// setting makes BeginTx immediate; no deferred transaction can be upgraded into
// an unbounded writer wait. Files are checked while the write transaction is
// active as well as before and after it.
func (db *DB) WriteTx(ctx context.Context, fn func(*sql.Tx) error) error {
	if db == nil || db.DB == nil || fn == nil {
		return errors.New("invalid ledger write transaction")
	}
	if err := db.checkLedgerFiles(); err != nil {
		return err
	}
	rootFD := int(db.rootDir.Fd())
	if err := unix.Flock(rootFD, unix.LOCK_EX|unix.LOCK_NB); err != nil {
		return fmt.Errorf("private ledger writer busy: %w", err)
	}
	defer func() { _ = unix.Flock(rootFD, unix.LOCK_UN) }()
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

// Checkpoint checkpoints and truncates the WAL. An absent post-checkpoint WAL
// or SHM is valid; any present file must still pass the same private-file
// checks. No unsafe path is removed or repaired.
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

// Close closes SQLite before unregistering its VFS and releasing the
// duplicated root descriptor.
func (db *DB) Close() error {
	if db == nil {
		return nil
	}
	var err error
	if db.DB != nil {
		err = db.DB.Close()
	}
	if db.vfs != nil {
		if closeErr := db.vfs.close(); err == nil && closeErr != nil {
			err = closeErr
		}
		db.vfs = nil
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

	fd, err := unix.Openat(rootFD, ledgerName, unix.O_RDWR|unix.O_CREAT|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0o600)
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
	var pathStat unix.Stat_t
	err := unix.Fstatat(rootFD, name, &pathStat, unix.AT_SYMLINK_NOFOLLOW)
	if os.IsNotExist(err) && !required {
		return nil
	}
	if err != nil {
		return fmt.Errorf("inspect private ledger file %s: %w", name, err)
	}
	if err := requirePrivateLedgerStat(&pathStat); err != nil {
		return fmt.Errorf("%w: %s", errUnsafeLedger, name)
	}

	fd, err := unix.Openat(rootFD, name, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return fmt.Errorf("open private ledger file %s without following links: %w", name, err)
	}
	defer func() { _ = unix.Close(fd) }()
	var descriptorStat unix.Stat_t
	if err := unix.Fstat(fd, &descriptorStat); err != nil {
		return fmt.Errorf("inspect private ledger descriptor %s: %w", name, err)
	}
	if err := requirePrivateLedgerStat(&descriptorStat); err != nil {
		return fmt.Errorf("%w: %s", errUnsafeLedger, name)
	}
	if descriptorStat.Dev != pathStat.Dev || descriptorStat.Ino != pathStat.Ino {
		return fmt.Errorf("%w: %s changed during inspection", errUnsafeLedger, name)
	}
	return nil
}

func requirePrivateLedgerStat(stat *unix.Stat_t) error {
	if stat.Mode&unix.S_IFMT != unix.S_IFREG || stat.Mode&0o7777 != 0o600 || stat.Uid != uint32(os.Getuid()) {
		return errUnsafeLedger
	}
	return nil
}
