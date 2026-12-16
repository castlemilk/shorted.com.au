package ledger

import (
	"errors"
	"fmt"
	"io"
	"os"
	"sort"
	"strings"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/klauspost/compress/zstd"
	"golang.org/x/sys/unix"
	"google.golang.org/protobuf/encoding/protojson"
)

const (
	maxDeleteManifestCompressed = 16 * 1024 * 1024
	maxDeleteManifestDecoded    = 16 * 1024 * 1024
)

// discoverDeleteManifestRuns finds markers by exact persisted target identity.
// A pre-final manifest has no finalization row, and its final run can belong to
// the surviving contributor, so run/finalization queries alone are insufficient.
func discoverDeleteManifestRuns(root *privatefs.Root, source, listingID string) ([]string, error) {
	if root == nil || (source != "rea" && source != "domain") || listingID == "" {
		return nil, errors.New("invalid manifest takedown membership query")
	}
	rootDir, err := root.Duplicate()
	if err != nil {
		return nil, err
	}
	defer func() { _ = rootDir.Close() }()
	manifestDir, err := openDeleteManifestDirectory(rootDir)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer func() { _ = manifestDir.Close() }()
	entries, err := manifestDir.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	seen := make(map[string]struct{})
	for _, entry := range entries {
		name := entry.Name()
		if !strings.HasSuffix(name, ".protojson.zst") {
			continue
		}
		runID := strings.TrimSuffix(name, ".protojson.zst")
		if !validDeleteRunID(runID) {
			return nil, errors.New("unsafe takedown manifest filename")
		}
		manifest, err := readDeleteManifest(manifestDir, name)
		if err != nil {
			return nil, err
		}
		if manifest.GetRunId() != runID {
			return nil, errors.New("takedown manifest run binding mismatch")
		}
		for _, target := range manifest.GetTargets() {
			if deleteManifestSourceName(target.GetSource()) == source && target.GetListingId() == listingID {
				seen[runID] = struct{}{}
				break
			}
		}
	}
	markers := make([]string, 0, len(seen))
	for runID := range seen {
		markers = append(markers, runID)
	}
	sort.Strings(markers)
	return markers, nil
}

func openDeleteManifestDirectory(root *os.File) (*os.File, error) {
	var stat unix.Stat_t
	if err := unix.Fstatat(int(root.Fd()), "manifests", &stat, unix.AT_SYMLINK_NOFOLLOW); err != nil {
		return nil, err
	}
	if !deletePrivateStat(&stat, unix.S_IFDIR, 0o700) {
		return nil, errors.New("unsafe takedown manifest directory")
	}
	fd, err := unix.Openat(int(root.Fd()), "manifests", unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	directory := os.NewFile(uintptr(fd), "manifests")
	if directory == nil {
		_ = unix.Close(fd)
		return nil, errors.New("wrap takedown manifest directory")
	}
	if err := unix.Fstat(fd, &stat); err != nil || !deletePrivateStat(&stat, unix.S_IFDIR, 0o700) {
		_ = directory.Close()
		return nil, errors.New("unsafe opened takedown manifest directory")
	}
	return directory, nil
}

func readDeleteManifest(directory *os.File, name string) (*proto.RunManifest, error) {
	var before unix.Stat_t
	if err := unix.Fstatat(int(directory.Fd()), name, &before, unix.AT_SYMLINK_NOFOLLOW); err != nil {
		return nil, err
	}
	if !deletePrivateStat(&before, unix.S_IFREG, 0o600) || before.Size > maxDeleteManifestCompressed {
		return nil, errors.New("unsafe takedown manifest file")
	}
	fd, err := unix.Openat(int(directory.Fd()), name, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(fd), name)
	if file == nil {
		_ = unix.Close(fd)
		return nil, errors.New("wrap takedown manifest file")
	}
	defer func() { _ = file.Close() }()
	var opened unix.Stat_t
	if err := unix.Fstat(fd, &opened); err != nil {
		return nil, err
	}
	if !deletePrivateStat(&opened, unix.S_IFREG, 0o600) || opened.Dev != before.Dev || opened.Ino != before.Ino {
		return nil, errors.New("takedown manifest changed during open")
	}
	decoder, err := zstd.NewReader(file)
	if err != nil {
		return nil, fmt.Errorf("decode takedown manifest: %w", err)
	}
	encoded, readErr := io.ReadAll(io.LimitReader(decoder, maxDeleteManifestDecoded+1))
	decoder.Close()
	if readErr != nil || len(encoded) > maxDeleteManifestDecoded {
		return nil, errors.New("invalid takedown manifest stream")
	}
	manifest := &proto.RunManifest{}
	if err := protojson.Unmarshal(encoded, manifest); err != nil {
		return nil, errors.New("invalid takedown manifest membership")
	}
	return manifest, nil
}

func deleteManifestSourceName(source proto.Source) string {
	switch source {
	case proto.Source_SOURCE_REA:
		return "rea"
	case proto.Source_SOURCE_DOMAIN:
		return "domain"
	default:
		return ""
	}
}
