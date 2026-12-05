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
	mu       sync.Mutex
	refs     int
	identity fileIdentity
	previous *os.File
}

// enterLocked requires ledgerCWD.mu. On the first entry it saves cwd and
// fchdir's to the pinned root. Subsequent entries are allowed only for that
// same root inode and do not depend on duplicated-fd flock behavior.
func (cwd *cwdLifecycle) enterLocked(rootDir *os.File) (fileIdentity, error) {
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
	if err := unix.Fchdir(int(rootDir.Fd())); err != nil {
		_ = previous.Close()
		return fileIdentity{}, fmt.Errorf("enter private ledger root: %w", err)
	}
	cwd.refs = 1
	cwd.identity = identity
	cwd.previous = previous
	return identity, nil
}

// leaveLocked requires ledgerCWD.mu. Only the last close restores cwd. If the
// restore fails, ownership is retained so Close can retry instead of leaving a
// silently untracked process cwd.
func (cwd *cwdLifecycle) leaveLocked(identity fileIdentity) error {
	if cwd.refs == 0 || cwd.identity != identity || cwd.previous == nil {
		return errors.New("invalid private ledger cwd ownership")
	}
	if cwd.refs > 1 {
		cwd.refs--
		return nil
	}
	if err := unix.Fchdir(int(cwd.previous.Fd())); err != nil {
		return fmt.Errorf("restore working directory: %w", err)
	}
	closeErr := cwd.previous.Close()
	cwd.refs = 0
	cwd.identity = fileIdentity{}
	cwd.previous = nil
	if closeErr != nil {
		return fmt.Errorf("close previous working directory: %w", closeErr)
	}
	return nil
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
