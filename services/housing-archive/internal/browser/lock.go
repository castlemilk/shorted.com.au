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

	// afterReclaimRead is a deterministic contention-test suspension point.
	afterReclaimRead func()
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
	acquired, err = lock.recoverStale(record, current)
	if err != nil {
		return err
	}
	if !acquired {
		return ErrArchiveLockBusy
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

// recoverStale serializes recovery and release with one atomic mkdir guard.
// The guard remains held through revalidation, atomic quarantine and complete
// replacement, so no competing reclaimer can rename a newly installed owner.
func (lock *ArchiveLock) recoverStale(observed archiveLockRecord, current ProcessIdentity) (bool, error) {
	guardDir := lock.recoveryGuardPath()
	if err := os.Mkdir(guardDir, 0o700); err != nil {
		if errors.Is(err, fs.ErrExist) {
			return false, ErrArchiveLockBusy
		}
		return false, ErrArchiveLockUnknown
	}

	// A fresh owner-unique quarantine parent guarantees rename cannot overwrite
	// an earlier quarantine. Any unrelated stale-directory entries are left in
	// quarantine rather than deleted; only the two protocol files are removed.
	quarantineParent := lock.Dir + ".recovery-" + strconv.Itoa(current.PID) + "-" + strconv.FormatInt(current.ProcessStart, 10)
	if err := os.Mkdir(quarantineParent, 0o700); err != nil {
		_ = os.Remove(guardDir)
		return false, ErrArchiveLockUnknown
	}
	quarantineDir := filepath.Join(quarantineParent, "stale")
	renamed := false
	defer func() {
		if renamed {
			_ = os.Remove(filepath.Join(quarantineDir, archiveLockIdentityName))
			_ = os.Remove(filepath.Join(quarantineDir, archiveLockPIDName))
			_ = os.Remove(quarantineDir)
		}
		_ = os.Remove(quarantineParent)
		_ = os.Remove(guardDir)
	}()

	record, err := readArchiveLockRecord(lock.Dir)
	if err != nil {
		return false, ErrArchiveLockUnknown
	}
	if record != observed {
		return false, ErrArchiveLockBusy
	}
	if lock.afterReclaimRead != nil {
		lock.afterReclaimRead()
	}
	if err := os.Rename(lock.Dir, quarantineDir); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return false, ErrArchiveLockBusy
		}
		return false, ErrArchiveLockUnknown
	}
	renamed = true

	// A normal initial acquirer may win the mkdir after quarantine. That is the
	// single winner; this reclaimer never removes or renames its new directory.
	acquired, err := lock.mkdirOwn(current)
	if err != nil {
		return false, ErrArchiveLockUnknown
	}
	return acquired, nil
}

func (lock *ArchiveLock) recoveryGuardPath() string {
	return lock.Dir + ".recovery"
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
	guardDir := lock.recoveryGuardPath()
	if err := os.Mkdir(guardDir, 0o700); err != nil {
		if errors.Is(err, fs.ErrExist) {
			// Recovery/release already owns the transition. Do not touch the
			// directory while it can be quarantined or replaced.
			return nil
		}
		return ErrArchiveLockUnknown
	}
	defer func() { _ = os.Remove(guardDir) }()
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
