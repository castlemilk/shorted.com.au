// Package cas implements the archive's durable, deduplicated content store.
package cas

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	"github.com/klauspost/compress/zstd"
	"golang.org/x/sys/unix"
)

const reservationCleanupTimeout = 2 * time.Second

var (
	// ErrAllowanceExceeded rejects a body whose exact charge exceeds the
	// remaining exploration allowance. No artifact or relationship is committed.
	ErrAllowanceExceeded = errors.New("archive allowance exceeded")
	// ErrFileTooLarge rejects a decoded stream that exceeds its independent
	// per-file limit. It is deliberately distinct from exploration cap exhaustion.
	ErrFileTooLarge = errors.New("archive per-file limit exceeded")
	// ErrArtifactMismatch identifies fatal existing-object or metadata corruption.
	ErrArtifactMismatch = errors.New("existing artifact mismatch")
	// ErrReservationCleanup marks a closed, retryable failure to release the exact
	// reservation owned by an unsuccessful Put.
	ErrReservationCleanup = errors.New("reservation cleanup failed")

	errSimulatedCrash = errors.New("simulated process crash")
)

// RetryableError is the closed error classification exposed by cleanup failures.
type RetryableError interface {
	Retryable() bool
}

// PutRequest identifies one fenced observation write. Limit is the decoded
// per-file hard limit; the persisted exploration cap supplies the other bound.
type PutRequest struct {
	ExplorationID string
	RunID         string
	SafeExt       string
	MediaType     string
	Owner         ledger.Owner
	Limit         int64
}

// Result is passed to the ledger callback only after the CAS object and every
// parent directory are durable. Sizes refer to decoded and zstd bytes.
type Result struct {
	SHA256       string
	RelativePath string
	Original     int64
	Compressed   int64
	Reused       bool
}

// CommitFunc inserts the artifact's observation/snapshot/media relationships in
// the same open, owner-fenced transaction as artifact and allowance accounting.
type CommitFunc func(context.Context, *sql.Tx, Result) error

// Store binds a pinned private root to its one-writer ledger. Now and Random are
// optional injectable sources used to make reservation identity deterministic.
type Store struct {
	Root   *privatefs.Root
	DB     *ledger.DB
	Now    func() time.Time
	Random io.Reader

	randomMu sync.Mutex
	deps     storeDeps
}

type storeDeps struct {
	syncFile           func(*os.File) error
	syncDir            func(*os.File) error
	rename             func(*os.File, string, string) error
	compress           func(context.Context, io.Writer, io.Reader) error
	validateOriginal   func(string, int64) error
	beforeCommit       func() error
	writeTx            func(context.Context, func(*sql.Tx) error) error
	newFile            func(uintptr, string) *os.File
	fchmod             func(int, uint32) error
	requirePrivateFile func(*os.File) error
}

type temporaryFile struct {
	file   *os.File
	parent *os.File
	name   string
	active bool
}

type reservationCleanupError struct {
	cause  error
	reason error
}

func (e *reservationCleanupError) Error() string { return ErrReservationCleanup.Error() }
func (e *reservationCleanupError) Unwrap() []error {
	return []error{e.cause, ErrReservationCleanup, e.reason}
}
func (e *reservationCleanupError) Retryable() bool { return true }

// Put streams decoded bytes through SHA-256, reserves allowance before reading,
// and never overwrites a destination. Ordinary failures remove only this call's
// temporaries and release only its exact owner/token reservation. The private
// crash hook deliberately skips ordinary cleanup so recovery behavior is tested.
func (store *Store) Put(ctx context.Context, src io.Reader, request PutRequest, commit CommitFunc) (result Result, resultErr error) {
	if err := store.validateRequest(request, src, commit); err != nil {
		return Result{}, err
	}
	dependencies := store.dependencies()
	reserved, err := store.reserve(ctx, request)
	if err != nil {
		return Result{}, err
	}
	var original *temporaryFile
	var compressed *temporaryFile
	var root *os.File
	var chain []*os.File
	defer func() {
		if resultErr != nil {
			result = Result{}
			if !errors.Is(resultErr, errSimulatedCrash) {
				cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), reservationCleanupTimeout)
				defer cancel()
				var cleanupErrors []error
				for _, temporary := range []*temporaryFile{compressed, original} {
					if temporary == nil || !temporary.active {
						continue
					}
					if err := unix.Unlinkat(int(temporary.parent.Fd()), temporary.name, 0); err != nil && !os.IsNotExist(err) {
						cleanupErrors = append(cleanupErrors, fmt.Errorf("remove current CAS temporary: %w", err))
					}
					temporary.active = false
				}
				if err := store.releaseReservation(cleanupCtx, request, reserved.id); err != nil {
					cleanupErrors = append(cleanupErrors, err)
				}
				if len(cleanupErrors) != 0 {
					resultErr = &reservationCleanupError{cause: resultErr, reason: errors.Join(cleanupErrors...)}
				}
			}
		}
		if compressed != nil {
			_ = compressed.file.Close()
		}
		if original != nil {
			_ = original.file.Close()
		}
		closeDirectoryChain(chain)
		if root != nil {
			_ = root.Close()
		}
	}()

	root, err = store.Root.Duplicate()
	if err != nil {
		return Result{}, err
	}
	original, err = store.createOriginal(root, reserved.id)
	if err != nil {
		return Result{}, err
	}
	hash := sha256.New()
	originalSize, err := streamOriginal(ctx, src, io.MultiWriter(original.file, hash), reserved.bytes)
	if err != nil {
		return Result{}, err
	}
	if err := dependencies.syncFile(original.file); err != nil {
		return Result{}, fmt.Errorf("sync original CAS temporary: %w", err)
	}
	digest := hex.EncodeToString(hash.Sum(nil))
	if dependencies.validateOriginal != nil {
		if err := dependencies.validateOriginal(digest, originalSize); err != nil {
			return Result{}, err
		}
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	result = Result{
		SHA256:       digest,
		RelativePath: objectPath(digest, request.SafeExt),
		Original:     originalSize,
	}

	chain, err = prepareObjectDirectories(root, digest)
	if err != nil {
		return Result{}, err
	}
	parent := chain[len(chain)-1]
	existingRecord, found, err := store.readArtifact(ctx, digest)
	if err != nil {
		return Result{}, err
	}
	if found {
		if err := validateArtifactRecord(existingRecord, request, result); err != nil {
			return Result{}, err
		}
	}
	destinationName := path.Base(result.RelativePath)
	destination, err := openPrivateFile(parent, destinationName)
	switch {
	case err == nil:
		result.Reused = true
		result.Compressed, err = validateExistingObject(ctx, destination, result)
		closeErr := destination.Close()
		if err != nil {
			return Result{}, err
		}
		if closeErr != nil {
			return Result{}, fmt.Errorf("close existing CAS object: %w", closeErr)
		}
	case os.IsNotExist(err):
		compressed, err = store.createCompressed(parent, destinationName)
		if err != nil {
			return Result{}, err
		}
		if _, err := original.file.Seek(0, io.SeekStart); err != nil {
			return Result{}, fmt.Errorf("rewind original CAS temporary: %w", err)
		}
		if err := dependencies.compress(ctx, compressed.file, original.file); err != nil {
			return Result{}, fmt.Errorf("write zstd CAS temporary: %w", err)
		}
		if err := dependencies.syncFile(compressed.file); err != nil {
			return Result{}, fmt.Errorf("sync zstd CAS temporary: %w", err)
		}
		info, err := compressed.file.Stat()
		if err != nil {
			return Result{}, fmt.Errorf("inspect zstd CAS temporary: %w", err)
		}
		result.Compressed = info.Size()
		if found && existingRecord.compressed != result.Compressed {
			return Result{}, ErrArtifactMismatch
		}
		if err := compressed.file.Close(); err != nil {
			return Result{}, fmt.Errorf("close zstd CAS temporary: %w", err)
		}
		if err := dependencies.rename(parent, compressed.name, destinationName); err != nil {
			return Result{}, fmt.Errorf("atomically install CAS object: %w", err)
		}
		compressed.active = false
	default:
		return Result{}, err
	}

	// Removing the original before this sync makes both the rename (if any) and
	// the temporary unlink durable before SQLite can observe the artifact.
	if err := unix.Unlinkat(int(root.Fd()), original.name, 0); err != nil && !os.IsNotExist(err) {
		return Result{}, fmt.Errorf("remove synced original CAS temporary: %w", err)
	}
	original.active = false
	for index := len(chain) - 1; index >= 0; index-- {
		if err := dependencies.syncDir(chain[index]); err != nil {
			return Result{}, fmt.Errorf("sync CAS parent directory: %w", err)
		}
	}
	if dependencies.beforeCommit != nil {
		if err := dependencies.beforeCommit(); err != nil {
			return Result{}, err
		}
	}
	if err := store.commit(ctx, request, reserved.id, result, commit); err != nil {
		return Result{}, err
	}
	return result, nil
}

func (store *Store) validateRequest(request PutRequest, src io.Reader, commit CommitFunc) error {
	if store == nil || store.Root == nil || store.DB == nil || store.DB.DB == nil || src == nil || commit == nil {
		return errors.New("invalid CAS store or Put arguments")
	}
	if request.ExplorationID == "" || request.RunID == "" || request.MediaType == "" || request.Limit <= 0 ||
		strings.ContainsAny(request.MediaType, "\x00\r\n") || len(request.MediaType) > 255 {
		return errors.New("invalid CAS Put request")
	}
	switch request.SafeExt {
	case "html", "json", "jpg", "jpeg", "png", "webp", "gif", "pdf":
		return nil
	default:
		return errors.New("invalid CAS safe extension")
	}
}

func (store *Store) dependencies() storeDeps {
	dependencies := store.deps
	if dependencies.syncFile == nil {
		dependencies.syncFile = (*os.File).Sync
	}
	if dependencies.syncDir == nil {
		dependencies.syncDir = (*os.File).Sync
	}
	if dependencies.rename == nil {
		dependencies.rename = renameNoReplace
	}
	if dependencies.compress == nil {
		dependencies.compress = compressZstd
	}
	if dependencies.writeTx == nil {
		dependencies.writeTx = store.DB.WriteTx
	}
	if dependencies.newFile == nil {
		dependencies.newFile = os.NewFile
	}
	if dependencies.fchmod == nil {
		dependencies.fchmod = unix.Fchmod
	}
	if dependencies.requirePrivateFile == nil {
		dependencies.requirePrivateFile = requirePrivateFile
	}
	return dependencies
}

func (store *Store) createOriginal(root *os.File, reservationID string) (*temporaryFile, error) {
	return createTemporary(root, ".cas-original-"+reservationID+".tmp", store.dependencies())
}

func (store *Store) createCompressed(parent *os.File, destinationName string) (*temporaryFile, error) {
	suffix, err := store.randomID()
	if err != nil {
		return nil, err
	}
	return createTemporary(parent, "."+destinationName+".tmp-"+suffix, store.dependencies())
}

func (store *Store) randomID() (string, error) {
	store.randomMu.Lock()
	defer store.randomMu.Unlock()
	reader := store.Random
	if reader == nil {
		reader = rand.Reader
	}
	var id [16]byte
	if _, err := io.ReadFull(reader, id[:]); err != nil {
		return "", fmt.Errorf("generate CAS identity: %w", err)
	}
	return hex.EncodeToString(id[:]), nil
}

func createTemporary(parent *os.File, name string, dependencies storeDeps) (*temporaryFile, error) {
	fd, err := unix.Openat(int(parent.Fd()), name, unix.O_RDWR|unix.O_CREAT|unix.O_EXCL|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0o600)
	if err != nil {
		return nil, fmt.Errorf("create CAS temporary: %w", err)
	}
	file := dependencies.newFile(uintptr(fd), filepath.Join(parent.Name(), name))
	discard := func(cause error) (*temporaryFile, error) {
		var closeErr error
		if file == nil {
			closeErr = unix.Close(fd)
		} else {
			closeErr = file.Close()
		}
		unlinkErr := unix.Unlinkat(int(parent.Fd()), name, 0)
		return nil, errors.Join(cause, closeErr, unlinkErr)
	}
	if file == nil {
		return discard(errors.New("wrap CAS temporary descriptor"))
	}
	if err := dependencies.fchmod(fd, 0o600); err != nil {
		return discard(fmt.Errorf("set CAS temporary mode: %w", err))
	}
	if err := dependencies.requirePrivateFile(file); err != nil {
		return discard(err)
	}
	return &temporaryFile{file: file, parent: parent, name: name, active: true}, nil
}

func streamOriginal(ctx context.Context, src io.Reader, dst io.Writer, limit int64) (int64, error) {
	buffer := make([]byte, 32*1024)
	var total int64
	emptyReads := 0
	for {
		if err := ctx.Err(); err != nil {
			return 0, err
		}
		n, readErr := src.Read(buffer)
		if n < 0 || n > len(buffer) {
			return 0, errors.New("invalid source read count")
		}
		if n > 0 {
			emptyReads = 0
			if int64(n) > limit-total {
				return 0, ErrFileTooLarge
			}
			if err := writeAll(dst, buffer[:n]); err != nil {
				return 0, fmt.Errorf("write original CAS temporary: %w", err)
			}
			total += int64(n)
		} else if readErr == nil {
			emptyReads++
			if emptyReads >= 100 {
				return 0, io.ErrNoProgress
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				return total, nil
			}
			return 0, readErr
		}
	}
}

func writeAll(writer io.Writer, contents []byte) error {
	for len(contents) != 0 {
		n, err := writer.Write(contents)
		if err != nil {
			return err
		}
		if n <= 0 || n > len(contents) {
			return io.ErrShortWrite
		}
		contents = contents[n:]
	}
	return nil
}

func compressZstd(ctx context.Context, dst io.Writer, src io.Reader) error {
	encoder, err := zstd.NewWriter(dst)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(encoder, &contextReader{ctx: ctx, reader: src})
	closeErr := encoder.Close()
	return errors.Join(copyErr, closeErr)
}

type contextReader struct {
	ctx    context.Context
	reader io.Reader
}

func (reader *contextReader) Read(buffer []byte) (int, error) {
	if err := reader.ctx.Err(); err != nil {
		return 0, err
	}
	return reader.reader.Read(buffer)
}

func objectPath(digest, safeExt string) string {
	return path.Join("objects", "sha256", digest[:2], digest[2:4], digest+"."+safeExt+".zst")
}

func prepareObjectDirectories(root *os.File, digest string) ([]*os.File, error) {
	chain := []*os.File{root}
	for _, component := range []string{"objects", "sha256", digest[:2], digest[2:4]} {
		parent := chain[len(chain)-1]
		child, err := openPrivateDirectory(parent, component)
		created := false
		if os.IsNotExist(err) {
			if err := unix.Mkdirat(int(parent.Fd()), component, 0o700); err != nil {
				return nil, fmt.Errorf("create CAS parent: %w", err)
			}
			created = true
			child, err = openPrivateDirectory(parent, component)
		}
		if err != nil {
			return nil, err
		}
		if created {
			if err := unix.Fchmod(int(child.Fd()), 0o700); err != nil {
				_ = child.Close()
				return nil, fmt.Errorf("set CAS parent mode: %w", err)
			}
		}
		if err := requirePrivateDirectory(child); err != nil {
			_ = child.Close()
			return nil, err
		}
		chain = append(chain, child)
	}
	return chain, nil
}

func openPrivateDirectory(parent *os.File, name string) (*os.File, error) {
	fd, err := unix.Openat(int(parent.Fd()), name, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(fd), filepath.Join(parent.Name(), name))
	if file == nil {
		_ = unix.Close(fd)
		return nil, errors.New("wrap CAS directory descriptor")
	}
	return file, nil
}

func openPrivateFile(parent *os.File, name string) (*os.File, error) {
	fd, err := unix.Openat(int(parent.Fd()), name, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(fd), filepath.Join(parent.Name(), name))
	if file == nil {
		_ = unix.Close(fd)
		return nil, errors.New("wrap CAS object descriptor")
	}
	if err := requirePrivateFile(file); err != nil {
		_ = file.Close()
		return nil, fmt.Errorf("%w: %v", ErrArtifactMismatch, err)
	}
	return file, nil
}

func requirePrivateDirectory(file *os.File) error {
	var stat unix.Stat_t
	if err := unix.Fstat(int(file.Fd()), &stat); err != nil {
		return err
	}
	if stat.Mode&unix.S_IFMT != unix.S_IFDIR || stat.Mode&0o7777 != 0o700 || stat.Uid != uint32(os.Getuid()) {
		return errors.New("unsafe CAS directory")
	}
	return nil
}

func requirePrivateFile(file *os.File) error {
	var stat unix.Stat_t
	if err := unix.Fstat(int(file.Fd()), &stat); err != nil {
		return err
	}
	if stat.Mode&unix.S_IFMT != unix.S_IFREG || stat.Mode&0o7777 != 0o600 || stat.Uid != uint32(os.Getuid()) {
		return errors.New("unsafe CAS file")
	}
	return nil
}

func closeDirectoryChain(chain []*os.File) {
	for index := len(chain) - 1; index >= 1; index-- {
		_ = chain[index].Close()
	}
}

func renameNoReplace(parent *os.File, oldName, newName string) error {
	return unix.RenameatxNp(int(parent.Fd()), oldName, int(parent.Fd()), newName, unix.RENAME_EXCL)
}

func validateExistingObject(ctx context.Context, file *os.File, expected Result) (int64, error) {
	info, err := file.Stat()
	if err != nil {
		return 0, fmt.Errorf("%w: inspect destination", ErrArtifactMismatch)
	}
	decoder, err := zstd.NewReader(file)
	if err != nil {
		return 0, fmt.Errorf("%w: invalid zstd object", ErrArtifactMismatch)
	}
	defer decoder.Close()
	hash := sha256.New()
	reader := &contextReader{ctx: ctx, reader: io.LimitReader(decoder, expected.Original+1)}
	written, copyErr := io.Copy(hash, reader)
	if copyErr != nil || written != expected.Original || hex.EncodeToString(hash.Sum(nil)) != expected.SHA256 {
		return 0, fmt.Errorf("%w: decoded hash/size/content", ErrArtifactMismatch)
	}
	return info.Size(), nil
}
