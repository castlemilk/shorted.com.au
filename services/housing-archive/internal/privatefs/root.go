// Package privatefs provides the pinned, private filesystem used by the archive.
package privatefs

import (
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"
	"syscall"

	"golang.org/x/sys/unix"
)

const LiveRoot = "/Volumes/gamma-systems-2/shorted-crawl/housing-property-archive"

var (
	// ErrRootNotFound is returned by read-only opens when the exact root is absent.
	ErrRootNotFound = errors.New("private archive root not found")
	errInvalidRoot  = errors.New("invalid private archive root")
	errUnsafePath   = errors.New("unsafe private archive path")
)

// directory holds a pinned descriptor. name is diagnostic only: filesystem
// operations always use the descriptor and a relative entry name.
type directory struct {
	file *os.File
	name string
}

func (directory *directory) fd() int {
	return int(directory.file.Fd())
}

// Root pins an open archive directory descriptor. It intentionally exposes no
// path-returning or configurable-root API.
type Root struct {
	dir *directory
}

// OpenLiveRoot creates or opens only the hard-coded private archive root.
func OpenLiveRoot() (*Root, error) {
	return openRoot(LiveRoot, LiveRoot)
}

// OpenExistingRoot opens only an already-present exact private archive root.
// It never creates directories, repairs modes, or issues durability writes.
func OpenExistingRoot() (*Root, error) {
	return openExistingRoot(LiveRoot, LiveRoot)
}

// Close releases the pinned root descriptor after all archive operations end.
func (root *Root) Close() error {
	if root == nil || root.dir == nil || root.dir.file == nil {
		return nil
	}
	return root.dir.file.Close()
}

// Duplicate returns an independently owned, close-on-exec descriptor for the
// pinned archive directory. It exposes no filesystem path and remains bound to
// the original directory if its name is renamed or replaced.
func (root *Root) Duplicate() (*os.File, error) {
	if root == nil || root.dir == nil || root.dir.file == nil {
		return nil, errInvalidRoot
	}
	fd, err := unix.FcntlInt(root.dir.file.Fd(), unix.F_DUPFD_CLOEXEC, 0)
	if err != nil {
		return nil, fmt.Errorf("duplicate private archive root: %w", err)
	}
	file := os.NewFile(uintptr(fd), "private-archive-root")
	if file == nil {
		_ = unix.Close(fd)
		return nil, fmt.Errorf("wrap private archive root descriptor")
	}
	if err := requirePrivateDirectoryFD(file, fstatFile); err != nil {
		_ = file.Close()
		return nil, errInvalidRoot
	}
	return file, nil
}

type rootDeps struct {
	syncDir func(*directory) error
	fstat   func(*os.File, *unix.Stat_t) error
}

func openRoot(root, expected string) (*Root, error) {
	return openRootWithDeps(root, expected, rootDeps{})
}

func openExistingRoot(root, expected string) (*Root, error) {
	return openExistingRootWithDeps(root, expected, rootDeps{})
}

func openRootWithDeps(root, expected string, dependencies rootDeps) (*Root, error) {
	return openRootWithOptions(root, expected, dependencies, true)
}

func openExistingRootWithDeps(root, expected string, dependencies rootDeps) (*Root, error) {
	return openRootWithOptions(root, expected, dependencies, false)
}

func openRootWithOptions(root, expected string, dependencies rootDeps, createAndSync bool) (*Root, error) {
	if !validExactRoot(root) || !validExactRoot(expected) || root != expected || root == string(os.PathSeparator) {
		return nil, errInvalidRoot
	}
	if dependencies.syncDir == nil {
		dependencies.syncDir = syncDirectory
	}
	if dependencies.fstat == nil {
		dependencies.fstat = fstatFile
	}

	parent, err := openAbsoluteDirectory(string(os.PathSeparator))
	if err != nil {
		return nil, fmt.Errorf("open archive filesystem root: %w", err)
	}
	components := strings.Split(strings.TrimPrefix(root, string(os.PathSeparator)), string(os.PathSeparator))
	for index, component := range components {
		last := index == len(components)-1
		child, err := openDirectoryAt(parent, component)
		created := false
		if os.IsNotExist(err) && !createAndSync {
			_ = parent.file.Close()
			return nil, ErrRootNotFound
		}
		if last && os.IsNotExist(err) {
			if err := unix.Mkdirat(parent.fd(), component, 0o700); err != nil {
				_ = parent.file.Close()
				return nil, fmt.Errorf("create private archive root: %w", err)
			}
			// A restrictive umask can make the new directory inaccessible. Set
			// its mode relative to the verified parent without following links,
			// then open and fchmod the pinned descriptor below.
			if err := unix.Fchmodat(parent.fd(), component, 0o700, unix.AT_SYMLINK_NOFOLLOW); err != nil {
				_ = parent.file.Close()
				return nil, fmt.Errorf("set new private archive root mode: %w", err)
			}
			child, err = openDirectoryAt(parent, component)
			created = true
		}
		if err != nil {
			_ = parent.file.Close()
			return nil, fmt.Errorf("open private archive component: %w", err)
		}
		if last {
			if created {
				// Fchmod acts on the pinned new directory, never on a path that
				// an attacker could replace between mkdir and chmod.
				if err := unix.Fchmod(child.fd(), 0o700); err != nil {
					_ = child.file.Close()
					_ = parent.file.Close()
					return nil, fmt.Errorf("set private archive root mode: %w", err)
				}
			}
			if err := requirePrivateDirectoryFD(child.file, dependencies.fstat); err != nil {
				_ = child.file.Close()
				_ = parent.file.Close()
				return nil, errInvalidRoot
			}
			if createAndSync {
				// Sync both entries on every read-write open. Reopening an existing
				// root can therefore repair a failed creation's missing sync.
				if err := dependencies.syncDir(child); err != nil {
					_ = child.file.Close()
					_ = parent.file.Close()
					return nil, fmt.Errorf("sync private archive root: %w", err)
				}
				if err := dependencies.syncDir(parent); err != nil {
					_ = child.file.Close()
					_ = parent.file.Close()
					return nil, fmt.Errorf("sync private archive root parent: %w", err)
				}
			}
			_ = parent.file.Close()
			return &Root{dir: child}, nil
		}
		_ = parent.file.Close()
		parent = child
	}
	return nil, errInvalidRoot
}

func validExactRoot(root string) bool {
	return root != "" && filepath.IsAbs(root) && filepath.Clean(root) == root && !strings.ContainsRune(root, '\x00')
}

func openAbsoluteDirectory(path string) (*directory, error) {
	fd, err := unix.Open(path, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	return directoryFromFD(fd, path), nil
}

func openDirectoryAt(parent *directory, name string) (*directory, error) {
	fd, err := unix.Openat(parent.fd(), name, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	return directoryFromFD(fd, filepath.Join(parent.name, name)), nil
}

func directoryFromFD(fd int, name string) *directory {
	file := os.NewFile(uintptr(fd), name)
	if file == nil {
		_ = unix.Close(fd)
		return nil
	}
	return &directory{file: file, name: name}
}

func validateGeneratedPath(relative string) error {
	if relative == "" || strings.Contains(relative, `\`) || strings.ContainsRune(relative, '\x00') ||
		filepath.IsAbs(relative) || path.Clean(relative) != relative {
		return errUnsafePath
	}
	components := strings.Split(relative, "/")
	switch components[0] {
	case "objects":
		return validateObjectPath(components)
	case "manifests":
		if len(components) == 2 && validIdentifierSuffix(components[1], ".protojson.zst") {
			return nil
		}
	case "runs":
		if len(components) == 2 && validIdentifierSuffix(components[1], ".done") {
			return nil
		}
	}
	return errUnsafePath
}

func validateObjectPath(components []string) error {
	if len(components) != 5 || components[1] != "sha256" || len(components[2]) != 2 || len(components[3]) != 2 ||
		!isLowerHex(components[2]) || !isLowerHex(components[3]) {
		return errUnsafePath
	}
	for _, extension := range []string{"html", "json", "jpg", "jpeg", "png", "webp", "gif", "pdf"} {
		suffix := "." + extension + ".zst"
		if !strings.HasSuffix(components[4], suffix) {
			continue
		}
		hash := strings.TrimSuffix(components[4], suffix)
		if len(hash) == 64 && isLowerHex(hash) && hash[:2] == components[2] && hash[2:4] == components[3] {
			return nil
		}
	}
	return errUnsafePath
}

func validIdentifierSuffix(name, suffix string) bool {
	identifier := strings.TrimSuffix(name, suffix)
	if identifier == "" || identifier == name || len(identifier) > 128 {
		return false
	}
	for _, character := range identifier {
		if (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') ||
			(character >= '0' && character <= '9') || character == '-' || character == '_' {
			continue
		}
		return false
	}
	return true
}

func isLowerHex(value string) bool {
	for _, character := range value {
		if (character >= '0' && character <= '9') || (character >= 'a' && character <= 'f') {
			continue
		}
		return false
	}
	return true
}

func fstatFile(file *os.File, stat *unix.Stat_t) error {
	return unix.Fstat(int(file.Fd()), stat)
}

func requirePrivateDirectoryFD(file *os.File, fstat func(*os.File, *unix.Stat_t) error) error {
	var stat unix.Stat_t
	if err := fstat(file, &stat); err != nil {
		return err
	}
	if stat.Mode&unix.S_IFMT != unix.S_IFDIR || stat.Mode&0o7777 != 0o700 || stat.Uid != uint32(os.Getuid()) {
		return errInvalidRoot
	}
	return nil
}

func requirePrivateFileFD(file *os.File) error {
	var stat unix.Stat_t
	if err := fstatFile(file, &stat); err != nil {
		return err
	}
	if stat.Mode&unix.S_IFMT != unix.S_IFREG || stat.Mode&0o7777 != 0o600 || stat.Uid != uint32(os.Getuid()) {
		return errUnsafePath
	}
	return nil
}

func requirePrivateFile(info os.FileInfo) error {
	if !info.Mode().IsRegular() || !hasExactPrivateMode(info, 0o600) || !ownedByCurrentUser(info) {
		return errUnsafePath
	}
	return nil
}

func hasExactPrivateMode(info os.FileInfo, want os.FileMode) bool {
	const modeBits = os.ModePerm | os.ModeSetuid | os.ModeSetgid | os.ModeSticky
	return info.Mode()&modeBits == want
}

func ownedByCurrentUser(info os.FileInfo) bool {
	stat, ok := info.Sys().(*syscall.Stat_t)
	return ok && stat.Uid == uint32(os.Getuid())
}
