package ledger

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/sys/unix"
)

func TestVerifyReadOnlyRunsIntegrityAndForeignKeyChecks(t *testing.T) {
	t.Run("valid ledger and absent checkpointed sidecars", func(t *testing.T) {
		db, root, rootPath := newTestLedger(t)
		if err := db.Checkpoint(context.Background()); err != nil {
			t.Fatal(err)
		}
		if err := db.Close(); err != nil {
			t.Fatal(err)
		}
		for _, name := range []string{ledgerName + "-wal", ledgerName + "-shm"} {
			if err := os.Remove(filepath.Join(rootPath, name)); err != nil && !os.IsNotExist(err) {
				t.Fatal(err)
			}
		}
		verified, err := OpenReadOnly(root)
		if err != nil {
			t.Fatalf("OpenReadOnly with absent sidecars: %v", err)
		}
		defer func() { _ = verified.Close() }()
		if err := VerifyIntegrity(context.Background(), verified); err != nil {
			t.Fatalf("VerifyIntegrity: %v", err)
		}
		var readOnly int
		if err := verified.QueryRow(`PRAGMA query_only`).Scan(&readOnly); err != nil {
			t.Fatal(err)
		}
		if readOnly != 1 {
			t.Fatalf("query_only = %d, want 1", readOnly)
		}
		if _, err := verified.Exec(`CREATE TABLE verification_must_not_write (id INTEGER)`); err == nil {
			t.Fatal("read-only verifier created a table")
		}
	})

	t.Run("integrity check failure", func(t *testing.T) {
		db, root, rootPath := newTestLedger(t)
		if err := db.Close(); err != nil {
			t.Fatal(err)
		}
		for _, name := range []string{ledgerName + "-wal", ledgerName + "-shm"} {
			_ = os.Remove(filepath.Join(rootPath, name))
		}
		if err := os.WriteFile(filepath.Join(rootPath, ledgerName), []byte("not a sqlite database"), 0o600); err != nil {
			t.Fatal(err)
		}
		verified, err := OpenReadOnly(root)
		if err == nil {
			_ = verified.Close()
			t.Fatal("OpenReadOnly accepted a malformed SQLite ledger")
		}
	})

	t.Run("foreign key check failure", func(t *testing.T) {
		db, root, _ := newTestLedger(t)
		if _, err := db.Exec(`PRAGMA foreign_keys = OFF`); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO explorations (
			exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects,
			navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
			exploration_bytes, completion_revision, fencing_revision, created_at_unix_ms
		) VALUES ('verification-fk', '[]', 1, 0, 0, 0, 1, 1, 1, 0, 0, 1)`); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO exploration_targets (
			exploration_id, target_id, photos_expected, floorplan_expected
		) VALUES ('verification-fk', 'missing-target', 0, 0)`); err != nil {
			t.Fatal(err)
		}
		verified, err := OpenReadOnly(root)
		if err == nil {
			_ = verified.Close()
			t.Fatal("OpenReadOnly accepted a foreign_key_check violation")
		}
	})
}

func TestVerifyReadOnlyRejectsUnsafeLedgerAndSidecarsBeforeSQLiteOpen(t *testing.T) {
	for _, name := range []string{ledgerName, ledgerName + "-wal", ledgerName + "-shm"} {
		for _, kind := range []string{"symlink", "directory", "wrong-mode"} {
			t.Run(name+"/"+kind, func(t *testing.T) {
				db, root, rootPath := newTestLedger(t)
				if err := db.Close(); err != nil {
					t.Fatal(err)
				}
				for _, sidecar := range []string{ledgerName + "-wal", ledgerName + "-shm"} {
					if err := os.Remove(filepath.Join(rootPath, sidecar)); err != nil && !os.IsNotExist(err) {
						t.Fatal(err)
					}
				}
				path := filepath.Join(rootPath, name)
				switch kind {
				case "symlink":
					if name == ledgerName {
						if err := os.Remove(path); err != nil {
							t.Fatal(err)
						}
					}
					target := filepath.Join(t.TempDir(), "must-not-be-opened")
					if err := os.WriteFile(target, []byte("unchanged"), 0o600); err != nil {
						t.Fatal(err)
					}
					if err := os.Symlink(target, path); err != nil {
						t.Fatal(err)
					}
				case "directory":
					if name == ledgerName {
						if err := os.Remove(path); err != nil {
							t.Fatal(err)
						}
					}
					if err := os.Mkdir(path, 0o700); err != nil {
						t.Fatal(err)
					}
				case "wrong-mode":
					if name != ledgerName {
						if err := os.WriteFile(path, nil, 0o600); err != nil {
							t.Fatal(err)
						}
					}
					if err := os.Chmod(path, 0o644); err != nil {
						t.Fatal(err)
					}
				}

				opened := false
				originalOpenSQLite := openSQLite
				openSQLite = func(driverName, dataSourceName string) (*sql.DB, error) {
					opened = true
					return originalOpenSQLite(driverName, dataSourceName)
				}
				defer func() { openSQLite = originalOpenSQLite }()
				verified, err := OpenReadOnly(root)
				if err == nil {
					_ = verified.Close()
					t.Fatal("OpenReadOnly accepted an unsafe ledger file")
				}
				if opened {
					t.Fatal("SQLite open was attempted after unsafe no-follow stat rejection")
				}
			})
		}
	}
}

func TestVerifyLedgerStatRejectsWrongOwnerAndNonRegularWithoutOpen(t *testing.T) {
	for _, test := range []struct {
		name string
		stat unix.Stat_t
	}{
		{name: "wrong owner", stat: unix.Stat_t{Mode: unix.S_IFREG | 0o600, Uid: uint32(os.Getuid()) + 1}},
		{name: "fifo", stat: unix.Stat_t{Mode: unix.S_IFIFO | 0o600, Uid: uint32(os.Getuid())}},
		{name: "symlink", stat: unix.Stat_t{Mode: unix.S_IFLNK | 0o600, Uid: uint32(os.Getuid())}},
		{name: "group readable", stat: unix.Stat_t{Mode: unix.S_IFREG | 0o640, Uid: uint32(os.Getuid())}},
	} {
		t.Run(test.name, func(t *testing.T) {
			if err := requirePrivateLedgerStat(&test.stat); !errors.Is(err, errUnsafeLedger) {
				t.Fatalf("requirePrivateLedgerStat error = %v, want errUnsafeLedger", err)
			}
		})
	}
}

func TestOpenReadOnlyInertRejectsUncheckpointedWALWithoutChangingIt(t *testing.T) {
	db, root, rootPath := newTestLedger(t)
	if _, err := db.Exec(`INSERT INTO explorations (
		exploration_id, allowed_media_hosts_json, detail_bytes, max_redirects,
		navigation_timeout_ms, invocation_timeout_ms, media_bytes, max_discovered_entries,
		exploration_bytes, created_at_unix_ms
	) VALUES ('inert-wal', '[]', 1, 0, 0, 0, 1, 1, 1, 1)`); err != nil {
		t.Fatal(err)
	}
	walPath := filepath.Join(rootPath, ledgerName+"-wal")
	before, err := os.ReadFile(walPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(before) == 0 {
		t.Fatal("test setup did not leave a non-empty WAL")
	}
	verified, err := OpenReadOnlyInert(root)
	if !errors.Is(err, ErrLedgerNotReady) {
		if verified != nil {
			_ = verified.Close()
		}
		t.Fatalf("OpenReadOnlyInert with WAL error = %v, want ErrLedgerNotReady", err)
	}
	after, err := os.ReadFile(walPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("inert read changed the non-checkpointed WAL")
	}
}

func TestOpenReadOnlyInertMissingLedgerReturnsNotFound(t *testing.T) {
	rootPath := newPrivateRootPath(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	verified, err := OpenReadOnlyInert(root)
	if !errors.Is(err, ErrLedgerNotFound) {
		if verified != nil {
			_ = verified.Close()
		}
		t.Fatalf("OpenReadOnlyInert missing ledger error = %v, want ErrLedgerNotFound", err)
	}
	if _, statErr := os.Lstat(filepath.Join(rootPath, ledgerName)); !os.IsNotExist(statErr) {
		t.Fatalf("missing ledger was created: %v", statErr)
	}
}

func TestVerifyReadOnlyMissingLedgerDoesNotCreateOne(t *testing.T) {
	rootPath := newPrivateRootPath(t)
	root, err := openTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = root.Close() }()
	verified, err := OpenReadOnly(root)
	if err == nil {
		_ = verified.Close()
		t.Fatal("OpenReadOnly created a missing ledger")
	}
	if _, statErr := os.Lstat(filepath.Join(rootPath, ledgerName)); !os.IsNotExist(statErr) {
		t.Fatalf("missing ledger was created or unexpectedly statted: %v", statErr)
	}
}
