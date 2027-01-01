package privatefs

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"

	"golang.org/x/sys/unix"
)

type atomicDeps struct {
	syncFile            func(*os.File) error
	rename              func(*directory, string, string) error
	syncDir             func(*directory) error
	validateDestination func(*directory, string) error
}

// WriteAtomic writes one generated archive file relative to pinned directory
// descriptors. No path-based operation can be redirected by a later swap.
func WriteAtomic(root *Root, relative string, contents []byte) error {
	return writeAtomic(root, relative, contents, atomicDeps{})
}

func writeAtomic(root *Root, relative string, contents []byte, dependencies atomicDeps) error {
	dependencies = withAtomicDefaults(dependencies)
	parent, chain, err := prepareDestination(root, relative)
	if err != nil {
		return err
	}
	defer closeDirectories(chain)
	destinationName := path.Base(relative)

	if err := validateExistingDestination(parent, destinationName); err != nil {
		return err
	}
	temporary, temporaryName, err := createTemporary(parent, destinationName)
	if err != nil {
		return err
	}
	closed := false
	defer func() {
		if !closed {
			_ = temporary.Close()
		}
	}()

	if err := unix.Fchmod(int(temporary.Fd()), 0o600); err != nil {
		return fmt.Errorf("set archive temporary mode: %w", err)
	}
	info, err := temporary.Stat()
	if err != nil {
		return fmt.Errorf("inspect archive temporary: %w", err)
	}
	if err := requirePrivateFile(info); err != nil {
		return err
	}
	if err := writeAll(temporary, contents); err != nil {
		return fmt.Errorf("write archive temporary: %w", err)
	}
	if err := dependencies.syncFile(temporary); err != nil {
		return fmt.Errorf("sync archive temporary: %w", err)
	}
	if err := temporary.Close(); err != nil {
		return fmt.Errorf("close archive temporary: %w", err)
	}
	closed = true

	if err := validateExistingDestination(parent, destinationName); err != nil {
		return err
	}
	if err := dependencies.rename(parent, temporaryName, destinationName); err != nil {
		return fmt.Errorf("rename archive temporary: %w", err)
	}
	if err := dependencies.validateDestination(parent, destinationName); err != nil {
		return fmt.Errorf("validate renamed archive file: %w", err)
	}

	// Sync the complete pinned ancestor chain after every rename. An earlier
	// post-rename failure may have left the destination present before any of
	// these directory entries were durable, even though all directories exist.
	for index := len(chain) - 1; index >= 0; index-- {
		if err := dependencies.syncDir(chain[index]); err != nil {
			return fmt.Errorf("sync archive directory: %w", err)
		}
	}
	return nil
}

func withAtomicDefaults(dependencies atomicDeps) atomicDeps {
	if dependencies.syncFile == nil {
		dependencies.syncFile = func(file *os.File) error { return file.Sync() }
	}
	if dependencies.rename == nil {
		dependencies.rename = renameFile
	}
	if dependencies.syncDir == nil {
		dependencies.syncDir = syncDirectory
	}
	if dependencies.validateDestination == nil {
		dependencies.validateDestination = validateDestination
	}
	return dependencies
}

// prepareDestination returns the pinned destination parent and the complete
// descriptor chain from the root to that parent. Only generated relative names
// are accepted; no returned path can be used for later path-based operations.
func prepareDestination(root *Root, relative string) (*directory, []*directory, error) {
	if root == nil || root.dir == nil || root.dir.file == nil {
		return nil, nil, errInvalidRoot
	}
	if err := validateGeneratedPath(relative); err != nil {
		return nil, nil, err
	}

	chain := []*directory{root.dir}
	parent := root.dir
	parentPath := path.Dir(relative)
	if parentPath != "." {
		for _, component := range strings.Split(parentPath, "/") {
			child, err := openDirectoryAt(parent, component)
			if os.IsNotExist(err) {
				if err := unix.Mkdirat(parent.fd(), component, 0o700); err != nil {
					closeDirectories(chain)
					return nil, nil, fmt.Errorf("create private archive parent: %w", err)
				}
				if err := unix.Fchmodat(parent.fd(), component, 0o700, unix.AT_SYMLINK_NOFOLLOW); err != nil {
					closeDirectories(chain)
					return nil, nil, fmt.Errorf("set new private archive parent mode: %w", err)
				}
				child, err = openDirectoryAt(parent, component)
				if err == nil {
					if err := unix.Fchmod(child.fd(), 0o700); err != nil {
						_ = child.file.Close()
						closeDirectories(chain)
						return nil, nil, fmt.Errorf("set private archive parent mode: %w", err)
					}
				}
			}
			if err != nil {
				closeDirectories(chain)
				return nil, nil, fmt.Errorf("open private archive parent: %w", err)
			}
			if err := requirePrivateDirectoryFD(child.file, fstatFile); err != nil {
				_ = child.file.Close()
				closeDirectories(chain)
				return nil, nil, errUnsafePath
			}
			chain = append(chain, child)
			parent = child
		}
	}
	return parent, chain, nil
}

func closeDirectories(chain []*directory) {
	// The first descriptor is owned by Root and remains pinned for future work.
	for index := len(chain) - 1; index >= 1; index-- {
		_ = chain[index].file.Close()
	}
}

func createTemporary(parent *directory, destinationName string) (*os.File, string, error) {
	for range 16 {
		var random [16]byte
		if _, err := rand.Read(random[:]); err != nil {
			return nil, "", fmt.Errorf("generate archive temporary name: %w", err)
		}
		name := "." + destinationName + ".tmp-" + hex.EncodeToString(random[:])
		fd, err := unix.Openat(parent.fd(), name, unix.O_RDWR|unix.O_CREAT|unix.O_EXCL|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0o600)
		if os.IsExist(err) {
			continue
		}
		if err != nil {
			return nil, "", fmt.Errorf("create classified archive temporary: %w", err)
		}
		file := os.NewFile(uintptr(fd), filepath.Join(parent.name, name))
		if file == nil {
			_ = unix.Close(fd)
			return nil, "", fmt.Errorf("wrap archive temporary descriptor")
		}
		return file, name, nil
	}
	return nil, "", fmt.Errorf("create classified archive temporary: %w", os.ErrExist)
}

func validateExistingDestination(parent *directory, name string) error {
	file, err := openFileAt(parent, name)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("inspect private archive destination: %w", err)
	}
	if err := requirePrivateFileFD(file); err != nil {
		_ = file.Close()
		return err
	}
	if err := file.Close(); err != nil {
		return fmt.Errorf("close private archive destination: %w", err)
	}
	return nil
}

func validateDestination(parent *directory, name string) error {
	file, err := openFileAt(parent, name)
	if err != nil {
		return err
	}
	if err := requirePrivateFileFD(file); err != nil {
		_ = file.Close()
		return err
	}
	if err := file.Close(); err != nil {
		return fmt.Errorf("close renamed archive file: %w", err)
	}
	return nil
}

func openFileAt(parent *directory, name string) (*os.File, error) {
	// O_NONBLOCK prevents an unexpected FIFO from blocking before Fstat can
	// reject it. O_NOFOLLOW makes final symlink rejection an open-time property.
	fd, err := unix.Openat(parent.fd(), name, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(fd), filepath.Join(parent.name, name))
	if file == nil {
		_ = unix.Close(fd)
		return nil, fmt.Errorf("wrap archive file descriptor")
	}
	return file, nil
}

func renameFile(parent *directory, oldName, newName string) error {
	return unix.Renameat(parent.fd(), oldName, parent.fd(), newName)
}

func writeAll(writer io.Writer, contents []byte) error {
	for len(contents) != 0 {
		written, err := writer.Write(contents)
		if err != nil {
			return err
		}
		if written == 0 {
			return io.ErrShortWrite
		}
		contents = contents[written:]
	}
	return nil
}

func syncDirectory(directory *directory) error {
	if directory == nil || directory.file == nil {
		return errInvalidRoot
	}
	return unix.Fsync(directory.fd())
}
