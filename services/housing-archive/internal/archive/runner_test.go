package archive

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/cas"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/testfixture"
	_ "unsafe"
)

// openArchiveTestRoot is the same package-private production entry point used by
// ledger tests. It is linked only into this synthetic test binary; no live root
// is opened and no other package's _test helpers are imported.
//
//go:linkname openArchiveTestRoot github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs.openRoot
func openArchiveTestRoot(root, expected string) (*privatefs.Root, error)

const (
	testExplorationID  = "exploration-synthetic"
	testREATargetID    = "target-rea"
	testDomainTargetID = "target-domain"
)

var errSyntheticCrash = errors.New("synthetic crash after durable commit")

type archiveProcessInspector struct {
	identity browser.ProcessIdentity
}

func (inspector archiveProcessInspector) InspectProcess(ctx context.Context, pid int) (browser.ProcessIdentity, bool, error) {
	if err := ctx.Err(); err != nil {
		return browser.ProcessIdentity{}, false, err
	}
	if pid != inspector.identity.PID {
		return browser.ProcessIdentity{}, false, nil
	}
	return inspector.identity, true, nil
}

type mediaResponse struct {
	body            []byte
	result          fetch.MediaResult
	err             error
	unboundedStream bool
}

type controlledMediaFetcher struct {
	mu        sync.Mutex
	responses map[string][]mediaResponse
	requests  []fetch.MediaRequest
}

func (fetcher *controlledMediaFetcher) FetchMedia(ctx context.Context, request fetch.MediaRequest, destination io.Writer) (fetch.MediaResult, error) {
	fetcher.mu.Lock()
	fetcher.requests = append(fetcher.requests, request)
	response := mediaResponse{body: []byte("synthetic-jpeg-entity")}
	if queued := fetcher.responses[request.URL]; len(queued) != 0 {
		response = queued[0]
		fetcher.responses[request.URL] = queued[1:]
	}
	fetcher.mu.Unlock()
	if response.result.Status == 0 {
		response.result.Status = 200
	}
	if response.result.MIME == "" {
		response.result.MIME = request.DeclaredMIME
	}
	if response.result.ContentEncoding == "" {
		response.result.ContentEncoding = "identity"
	}
	if err := ctx.Err(); err != nil {
		return response.result, fetch.NewPublicErrorForOperation(fetch.ClassTimeout, fetch.OperationMedia)
	}
	if response.err != nil {
		return response.result, response.err
	}
	if response.unboundedStream {
		_, err := io.Copy(destination, bytes.NewReader(response.body))
		return response.result, err
	}
	if err := fetch.ReadMedia(ctx, io.NopCloser(bytes.NewReader(response.body)), destination); err != nil {
		return response.result, err
	}
	return response.result, nil
}

func (fetcher *controlledMediaFetcher) queue(url string, response mediaResponse) {
	fetcher.mu.Lock()
	defer fetcher.mu.Unlock()
	fetcher.responses[url] = append(fetcher.responses[url], response)
}

func (fetcher *controlledMediaFetcher) requestCount() int {
	fetcher.mu.Lock()
	defer fetcher.mu.Unlock()
	return len(fetcher.requests)
}

type archiveFixture struct {
	db       *ledger.DB
	root     *privatefs.Root
	rootPath string
	store    *cas.Store
	lease    *ledger.Lease
	detail   *testfixture.DetailFetcher
	media    *controlledMediaFetcher
	runner   *Runner
	now      time.Time
}

func newArchiveFixture(t *testing.T) *archiveFixture {
	t.Helper()
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	root, err := openArchiveTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	db, err := ledger.Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatal(err)
	}
	fixture := &archiveFixture{
		db: db, root: root, rootPath: rootPath,
		now:   time.Unix(1_700_000_000, 0),
		media: &controlledMediaFetcher{responses: make(map[string][]mediaResponse)},
	}
	t.Cleanup(func() {
		_ = db.Close()
		_ = root.Close()
	})
	seed := syntheticExploration()
	if err := ledger.SeedExploration(context.Background(), db, seed); err != nil {
		t.Fatal(err)
	}
	inspector := archiveProcessInspector{identity: browser.ProcessIdentity{PID: 101, ProcessStart: 1_600_000_000_000_000_000, BootID: "boot-synthetic"}}
	fixture.lease = &ledger.Lease{
		DB: db, Now: func() time.Time { return fixture.now },
		HeartbeatInterval: time.Second, Expiry: 10 * time.Second,
		Random: bytes.NewReader(bytes.Repeat([]byte{0x42}, 4096)), Inspector: inspector, PID: 101,
	}
	fixture.store = &cas.Store{Root: root, DB: db, Now: func() time.Time { return fixture.now }, Random: bytes.NewReader(bytes.Repeat([]byte{0x24}, 65536))}
	fixture.detail = &testfixture.DetailFetcher{Body: syntheticREATBody(true, false)}
	fixture.runner = &Runner{
		DB: db, Store: fixture.store, Detail: fixture.detail, Media: fixture.media, Lease: fixture.lease,
		Now: func() time.Time { return fixture.now },
	}
	return fixture
}

func syntheticExploration() *proto.Exploration {
	return &proto.Exploration{
		ExplorationId:     testExplorationID,
		AllowedMediaHosts: []string{"domain-media.invalid", "rea-media.invalid"},
		Caps: &proto.ArchiveCaps{
			DetailBytes: 10 * 1024 * 1024, MaxRedirects: 5, NavigationTimeoutMs: 120000,
			InvocationTimeoutMs: 3600000, MediaBytes: 25 * 1024 * 1024,
			MaxDiscoveredEntries: 100, ExplorationBytes: 500 * 1024 * 1024,
		},
		Targets: []*proto.ArchiveTarget{
			{
				TargetId: testDomainTargetID, Source: proto.Source_SOURCE_DOMAIN, ListingId: "202",
				RequestedUrl: "https://www.domain.com.au/synthetic-address-202", CanonicalUrl: "https://www.domain.com.au/synthetic-address-202",
				Active: true, AddressKey: "address-202", ExpectPhotos: true, ExpectFloorplan: true,
				MediaHosts: []string{"domain-media.invalid"},
			},
			{
				TargetId: testREATargetID, Source: proto.Source_SOURCE_REA, ListingId: "101",
				RequestedUrl: "https://www.realestate.com.au/synthetic-101", CanonicalUrl: "https://www.realestate.com.au/synthetic-101",
				Active: true, AddressKey: "address-101", ExpectPhotos: true, ExpectFloorplan: false,
				MediaHosts: []string{"rea-media.invalid"},
			},
		},
	}
}

func syntheticREATBody(duplicatePhoto, includeFloorplan bool) []byte {
	photo := map[string]any{
		"url": "https://rea-media.invalid/front.jpg", "caption": "Synthetic front",
		"variant": "image/jpeg", "width": 1200, "height": 800,
	}
	images := []any{photo}
	if duplicatePhoto {
		images = append(images, photo)
	}
	listing := map[string]any{
		"listingId": "101", "source": "rea", "displayAddress": "1 Synthetic Street",
		"suburb": "Synthetic", "state": "ZZ", "postcode": "0000", "bedrooms": 0,
		"price": "$1,000,000", "addressKey": "address-101",
		"propertyProfileUrl": "https://property.invalid/profile/101", "matchType": "exact",
		"images": images,
		"videos": []any{map[string]any{"category": "video", "url": "https://rea-media.invalid/tour.mp4", "variant": "mp4"}},
	}
	if includeFloorplan {
		listing["floorplans"] = []any{map[string]any{"url": "https://rea-media.invalid/floor.jpg", "variant": "image/jpeg"}}
	}
	return listingHTML(proto.Source_SOURCE_REA, listing)
}

func syntheticDomainBody(includeFloorplan bool) []byte {
	listing := map[string]any{
		"listingId": "202", "source": "domain", "displayAddress": "2 Synthetic Street",
		"suburb": "Synthetic", "state": "ZZ", "postcode": "0000", "bedrooms": 2,
		"price": "$2,000,000", "addressKey": "address-202",
		"images": []any{map[string]any{"url": "https://domain-media.invalid/front.jpg", "variant": "image/jpeg"}},
	}
	if includeFloorplan {
		listing["floorplans"] = []any{map[string]any{"url": "https://domain-media.invalid/floor.jpg", "variant": "image/jpeg"}}
	}
	return listingHTML(proto.Source_SOURCE_DOMAIN, listing)
}

func listingHTML(source proto.Source, listing map[string]any) []byte {
	encoded, err := json.Marshal(listing)
	if err != nil {
		panic(err)
	}
	if source == proto.Source_SOURCE_DOMAIN {
		return append([]byte(`<html><script id="__NEXT_DATA__">`), append(encoded, []byte(`</script></html>`)...)...)
	}
	return append([]byte(`<html><script>window.__PRERENDERED_STATE__ = `), append(encoded, []byte(`</script></html>`)...)...)
}

func (fixture *archiveFixture) expireLease() {
	fixture.now = fixture.now.Add(11 * time.Second)
}

func (fixture *archiveFixture) run(targetID, runID string) (Outcome, error) {
	return fixture.runner.Run(context.Background(), testExplorationID, targetID, runID)
}

func (fixture *archiveFixture) count(query string, arguments ...any) int {
	fixture.db.Stats()
	var count int
	if err := fixture.db.QueryRow(query, arguments...).Scan(&count); err != nil {
		panic(err)
	}
	return count
}

type storedSmoke struct {
	runID              string
	sequence           int
	photosExpected     bool
	photosSatisfied    bool
	floorplanExpected  bool
	floorplanSatisfied bool
	passed             bool
}

func (fixture *archiveFixture) smoke(t *testing.T, targetID string) storedSmoke {
	t.Helper()
	var smoke storedSmoke
	var runID, sequence interface{}
	if err := fixture.db.QueryRow(`SELECT smoke_run_id, smoke_sequence, photos_expected,
		photos_satisfied, floorplan_expected, floorplan_satisfied, smoke_passed
		FROM exploration_targets WHERE exploration_id = ? AND target_id = ?`, testExplorationID, targetID).
		Scan(&runID, &sequence, &smoke.photosExpected, &smoke.photosSatisfied, &smoke.floorplanExpected, &smoke.floorplanSatisfied, &smoke.passed); err != nil {
		t.Fatal(err)
	}
	if value, ok := runID.(string); ok {
		smoke.runID = value
	}
	if value, ok := sequence.(int64); ok {
		smoke.sequence = int(value)
	}
	return smoke
}

func (fixture *archiveFixture) runState(t *testing.T, runID string) string {
	t.Helper()
	var state string
	if err := fixture.db.QueryRow(`SELECT state FROM runs WHERE run_id = ?`, runID).Scan(&state); err != nil {
		t.Fatal(err)
	}
	return state
}

func TestRunnerPhotosOnlyTargetPassesWithoutPairFloorplan(t *testing.T) {
	fixture := newArchiveFixture(t)
	outcome, err := fixture.run(testREATargetID, "run-rea-1")
	if err != nil {
		t.Fatalf("run photos-only target: %v", err)
	}
	if outcome.ExitCode != 0 || outcome.Target.GetSmokeEvidence().GetSmokeSequence() != 1 || !outcome.Target.GetSmokeEvidence().GetSmokePassed() {
		t.Fatalf("outcome = %+v, want first passing target with exit zero", outcome)
	}
	if fixture.media.requestCount() != 1 {
		t.Fatalf("media requests = %d, want one download for exact duplicate relationships", fixture.media.requestCount())
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE target_id = ?`, testREATargetID); got != 3 {
		t.Fatalf("media links = %d, want two photo relationships and one policy-skipped video", got)
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE target_id = ? AND download_outcome = 'policy_skip'`, testREATargetID); got != 1 {
		t.Fatalf("policy skips = %d, want 1", got)
	}
	if got := fixture.count(`SELECT count(*) FROM listing_snapshots WHERE target_id = ?`, testREATargetID); got != 1 {
		t.Fatalf("snapshots = %d, want 1", got)
	}
	if got := fixture.count(`SELECT count(*) FROM asking_price_observations`); got != 1 {
		t.Fatalf("prices = %d, want 1", got)
	}
	if got := fixture.count(`SELECT count(*) FROM property_relations`); got != 1 {
		t.Fatalf("relations = %d, want 1", got)
	}
	var rawHash, metadataHash, decodedHash string
	if err := fixture.db.QueryRow(`SELECT raw_body_artifact_sha256, metadata_artifact_sha256,
		(SELECT decoded_sha256 FROM fetch_observations WHERE observation_id = detail_observation_id)
		FROM detail_observation_artifacts`).Scan(&rawHash, &metadataHash, &decodedHash); err != nil {
		t.Fatal(err)
	}
	if rawHash == "" || rawHash != decodedHash || metadataHash == "" || metadataHash == rawHash {
		t.Fatalf("raw/metadata artifact provenance = raw=%q decoded=%q metadata=%q", rawHash, decodedHash, metadataHash)
	}
	first := fixture.smoke(t, testREATargetID)
	second := fixture.smoke(t, testDomainTargetID)
	if first.sequence != 1 || first.runID != "run-rea-1" || !first.photosSatisfied || first.floorplanExpected || first.floorplanSatisfied {
		t.Fatalf("first target evidence = %+v", first)
	}
	if second.sequence != 0 || second.passed || !second.floorplanExpected || second.floorplanSatisfied {
		t.Fatalf("runner changed or consumed other target evidence = %+v", second)
	}

	// A completed target is a durable no-op: no detail/media request and no new run.
	outcome, err = fixture.run(testREATargetID, "run-rea-complete")
	if err != nil || outcome.ExitCode != 0 {
		t.Fatalf("completed resume = outcome %+v err %v", outcome, err)
	}
	if len(fixture.detail.Requests()) != 1 || fixture.media.requestCount() != 1 || fixture.count(`SELECT count(*) FROM runs`) != 1 {
		t.Fatalf("completed resume refetched or created a run: detail=%d media=%d runs=%d", len(fixture.detail.Requests()), fixture.media.requestCount(), fixture.count(`SELECT count(*) FROM runs`))
	}
}

func TestRunnerSecondDistinctTargetGetsSmokeSequenceTwo(t *testing.T) {
	fixture := newArchiveFixture(t)
	if outcome, err := fixture.run(testREATargetID, "run-rea-1"); err != nil || outcome.ExitCode != 0 {
		t.Fatalf("first target = %+v, %v", outcome, err)
	}
	fixture.detail.Body = syntheticDomainBody(true)
	outcome, err := fixture.run(testDomainTargetID, "run-domain-2")
	if err != nil || outcome.ExitCode != 0 {
		t.Fatalf("second target = %+v, %v", outcome, err)
	}
	if got := outcome.Target.GetSmokeEvidence().GetSmokeSequence(); got != 2 {
		t.Fatalf("second smoke sequence = %d, want 2", got)
	}
	if first, second := fixture.smoke(t, testREATargetID), fixture.smoke(t, testDomainTargetID); first.sequence != 1 || second.sequence != 2 || !second.floorplanSatisfied {
		t.Fatalf("pair evidence = first %+v second %+v", first, second)
	}
}

func TestRunnerRejectsNon2xxEvenWhenAdapterMarksSuccess(t *testing.T) {
	for _, test := range []struct {
		name        string
		status      int32
		wantClass   fetch.Class
		wantOutcome proto.FetchOutcome
		exitCode    int
	}{
		{name: "not found", status: 404, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED, exitCode: 0},
		{name: "gone", status: 410, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED, exitCode: 0},
		{name: "forbidden", status: 403, wantClass: fetch.ClassBlocked, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_BLOCKED, exitCode: 1},
		{name: "rate limited", status: 429, wantClass: fetch.ClassBlocked, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_BLOCKED, exitCode: 1},
		{name: "server error", status: 500, wantClass: fetch.ClassHTTPStatus, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS, exitCode: 1},
		{name: "unexpected redirect", status: 302, wantClass: fetch.ClassHTTPStatus, wantOutcome: proto.FetchOutcome_FETCH_OUTCOME_HTTP_STATUS, exitCode: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			status := test.status
			fixture.detail.Observation = proto.FetchObservation{
				HttpStatus: &status,
				Outcome:    proto.FetchOutcome_FETCH_OUTCOME_SUCCESS,
				BodyKind:   proto.BodyKind_BODY_KIND_HTTP_ENTITY,
			}
			// The adapter supplies a complete, parseable body and success outcome;
			// the runner must classify from the independently recorded status.
			outcome, err := fixture.run(testREATargetID, "run-rea-http-"+test.name)
			if test.exitCode == 0 && err != nil || test.exitCode != 0 && err == nil {
				t.Fatalf("run outcome/error = %+v, %v", outcome, err)
			}
			if outcome.ExitCode != test.exitCode || outcome.Target.GetOutcome() != test.wantOutcome {
				t.Fatalf("run outcome = %+v, want outcome %s exit %d", outcome, test.wantOutcome, test.exitCode)
			}
			if test.exitCode != 0 && outcome.Class != test.wantClass {
				t.Fatalf("run class = %q, want %q", outcome.Class, test.wantClass)
			}
			if got := fixture.count(`SELECT count(*) FROM artifacts`); got != 0 {
				t.Fatalf("non-2xx parseable body archived %d artifacts", got)
			}
			var storedOutcome string
			if err := fixture.db.QueryRow(`SELECT outcome FROM fetch_observations`).Scan(&storedOutcome); err != nil {
				t.Fatal(err)
			}
			wantStored := "http_status"
			switch test.wantOutcome {
			case proto.FetchOutcome_FETCH_OUTCOME_DELISTED:
				wantStored = "delisted"
			case proto.FetchOutcome_FETCH_OUTCOME_BLOCKED:
				wantStored = "blocked"
			}
			if storedOutcome != wantStored {
				t.Fatalf("stored outcome = %q, want %q", storedOutcome, wantStored)
			}
		})
	}
}

func TestRunnerDelistingRequiresExactFinalURLIdentity(t *testing.T) {
	for _, test := range []struct {
		name            string
		adapterOutcome  proto.FetchOutcome
		status          int32
		finalURL        string
		wantDelisted    bool
		wantStoredState string
	}{
		{
			name: "valid adapter delisting", adapterOutcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED,
			status: 404, wantDelisted: true, wantStoredState: "succeeded",
		},
		{
			name: "redirected to another listing", adapterOutcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED,
			status: 410, finalURL: "https://www.realestate.com.au/other-listing-999", wantStoredState: "failed",
		},
		{
			name: "non-listing route", adapterOutcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED,
			status: 404, finalURL: "https://www.realestate.com.au/sold", wantStoredState: "failed",
		},
		{
			name: "adapter success with 404", adapterOutcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS,
			status: 404, wantDelisted: true, wantStoredState: "succeeded",
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture := newArchiveFixture(t)
			status := test.status
			fixture.detail.Observation = proto.FetchObservation{
				HttpStatus: &status,
				Outcome:    test.adapterOutcome,
				BodyKind:   proto.BodyKind_BODY_KIND_HTTP_ENTITY,
			}
			if test.finalURL != "" {
				fixture.detail.Observation.FinalUrl = test.finalURL
			}
			outcome, err := fixture.run(testREATargetID, "run-delisted-identity-"+test.name)
			var active int
			if queryErr := fixture.db.QueryRow(`SELECT active FROM targets WHERE target_id = ?`, testREATargetID).Scan(&active); queryErr != nil {
				t.Fatal(queryErr)
			}
			if test.wantDelisted {
				if err != nil || outcome.ExitCode != 0 || outcome.Target.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_DELISTED {
					t.Fatalf("valid delisting = %+v, %v", outcome, err)
				}
				if active != 0 {
					t.Fatal("valid delisting did not deactivate the exact target")
				}
			} else {
				if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassIdentityMismatch ||
					outcome.Target.GetOutcome() != proto.FetchOutcome_FETCH_OUTCOME_IDENTITY_MISMATCH {
					t.Fatalf("mismatched delisting = %+v, %v", outcome, err)
				}
				if active != 1 {
					t.Fatal("mismatched delisting deactivated the seeded target")
				}
			}
			if got := fixture.runState(t, "run-delisted-identity-"+test.name); got != test.wantStoredState {
				t.Fatalf("run state = %q, want %q", got, test.wantStoredState)
			}
			var delistedObservations int
			if err := fixture.db.QueryRow(`SELECT count(*) FROM fetch_observations WHERE outcome = 'delisted'`).Scan(&delistedObservations); err != nil {
				t.Fatal(err)
			}
			wantDelistedObservations := 0
			if test.wantDelisted {
				wantDelistedObservations = 1
			}
			if delistedObservations != wantDelistedObservations {
				t.Fatalf("delisted observations = %d, want %d", delistedObservations, wantDelistedObservations)
			}
			if got := fixture.count(`SELECT count(*) FROM artifacts`); got != 0 {
				t.Fatalf("delisting identity test archived %d artifacts", got)
			}
		})
	}
}

type archiveRoundTripFunc func(*http.Request) (*http.Response, error)

func (roundTrip archiveRoundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return roundTrip(request)
}

func TestRunnerProductionHTTPAdapterExact404PersistsTerminalWithoutRefetch(t *testing.T) {
	fixture := newArchiveFixture(t)
	var requests atomic.Int32
	production, err := fetch.NewHTTPMediaFetcher(fetch.MediaTransportConfig{
		Hosts: []fetch.MediaHostPolicy{{
			Host: "rea-media.invalid", RequireReferer: true, RefererHost: "www.realestate.com.au",
		}},
		LookupIP: func(context.Context, string) ([]net.IPAddr, error) {
			return []net.IPAddr{{IP: net.ParseIP("192.0.2.1")}}, nil
		},
		RoundTripper: archiveRoundTripFunc(func(request *http.Request) (*http.Response, error) {
			requests.Add(1)
			return &http.Response{
				StatusCode:    http.StatusNotFound,
				Header:        http.Header{"Content-Type": []string{"image/jpeg"}},
				Body:          io.NopCloser(strings.NewReader("synthetic not found")),
				ContentLength: -1,
				Request:       request,
			}, nil
		}),
	})
	if err != nil {
		t.Fatal(err)
	}
	fixture.runner.Media = production
	injected := false
	fixture.runner.AfterCommit = func(point CommitPoint) error {
		if point == CommitMedia && !injected {
			injected = true
			return errSyntheticCrash
		}
		return nil
	}
	if _, err := fixture.run(testREATargetID, "run-rea-production-404"); !errors.Is(err, errSyntheticCrash) {
		t.Fatalf("production 404 run = %v, want crash after terminal media commit", err)
	}
	if !injected || requests.Load() != 1 {
		t.Fatalf("production 404 injected=%v requests=%d, want one request and terminal commit", injected, requests.Load())
	}
	if got := fixture.count(`SELECT count(*) FROM media_links WHERE download_outcome = 'asset_not_found'`); got != 2 {
		t.Fatalf("production 404 relationships = %d, want both duplicate links", got)
	}
	fixture.runner.AfterCommit = nil
	fixture.expireLease()
	outcome, err := fixture.run(testREATargetID, "run-rea-production-404-resume")
	if err != nil || outcome.ExitCode != 0 {
		t.Fatalf("production 404 resume = %+v, %v", outcome, err)
	}
	if requests.Load() != 1 {
		t.Fatalf("production 404 resume refetched: requests=%d", requests.Load())
	}
}

func TestRunnerSecondTargetDoesNotLendFloorplanToFirst(t *testing.T) {
	fixture := newArchiveFixture(t)
	if outcome, err := fixture.run(testREATargetID, "run-rea-1"); err != nil || outcome.ExitCode != 0 {
		t.Fatalf("photos-only first target failed: %+v, %v", outcome, err)
	}
	// The second target still enforces its own floorplan expectation. This is not
	// retroactively required of the already-complete first target.
	fixture.detail.Body = syntheticDomainBody(false)
	outcome, err := fixture.run(testDomainTargetID, "run-domain-no-floor")
	if err == nil || outcome.ExitCode == 0 || outcome.Class != fetch.ClassVerificationFailed {
		t.Fatalf("second target without required floorplan = %+v, %v", outcome, err)
	}
	if !fixture.smoke(t, testREATargetID).passed || fixture.smoke(t, testDomainTargetID).passed {
		t.Fatal("target-local floorplan evidence was combined across the pair")
	}
}
