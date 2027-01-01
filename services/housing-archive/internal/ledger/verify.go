package ledger

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"golang.org/x/sys/unix"
)

// OpenReadOnly opens an existing private ledger without creating the database,
// changing its journal mode, or initializing the schema. Ledger and present WAL
// and SHM entries are checked without following links before and after native
// SQLite opens them, then both SQLite consistency checks must pass.
func OpenReadOnly(root *privatefs.Root) (*DB, error) {
	return openReadOnly(root, false)
}

// OpenReadOnlyInert opens a checkpointed ledger with SQLite immutable=1. It
// refuses a non-empty WAL rather than reading a stale main-database snapshot.
func OpenReadOnlyInert(root *privatefs.Root) (*DB, error) {
	return openReadOnly(root, true)
}

func openReadOnly(root *privatefs.Root, inert bool) (_ *DB, resultErr error) {
	rootDir, err := duplicateRoot(root)
	if err != nil {
		return nil, err
	}
	rootFD := int(rootDir.Fd())
	if err := checkLedgerFiles(rootFD); err != nil {
		_ = rootDir.Close()
		return nil, err
	}
	if inert {
		if err := checkInertLedger(rootFD); err != nil {
			_ = rootDir.Close()
			return nil, err
		}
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
	query.Set("mode", "ro")
	if inert {
		query.Set("immutable", "1")
	}
	query.Set("_txlock", "deferred")
	query.Set("_foreign_keys", "on")
	query.Set("_busy_timeout", "5000")
	sqlDB, err = openSQLite("sqlite3", "file:"+ledgerName+"?"+query.Encode())
	if err != nil {
		return nil, fmt.Errorf("open read-only private SQLite ledger: %w", err)
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)
	closeOnError := func(err error) (*DB, error) { return nil, err }

	ctx := context.Background()
	if err := sqlDB.PingContext(ctx); err != nil {
		return closeOnError(fmt.Errorf("open read-only private SQLite connection: %w", err))
	}
	if err := checkLedgerFiles(rootFD); err != nil {
		return closeOnError(err)
	}
	conn, err := sqlDB.Conn(ctx)
	if err != nil {
		return closeOnError(fmt.Errorf("pin read-only private SQLite connection: %w", err))
	}
	defer func() { _ = conn.Close() }()
	for _, pragma := range []string{
		`PRAGMA foreign_keys = ON`,
		`PRAGMA busy_timeout = 5000`,
		`PRAGMA query_only = ON`,
	} {
		if _, err := conn.ExecContext(ctx, pragma); err != nil {
			return closeOnError(fmt.Errorf("configure read-only private SQLite connection: %w", err))
		}
	}
	if err := checkLedgerFiles(rootFD); err != nil {
		return closeOnError(err)
	}
	if err := conn.Close(); err != nil {
		return closeOnError(fmt.Errorf("release configuration connection: %w", err))
	}
	verified := &DB{DB: sqlDB, rootDir: rootDir, identity: identity, cwdOwned: true}
	if err := VerifyIntegrity(ctx, verified); err != nil {
		return closeOnError(err)
	}
	if err := checkLedgerFiles(rootFD); err != nil {
		return closeOnError(err)
	}
	return verified, nil
}

func checkInertLedger(rootFD int) error {
	var wal unix.Stat_t
	err := unix.Fstatat(rootFD, ledgerName+"-wal", &wal, unix.AT_SYMLINK_NOFOLLOW)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if wal.Size != 0 {
		return ErrLedgerNotReady
	}
	return nil
}

// VerifyIntegrity requires SQLite's complete integrity_check result to be ok
// and foreign_key_check to return no rows. It performs no repair or checkpoint.
func VerifyIntegrity(ctx context.Context, db *DB) error {
	if db == nil || db.DB == nil {
		return errors.New("private ledger is closed")
	}
	if err := db.checkLedgerFiles(); err != nil {
		return err
	}
	rows, err := db.QueryContext(ctx, `PRAGMA integrity_check`)
	if err != nil {
		return fmt.Errorf("run SQLite integrity_check: %w", err)
	}
	valid := false
	for rows.Next() {
		var result string
		if err := rows.Scan(&result); err != nil {
			_ = rows.Close()
			return fmt.Errorf("read SQLite integrity_check: %w", err)
		}
		if result != "ok" {
			_ = rows.Close()
			return errors.New("SQLite integrity_check failed")
		}
		if valid {
			_ = rows.Close()
			return errors.New("SQLite integrity_check returned multiple successful rows")
		}
		valid = true
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return fmt.Errorf("finish SQLite integrity_check: %w", err)
	}
	if !valid {
		return errors.New("SQLite integrity_check returned no result")
	}

	foreignRows, err := db.QueryContext(ctx, `PRAGMA foreign_key_check`)
	if err != nil {
		return fmt.Errorf("run SQLite foreign_key_check: %w", err)
	}
	if foreignRows.Next() {
		_ = foreignRows.Close()
		return errors.New("SQLite foreign_key_check failed")
	}
	if err := errors.Join(foreignRows.Err(), foreignRows.Close()); err != nil {
		return fmt.Errorf("finish SQLite foreign_key_check: %w", err)
	}
	return db.checkLedgerFiles()
}
