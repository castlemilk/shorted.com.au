package volume

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/archive"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/cas"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/testfixture"
	"github.com/klauspost/compress/zstd"
	"golang.org/x/sys/unix"
	"google.golang.org/protobuf/encoding/protojson"
	protobuf "google.golang.org/protobuf/proto"
	_ "unsafe"
)

// The production CAS crash sentinel is linked only into this synthetic test
// binary. Returning it from a fixture stream or commit callback exercises the
// same no-cleanup crash path without modifying production storage internals.
//
//go:linkname syntheticCASCrash github.com/castlemilk/shorted.com.au/services/housing-archive/internal/cas.errSimulatedCrash
var syntheticCASCrash error

const (
	volumeFirstPID  = 41001
	volumeSecondPID = 41002
	volumeThirdPID  = 41003
)

type syntheticVolumeHarness struct {
	t *testing.T

	root *privatefs.Root
	db   *ledger.DB

	rootPath    string
	rootExisted bool
	seeded      bool

	writerLock       archive.WriterExclusion
	writerAcquired   bool
	harnessRootStamp volumeFileStamp

	preexistingLedgerFiles map[string]volumeFileStamp
	harnessLedgerFiles     map[string]volumeFileStamp

	exploration *proto.Exploration
	token       string
	reaBody     []byte
	domainBody  []byte
	mediaBody   []byte

	runBefore string
	runAfter  string
	runREA    string
	runDomain string

	now       time.Time
	inspector *volumeProcessInspector
	lease     *ledger.Lease
	store     *cas.Store

	baselineRows       map[string]int
	baselineFiles      map[string]volumeFileStamp
	baselineDirs       map[string]struct{}
	baselineArtifacts  map[string]struct{}
	ownedFiles         map[string]struct{}
	ownedArtifacts     map[string]struct{}
	ownedReservations  map[string]struct{}
	preservedArtifacts map[string]struct{}
}

func newSyntheticVolumeHarness(t *testing.T) *syntheticVolumeHarness {
	t.Helper()
	return newSyntheticVolumeHarnessAtRoot(t, privatefs.LiveRoot)
}

func newSyntheticVolumeHarnessAtRoot(t *testing.T, rootPath string) *syntheticVolumeHarness {
	t.Helper()
	var random [16]byte
	if _, err := io.ReadFull(rand.Reader, random[:]); err != nil {
		t.Fatal("create synthetic volume identity")
	}
	token := hex.EncodeToString(random[:])
	reaListing := syntheticVolumeListingID()
	domainListing := syntheticVolumeListingID()
	for domainListing == reaListing {
		domainListing = syntheticVolumeListingID()
	}
	explorationID := "synthetic-volume-" + token
	reaTargetID := explorationID + "-rea"
	domainTargetID := explorationID + "-domain"
	exploration := &proto.Exploration{
		ExplorationId:     explorationID,
		AllowedMediaHosts: []string{"photos.domain.invalid", "photos.rea.invalid"},
		Caps: &proto.ArchiveCaps{
			DetailBytes: 10 * 1024 * 1024, MaxRedirects: 5, NavigationTimeoutMs: 120000,
			InvocationTimeoutMs: 3600000, MediaBytes: 25 * 1024 * 1024,
			MaxDiscoveredEntries: 100, ExplorationBytes: 500 * 1024 * 1024,
		},
		Targets: []*proto.ArchiveTarget{
			{
				TargetId: domainTargetID, Source: proto.Source_SOURCE_DOMAIN, ListingId: domainListing,
				AddressKey: "synthetic-address-domain", Active: true,
				RequestedUrl: "https://www.domain.com.au/synthetic-volume-" + domainListing,
				CanonicalUrl: "https://www.domain.com.au/synthetic-volume-" + domainListing,
				ExpectPhotos: true, ExpectFloorplan: false, MediaHosts: []string{"photos.domain.invalid"},
			},
			{
				TargetId: reaTargetID, Source: proto.Source_SOURCE_REA, ListingId: reaListing,
				AddressKey: "synthetic-address-rea", Active: true,
				RequestedUrl: "https://www.realestate.com.au/synthetic-volume-" + reaListing,
				CanonicalUrl: "https://www.realestate.com.au/synthetic-volume-" + reaListing,
				ExpectPhotos: true, ExpectFloorplan: true, MediaHosts: []string{"photos.rea.invalid"},
			},
		},
	}
	h := &syntheticVolumeHarness{
		t: t, exploration: exploration, token: token, rootPath: rootPath,
		runBefore:    explorationID + "-before-rename",
		runAfter:     explorationID + "-after-rename",
		runREA:       explorationID + "-rea-resume",
		runDomain:    explorationID + "-domain-final",
		now:          time.Unix(1_700_000_000, 0),
		inspector:    &volumeProcessInspector{processes: make(map[int]browser.ProcessIdentity)},
		baselineRows: make(map[string]int), baselineFiles: make(map[string]volumeFileStamp),
		baselineDirs: make(map[string]struct{}), baselineArtifacts: make(map[string]struct{}),
		ownedFiles: make(map[string]struct{}), ownedArtifacts: make(map[string]struct{}),
		ownedReservations: make(map[string]struct{}), preservedArtifacts: make(map[string]struct{}),
		preexistingLedgerFiles: make(map[string]volumeFileStamp), harnessLedgerFiles: make(map[string]volumeFileStamp),
	}
	h.inspector.put(browser.ProcessIdentity{PID: volumeFirstPID, ProcessStart: 1_600_000_000_000_000_001, BootID: "synthetic-volume-boot"})
	if rootPath == privatefs.LiveRoot {
		h.writerLock = browser.NewArchiveLock("")
	} else {
		h.writerLock = &browser.ArchiveLock{
			Dir: rootPath + ".archive-writer.lockdir", PID: volumeFirstPID, ParentPID: 1, Inspector: h.inspector,
		}
	}
	h.reaBody = syntheticVolumeREABody(t, reaListing)
	h.domainBody = syntheticVolumeDomainBody(t, domainListing)
	h.mediaBody = append([]byte{0xff, 0xd8, 0xff, 0xe0}, []byte("synthetic-volume-media-"+token)...)
	h.mediaBody = append(h.mediaBody, 0xff, 0xd9)
	for _, body := range []struct {
		contents []byte
		ext      string
	}{{h.reaBody, "html"}, {h.domainBody, "html"}, {h.mediaBody, "jpg"}} {
		digest := syntheticVolumeDigest(body.contents)
		h.ownedArtifacts[digest] = struct{}{}
		h.ownedFiles[syntheticVolumeObjectPath(digest, body.ext)] = struct{}{}
	}
	for _, runID := range []string{h.runBefore, h.runAfter, h.runREA, h.runDomain} {
		h.ownedFiles["manifests/"+runID+".protojson.zst"] = struct{}{}
		h.ownedFiles["runs/"+runID+".done"] = struct{}{}
	}
	return h
}

func syntheticVolumeListingID() string {
	var random [8]byte
	if _, err := io.ReadFull(rand.Reader, random[:]); err != nil {
		panic("synthetic listing identity unavailable")
	}
	return strconv.FormatUint(1_000_000_000+binary.BigEndian.Uint64(random[:])%9_000_000_000, 10)
}

func syntheticVolumeFixture(t *testing.T, name string) map[string]any {
	t.Helper()
	_, filename, _, _ := runtime.Caller(0)
	workingDirectory, err := os.Getwd()
	if err != nil {
		t.Fatalf("resolve synthetic volume working directory: %v", err)
	}
	fixturePath, err := resolveSyntheticVolumeFixture(filename, workingDirectory, name)
	if err != nil {
		t.Fatal(err)
	}
	contents, err := os.ReadFile(fixturePath)
	if err != nil {
		t.Fatalf("read synthetic volume fixture: %v", err)
	}
	var document map[string]any
	if err := json.Unmarshal(contents, &document); err != nil || document["fixtureProvenance"] != "synthetic" {
		t.Fatal("validate synthetic volume fixture provenance")
	}
	return document
}

func resolveSyntheticVolumeFixture(callerFile, workingDirectory, name string) (string, error) {
	if filepath.IsAbs(callerFile) {
		candidate := filepath.Join(filepath.Dir(callerFile), "..", "extract", "testdata", name)
		if regularSyntheticVolumeFile(candidate) {
			return candidate, nil
		}
	}
	const fixtureRoot = "services/housing-archive/internal/extract/testdata"
	for directory := filepath.Clean(workingDirectory); ; directory = filepath.Dir(directory) {
		candidate := filepath.Join(directory, filepath.FromSlash(fixtureRoot), name)
		if regularSyntheticVolumeFile(candidate) {
			return candidate, nil
		}
		parent := filepath.Dir(directory)
		if parent == directory {
			break
		}
	}
	return "", fmt.Errorf("resolve synthetic volume fixture %q from caller %q and working directory %q", name, callerFile, workingDirectory)
}

func regularSyntheticVolumeFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

func TestResolveSyntheticVolumeFixtureWithTrimmedCaller(t *testing.T) {
	root := t.TempDir()
	fixtureRoot := filepath.Join(root, "services", "housing-archive", "internal", "extract", "testdata")
	if err := os.MkdirAll(fixtureRoot, 0o700); err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(fixtureRoot, "synthetic-rea-detail.json")
	if err := os.WriteFile(want, []byte(`{"fixtureProvenance":"synthetic"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	workingDirectory := filepath.Join(root, "services", "housing-archive", "internal", "volume")
	if err := os.MkdirAll(workingDirectory, 0o700); err != nil {
		t.Fatal(err)
	}
	got, err := resolveSyntheticVolumeFixture("github.com/castlemilk/shorted.com.au/services/housing-archive/internal/volume/volume_harness_test.go", workingDirectory, "synthetic-rea-detail.json")
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("synthetic volume fixture = %q, want %q", got, want)
	}
}

func syntheticVolumeMedia(url string) []any {
	return []any{map[string]any{
		"url": url, "caption": "Synthetic volume fixture", "variant": "image/jpeg", "width": 640, "height": 480,
	}}
}

func syntheticVolumeREABody(t *testing.T, listingID string) []byte {
	t.Helper()
	document := syntheticVolumeFixture(t, "synthetic-rea-detail.json")
	document["id"] = listingID
	document["images"] = syntheticVolumeMedia("https://photos.rea.invalid/volume-photo.jpg")
	document["floorplans"] = syntheticVolumeMedia("https://photos.rea.invalid/volume-floorplan.jpg")
	encoded, err := json.Marshal(document)
	if err != nil {
		t.Fatal("encode synthetic REA volume fixture")
	}
	body := []byte(`<html><script>window.__PRERENDERED_STATE__ = `)
	body = append(body, encoded...)
	return append(body, []byte(`</script></html>`)...)
}

func syntheticVolumeDomainBody(t *testing.T, listingID string) []byte {
	t.Helper()
	document := syntheticVolumeFixture(t, "synthetic-domain-detail.json")
	props, ok := document["props"].(map[string]any)
	if !ok {
		t.Fatal("decode synthetic Domain volume fixture")
	}
	pageProps, ok := props["pageProps"].(map[string]any)
	if !ok {
		t.Fatal("decode synthetic Domain page fixture")
	}
	component, ok := pageProps["componentProps"].(map[string]any)
	if !ok {
		t.Fatal("decode synthetic Domain component fixture")
	}
	component["listingId"] = listingID
	component["images"] = syntheticVolumeMedia("https://photos.domain.invalid/volume-photo.jpg")
	encoded, err := json.Marshal(document)
	if err != nil {
		t.Fatal("encode synthetic Domain volume fixture")
	}
	body := []byte(`<html><script id="__NEXT_DATA__">`)
	body = append(body, encoded...)
	return append(body, []byte(`</script></html>`)...)
}

func (h *syntheticVolumeHarness) acquireWriter(ctx context.Context) error {
	if h.writerLock == nil {
		return errors.New("synthetic volume writer lock unavailable")
	}
	if err := h.writerLock.Acquire(ctx); err != nil {
		return err
	}
	h.writerAcquired = true
	return nil
}

func (h *syntheticVolumeHarness) run() {
	h.t.Helper()
	ctx := context.Background()
	// No root inspection, open, verification, or cleanup precedes volume-wide
	// writer exclusion. The defer releases only after every cleanup operation.
	if err := h.acquireWriter(ctx); err != nil {
		h.t.Fatal("acquire synthetic volume writer exclusion")
	}
	defer func() {
		h.finish()
		if err := h.writerLock.Release(); err != nil {
			h.t.Error("release synthetic volume writer exclusion")
		}
		h.writerAcquired = false
	}()
	h.capturePreexistingState()

	var root *privatefs.Root
	var err error
	if h.rootPath == privatefs.LiveRoot {
		root, err = privatefs.OpenLiveRoot()
	} else {
		root, err = openSyntheticVolumeTestRoot(h.rootPath, h.rootPath)
	}
	if err != nil {
		h.t.Fatal("open approved synthetic volume root")
	}
	h.root = root
	if !h.rootExisted {
		h.harnessRootStamp = h.pathStamp(".")
	}
	db, err := ledger.Open(root)
	if err != nil {
		h.t.Fatal("open approved synthetic volume ledger")
	}
	h.db = db
	h.captureBaseline()
	h.requirePrivatePath(".", 0o700, true)
	h.requirePrivatePath("ledger.sqlite", 0o600, false)
	h.preflightAndSeed(ctx)
	h.configureSyntheticAdapters()
	h.proveFixtureScript()
	h.crashBeforeRename(ctx)
	h.crashAfterRename(ctx)
	h.resumePairWithoutDuplicateBytes(ctx)
	h.finalizeAndVerify(ctx)
	h.t.Log("synthetic volume recovery passed with fixture-only fetchers and no browser, DNS, or HTTP activity")
}

func (h *syntheticVolumeHarness) preflightAndSeed(ctx context.Context) {
	h.t.Helper()
	explorationID := h.exploration.GetExplorationId()
	if h.count(`SELECT count(*) FROM explorations WHERE exploration_id = ?`, explorationID) != 0 {
		h.t.Fatal("refusing to reuse a non-synthetic exploration")
	}
	for _, target := range h.exploration.GetTargets() {
		if h.count(`SELECT count(*) FROM targets WHERE target_id = ? OR (source = ? AND listing_id = ?)`,
			target.GetTargetId(), syntheticVolumeSourceName(target.GetSource()), target.GetListingId()) != 0 {
			h.t.Fatal("refusing to reuse non-synthetic target identity")
		}
	}
	for _, runID := range []string{h.runBefore, h.runAfter, h.runREA, h.runDomain} {
		if h.count(`SELECT count(*) FROM runs WHERE run_id = ?`, runID) != 0 {
			h.t.Fatal("refusing to reuse non-synthetic run identity")
		}
	}
	if err := ledger.SeedExploration(ctx, h.db, h.exploration); err != nil {
		h.t.Fatal("seed unique synthetic volume exploration")
	}
	h.seeded = true
	changed := protobuf.Clone(h.exploration).(*proto.Exploration)
	changed.Targets[0].AddressKey = "non-synthetic-reuse-refused"
	if err := ledger.SeedExploration(ctx, h.db, changed); !errors.Is(err, ledger.ErrSeedChanged) {
		h.t.Fatal("non-synthetic exploration reuse was not refused")
	}
}

func (h *syntheticVolumeHarness) configureSyntheticAdapters() {
	h.t.Helper()
	h.inspector.put(browser.ProcessIdentity{PID: volumeFirstPID, ProcessStart: 1_600_000_000_000_000_001, BootID: "synthetic-volume-boot"})
	h.lease = &ledger.Lease{
		DB: h.db, Now: func() time.Time { return h.now },
		HeartbeatInterval: time.Hour, Expiry: 2 * time.Hour,
		Random: rand.Reader, Inspector: h.inspector, PID: volumeFirstPID,
	}
	h.store = &cas.Store{Root: h.root, DB: h.db, Now: func() time.Time { return h.now }, Random: rand.Reader}
}

func (h *syntheticVolumeHarness) proveFixtureScript() {
	h.t.Helper()
	target := h.target(proto.Source_SOURCE_REA)
	detail := &testfixture.DetailFetcher{Body: h.reaBody, MediaDiscovery: "complete"}
	script := detail.CDPScript(fetch.DetailRequest{
		RunID: h.runREA, TargetID: target.GetTargetId(), RequestID: h.runREA + ":detail", URL: target.GetRequestedUrl(),
	})
	wantMethods := []string{"Network.requestWillBeSent", "Network.responseReceived", "Network.loadingFinished"}
	wantURLs := []string{target.GetRequestedUrl(), target.GetRequestedUrl(), ""}
	if len(script.Events) != len(wantMethods) || !bytes.Equal(script.ResponseBody.Body, h.reaBody) || script.ResponseBody.Base64Encoded {
		h.t.Fatal("synthetic CDP fixture script is incomplete")
	}
	for index, event := range script.Events {
		if event.Method != wantMethods[index] || event.URL != wantURLs[index] {
			h.t.Fatal("synthetic CDP fixture script has an unexpected event")
		}
	}
}

func (h *syntheticVolumeHarness) crashBeforeRename(ctx context.Context) {
	h.t.Helper()
	target := h.target(proto.Source_SOURCE_REA)
	owner, err := h.lease.Acquire(ctx, h.exploration.GetExplorationId(), target.GetTargetId(), h.runBefore)
	if err != nil {
		h.t.Fatal("acquire synthetic pre-rename owner")
	}
	request := h.casRequest(h.runBefore, owner)
	reader := &syntheticVolumeCrashReader{contents: h.mediaBody}
	result, err := h.store.Put(ctx, reader, request, func(context.Context, *sql.Tx, cas.Result) error { return nil })
	if !errors.Is(err, syntheticCASCrash) || result != (cas.Result{}) {
		h.t.Fatal("synthetic pre-rename crash did not use the CAS crash boundary")
	}
	digest := syntheticVolumeDigest(h.mediaBody)
	if h.count(`SELECT count(*) FROM artifacts WHERE sha256 = ?`, digest) != 0 {
		h.t.Fatal("pre-rename crash committed an artifact row")
	}
	if _, err := os.Lstat(filepath.Join(h.rootPath, filepath.FromSlash(syntheticVolumeObjectPath(digest, "jpg")))); !os.IsNotExist(err) {
		h.t.Fatal("pre-rename crash left a destination object")
	}
	reservationID := h.onlyReservation(h.runBefore)
	h.ownedReservations[reservationID] = struct{}{}
	h.ownedFiles[".cas-original-"+reservationID+".tmp"] = struct{}{}
	h.requirePrivatePath(".cas-original-"+reservationID+".tmp", 0o600, false)
	h.requireGlobalReservations(1)
	if _, err := h.lease.Acquire(ctx, h.exploration.GetExplorationId(), target.GetTargetId(), h.runBefore+"-live-probe"); !errors.Is(err, ledger.ErrLeaseHeld) {
		h.t.Fatal("live pre-rename owner did not protect its reservation")
	}
	h.requireGlobalReservations(1)
	h.recoverProcess(volumeFirstPID, volumeSecondPID)
	ownerAfter, err := h.lease.Acquire(ctx, h.exploration.GetExplorationId(), target.GetTargetId(), h.runAfter)
	if err != nil || ownerAfter.FencingToken <= owner.FencingToken {
		h.t.Fatal("newer token did not recover the pre-rename owner")
	}
	if h.runState(h.runBefore) != "interrupted" || h.count(`SELECT count(*) FROM byte_reservations WHERE run_id = ?`, h.runBefore) != 0 {
		h.t.Fatal("newer token did not release only the interrupted pre-rename reservation")
	}
	h.requireGlobalReservations(0)
	h.requirePrivatePath(".cas-original-"+reservationID+".tmp", 0o600, false)
}

func (h *syntheticVolumeHarness) crashAfterRename(ctx context.Context) {
	h.t.Helper()
	owner := h.currentOwner(h.runAfter)
	request := h.casRequest(h.runAfter, owner)
	durableAtCommit := false
	result, err := h.store.Put(ctx, bytes.NewReader(h.mediaBody), request, func(_ context.Context, _ *sql.Tx, committed cas.Result) error {
		info, statErr := os.Lstat(filepath.Join(h.rootPath, filepath.FromSlash(committed.RelativePath)))
		durableAtCommit = statErr == nil && info.Mode().IsRegular() && info.Mode().Perm() == 0o600
		return syntheticCASCrash
	})
	if !errors.Is(err, syntheticCASCrash) || result != (cas.Result{}) || !durableAtCommit {
		h.t.Fatal("synthetic post-rename crash did not follow durable CAS publication")
	}
	digest := syntheticVolumeDigest(h.mediaBody)
	relative := syntheticVolumeObjectPath(digest, "jpg")
	if h.count(`SELECT count(*) FROM artifacts WHERE sha256 = ?`, digest) != 0 {
		h.t.Fatal("post-rename crash committed an artifact row")
	}
	h.requirePrivatePath(relative, 0o600, false)
	decoded, err := readSyntheticVolumeObject(h.rootPath, relative)
	if err != nil || !bytes.Equal(decoded, h.mediaBody) || syntheticVolumeDigest(decoded) != digest {
		h.t.Fatal("post-rename decoded CAS body hash mismatch")
	}
	reservationID := h.onlyReservation(h.runAfter)
	h.ownedReservations[reservationID] = struct{}{}
	h.requireGlobalReservations(1)
	target := h.target(proto.Source_SOURCE_REA)
	if _, err := h.lease.Acquire(ctx, h.exploration.GetExplorationId(), target.GetTargetId(), h.runAfter+"-live-probe"); !errors.Is(err, ledger.ErrLeaseHeld) {
		h.t.Fatal("live post-rename owner did not protect its reservation")
	}
	h.requireGlobalReservations(1)
	h.recoverProcess(volumeSecondPID, volumeThirdPID)
}

func (h *syntheticVolumeHarness) resumePairWithoutDuplicateBytes(ctx context.Context) {
	h.t.Helper()
	digest := syntheticVolumeDigest(h.mediaBody)
	relative := syntheticVolumeObjectPath(digest, "jpg")
	beforeStamp := h.pathStamp(relative)
	beforeCompressedHash := h.fileHash(relative)
	detail := &testfixture.DetailFetcher{Body: h.reaBody, MediaDiscovery: "complete"}
	media := &testfixture.MediaFetcher{Body: h.mediaBody, Result: fetch.MediaResult{ContentEncoding: "identity"}}
	runner := &archive.Runner{
		DB: h.db, Store: h.store, Detail: detail, Media: media, Lease: h.lease,
		Now: func() time.Time { return h.now },
	}
	rea := h.target(proto.Source_SOURCE_REA)
	outcome, err := runner.Run(ctx, h.exploration.GetExplorationId(), rea.GetTargetId(), h.runREA)
	if err != nil || outcome.ExitCode != 0 {
		h.t.Fatal("resume synthetic REA target after CAS crashes")
	}
	if h.runState(h.runAfter) != "interrupted" || h.count(`SELECT count(*) FROM byte_reservations WHERE run_id = ?`, h.runAfter) != 0 {
		h.t.Fatal("resume did not release the interrupted post-rename reservation")
	}
	h.requireGlobalReservations(0)
	if got := len(detail.Requests()); got != 1 {
		h.t.Fatal("unexpected synthetic REA detail request count")
	}
	if got := len(media.Requests()); got != 2 {
		h.t.Fatal("unexpected synthetic REA media request count")
	}
	if h.count(`SELECT count(*) FROM exploration_artifacts WHERE exploration_id = ? AND artifact_sha256 = ?`,
		h.exploration.GetExplorationId(), digest) != 1 {
		h.t.Fatal("resume charged the post-rename object more than once")
	}
	if h.count(`SELECT count(*) FROM media_links ml JOIN fetch_observations fo ON fo.observation_id = ml.detail_observation_id
		WHERE fo.run_id = ? AND ml.artifact_sha256 = ? AND ml.download_outcome = 'reused'`, h.runREA, digest) != 2 {
		h.t.Fatal("resume did not reuse both synthetic REA media relationships")
	}
	if h.pathStamp(relative) != beforeStamp || h.fileHash(relative) != beforeCompressedHash {
		h.t.Fatal("resume rewrote the existing compressed CAS object")
	}
	h.requireDecodedDetail(h.runREA, h.reaBody)
	_, reaMetadataSize := h.detailArtifact(h.runREA, true)
	wantCharge := int64(len(h.reaBody)+len(h.mediaBody)) + reaMetadataSize
	if charged := h.chargedBytes(); charged != wantCharge {
		h.t.Fatal("synthetic REA resume committed duplicate or missing decoded bytes")
	}
	if got := h.count(`SELECT count(*) FROM exploration_artifacts WHERE exploration_id = ?`, h.exploration.GetExplorationId()); got != 3 {
		h.t.Fatal("synthetic REA resume created an unexpected distinct object count")
	}
	chargeAfterREA := h.chargedBytes()

	detail.Body = h.domainBody
	domain := h.target(proto.Source_SOURCE_DOMAIN)
	outcome, err = runner.Run(ctx, h.exploration.GetExplorationId(), domain.GetTargetId(), h.runDomain)
	if err != nil || outcome.ExitCode != 0 || outcome.Target.GetSmokeEvidence().GetSmokeSequence() != 2 {
		h.t.Fatal("complete synthetic Domain target as the second manifest contributor")
	}
	if got := len(media.Requests()); got != 3 {
		h.t.Fatal("synthetic Domain resume unexpectedly refetched media")
	}
	if h.pathStamp(relative) != beforeStamp || h.fileHash(relative) != beforeCompressedHash {
		h.t.Fatal("second target rewrote the shared media object")
	}
	_, domainMetadataSize := h.detailArtifact(h.runDomain, true)
	wantDelta := int64(len(h.domainBody)) + domainMetadataSize
	if delta := h.chargedBytes() - chargeAfterREA; delta != wantDelta {
		h.t.Fatal("second target duplicated shared media or detail bytes")
	}
	if got := h.count(`SELECT count(*) FROM exploration_artifacts WHERE exploration_id = ?`, h.exploration.GetExplorationId()); got != 5 {
		h.t.Fatal("synthetic pair created an unexpected distinct object count")
	}
	h.requireDecodedDetail(h.runDomain, h.domainBody)
	h.requireGlobalReservations(0)
}

func (h *syntheticVolumeHarness) finalizeAndVerify(ctx context.Context) {
	h.t.Helper()
	lock := &volumeWriterLock{}
	report, err := archive.Finalize(ctx, archive.FinalizeRequest{
		Root: h.root, DB: h.db, Lock: lock, ExplorationID: h.exploration.GetExplorationId(), RunID: h.runDomain,
		Now: func() time.Time { return h.now },
	})
	if err != nil || report.Missing != 0 || lock.acquired != 1 || lock.released != 1 {
		h.t.Fatal("publish manifest-bound synthetic completion")
	}
	manifestRelative := "manifests/" + h.runDomain + ".protojson.zst"
	doneRelative := "runs/" + h.runDomain + ".done"
	h.requirePrivatePath(manifestRelative, 0o600, false)
	h.requirePrivatePath(doneRelative, 0o600, false)
	if _, err := archive.Verify(ctx, archive.VerifyRequest{
		Root: h.root, ExplorationID: h.exploration.GetExplorationId(), RunID: h.runDomain, Mode: archive.VerifyFinal,
	}); err != nil {
		h.t.Fatal("verify manifest-bound synthetic completion")
	}
	if _, err := archive.Verify(ctx, archive.VerifyRequest{
		Root: h.root, ExplorationID: h.exploration.GetExplorationId(), RunID: h.runREA, Mode: archive.VerifyFinal,
	}); err == nil {
		h.t.Fatal("final verification accepted the non-final contributor")
	}
	manifestBytes, err := os.ReadFile(filepath.Join(h.rootPath, filepath.FromSlash(manifestRelative)))
	if err != nil {
		h.t.Fatal("read synthetic completion manifest")
	}
	manifestDigest := sha256.Sum256(manifestBytes)
	manifestSHA := hex.EncodeToString(manifestDigest[:])
	decoder, err := zstd.NewReader(bytes.NewReader(manifestBytes))
	if err != nil {
		h.t.Fatal("decode synthetic completion manifest")
	}
	encoded, err := io.ReadAll(io.LimitReader(decoder, 16*1024*1024+1))
	decoder.Close()
	if err != nil {
		h.t.Fatal("read decoded synthetic completion manifest")
	}
	manifest := &proto.RunManifest{}
	if err := protojson.Unmarshal(encoded, manifest); err != nil {
		h.t.Fatal("parse synthetic completion manifest")
	}
	contributors := manifest.GetContributingRunIds()
	if manifest.GetRunId() != h.runDomain || manifest.GetExplorationId() != h.exploration.GetExplorationId() ||
		len(contributors) != 2 || contributors[0] != h.runREA || contributors[1] != h.runDomain || manifest.GetCompletionRevision() != 1 {
		h.t.Fatal("synthetic manifest is not bound to the ordered successful pair")
	}
	var done struct {
		RunID              string `json:"run_id"`
		ManifestSHA256     string `json:"manifest_sha256"`
		CompletionRevision uint64 `json:"completion_revision"`
	}
	doneBytes, err := os.ReadFile(filepath.Join(h.rootPath, filepath.FromSlash(doneRelative)))
	if err != nil || json.Unmarshal(doneBytes, &done) != nil {
		h.t.Fatal("read synthetic done marker")
	}
	if done.RunID != h.runDomain || done.ManifestSHA256 != manifestSHA || done.CompletionRevision != manifest.GetCompletionRevision() {
		h.t.Fatal("synthetic done marker does not match its manifest")
	}
	var firstRun, secondRun, ledgerManifestSHA string
	var revision int64
	if err := h.db.QueryRow(`SELECT first_run_id, second_run_id, manifest_sha256, revision FROM run_finalizations WHERE exploration_id = ?`,
		h.exploration.GetExplorationId()).Scan(&firstRun, &secondRun, &ledgerManifestSHA, &revision); err != nil {
		h.t.Fatal("read synthetic finalization binding")
	}
	if firstRun != h.runREA || secondRun != h.runDomain || ledgerManifestSHA != manifestSHA || revision != 1 {
		h.t.Fatal("synthetic ledger finalization does not match its manifest and done marker")
	}
}

func (h *syntheticVolumeHarness) casRequest(runID string, owner ledger.Owner) cas.PutRequest {
	return cas.PutRequest{
		ExplorationID: h.exploration.GetExplorationId(), RunID: runID, SafeExt: "jpg", MediaType: "image/jpeg",
		Owner: owner, Limit: h.exploration.GetCaps().GetMediaBytes(),
	}
}

func (h *syntheticVolumeHarness) target(source proto.Source) *proto.ArchiveTarget {
	for _, target := range h.exploration.GetTargets() {
		if target.GetSource() == source {
			return target
		}
	}
	h.t.Fatal("synthetic target missing")
	return nil
}

func (h *syntheticVolumeHarness) recoverProcess(oldPID, newPID int) {
	h.t.Helper()
	h.inspector.remove(oldPID)
	h.inspector.put(browser.ProcessIdentity{
		PID: newPID, ProcessStart: 1_600_000_000_000_000_000 + int64(newPID), BootID: "synthetic-volume-boot",
	})
	h.lease.PID = newPID
	h.now = h.now.Add(3 * time.Hour)
}

func (h *syntheticVolumeHarness) currentOwner(runID string) ledger.Owner {
	h.t.Helper()
	var owner ledger.Owner
	if err := h.db.QueryRow(`SELECT owner_id, fencing_token, pid, process_start_unix_ns, boot_id FROM runs WHERE run_id = ?`, runID).
		Scan(&owner.ID, &owner.FencingToken, &owner.PID, &owner.ProcessStart, &owner.BootID); err != nil {
		h.t.Fatal("read synthetic owner identity")
	}
	return owner
}

func (h *syntheticVolumeHarness) runState(runID string) string {
	h.t.Helper()
	var state string
	if err := h.db.QueryRow(`SELECT state FROM runs WHERE run_id = ?`, runID).Scan(&state); err != nil {
		h.t.Fatal("read synthetic run state")
	}
	return state
}

func (h *syntheticVolumeHarness) onlyReservation(runID string) string {
	h.t.Helper()
	if h.count(`SELECT count(*) FROM byte_reservations WHERE run_id = ?`, runID) != 1 {
		h.t.Fatal("synthetic crash did not retain exactly one reservation")
	}
	var reservationID string
	if err := h.db.QueryRow(`SELECT reservation_id FROM byte_reservations WHERE run_id = ?`, runID).Scan(&reservationID); err != nil {
		h.t.Fatal("read synthetic crash reservation")
	}
	return reservationID
}

func (h *syntheticVolumeHarness) requireGlobalReservations(synthetic int) {
	h.t.Helper()
	want := h.baselineRows["byte_reservations"] + synthetic
	if got := h.count(`SELECT count(*) FROM byte_reservations`); got != want {
		h.t.Fatal("reservation cleanup changed a live or non-synthetic reservation")
	}
}

func (h *syntheticVolumeHarness) requireDecodedDetail(runID string, body []byte) {
	h.t.Helper()
	digest := syntheticVolumeDigest(body)
	var storedHash string
	if err := h.db.QueryRow(`SELECT decoded_sha256 FROM fetch_observations WHERE run_id = ?`, runID).Scan(&storedHash); err != nil || storedHash != digest {
		h.t.Fatal("persisted decoded detail body hash mismatch")
	}
	relative, size := h.detailArtifact(runID, false)
	if size != int64(len(body)) {
		h.t.Fatal("persisted decoded detail body size mismatch")
	}
	decoded, err := readSyntheticVolumeObject(h.rootPath, relative)
	if err != nil || !bytes.Equal(decoded, body) || syntheticVolumeDigest(decoded) != digest {
		h.t.Fatal("raw detail CAS object does not match decoded body bytes")
	}
	h.requirePrivatePath(relative, 0o600, false)
	h.requirePrivatePath(path.Dir(relative), 0o700, true)
}

func (h *syntheticVolumeHarness) detailArtifact(runID string, metadata bool) (string, int64) {
	h.t.Helper()
	column := "raw_body_artifact_sha256"
	if metadata {
		column = "metadata_artifact_sha256"
	}
	var relative string
	var size int64
	query := `SELECT a.relative_path, a.original_size_bytes FROM artifacts a
		JOIN detail_observation_artifacts doa ON a.sha256 = doa.` + column + `
		JOIN fetch_observations fo ON fo.observation_id = doa.detail_observation_id WHERE fo.run_id = ?`
	if err := h.db.QueryRow(query, runID).Scan(&relative, &size); err != nil {
		h.t.Fatal("read synthetic detail artifact accounting")
	}
	return relative, size
}

func (h *syntheticVolumeHarness) chargedBytes() int64 {
	h.t.Helper()
	var charged int64
	if err := h.db.QueryRow(`SELECT COALESCE(sum(original_size_bytes), 0) FROM exploration_artifacts WHERE exploration_id = ?`,
		h.exploration.GetExplorationId()).Scan(&charged); err != nil {
		h.t.Fatal("read synthetic exploration byte accounting")
	}
	return charged
}

func (h *syntheticVolumeHarness) count(query string, arguments ...any) int {
	h.t.Helper()
	var count int
	if err := h.db.QueryRow(query, arguments...).Scan(&count); err != nil {
		h.t.Fatal("query synthetic volume ledger")
	}
	return count
}

var syntheticVolumeLedgerSidecars = []string{"ledger.sqlite", "ledger.sqlite-wal", "ledger.sqlite-shm"}

func syntheticVolumeIsLedgerSidecar(relative string) bool {
	for _, name := range syntheticVolumeLedgerSidecars {
		if relative == name {
			return true
		}
	}
	return false
}

func (h *syntheticVolumeHarness) capturePreexistingState() {
	h.t.Helper()
	if _, err := os.Lstat(h.rootPath); err == nil {
		h.rootExisted = true
	} else if !os.IsNotExist(err) {
		h.t.Fatal("inspect approved synthetic volume root")
	}
	for _, name := range syntheticVolumeLedgerSidecars {
		stamp, err := syntheticVolumePathStamp(filepath.Join(h.rootPath, name))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			h.t.Fatal("snapshot pre-existing ledger sidecar")
		}
		h.preexistingLedgerFiles[name] = stamp
	}
}

func (h *syntheticVolumeHarness) recordHarnessLedgerFiles() error {
	for _, name := range syntheticVolumeLedgerSidecars {
		if _, preexisting := h.preexistingLedgerFiles[name]; preexisting {
			continue
		}
		stamp, err := syntheticVolumePathStamp(filepath.Join(h.rootPath, name))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return err
		}
		h.harnessLedgerFiles[name] = stamp
	}
	return nil
}

func (h *syntheticVolumeHarness) captureBaseline() {
	h.t.Helper()
	for _, table := range []string{
		"targets", "explorations", "exploration_targets", "runs", "fetch_observations", "artifacts",
		"detail_observation_artifacts", "listing_snapshots", "asking_price_observations", "media_links",
		"property_relations", "target_media_state", "exploration_artifacts", "byte_reservations",
		"run_finalizations", "deletion_recovery", "deletion_recovery_artifacts",
	} {
		h.baselineRows[table] = h.count(`SELECT count(*) FROM ` + table)
	}
	rows, err := h.db.Query(`SELECT sha256 FROM artifacts`)
	if err != nil {
		h.t.Fatal("snapshot synthetic volume artifact baseline")
	}
	for rows.Next() {
		var digest string
		if err := rows.Scan(&digest); err != nil {
			_ = rows.Close()
			h.t.Fatal("scan synthetic volume artifact baseline")
		}
		h.baselineArtifacts[digest] = struct{}{}
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		h.t.Fatal("finish synthetic volume artifact baseline")
	}
	files, dirs, err := snapshotSyntheticVolumeTree(h.rootPath)
	if err != nil {
		h.t.Fatal("snapshot approved volume files")
	}
	h.baselineFiles, h.baselineDirs = files, dirs
}

type volumeFileStamp struct {
	Mode    os.FileMode
	Size    int64
	MtimeNS int64
	Device  uint64
	Inode   uint64
	UID     uint32
}

func snapshotSyntheticVolumeTree(rootPath string) (map[string]volumeFileStamp, map[string]struct{}, error) {
	files := make(map[string]volumeFileStamp)
	dirs := make(map[string]struct{})
	err := filepath.WalkDir(rootPath, func(absolute string, entry os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relative, err := filepath.Rel(rootPath, absolute)
		if err != nil {
			return err
		}
		if relative == "." {
			return nil
		}
		relative = filepath.ToSlash(relative)
		if entry.IsDir() {
			dirs[relative] = struct{}{}
			return nil
		}
		if syntheticVolumeIsLedgerSidecar(relative) {
			return nil
		}
		stamp, err := syntheticVolumePathStamp(absolute)
		if err != nil {
			return err
		}
		files[relative] = stamp
		return nil
	})
	return files, dirs, err
}

func syntheticVolumePathStamp(absolute string) (volumeFileStamp, error) {
	info, err := os.Lstat(absolute)
	if err != nil {
		return volumeFileStamp{}, err
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return volumeFileStamp{}, errors.New("missing file identity")
	}
	return volumeFileStamp{
		Mode: info.Mode(), Size: info.Size(), MtimeNS: info.ModTime().UnixNano(),
		Device: uint64(stat.Dev), Inode: stat.Ino, UID: stat.Uid,
	}, nil
}

func (h *syntheticVolumeHarness) pathStamp(relative string) volumeFileStamp {
	h.t.Helper()
	stamp, err := syntheticVolumePathStamp(filepath.Join(h.rootPath, filepath.FromSlash(relative)))
	if err != nil {
		h.t.Fatal("inspect synthetic CAS object identity")
	}
	return stamp
}

func (h *syntheticVolumeHarness) fileHash(relative string) string {
	h.t.Helper()
	contents, err := os.ReadFile(filepath.Join(h.rootPath, filepath.FromSlash(relative)))
	if err != nil {
		h.t.Fatal("hash synthetic CAS object")
	}
	digest := sha256.Sum256(contents)
	return hex.EncodeToString(digest[:])
}

func (h *syntheticVolumeHarness) requirePrivatePath(relative string, mode os.FileMode, directory bool) {
	h.t.Helper()
	info, err := os.Lstat(filepath.Join(h.rootPath, filepath.FromSlash(relative)))
	if err != nil {
		h.t.Fatal("inspect synthetic private path mode")
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok || stat.Uid != uint32(os.Getuid()) || info.Mode().Perm() != mode || info.IsDir() != directory ||
		(!directory && !info.Mode().IsRegular()) {
		h.t.Fatal("synthetic path violates private ownership, type, or mode")
	}
}

func readSyntheticVolumeObject(rootPath, relative string) ([]byte, error) {
	file, err := os.Open(filepath.Join(rootPath, filepath.FromSlash(relative)))
	if err != nil {
		return nil, err
	}
	defer func() { _ = file.Close() }()
	decoder, err := zstd.NewReader(file)
	if err != nil {
		return nil, err
	}
	defer decoder.Close()
	return io.ReadAll(io.LimitReader(decoder, 26*1024*1024))
}

func syntheticVolumeDigest(contents []byte) string {
	digest := sha256.Sum256(contents)
	return hex.EncodeToString(digest[:])
}

func syntheticVolumeObjectPath(digest, extension string) string {
	return fmt.Sprintf("objects/sha256/%s/%s/%s.%s.zst", digest[:2], digest[2:4], digest, extension)
}

func syntheticVolumeSourceName(source proto.Source) string {
	if source == proto.Source_SOURCE_REA {
		return "rea"
	}
	return "domain"
}

type syntheticVolumeCrashReader struct {
	contents []byte
}

func (reader *syntheticVolumeCrashReader) Read(destination []byte) (int, error) {
	if len(reader.contents) != 0 {
		read := copy(destination, reader.contents)
		reader.contents = reader.contents[read:]
		return read, nil
	}
	return 0, syntheticCASCrash
}

type volumeProcessInspector struct {
	mu        sync.Mutex
	processes map[int]browser.ProcessIdentity
}

func (inspector *volumeProcessInspector) InspectProcess(ctx context.Context, pid int) (browser.ProcessIdentity, bool, error) {
	if err := ctx.Err(); err != nil {
		return browser.ProcessIdentity{}, false, err
	}
	inspector.mu.Lock()
	defer inspector.mu.Unlock()
	identity, found := inspector.processes[pid]
	return identity, found, nil
}

func (inspector *volumeProcessInspector) put(identity browser.ProcessIdentity) {
	inspector.mu.Lock()
	defer inspector.mu.Unlock()
	inspector.processes[identity.PID] = identity
}

func (inspector *volumeProcessInspector) remove(pid int) {
	inspector.mu.Lock()
	defer inspector.mu.Unlock()
	delete(inspector.processes, pid)
}

// volumeWriterLock is the finalization adapter for the already-held outer
// archive writer lock; it must not release that outer lock mid-test.
type volumeWriterLock struct {
	acquired int
	released int
}

func (lock *volumeWriterLock) Acquire(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	lock.acquired++
	return nil
}

func (lock *volumeWriterLock) Release() error {
	lock.released++
	return nil
}

func (h *syntheticVolumeHarness) finish() {
	h.t.Helper()
	failed := false
	if err := h.cleanup(); err != nil {
		failed = true
	}
	if h.root != nil {
		if err := h.recordHarnessLedgerFiles(); err != nil {
			failed = true
		}
	}
	if h.db != nil {
		if err := h.db.Close(); err != nil {
			failed = true
		}
		h.db = nil
	}
	if h.root != nil {
		if err := h.cleanupLedgerFiles(); err != nil {
			failed = true
		}
		if err := h.root.Close(); err != nil {
			failed = true
		}
		h.root = nil
	}
	if !h.rootExisted {
		stamp, err := syntheticVolumePathStamp(h.rootPath)
		switch {
		case os.IsNotExist(err):
		case err != nil:
			failed = true
		case stamp.Device != h.harnessRootStamp.Device || stamp.Inode != h.harnessRootStamp.Inode:
			failed = true
		default:
			if err := os.Remove(h.rootPath); err != nil && !os.IsNotExist(err) {
				failed = true
			}
		}
	}
	if failed {
		h.t.Error("exact synthetic volume cleanup failed")
	}
}

func (h *syntheticVolumeHarness) cleanupLedgerFiles() error {
	if h.root == nil {
		return nil
	}
	var cleanupErrors []error
	for _, name := range syntheticVolumeLedgerSidecars {
		if _, preexisting := h.preexistingLedgerFiles[name]; preexisting {
			// A pre-existing main database, WAL, or SHM is never a harness cleanup
			// candidate, even when no main ledger existed at the first snapshot.
			continue
		}
		expected, recorded := h.harnessLedgerFiles[name]
		if err := removeSyntheticVolumeLedgerFile(h.root, name, expected, recorded); err != nil {
			cleanupErrors = append(cleanupErrors, err)
		}
	}
	return errors.Join(cleanupErrors...)
}

func removeSyntheticVolumeLedgerFile(root *privatefs.Root, name string, expected volumeFileStamp, recorded bool) error {
	rootFile, err := root.Duplicate()
	if err != nil {
		return err
	}
	defer func() { _ = rootFile.Close() }()
	var stat unix.Stat_t
	err = unix.Fstatat(int(rootFile.Fd()), name, &stat, unix.AT_SYMLINK_NOFOLLOW)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !recorded || uint64(stat.Dev) != expected.Device || stat.Ino != expected.Inode {
		return errors.New("ledger sidecar identity changed before cleanup")
	}
	if stat.Mode&unix.S_IFMT != unix.S_IFREG || stat.Mode&0o7777 != 0o600 || stat.Uid != uint32(os.Getuid()) {
		return errors.New("unsafe harness-created ledger sidecar")
	}
	if err := unix.Unlinkat(int(rootFile.Fd()), name, 0); err != nil && !os.IsNotExist(err) {
		return err
	}
	return unix.Fsync(int(rootFile.Fd()))
}

func (h *syntheticVolumeHarness) cleanup() error {
	if h.root == nil {
		return nil
	}
	var cleanupErrors []error
	if h.db != nil && h.seeded {
		if err := h.collectOwnedFiles(); err != nil {
			cleanupErrors = append(cleanupErrors, err)
		}
		if err := h.cleanupRows(); err != nil {
			cleanupErrors = append(cleanupErrors, err)
		}
	}
	ownedDirs := make(map[string]struct{})
	var files []string
	for relative := range h.ownedFiles {
		if _, baseline := h.baselineFiles[relative]; baseline {
			continue
		}
		files = append(files, relative)
		for parent := path.Dir(relative); parent != "." && parent != "/"; parent = path.Dir(parent) {
			if _, baseline := h.baselineDirs[parent]; !baseline {
				ownedDirs[parent] = struct{}{}
			}
		}
	}
	sort.Strings(files)
	for _, relative := range files {
		if _, preserve := h.preservedArtifacts[syntheticVolumePathDigest(relative)]; preserve {
			continue
		}
		if err := removeSyntheticVolumeFile(h.root, relative); err != nil {
			cleanupErrors = append(cleanupErrors, err)
		}
	}
	var dirs []string
	for relative := range ownedDirs {
		dirs = append(dirs, relative)
	}
	sort.Slice(dirs, func(i, j int) bool {
		if len(dirs[i]) == len(dirs[j]) {
			return dirs[i] > dirs[j]
		}
		return len(dirs[i]) > len(dirs[j])
	})
	for _, relative := range dirs {
		if err := removeSyntheticVolumeDir(h.root, relative); err != nil {
			cleanupErrors = append(cleanupErrors, err)
		}
	}
	if h.db != nil && h.seeded {
		for table, want := range h.baselineRows {
			var got int
			if err := h.db.QueryRow(`SELECT count(*) FROM ` + table).Scan(&got); err != nil || got != want {
				cleanupErrors = append(cleanupErrors, errors.New("synthetic ledger baseline mismatch"))
			}
		}
		if err := h.db.Checkpoint(context.Background()); err != nil {
			cleanupErrors = append(cleanupErrors, err)
		}
	}
	filesNow, _, err := snapshotSyntheticVolumeTree(h.rootPath)
	if err != nil {
		cleanupErrors = append(cleanupErrors, err)
	} else {
		for relative, before := range h.baselineFiles {
			after, present := filesNow[relative]
			if !present || after != before {
				cleanupErrors = append(cleanupErrors, errors.New("non-synthetic file changed"))
			}
		}
		for relative := range filesNow {
			if _, baseline := h.baselineFiles[relative]; !baseline {
				cleanupErrors = append(cleanupErrors, errors.New("synthetic file remains after cleanup"))
			}
		}
	}
	return errors.Join(cleanupErrors...)
}

func (h *syntheticVolumeHarness) collectOwnedFiles() error {
	rows, err := h.db.Query(`SELECT artifact_sha256, relative_path FROM exploration_artifacts ea
		JOIN artifacts a ON a.sha256 = ea.artifact_sha256 WHERE ea.exploration_id = ?`, h.exploration.GetExplorationId())
	if err != nil {
		return err
	}
	for rows.Next() {
		var digest, relative string
		if err := rows.Scan(&digest, &relative); err != nil {
			_ = rows.Close()
			return err
		}
		h.ownedArtifacts[digest] = struct{}{}
		h.ownedFiles[relative] = struct{}{}
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return err
	}
	files, _, err := snapshotSyntheticVolumeTree(h.rootPath)
	if err != nil {
		return err
	}
	tokens := []string{h.runBefore, h.runAfter, h.runREA, h.runDomain}
	for digest := range h.ownedArtifacts {
		tokens = append(tokens, digest)
	}
	for reservation := range h.ownedReservations {
		tokens = append(tokens, reservation)
	}
	for relative := range files {
		if _, baseline := h.baselineFiles[relative]; baseline {
			continue
		}
		name := path.Base(relative)
		for _, token := range tokens {
			if token != "" && strings.Contains(name, token) {
				h.ownedFiles[relative] = struct{}{}
				break
			}
		}
	}
	return nil
}

func (h *syntheticVolumeHarness) cleanupRows() error {
	return h.db.WriteTx(context.Background(), func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM run_finalizations WHERE exploration_id = ?`, h.exploration.GetExplorationId()); err != nil {
			return err
		}
		for _, target := range h.exploration.GetTargets() {
			if _, err := tx.Exec(`DELETE FROM targets WHERE target_id = ?`, target.GetTargetId()); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`DELETE FROM explorations WHERE exploration_id = ?`, h.exploration.GetExplorationId()); err != nil {
			return err
		}
		for digest := range h.ownedArtifacts {
			if _, baseline := h.baselineArtifacts[digest]; baseline {
				h.preservedArtifacts[digest] = struct{}{}
				continue
			}
			var references int
			if err := tx.QueryRow(`SELECT
				(SELECT count(*) FROM exploration_artifacts WHERE artifact_sha256 = ?) +
				(SELECT count(*) FROM detail_observation_artifacts WHERE raw_body_artifact_sha256 = ? OR metadata_artifact_sha256 = ?) +
				(SELECT count(*) FROM listing_snapshots WHERE raw_body_artifact_sha256 = ? OR metadata_artifact_sha256 = ?) +
				(SELECT count(*) FROM media_links WHERE artifact_sha256 = ?) +
				(SELECT count(*) FROM target_media_state WHERE artifact_sha256 = ?)`,
				digest, digest, digest, digest, digest, digest, digest).Scan(&references); err != nil {
				return err
			}
			if references != 0 {
				h.preservedArtifacts[digest] = struct{}{}
				continue
			}
			if _, err := tx.Exec(`DELETE FROM artifacts WHERE sha256 = ?`, digest); err != nil {
				return err
			}
		}
		return nil
	})
}

func syntheticVolumePathDigest(relative string) string {
	name := path.Base(relative)
	if len(name) < 64 {
		return ""
	}
	candidate := name[:64]
	if _, err := hex.DecodeString(candidate); err != nil {
		return ""
	}
	return candidate
}

func removeSyntheticVolumeFile(root *privatefs.Root, relative string) error {
	parent, name, closeChain, err := openSyntheticVolumeParent(root, relative)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	defer closeChain()
	var stat unix.Stat_t
	err = unix.Fstatat(int(parent.Fd()), name, &stat, unix.AT_SYMLINK_NOFOLLOW)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if stat.Mode&unix.S_IFMT != unix.S_IFREG || stat.Mode&0o7777 != 0o600 || stat.Uid != uint32(os.Getuid()) {
		return errors.New("unsafe synthetic cleanup file")
	}
	if err := unix.Unlinkat(int(parent.Fd()), name, 0); err != nil && !os.IsNotExist(err) {
		return err
	}
	return unix.Fsync(int(parent.Fd()))
}

func removeSyntheticVolumeDir(root *privatefs.Root, relative string) error {
	parent, name, closeChain, err := openSyntheticVolumeParent(root, relative)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	defer closeChain()
	err = unix.Unlinkat(int(parent.Fd()), name, unix.AT_REMOVEDIR)
	if os.IsNotExist(err) || errors.Is(err, unix.ENOTEMPTY) || errors.Is(err, unix.EEXIST) {
		return nil
	}
	return err
}

func openSyntheticVolumeParent(root *privatefs.Root, relative string) (*os.File, string, func(), error) {
	components := strings.Split(path.Clean(relative), "/")
	if relative == "" || path.Clean(relative) != relative || strings.HasPrefix(relative, "/") || len(components) == 0 {
		return nil, "", nil, errors.New("unsafe synthetic cleanup path")
	}
	current, err := root.Duplicate()
	if err != nil {
		return nil, "", nil, err
	}
	chain := []*os.File{current}
	closeChain := func() {
		for index := len(chain) - 1; index >= 1; index-- {
			_ = chain[index].Close()
		}
		_ = chain[0].Close()
	}
	for _, component := range components[:len(components)-1] {
		if component == "" || component == "." || component == ".." || strings.ContainsAny(component, "/\\\x00") {
			closeChain()
			return nil, "", nil, errors.New("unsafe synthetic cleanup component")
		}
		fd, err := unix.Openat(int(current.Fd()), component, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
		if err != nil {
			closeChain()
			return nil, "", nil, err
		}
		next := os.NewFile(uintptr(fd), component)
		if next == nil {
			_ = unix.Close(fd)
			closeChain()
			return nil, "", nil, errors.New("wrap synthetic cleanup directory")
		}
		var stat unix.Stat_t
		if err := unix.Fstat(fd, &stat); err != nil || stat.Mode&unix.S_IFMT != unix.S_IFDIR || stat.Mode&0o7777 != 0o700 || stat.Uid != uint32(os.Getuid()) {
			_ = next.Close()
			closeChain()
			return nil, "", nil, errors.New("unsafe synthetic cleanup directory")
		}
		chain = append(chain, next)
		current = next
	}
	name := components[len(components)-1]
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\\\x00") {
		closeChain()
		return nil, "", nil, errors.New("unsafe synthetic cleanup name")
	}
	return current, name, closeChain, nil
}
