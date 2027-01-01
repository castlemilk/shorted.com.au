package archive

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"math"
	"os"
	"path"
	"sort"
	"strings"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/klauspost/compress/zstd"
	"golang.org/x/sys/unix"
	"google.golang.org/protobuf/encoding/protojson"
)

// VerifyMode controls completion assertions without changing the ledger/CAS
// checks. Partial is appropriate during acquisition and after takedown.
type VerifyMode string

const (
	VerifyPartial  VerifyMode = "partial"
	VerifyPreFinal VerifyMode = "pre-final"
	VerifyFinal    VerifyMode = "final"
)

const (
	verificationStreamBuffer = 32 * 1024
	maxManifestCompressed    = 16 * 1024 * 1024
	maxManifestDecoded       = 16 * 1024 * 1024
	maxDoneBytes             = 64 * 1024
)

// VerifyRequest selects an exploration and, optionally, one run whose completion
// markers are checked. Exploration-only partial verification covers every run.
type VerifyRequest struct {
	Root          *privatefs.Root
	ExplorationID string
	RunID         string
	Mode          VerifyMode
}

// VerifyReport contains only internal IDs and counts, never private paths or
// source content. Orphans and classified temporaries are recovery candidates;
// they are not repaired by ordinary verification.
type VerifyReport struct {
	Artifacts int
	Missing   int
	Orphans   int
	Temporary int

	MissingArtifactIDs []string
	OrphanArtifactIDs  []string
}

// WriterExclusion is implemented by browser.ArchiveLock. Cleanup must own an
// independent archive lock as well as SQLite's BEGIN IMMEDIATE writer lock.
type WriterExclusion interface {
	Acquire(context.Context) error
	Release() error
}

// CleanupRequest binds recovery to one pinned root and read-write ledger. The
// caller supplies the independent lock so offline tests and production use the
// same exclusion protocol.
type CleanupRequest struct {
	Root *privatefs.Root
	DB   *ledger.DB
	Lock WriterExclusion
}

type verificationQuerier interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

type artifactVerification struct {
	digest     string
	relative   string
	original   int64
	compressed int64
}

type cleanupCandidate struct {
	relative string
	digest   string
	device   uint64
	inode    uint64
}

// Verify performs only reads. A malformed, missing, stale or unsafe archive
// returns the closed verification_failed class; internal details remain in the
// ID/count report and are never wrapped into the public error.
func Verify(ctx context.Context, request VerifyRequest) (VerifyReport, error) {
	return verifyWithLedgerOpen(ctx, request, ledger.OpenReadOnly)
}

// VerifyInert performs ordinary offline verification without creating or
// changing storage. A non-checkpointed WAL fails closed instead of being ignored.
func VerifyInert(ctx context.Context, request VerifyRequest) (VerifyReport, error) {
	return verifyWithLedgerOpen(ctx, request, ledger.OpenReadOnlyInert)
}

func verifyWithLedgerOpen(ctx context.Context, request VerifyRequest, openLedger func(*privatefs.Root) (*ledger.DB, error)) (VerifyReport, error) {
	var report VerifyReport
	if request.Root == nil || request.ExplorationID == "" || !validVerifyMode(request.Mode) || openLedger == nil {
		return report, verificationFailed()
	}
	db, err := openLedger(request.Root)
	if err != nil {
		return report, verificationFailed()
	}
	report, err = verifyArchive(ctx, request, db)
	closeErr := db.Close()
	if err != nil || closeErr != nil {
		return report, verificationFailed()
	}
	return report, nil
}

func validVerifyMode(mode VerifyMode) bool {
	return mode == VerifyPartial || mode == VerifyPreFinal || mode == VerifyFinal
}

func verificationFailed() error {
	return fetch.NewPublicError(fetch.ClassVerificationFailed)
}

func verifyArchive(ctx context.Context, request VerifyRequest, db verificationQuerier) (VerifyReport, error) {
	root, err := request.Root.Duplicate()
	if err != nil {
		return VerifyReport{}, err
	}
	defer func() { _ = root.Close() }()

	report, _, err := verifyArtifacts(ctx, root, db)
	if err != nil {
		return report, err
	}
	if err := verifyRunMarkers(ctx, root, db, request); err != nil {
		return report, err
	}
	if report.Missing != 0 {
		return report, errors.New("referenced CAS objects are missing")
	}
	return report, nil
}

func verifyArtifacts(ctx context.Context, root *os.File, db verificationQuerier) (VerifyReport, []cleanupCandidate, error) {
	rows, err := db.QueryContext(ctx, `SELECT sha256, relative_path, original_size_bytes, compressed_size_bytes, codec FROM artifacts ORDER BY sha256`)
	if err != nil {
		return VerifyReport{}, nil, err
	}
	var artifacts []artifactVerification
	expected := make(map[string]artifactVerification)
	for rows.Next() {
		var artifact artifactVerification
		var codec string
		if err := rows.Scan(&artifact.digest, &artifact.relative, &artifact.original, &artifact.compressed, &codec); err != nil {
			_ = rows.Close()
			return VerifyReport{}, nil, err
		}
		if codec != "zstd" || !validArtifactRecord(artifact) {
			_ = rows.Close()
			return VerifyReport{}, nil, errors.New("invalid artifact row or path")
		}
		artifacts = append(artifacts, artifact)
		expected[artifact.relative] = artifact
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return VerifyReport{}, nil, err
	}

	report := VerifyReport{Artifacts: len(artifacts)}
	for _, artifact := range artifacts {
		err := verifyArtifactObject(ctx, root, artifact)
		if os.IsNotExist(err) {
			report.Missing++
			report.MissingArtifactIDs = append(report.MissingArtifactIDs, artifact.digest)
			continue
		}
		if err != nil {
			return report, nil, err
		}
	}
	candidates, err := walkObjects(root, expected, &report)
	if err != nil {
		return report, nil, err
	}
	return report, candidates, nil
}

func validArtifactRecord(artifact artifactVerification) bool {
	if len(artifact.digest) != sha256.Size*2 || !lowerHex(artifact.digest) || artifact.original < 0 || artifact.compressed < 0 {
		return false
	}
	components := strings.Split(artifact.relative, "/")
	if len(components) != 5 || components[0] != "objects" || components[1] != "sha256" ||
		components[2] != artifact.digest[:2] || components[3] != artifact.digest[2:4] || path.Clean(artifact.relative) != artifact.relative {
		return false
	}
	for _, extension := range []string{"html", "json", "jpg", "jpeg", "png", "webp", "gif", "pdf"} {
		if components[4] == artifact.digest+"."+extension+".zst" {
			return true
		}
	}
	return false
}

func lowerHex(value string) bool {
	for _, character := range value {
		if (character < '0' || character > '9') && (character < 'a' || character > 'f') {
			return false
		}
	}
	return true
}

func verifyArtifactObject(ctx context.Context, root *os.File, artifact artifactVerification) (resultErr error) {
	file, chain, stat, err := openPrivateGeneratedFile(root, artifact.relative)
	if err != nil {
		return err
	}
	defer closeVerifyFiles(chain)
	defer func() { _ = file.Close() }()
	if stat.size != artifact.compressed {
		return errors.New("artifact compressed size mismatch")
	}
	decoder, err := zstd.NewReader(file)
	if err != nil {
		return errors.New("invalid zstd artifact")
	}
	defer decoder.Close()
	written, digest, err := hashDecodedStream(ctx, readerOnly{Reader: decoder}, artifact.original)
	if err != nil || digest != artifact.digest {
		return errors.New("artifact decoded hash or size mismatch")
	}
	var after unix.Stat_t
	if err := unix.Fstat(int(file.Fd()), &after); err != nil {
		return err
	}
	if uint64(after.Dev) != stat.device || after.Ino != stat.inode || after.Size != artifact.compressed || written != artifact.original {
		return errors.New("artifact changed during verification")
	}
	return nil
}

// hashDecodedStream deliberately hides WriterTo and uses a fixed small buffer,
// so verification never allocates or reads a complete CAS object into memory.
func hashDecodedStream(ctx context.Context, decoded io.Reader, expectedOriginal int64) (int64, string, error) {
	if expectedOriginal < 0 {
		return 0, "", errors.New("negative decoded size")
	}
	limit := expectedOriginal
	if limit < math.MaxInt64 {
		limit++
	}
	hash := sha256.New()
	reader := &verificationContextReader{ctx: ctx, reader: io.LimitReader(decoded, limit)}
	written, err := io.CopyBuffer(hash, readerOnly{Reader: reader}, make([]byte, verificationStreamBuffer))
	if err != nil {
		return 0, "", err
	}
	if written != expectedOriginal {
		return written, hex.EncodeToString(hash.Sum(nil)), errors.New("decoded size mismatch")
	}
	return written, hex.EncodeToString(hash.Sum(nil)), nil
}

type readerOnly struct{ io.Reader }

type verificationContextReader struct {
	ctx    context.Context
	reader io.Reader
}

func (reader *verificationContextReader) Read(buffer []byte) (int, error) {
	if err := reader.ctx.Err(); err != nil {
		return 0, err
	}
	return reader.reader.Read(buffer)
}

type verifyFileStat struct {
	device uint64
	inode  uint64
	size   int64
}

// openPrivateGeneratedFile stats every path component without following links,
// opens relative to pinned descriptors, then verifies the opened file identity.
func openPrivateGeneratedFile(root *os.File, relative string) (*os.File, []*os.File, verifyFileStat, error) {
	components := strings.Split(relative, "/")
	if len(components) < 2 || path.Clean(relative) != relative || strings.HasPrefix(relative, "/") {
		return nil, nil, verifyFileStat{}, errors.New("unsafe generated path")
	}
	chain := []*os.File{root}
	parent := root
	for _, component := range components[:len(components)-1] {
		if !safePathComponent(component) {
			closeVerifyFiles(chain)
			return nil, nil, verifyFileStat{}, errors.New("unsafe generated path component")
		}
		var entry unix.Stat_t
		if err := unix.Fstatat(int(parent.Fd()), component, &entry, unix.AT_SYMLINK_NOFOLLOW); err != nil {
			closeVerifyFiles(chain)
			return nil, nil, verifyFileStat{}, err
		}
		if !privateStat(&entry, unix.S_IFDIR, 0o700) {
			closeVerifyFiles(chain)
			return nil, nil, verifyFileStat{}, errors.New("unsafe generated directory")
		}
		fd, err := unix.Openat(int(parent.Fd()), component, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
		if err != nil {
			closeVerifyFiles(chain)
			return nil, nil, verifyFileStat{}, err
		}
		child := os.NewFile(uintptr(fd), component)
		if child == nil {
			_ = unix.Close(fd)
			closeVerifyFiles(chain)
			return nil, nil, verifyFileStat{}, errors.New("wrap generated directory")
		}
		chain = append(chain, child)
		parent = child
	}
	name := components[len(components)-1]
	if !safePathComponent(name) {
		closeVerifyFiles(chain)
		return nil, nil, verifyFileStat{}, errors.New("unsafe generated filename")
	}
	var before unix.Stat_t
	if err := unix.Fstatat(int(parent.Fd()), name, &before, unix.AT_SYMLINK_NOFOLLOW); err != nil {
		closeVerifyFiles(chain)
		return nil, nil, verifyFileStat{}, err
	}
	if !privateStat(&before, unix.S_IFREG, 0o600) {
		closeVerifyFiles(chain)
		return nil, nil, verifyFileStat{}, errors.New("unsafe generated file")
	}
	fd, err := unix.Openat(int(parent.Fd()), name, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		closeVerifyFiles(chain)
		return nil, nil, verifyFileStat{}, err
	}
	file := os.NewFile(uintptr(fd), name)
	if file == nil {
		_ = unix.Close(fd)
		closeVerifyFiles(chain)
		return nil, nil, verifyFileStat{}, errors.New("wrap generated file")
	}
	var opened unix.Stat_t
	if err := unix.Fstat(fd, &opened); err != nil {
		_ = file.Close()
		closeVerifyFiles(chain)
		return nil, nil, verifyFileStat{}, err
	}
	if !privateStat(&opened, unix.S_IFREG, 0o600) || opened.Dev != before.Dev || opened.Ino != before.Ino {
		_ = file.Close()
		closeVerifyFiles(chain)
		return nil, nil, verifyFileStat{}, errors.New("generated file changed during open")
	}
	return file, chain, verifyFileStat{device: uint64(opened.Dev), inode: opened.Ino, size: opened.Size}, nil
}

func closeVerifyFiles(chain []*os.File) {
	for index := len(chain) - 1; index >= 1; index-- {
		_ = chain[index].Close()
	}
}

func safePathComponent(component string) bool {
	return component != "" && component != "." && component != ".." && !strings.ContainsAny(component, "/\\\x00")
}

func privateStat(stat *unix.Stat_t, fileType uint16, mode uint16) bool {
	return uint32(stat.Mode)&uint32(unix.S_IFMT) == uint32(fileType) &&
		uint32(stat.Mode)&0o7777 == uint32(mode) && stat.Uid == uint32(os.Getuid())
}

func walkObjects(root *os.File, expected map[string]artifactVerification, report *VerifyReport) ([]cleanupCandidate, error) {
	var candidates []cleanupCandidate
	// Duplicated directory descriptors share their directory offset. Rewind so a
	// preceding verification cannot make a later cleanup miss every candidate.
	if _, err := root.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	rootEntries, err := root.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	objectsPresent := false
	for _, entry := range rootEntries {
		name := entry.Name()
		if name == "objects" {
			objectsPresent = true
			continue
		}
		if strings.HasPrefix(name, ".cas-original-") && strings.HasSuffix(name, ".tmp") {
			middle := strings.TrimSuffix(strings.TrimPrefix(name, ".cas-original-"), ".tmp")
			if !validTemporaryID(middle) {
				return nil, errors.New("invalid original temporary filename")
			}
			stat, err := statPrivateEntry(root, name, unix.S_IFREG, 0o600)
			if err != nil {
				return nil, err
			}
			report.Temporary++
			candidates = append(candidates, cleanupCandidate{relative: name, device: uint64(stat.Dev), inode: stat.Ino})
		}
	}
	if !objectsPresent {
		if len(expected) != 0 {
			return candidates, nil
		}
		return candidates, nil
	}
	objects, err := openPrivateDirectory(root, "objects")
	if err != nil {
		return nil, err
	}
	defer func() { _ = objects.Close() }()
	sha, err := onlyPrivateChildDirectory(objects, "sha256")
	if err != nil {
		return nil, err
	}
	defer func() { _ = sha.Close() }()

	firstShards, err := sha.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	for _, firstEntry := range firstShards {
		first := firstEntry.Name()
		if len(first) != 2 || !lowerHex(first) {
			return nil, errors.New("unexpected object shard")
		}
		firstDir, err := openPrivateDirectory(sha, first)
		if err != nil {
			return nil, err
		}
		secondEntries, err := firstDir.ReadDir(-1)
		if err != nil {
			_ = firstDir.Close()
			return nil, err
		}
		for _, secondEntry := range secondEntries {
			second := secondEntry.Name()
			if len(second) != 2 || !lowerHex(second) {
				_ = firstDir.Close()
				return nil, errors.New("unexpected nested object shard")
			}
			secondDir, err := openPrivateDirectory(firstDir, second)
			if err != nil {
				_ = firstDir.Close()
				return nil, err
			}
			entries, err := secondDir.ReadDir(-1)
			if err != nil {
				_ = secondDir.Close()
				_ = firstDir.Close()
				return nil, err
			}
			for _, entry := range entries {
				name := entry.Name()
				if temporaryObjectName(first, second, name) {
					stat, err := statPrivateEntry(secondDir, name, unix.S_IFREG, 0o600)
					if err != nil {
						_ = secondDir.Close()
						_ = firstDir.Close()
						return nil, err
					}
					relative := "objects/sha256/" + first + "/" + second + "/" + name
					report.Temporary++
					candidates = append(candidates, cleanupCandidate{relative: relative, device: uint64(stat.Dev), inode: stat.Ino})
					continue
				}
				digest, ok := objectDigestFromName(first, second, name)
				if !ok {
					_ = secondDir.Close()
					_ = firstDir.Close()
					return nil, errors.New("unexpected object path")
				}
				stat, err := statPrivateEntry(secondDir, name, unix.S_IFREG, 0o600)
				if err != nil {
					_ = secondDir.Close()
					_ = firstDir.Close()
					return nil, err
				}
				relative := "objects/sha256/" + first + "/" + second + "/" + name
				if _, referenced := expected[relative]; referenced {
					continue
				}
				report.Orphans++
				report.OrphanArtifactIDs = append(report.OrphanArtifactIDs, digest)
				candidates = append(candidates, cleanupCandidate{relative: relative, digest: digest, device: uint64(stat.Dev), inode: stat.Ino})
			}
			if err := secondDir.Close(); err != nil {
				_ = firstDir.Close()
				return nil, err
			}
		}
		if err := firstDir.Close(); err != nil {
			return nil, err
		}
	}
	sort.Strings(report.OrphanArtifactIDs)
	return candidates, nil
}

func onlyPrivateChildDirectory(parent *os.File, name string) (*os.File, error) {
	entries, err := parent.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	if len(entries) != 1 || entries[0].Name() != name {
		return nil, errors.New("unexpected object tree entries")
	}
	return openPrivateDirectory(parent, name)
}

func openPrivateDirectory(parent *os.File, name string) (*os.File, error) {
	if !safePathComponent(name) {
		return nil, errors.New("unsafe directory name")
	}
	if _, err := statPrivateEntry(parent, name, unix.S_IFDIR, 0o700); err != nil {
		return nil, err
	}
	fd, err := unix.Openat(int(parent.Fd()), name, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(fd), name)
	if file == nil {
		_ = unix.Close(fd)
		return nil, errors.New("wrap object directory")
	}
	var stat unix.Stat_t
	if err := unix.Fstat(fd, &stat); err != nil || !privateStat(&stat, unix.S_IFDIR, 0o700) {
		_ = file.Close()
		return nil, errors.New("unsafe opened object directory")
	}
	return file, nil
}

func statPrivateEntry(parent *os.File, name string, fileType uint16, mode uint16) (*unix.Stat_t, error) {
	var stat unix.Stat_t
	if err := unix.Fstatat(int(parent.Fd()), name, &stat, unix.AT_SYMLINK_NOFOLLOW); err != nil {
		return nil, err
	}
	if !privateStat(&stat, fileType, mode) {
		return nil, errors.New("unsafe object entry")
	}
	return &stat, nil
}

func objectDigestFromName(first, second, name string) (string, bool) {
	for _, extension := range []string{"html", "json", "jpg", "jpeg", "png", "webp", "gif", "pdf"} {
		suffix := "." + extension + ".zst"
		if !strings.HasSuffix(name, suffix) {
			continue
		}
		digest := strings.TrimSuffix(name, suffix)
		if len(digest) == 64 && lowerHex(digest) && digest[:2] == first && digest[2:4] == second {
			return digest, true
		}
	}
	return "", false
}

func temporaryObjectName(first, second, name string) bool {
	if !strings.HasPrefix(name, ".") {
		return false
	}
	remainder := strings.TrimPrefix(name, ".")
	separator := strings.LastIndex(remainder, ".tmp-")
	if separator < 0 || len(remainder[separator:]) != len(".tmp-")+32 || !lowerHex(remainder[separator+len(".tmp-"):]) {
		return false
	}
	_, ok := objectDigestFromName(first, second, remainder[:separator])
	return ok
}

func validTemporaryID(value string) bool {
	if value == "" || len(value) > 128 {
		return false
	}
	for _, character := range value {
		if (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') ||
			(character >= '0' && character <= '9') || character == '-' || character == '_' {
			continue
		}
		return false
	}
	return true
}

// CleanupOrphans holds both exclusion layers for the complete rescan and unlink
// sequence. Every candidate is re-statted by descriptor and every orphan is
// checked against the current transaction immediately before unlink.
func CleanupOrphans(ctx context.Context, request CleanupRequest) (VerifyReport, error) {
	var report VerifyReport
	if request.Root == nil || request.DB == nil || request.DB.DB == nil || request.Lock == nil {
		return report, verificationFailed()
	}
	if err := request.Lock.Acquire(ctx); err != nil {
		return report, verificationFailed()
	}
	owned := true
	defer func() {
		if owned {
			_ = request.Lock.Release()
		}
	}()
	if err := ledger.VerifyIntegrity(ctx, request.DB); err != nil {
		return report, verificationFailed()
	}
	root, err := request.Root.Duplicate()
	if err != nil {
		return report, verificationFailed()
	}
	defer func() { _ = root.Close() }()

	err = request.DB.WriteTx(ctx, func(tx *sql.Tx) error {
		if err := checkCleanupExclusion(ctx, tx); err != nil {
			return err
		}
		var candidates []cleanupCandidate
		var err error
		report, candidates, err = verifyArtifacts(ctx, root, tx)
		if err != nil || report.Missing != 0 {
			return errors.New("artifact verification prevents cleanup")
		}
		for _, candidate := range candidates {
			if err := checkCleanupExclusion(ctx, tx); err != nil {
				return err
			}
			if candidate.digest != "" {
				var references int
				if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM artifacts WHERE relative_path = ? OR sha256 = ?`, candidate.relative, candidate.digest).Scan(&references); err != nil {
					return err
				}
				if references != 0 {
					return errors.New("orphan became referenced")
				}
			}
			parent, name, err := revalidateCleanupCandidate(root, candidate)
			if err != nil {
				return err
			}
			if err := checkCleanupExclusion(ctx, tx); err != nil {
				_ = parent.Close()
				return err
			}
			if err := unix.Unlinkat(int(parent.Fd()), name, 0); err != nil {
				_ = parent.Close()
				return err
			}
			if err := parent.Close(); err != nil {
				return err
			}
		}
		return nil
	})
	releaseErr := request.Lock.Release()
	owned = false
	if err != nil || releaseErr != nil {
		return report, verificationFailed()
	}
	return report, nil
}

func checkCleanupExclusion(ctx context.Context, tx *sql.Tx) error {
	var active int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM runs WHERE state = 'running'`).Scan(&active); err != nil {
		return err
	}
	if active != 0 {
		return ledger.ErrLeaseHeld
	}
	var inconsistent int
	// A revision may legitimately exceed every remaining token after takedown
	// deletes the newest runs. A persisted run ahead of its exploration revision
	// is always stale and must fail closed before any filesystem mutation.
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM runs r
		JOIN explorations e ON e.exploration_id = r.exploration_id
		WHERE r.fencing_token > e.fencing_revision`).Scan(&inconsistent); err != nil {
		return err
	}
	if inconsistent != 0 {
		return ledger.ErrFenced
	}
	return nil
}

func revalidateCleanupCandidate(root *os.File, candidate cleanupCandidate) (*os.File, string, error) {
	components := strings.Split(candidate.relative, "/")
	parent := root
	owned := false
	for _, component := range components[:len(components)-1] {
		next, err := openPrivateDirectory(parent, component)
		if owned {
			_ = parent.Close()
		}
		if err != nil {
			return nil, "", err
		}
		parent = next
		owned = true
	}
	name := components[len(components)-1]
	stat, err := statPrivateEntry(parent, name, unix.S_IFREG, 0o600)
	if err != nil || uint64(stat.Dev) != candidate.device || stat.Ino != candidate.inode {
		if owned {
			_ = parent.Close()
		}
		return nil, "", errors.New("cleanup candidate changed")
	}
	if !owned {
		duplicate, err := unix.FcntlInt(parent.Fd(), unix.F_DUPFD_CLOEXEC, 0)
		if err != nil {
			return nil, "", err
		}
		parent = os.NewFile(uintptr(duplicate), "cleanup-root")
		if parent == nil {
			_ = unix.Close(duplicate)
			return nil, "", errors.New("wrap cleanup root")
		}
	}
	return parent, name, nil
}

type runFinalization struct {
	found          bool
	explorationID  string
	firstRunID     string
	secondRunID    string
	manifestSHA    string
	revision       int64
	explorationRev int64
}

type runMarkerState struct {
	manifestPresent bool
	donePresent     bool
}

func verifyRunMarkers(ctx context.Context, root *os.File, db verificationQuerier, request VerifyRequest) error {
	selected, err := selectedVerificationRuns(ctx, db, request)
	if err != nil {
		return err
	}
	discovered, err := discoverRunMarkers(root)
	if err != nil {
		return err
	}
	for _, runID := range selected {
		discovered[runID] = struct{}{}
	}
	runIDs := make([]string, 0, len(discovered))
	for runID := range discovered {
		runIDs = append(runIDs, runID)
	}
	sort.Strings(runIDs)
	states := make(map[string]runMarkerState, len(runIDs))
	for _, runID := range runIDs {
		state, err := validatePresentRunMarkers(ctx, root, db, runID)
		if err != nil {
			return err
		}
		states[runID] = state
	}
	for _, runID := range selected {
		state := states[runID]
		if request.Mode == VerifyPreFinal && !state.manifestPresent {
			return errors.New("pre-final manifest is missing")
		}
		if request.Mode == VerifyFinal && (!state.manifestPresent || !state.donePresent) {
			return errors.New("final completion is not durable")
		}
	}
	return nil
}

// discoverRunMarkers examines the marker directories themselves rather than
// deriving visibility from current run rows. Atomic publication temporaries do
// not have marker suffixes; every actual marker is no-follow stat checked here
// and opened and validated later, including markers for deleted runs.
func discoverRunMarkers(root *os.File) (map[string]struct{}, error) {
	discovered := make(map[string]struct{})
	for _, directory := range []struct {
		name   string
		suffix string
	}{{name: "manifests", suffix: ".protojson.zst"}, {name: "runs", suffix: ".done"}} {
		dir, err := openPrivateDirectory(root, directory.name)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		entries, readErr := dir.ReadDir(-1)
		if readErr != nil {
			_ = dir.Close()
			return nil, readErr
		}
		for _, entry := range entries {
			name := entry.Name()
			if !strings.HasSuffix(name, directory.suffix) {
				continue
			}
			runID := strings.TrimSuffix(name, directory.suffix)
			if !validTemporaryID(runID) {
				_ = dir.Close()
				return nil, errors.New("invalid completion marker filename")
			}
			if _, err := statPrivateEntry(dir, name, unix.S_IFREG, 0o600); err != nil {
				_ = dir.Close()
				return nil, err
			}
			discovered[runID] = struct{}{}
		}
		if err := dir.Close(); err != nil {
			return nil, err
		}
	}
	return discovered, nil
}

func validatePresentRunMarkers(ctx context.Context, root *os.File, db verificationQuerier, runID string) (runMarkerState, error) {
	state := runMarkerState{}
	// Run IDs and final_run_id are globally unique. Resolve the marker's own
	// binding instead of inheriting the exploration selected for mode assertions.
	finalization, err := loadRunFinalization(ctx, db, runID)
	if err != nil {
		return state, err
	}
	manifest, manifestSHA, present, err := readRunManifest(root, "manifests/"+runID+".protojson.zst")
	if err != nil {
		return state, err
	}
	state.manifestPresent = present
	done, donePresent, err := readRunDone(root, "runs/"+runID+".done")
	if err != nil {
		return state, err
	}
	state.donePresent = donePresent
	if present {
		explorationID := manifest.GetExplorationId()
		if finalization.found && finalization.explorationID != explorationID {
			return state, errors.New("manifest and finalization explorations differ")
		}
		if err := validateManifestBinding(ctx, db, explorationID, runID, manifest); err != nil {
			return state, err
		}
	}
	if finalization.found {
		if !present || !donePresent || finalization.manifestSHA != manifestSHA || finalization.revision != int64(manifest.GetCompletionRevision()) ||
			finalization.revision != finalization.explorationRev || done.RunID != runID || done.ManifestSHA256 != manifestSHA ||
			done.CompletionRevision == nil || *done.CompletionRevision != uint64(finalization.revision) {
			return state, errors.New("finalized markers are missing or mismatched")
		}
	}
	if donePresent {
		if !present || !finalization.found || done.RunID != runID || done.ManifestSHA256 != manifestSHA ||
			done.CompletionRevision == nil || *done.CompletionRevision != manifest.GetCompletionRevision() {
			return state, errors.New("stale done marker")
		}
	}
	return state, nil
}

func selectedVerificationRuns(ctx context.Context, db verificationQuerier, request VerifyRequest) ([]string, error) {
	if request.Mode == VerifyFinal && request.RunID == "" {
		return nil, errors.New("final verification requires an explicit run ID")
	}
	if request.RunID != "" {
		var exists int
		if err := db.QueryRowContext(ctx, `SELECT 1 FROM runs WHERE run_id = ? AND exploration_id = ?`, request.RunID, request.ExplorationID).Scan(&exists); err != nil {
			return nil, err
		}
		return []string{request.RunID}, nil
	}
	if request.Mode != VerifyPartial {
		var runID string
		err := db.QueryRowContext(ctx, `SELECT final_run_id FROM run_finalizations WHERE exploration_id = ?`, request.ExplorationID).Scan(&runID)
		if err == nil {
			return []string{runID}, nil
		}
		if !errors.Is(err, sql.ErrNoRows) || request.Mode == VerifyFinal {
			return nil, errors.New("no finalized run selected")
		}
		if err := db.QueryRowContext(ctx, `SELECT smoke_run_id FROM exploration_targets
			WHERE exploration_id = ? AND smoke_sequence = 2 AND smoke_run_id IS NOT NULL`, request.ExplorationID).Scan(&runID); err != nil {
			return nil, err
		}
		return []string{runID}, nil
	}
	rows, err := db.QueryContext(ctx, `SELECT run_id FROM runs WHERE exploration_id = ? ORDER BY run_id`, request.ExplorationID)
	if err != nil {
		return nil, err
	}
	var runIDs []string
	for rows.Next() {
		var runID string
		if err := rows.Scan(&runID); err != nil {
			_ = rows.Close()
			return nil, err
		}
		runIDs = append(runIDs, runID)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, err
	}
	var exploration int
	if err := db.QueryRowContext(ctx, `SELECT 1 FROM explorations WHERE exploration_id = ?`, request.ExplorationID).Scan(&exploration); err != nil {
		return nil, err
	}
	return runIDs, nil
}

func loadRunFinalization(ctx context.Context, db verificationQuerier, runID string) (runFinalization, error) {
	record := runFinalization{}
	err := db.QueryRowContext(ctx, `SELECT f.exploration_id, f.first_run_id, f.second_run_id, f.manifest_sha256, f.revision, e.completion_revision
		FROM run_finalizations f JOIN explorations e ON e.exploration_id = f.exploration_id
		WHERE f.final_run_id = ?`, runID).
		Scan(&record.explorationID, &record.firstRunID, &record.secondRunID, &record.manifestSHA, &record.revision, &record.explorationRev)
	if errors.Is(err, sql.ErrNoRows) {
		return record, nil
	}
	if err != nil {
		return record, err
	}
	record.found = true
	if record.firstRunID == record.secondRunID || record.secondRunID != runID {
		return record, errors.New("invalid finalization binding")
	}
	return record, nil
}

type runDone struct {
	RunID              string  `json:"run_id"`
	ManifestSHA256     string  `json:"manifest_sha256"`
	CompletionRevision *uint64 `json:"completion_revision"`
}

func readRunDone(root *os.File, relative string) (runDone, bool, error) {
	file, chain, stat, err := openPrivateGeneratedFile(root, relative)
	if os.IsNotExist(err) {
		return runDone{}, false, nil
	}
	if err != nil {
		return runDone{}, false, err
	}
	defer closeVerifyFiles(chain)
	defer func() { _ = file.Close() }()
	if stat.size > maxDoneBytes {
		return runDone{}, false, errors.New("done marker too large")
	}
	decoder := json.NewDecoder(io.LimitReader(file, maxDoneBytes+1))
	decoder.DisallowUnknownFields()
	var done runDone
	if err := decoder.Decode(&done); err != nil {
		return runDone{}, false, err
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		return runDone{}, false, errors.New("done marker has trailing content")
	}
	if done.RunID == "" || len(done.ManifestSHA256) != 64 || !lowerHex(done.ManifestSHA256) || done.CompletionRevision == nil {
		return runDone{}, false, errors.New("invalid done marker")
	}
	return done, true, nil
}

func readRunManifest(root *os.File, relative string) (*proto.RunManifest, string, bool, error) {
	file, chain, stat, err := openPrivateGeneratedFile(root, relative)
	if os.IsNotExist(err) {
		return nil, "", false, nil
	}
	if err != nil {
		return nil, "", false, err
	}
	defer closeVerifyFiles(chain)
	defer func() { _ = file.Close() }()
	if stat.size > maxManifestCompressed {
		return nil, "", false, errors.New("manifest too large")
	}
	compressedHash := sha256.New()
	decoder, err := zstd.NewReader(io.TeeReader(file, compressedHash))
	if err != nil {
		return nil, "", false, err
	}
	encoded, readErr := io.ReadAll(io.LimitReader(readerOnly{Reader: decoder}, maxManifestDecoded+1))
	decoder.Close()
	if readErr != nil || len(encoded) > maxManifestDecoded {
		return nil, "", false, errors.New("invalid manifest stream")
	}
	if _, err := io.Copy(compressedHash, file); err != nil {
		return nil, "", false, err
	}
	manifest := &proto.RunManifest{}
	if err := protojson.Unmarshal(encoded, manifest); err != nil {
		return nil, "", false, err
	}
	return manifest, hex.EncodeToString(compressedHash.Sum(nil)), true, nil
}

func validateManifestBinding(ctx context.Context, db verificationQuerier, explorationID, runID string, manifest *proto.RunManifest) error {
	if manifest == nil || manifest.GetRunId() != runID || manifest.GetExplorationId() != explorationID || len(manifest.GetContributingRunIds()) != 2 ||
		manifest.GetContributingRunIds()[0] == manifest.GetContributingRunIds()[1] || manifest.GetContributingRunIds()[1] != runID {
		return errors.New("manifest run binding mismatch")
	}
	targets := make(map[string]struct{}, 2)
	for index, contributingRunID := range manifest.GetContributingRunIds() {
		var targetID, state string
		var sequence int
		var smokePassed bool
		err := db.QueryRowContext(ctx, `SELECT r.target_id, r.state, m.smoke_sequence, m.smoke_passed
			FROM runs r JOIN exploration_targets m ON m.exploration_id = r.exploration_id AND m.target_id = r.target_id
			WHERE r.run_id = ? AND r.exploration_id = ? AND m.smoke_run_id = r.run_id`, contributingRunID, explorationID).
			Scan(&targetID, &state, &sequence, &smokePassed)
		if err != nil || state != "succeeded" || sequence != index+1 || !smokePassed {
			return errors.New("manifest contributing run is stale")
		}
		if _, duplicate := targets[targetID]; duplicate {
			return errors.New("manifest contributing targets are not distinct")
		}
		targets[targetID] = struct{}{}
	}
	return nil
}
