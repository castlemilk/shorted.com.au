package browser

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"sync"
)

const (
	crawlLockDirEnv         = "HOUSING_CRAWL_LOCKDIR"
	crawlLockDirName        = ".shorted-housing-crawl.lockdir"
	archiveLockPIDName      = "pid"
	archiveLockIdentityName = "identity.json"
)

var (
	// ErrArchiveLockBusy reports a live holder, including a parent or child.
	// The archive has no inherited-lock passthrough mode.
	ErrArchiveLockBusy = errors.New("archive_lock_busy")
	// ErrArchiveLockUnknown refuses stale recovery when complete process-start
	// identity is absent, malformed, inconsistent or cannot be inspected.
	ErrArchiveLockUnknown = errors.New("archive_lock_unknown")
)

// ArchiveLock participates in the collector's atomic mkdir/pid protocol while
// adding process-start and boot identity for safe stale recovery. ParentPID is
// recorded only to make the no-passthrough configuration explicit.
type ArchiveLock struct {
	Dir       string
	PID       int
	ParentPID int
	Inspector ProcessInspector

	mu       sync.Mutex
	owned    bool
	identity ProcessIdentity
}

// NewArchiveLock constructs an independent acquirer for this process.
func NewArchiveLock(dir string) *ArchiveLock {
	if dir == "" {
		dir = DefaultArchiveLockDir()
	}
	return &ArchiveLock{
		Dir: dir, PID: os.Getpid(), ParentPID: os.Getppid(), Inspector: SystemProcessInspector{},
	}
}

// DefaultArchiveLockDir matches the existing housing collector lock location.
func DefaultArchiveLockDir() string {
	if dir := os.Getenv(crawlLockDirEnv); dir != "" {
		return dir
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, crawlLockDirName)
}

// Owned reports whether this acquirer completed its own mkdir/pid/identity
// acquisition and has not released or lost that ownership.
func (lock *ArchiveLock) Owned() bool {
	if lock == nil {
		return false
	}
	lock.mu.Lock()
	defer lock.mu.Unlock()
	return lock.owned
}

// Acquire takes the lock without waiting. A live holder is always busy; stale
// recovery is permitted only after comparing the complete recorded identity.
func (lock *ArchiveLock) Acquire(ctx context.Context) error {
	if lock == nil {
		return ErrArchiveLockUnknown
	}
	lock.mu.Lock()
	defer lock.mu.Unlock()
	if lock.owned {
		return nil
	}
	if lock.Dir == "" || lock.PID <= 0 || lock.Inspector == nil {
		return ErrArchiveLockUnknown
	}
	if err := ctx.Err(); err != nil {
		return ErrArchiveLockUnknown
	}
	current, found, err := lock.Inspector.InspectProcess(ctx, lock.PID)
	if err != nil || !found || !validLockIdentity(current) || current.PID != lock.PID {
		return ErrArchiveLockUnknown
	}

	acquired, err := lock.mkdirOwn(current)
	if err != nil {
		return ErrArchiveLockUnknown
	}
	if acquired {
		lock.owned = true
		lock.identity = current
		return nil
	}

	record, err := readArchiveLockRecord(lock.Dir)
	if err != nil {
		// The legacy collector writes only pid. A live legacy holder is still
		// busy, but the missing start identity makes stale recovery impossible.
		if errors.Is(err, fs.ErrNotExist) {
			if pid, pidErr := readArchiveLockPID(lock.Dir); pidErr == nil {
				identity, found, inspectErr := lock.Inspector.InspectProcess(ctx, pid)
				if inspectErr == nil && found && validLockIdentity(identity) && identity.PID == pid {
					return ErrArchiveLockBusy
				}
			}
		}
		return ErrArchiveLockUnknown
	}
	identity, found, inspectErr := lock.Inspector.InspectProcess(ctx, record.PID)
	if inspectErr != nil {
		return ErrArchiveLockUnknown
	}
	if found && validLockIdentity(identity) && identity == record.ProcessIdentity {
		return ErrArchiveLockBusy
	}
	// A missing process, reused PID or changed boot identity makes the complete
	// recorded holder stale. PID liveness by itself is never sufficient.
	if found && !validLockIdentity(identity) {
		return ErrArchiveLockUnknown
	}
	if err := lock.reclaim(record); err != nil {
		return ErrArchiveLockUnknown
	}
	acquired, err = lock.mkdirOwn(current)
	if err != nil || !acquired {
		return ErrArchiveLockUnknown
	}
	lock.owned = true
	lock.identity = current
	return nil
}

func validLockIdentity(identity ProcessIdentity) bool {
	return identity.PID > 0 && identity.ProcessStart > 0 && identity.BootID != ""
}

type archiveLockRecord struct {
	ProcessIdentity
}

func (lock *ArchiveLock) mkdirOwn(identity ProcessIdentity) (bool, error) {
	if err := os.Mkdir(lock.Dir, 0o755); err != nil {
		if errors.Is(err, fs.ErrExist) {
			return false, nil
		}
		return false, err
	}
	cleanup := func() {
		_ = os.Remove(filepath.Join(lock.Dir, archiveLockIdentityName))
		_ = os.Remove(filepath.Join(lock.Dir, archiveLockPIDName))
		_ = os.Remove(lock.Dir)
	}
	if err := os.WriteFile(filepath.Join(lock.Dir, archiveLockPIDName), []byte(strconv.Itoa(identity.PID)+"\n"), 0o644); err != nil {
		cleanup()
		return false, err
	}
	encoded, err := json.Marshal(archiveLockRecord{ProcessIdentity: identity})
	if err != nil {
		cleanup()
		return false, err
	}
	if err := os.WriteFile(filepath.Join(lock.Dir, archiveLockIdentityName), encoded, 0o644); err != nil {
		cleanup()
		return false, err
	}
	return true, nil
}

func readArchiveLockPID(dir string) (int, error) {
	pidBytes, err := os.ReadFile(filepath.Join(dir, archiveLockPIDName))
	if err != nil {
		return 0, err
	}
	// Match the collector's tr -dc '0-9' PID representation.
	digits := make([]byte, 0, len(pidBytes))
	for _, char := range pidBytes {
		if char >= '0' && char <= '9' {
			digits = append(digits, char)
		}
	}
	if len(digits) == 0 {
		return 0, ErrArchiveLockUnknown
	}
	pid, err := strconv.Atoi(string(digits))
	if err != nil || pid <= 0 {
		return 0, ErrArchiveLockUnknown
	}
	return pid, nil
}

func readArchiveLockRecord(dir string) (archiveLockRecord, error) {
	pid, err := readArchiveLockPID(dir)
	if err != nil {
		return archiveLockRecord{}, err
	}
	identityBytes, err := os.ReadFile(filepath.Join(dir, archiveLockIdentityName))
	if err != nil {
		return archiveLockRecord{}, err
	}
	var record archiveLockRecord
	if err := json.Unmarshal(identityBytes, &record); err != nil {
		return archiveLockRecord{}, err
	}
	if record.PID != pid || !validLockIdentity(record.ProcessIdentity) {
		return archiveLockRecord{}, ErrArchiveLockUnknown
	}
	return record, nil
}

func (lock *ArchiveLock) reclaim(observed archiveLockRecord) error {
	current, err := readArchiveLockRecord(lock.Dir)
	if err != nil || current != observed {
		return ErrArchiveLockUnknown
	}
	if err := os.Remove(filepath.Join(lock.Dir, archiveLockIdentityName)); err != nil {
		return err
	}
	if err := os.Remove(filepath.Join(lock.Dir, archiveLockPIDName)); err != nil {
		return err
	}
	return os.Remove(lock.Dir)
}

// Release removes only the complete identity acquired by this object. A busy,
// refused, inherited or superseded acquirer never removes another holder.
func (lock *ArchiveLock) Release() error {
	if lock == nil {
		return nil
	}
	lock.mu.Lock()
	defer lock.mu.Unlock()
	if !lock.owned {
		return nil
	}
	identity := lock.identity
	lock.owned = false
	lock.identity = ProcessIdentity{}
	current, err := readArchiveLockRecord(lock.Dir)
	if err != nil || current.ProcessIdentity != identity {
		return nil
	}
	if err := os.Remove(filepath.Join(lock.Dir, archiveLockIdentityName)); err != nil {
		return ErrArchiveLockUnknown
	}
	if err := os.Remove(filepath.Join(lock.Dir, archiveLockPIDName)); err != nil {
		return ErrArchiveLockUnknown
	}
	if err := os.Remove(lock.Dir); err != nil {
		return ErrArchiveLockUnknown
	}
	return nil
}
