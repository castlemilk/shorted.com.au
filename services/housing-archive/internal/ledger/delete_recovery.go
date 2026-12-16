package ledger

import (
	"context"
	"database/sql"
	"errors"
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

type deleteRecoveryMarker struct {
	runID         string
	explorationID string
}

// recoverDelete reconstructs an interrupted takedown from the durable manifest
// target membership. A missing target without an exact matching manifest is not
// a successful no-op: there is no evidence that deletion ever began.
func recoverDelete(ctx context.Context, request DeleteRequest) (DeleteSummary, error) {
	markers, err := findDeleteRecoveryMarkers(request.Root, request.Source, request.ListingID)
	if err != nil {
		return DeleteSummary{}, err
	}
	if len(markers) == 0 {
		return DeleteSummary{}, ErrDeleteTargetNotFound
	}
	mutation := deleteMutation{}
	explorations := make(map[string]struct{})
	for _, marker := range markers {
		mutation.markerRunIDs = append(mutation.markerRunIDs, marker.runID)
		explorations[marker.explorationID] = struct{}{}
	}
	for explorationID := range explorations {
		mutation.explorationIDs = append(mutation.explorationIDs, explorationID)
	}
	sort.Strings(mutation.explorationIDs)
	if err := request.DB.Checkpoint(ctx); err != nil {
		return DeleteSummary{}, err
	}
	// The relational deletion and observation counts committed before the crash;
	// this invocation reports the one recovered target and cleanup performed now.
	return cleanupDeleteMutation(ctx, request, mutation, DeleteSummary{Targets: 1}, true)
}

func findDeleteRecoveryMarkers(root *privatefs.Root, source, listingID string) ([]deleteRecoveryMarker, error) {
	directory, err := openDeleteManifestDirectory(root)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer func() { _ = directory.Close() }()
	entries, err := directory.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	var markers []deleteRecoveryMarker
	for _, entry := range entries {
		name := entry.Name()
		if !strings.HasSuffix(name, ".protojson.zst") {
			continue
		}
		runID := strings.TrimSuffix(name, ".protojson.zst")
		if !validDeleteRunID(runID) {
			return nil, errors.New("unsafe recovery manifest identity")
		}
		manifest, err := readDeleteRecoveryManifest(directory, name)
		if err != nil {
			return nil, err
		}
		if manifest.GetRunId() != runID || manifest.GetExplorationId() == "" {
			return nil, errors.New("recovery manifest identity mismatch")
		}
		matched := false
		for _, target := range manifest.GetTargets() {
			if target.GetListingId() == listingID && deleteManifestSource(target.GetSource()) == source {
				matched = true
				break
			}
		}
		if matched {
			markers = append(markers, deleteRecoveryMarker{runID: runID, explorationID: manifest.GetExplorationId()})
		}
	}
	sort.Slice(markers, func(i, j int) bool { return markers[i].runID < markers[j].runID })
	return markers, nil
}

func deleteManifestSource(source proto.Source) string {
	switch source {
	case proto.Source_SOURCE_REA:
		return "rea"
	case proto.Source_SOURCE_DOMAIN:
		return "domain"
	default:
		return ""
	}
}

func openDeleteManifestDirectory(root *privatefs.Root) (*os.File, error) {
	parent, err := root.Duplicate()
	if err != nil {
		return nil, err
	}
	defer func() { _ = parent.Close() }()
	var stat unix.Stat_t
	if err := unix.Fstatat(int(parent.Fd()), "manifests", &stat, unix.AT_SYMLINK_NOFOLLOW); err != nil {
		return nil, err
	}
	if !deletePrivateStat(&stat, unix.S_IFDIR, 0o700) {
		return nil, errors.New("unsafe recovery manifest directory")
	}
	fd, err := unix.Openat(int(parent.Fd()), "manifests", unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	directory := os.NewFile(uintptr(fd), "manifests")
	if directory == nil {
		_ = unix.Close(fd)
		return nil, errors.New("wrap recovery manifest directory")
	}
	var opened unix.Stat_t
	if err := unix.Fstat(fd, &opened); err != nil || !deletePrivateStat(&opened, unix.S_IFDIR, 0o700) || opened.Dev != stat.Dev || opened.Ino != stat.Ino {
		_ = directory.Close()
		return nil, errors.New("recovery manifest directory changed during open")
	}
	return directory, nil
}

func readDeleteRecoveryManifest(directory *os.File, name string) (*proto.RunManifest, error) {
	var before unix.Stat_t
	if err := unix.Fstatat(int(directory.Fd()), name, &before, unix.AT_SYMLINK_NOFOLLOW); err != nil {
		return nil, err
	}
	if !deletePrivateStat(&before, unix.S_IFREG, 0o600) || before.Size > maxDeleteManifestCompressed {
		return nil, errors.New("unsafe recovery manifest file")
	}
	fd, err := unix.Openat(int(directory.Fd()), name, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(fd), name)
	if file == nil {
		_ = unix.Close(fd)
		return nil, errors.New("wrap recovery manifest")
	}
	defer func() { _ = file.Close() }()
	var opened unix.Stat_t
	if err := unix.Fstat(fd, &opened); err != nil || !deletePrivateStat(&opened, unix.S_IFREG, 0o600) || opened.Dev != before.Dev || opened.Ino != before.Ino {
		return nil, errors.New("recovery manifest changed during open")
	}
	decoder, err := zstd.NewReader(file)
	if err != nil {
		return nil, err
	}
	encoded, readErr := io.ReadAll(io.LimitReader(decoder, maxDeleteManifestDecoded+1))
	decoder.Close()
	if readErr != nil || len(encoded) > maxDeleteManifestDecoded {
		return nil, errors.New("invalid recovery manifest stream")
	}
	manifest := &proto.RunManifest{}
	if err := protojson.Unmarshal(encoded, manifest); err != nil {
		return nil, err
	}
	return manifest, nil
}

func unreferencedDeleteArtifactIDs(ctx context.Context, tx *sql.Tx) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `SELECT sha256 FROM artifacts ORDER BY sha256`)
	if err != nil {
		return nil, err
	}
	var candidates []string
	for rows.Next() {
		var digest string
		if err := rows.Scan(&digest); err != nil {
			_ = rows.Close()
			return nil, err
		}
		candidates = append(candidates, digest)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, err
	}
	var unreferenced []string
	for _, digest := range candidates {
		references, err := artifactDeleteDataReferences(ctx, tx, digest)
		if err != nil {
			return nil, err
		}
		if references == 0 {
			unreferenced = append(unreferenced, digest)
		}
	}
	return unreferenced, nil
}
