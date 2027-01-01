package ledger

import (
	"errors"
	"fmt"
	"os"
	"sync"

	"golang.org/x/sys/unix"
)

// The standalone runner owns process cwd while at least one ledger is open.
// Entry and close are serialized. All handles must refer to the same inode;
// production has exactly one privatefs.LiveRoot.
var ledgerCWD cwdLifecycle

var errConcurrentLedgerRoot = errors.New("concurrent ledger on a different private root")

type fileIdentity struct {
	device uint64
	inode  uint64
}

type cwdLifecycle struct {
	mu          sync.Mutex
	refs        int
	identity    fileIdentity
	previous    *os.File
	failedRoot  *os.File
	cleanupOnly bool
	chdir       func(int) error
	closeFile   func(*os.File) error
}

// enterLocked requires ledgerCWD.mu. On the first entry it saves cwd and
// fchdir's to the pinned root. Subsequent entries are allowed only for that
// same root inode and do not depend on duplicated-fd flock behavior.
func (cwd *cwdLifecycle) enterLocked(rootDir *os.File) (fileIdentity, error) {
	if cwd.cleanupOnly {
		if err := cwd.finishFailedCleanupLocked(); err != nil {
			return fileIdentity{}, err
		}
	}
	identity, err := identifyDirectory(rootDir)
	if err != nil {
		return fileIdentity{}, err
	}
	if cwd.refs != 0 {
		if identity != cwd.identity {
			return fileIdentity{}, errConcurrentLedgerRoot
		}
		cwd.refs++
		return identity, nil
	}

	fd, err := unix.Open(".", unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
	if err != nil {
		return fileIdentity{}, fmt.Errorf("save working directory: %w", err)
	}
	previous := os.NewFile(uintptr(fd), "previous-working-directory")
	if previous == nil {
		_ = unix.Close(fd)
		return fileIdentity{}, errors.New("wrap previous working directory")
	}
	if err := cwd.changeDirectory(int(rootDir.Fd())); err != nil {
		_ = previous.Close()
		return fileIdentity{}, fmt.Errorf("enter private ledger root: %w", err)
	}
	cwd.refs = 1
	cwd.identity = identity
	cwd.previous = previous
	return identity, nil
}

// finishFailedCleanupLocked gives a failed Open's retained lifecycle ownership
// a retry owner. The failed root is closed only after cwd has been restored.
func (cwd *cwdLifecycle) finishFailedCleanupLocked() error {
	identity := cwd.identity
	root := cwd.failedRoot
	released, leaveErr := cwd.leaveLocked(identity)
	if !released {
		return leaveErr
	}
	cwd.failedRoot = nil
	cwd.cleanupOnly = false
	if root != nil {
		return errors.Join(leaveErr, root.Close())
	}
	return leaveErr
}

// leaveLocked requires ledgerCWD.mu. released reports ownership separately
// from close errors: after a successful fchdir, a previous.Close error still
// releases cwd ownership and callers must finish closing their root. A restore
// error retains ownership so Close or failed-Open cleanup can retry.
func (cwd *cwdLifecycle) leaveLocked(identity fileIdentity) (released bool, resultErr error) {
	if cwd.refs == 0 || cwd.identity != identity || cwd.previous == nil {
		return false, errors.New("invalid private ledger cwd ownership")
	}
	if cwd.refs > 1 {
		cwd.refs--
		return true, nil
	}
	if err := cwd.changeDirectory(int(cwd.previous.Fd())); err != nil {
		return false, fmt.Errorf("restore working directory: %w", err)
	}
	closeErr := cwd.closeDescriptor(cwd.previous)
	cwd.refs = 0
	cwd.identity = fileIdentity{}
	cwd.previous = nil
	if closeErr != nil {
		return true, fmt.Errorf("close previous working directory: %w", closeErr)
	}
	return true, nil
}

func (cwd *cwdLifecycle) changeDirectory(fd int) error {
	if cwd.chdir != nil {
		return cwd.chdir(fd)
	}
	return unix.Fchdir(fd)
}

func (cwd *cwdLifecycle) closeDescriptor(file *os.File) error {
	if cwd.closeFile != nil {
		return cwd.closeFile(file)
	}
	return file.Close()
}

func identifyDirectory(directory *os.File) (fileIdentity, error) {
	if directory == nil {
		return fileIdentity{}, errors.New("nil private ledger root")
	}
	var stat unix.Stat_t
	if err := unix.Fstat(int(directory.Fd()), &stat); err != nil {
		return fileIdentity{}, fmt.Errorf("inspect private ledger root: %w", err)
	}
	if stat.Mode&unix.S_IFMT != unix.S_IFDIR {
		return fileIdentity{}, errors.New("private ledger root is not a directory")
	}
	return fileIdentity{device: uint64(stat.Dev), inode: stat.Ino}, nil
}
