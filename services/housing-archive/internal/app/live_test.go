package app

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/archive"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/mxschmitt/playwright-go"
	_ "unsafe"
)

// openLiveTestRoot links the production private-root opener into this synthetic
// test binary. Tests always pass an isolated temporary path, never LiveRoot.
//
//go:linkname openLiveTestRoot github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs.openRoot
func openLiveTestRoot(root, expected string) (*privatefs.Root, error)

const (
	liveTestExploration = "synthetic-exploration-001"
	liveTestTarget      = "synthetic-rea-001"
)

type liveEvents struct {
	mu      sync.Mutex
	entries []string
}

func (events *liveEvents) add(entry string) {
	events.mu.Lock()
	defer events.mu.Unlock()
	events.entries = append(events.entries, entry)
}

func (events *liveEvents) snapshot() []string {
	events.mu.Lock()
	defer events.mu.Unlock()
	return append([]string(nil), events.entries...)
}

func (events *liveEvents) count(entry string) int {
	count := 0
	for _, candidate := range events.snapshot() {
		if candidate == entry {
			count++
		}
	}
	return count
}

type liveProcessTable struct {
	events     *liveEvents
	identities map[int]browser.ProcessIdentity
}

func (table *liveProcessTable) InspectProcess(ctx context.Context, pid int) (browser.ProcessIdentity, bool, error) {
	if err := ctx.Err(); err != nil {
		return browser.ProcessIdentity{}, false, err
	}
	table.events.add("lock")
	identity, found := table.identities[pid]
	return identity, found, nil
}

type liveGuardFunc func(context.Context) error

func (function liveGuardFunc) Check(ctx context.Context) error { return function(ctx) }

type liveCloserFunc func() error

func (function liveCloserFunc) Close() error { return function() }

type syntheticLiveOwnedPage struct {
	once    sync.Once
	mu      sync.Mutex
	calls   int
	started chan struct{}
}

func (page *syntheticLiveOwnedPage) CloseAsync() {
	page.once.Do(func() {
		page.mu.Lock()
		page.calls++
		page.mu.Unlock()
		if page.started != nil {
			close(page.started)
		}
	})
}

func (page *syntheticLiveOwnedPage) closeCalls() int {
	page.mu.Lock()
	defer page.mu.Unlock()
	return page.calls
}

type liveDetailFetcherFunc func(context.Context, fetch.DetailRequest) (fetch.DetailCapture, error)

func (function liveDetailFetcherFunc) FetchDetail(ctx context.Context, request fetch.DetailRequest) (fetch.DetailCapture, error) {
	return function(ctx, request)
}

type liveMediaFetcherFunc func(context.Context, fetch.MediaRequest, io.Writer) (fetch.MediaResult, error)

func (function liveMediaFetcherFunc) FetchMedia(ctx context.Context, request fetch.MediaRequest, destination io.Writer) (fetch.MediaResult, error) {
	return function(ctx, request, destination)
}

type liveArchiveRunnerFunc func(context.Context, string, string, string) (archive.Outcome, error)

func (function liveArchiveRunnerFunc) Run(ctx context.Context, explorationID, targetID, runID string) (archive.Outcome, error) {
	return function(ctx, explorationID, targetID, runID)
}

type liveHarness struct {
	root         *privatefs.Root
	rootPath     string
	lockDir      string
	processes    *liveProcessTable
	events       *liveEvents
	dependencies liveDependencies
	request      LiveRequest

	guard       browser.BrowserGuard
	driverErr   error
	archiveRun  liveArchiveRunnerFunc
	mediaMember liveMember

	detailFactoryCalls int
	mediaFactoryCalls  int
	runnerFactoryCalls int
}

func newLiveHarness(t *testing.T) *liveHarness {
	t.Helper()
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	rootPath := filepath.Join(base, "archive")
	root, err := openLiveTestRoot(rootPath, rootPath)
	if err != nil {
		t.Fatal(err)
	}
	selection, err := ParseSelection(bytes.NewReader(selectionJSONBytes(t, productionSelectionDocument(t))))
	if err != nil {
		t.Fatal(err)
	}
	db, err := ledger.Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatal(err)
	}
	if err := ledger.SeedExploration(context.Background(), db, selection); err != nil {
		_ = db.Close()
		_ = root.Close()
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		_ = root.Close()
		t.Fatal(err)
	}

	events := &liveEvents{}
	processes := &liveProcessTable{events: events, identities: map[int]browser.ProcessIdentity{
		7101: {PID: 7101, ProcessStart: 101, BootID: "synthetic-boot"},
		7102: {PID: 7102, ProcessStart: 102, BootID: "synthetic-boot"},
	}}
	harness := &liveHarness{
		root: root, rootPath: rootPath, lockDir: filepath.Join(base, "crawl.lockdir"),
		processes: processes, events: events,
		request: LiveRequest{
			ExplorationID: liveTestExploration, TargetID: liveTestTarget, Live: true, Limits: DefaultLimits(),
		},
	}
	harness.guard = liveGuardFunc(func(context.Context) error {
		events.add("guard")
		return nil
	})
	harness.dependencies = liveDependencies{
		openRoot: func() (*privatefs.Root, error) {
			events.add("root")
			return root, nil
		},
		openLedger: func(root *privatefs.Root) (*ledger.DB, error) {
			events.add("ledger")
			return ledger.Open(root)
		},
		newLock: func() *browser.ArchiveLock {
			return &browser.ArchiveLock{Dir: harness.lockDir, PID: 7101, ParentPID: 7001, Inspector: processes}
		},
		newGuard: func() browser.BrowserGuard { return harness.guard },
		newDriver: func(context.Context) (io.Closer, error) {
			events.add("driver")
			if harness.driverErr != nil {
				return nil, harness.driverErr
			}
			return liveCloserFunc(func() error {
				events.add("driver.close")
				return nil
			}), nil
		},
		newDetail: func(io.Closer) (fetch.DetailFetcher, error) {
			harness.detailFactoryCalls++
			events.add("detail.factory")
			return liveDetailFetcherFunc(func(context.Context, fetch.DetailRequest) (fetch.DetailCapture, error) {
				events.add("cdp")
				return fetch.DetailCapture{}, nil
			}), nil
		},
		newMedia: func(member liveMember) (fetch.MediaFetcher, error) {
			harness.mediaFactoryCalls++
			harness.mediaMember = member
			events.add("media.factory")
			return liveMediaFetcherFunc(func(context.Context, fetch.MediaRequest, io.Writer) (fetch.MediaResult, error) {
				events.add("http")
				return fetch.MediaResult{}, nil
			}), nil
		},
		newArchiveRunner: func(_ *ledger.DB, _ *privatefs.Root, detail fetch.DetailFetcher, media fetch.MediaFetcher) targetArchiveRunner {
			harness.runnerFactoryCalls++
			events.add("runner.factory")
			return liveArchiveRunnerFunc(func(ctx context.Context, explorationID, targetID, runID string) (archive.Outcome, error) {
				events.add("archive")
				if harness.archiveRun != nil {
					return harness.archiveRun(ctx, explorationID, targetID, runID)
				}
				_ = detail
				_ = media
				return archive.Outcome{ExitCode: 0}, nil
			})
		},
		newRunID: func() (string, error) { return "run-synthetic", nil },
	}
	t.Cleanup(func() { _ = root.Close() })
	return harness
}

func (harness *liveHarness) run(t *testing.T) error {
	t.Helper()
	runner, err := newLiveWithDependencies(context.Background(), harness.request, harness.dependencies)
	if err != nil {
		return err
	}
	return runner.Run(context.Background())
}

func (harness *liveHarness) runCLI(t *testing.T) (int, string) {
	t.Helper()
	dependencies := panicDependencies()
	dependencies.NewLive = func(ctx context.Context, request LiveRequest) (LiveRunner, error) {
		return newLiveWithDependencies(ctx, request, harness.dependencies)
	}
	var output bytes.Buffer
	dependencies.Writer = &output
	code := Run(context.Background(), []string{
		"run", "--live", "--exploration-id", liveTestExploration, "--target-id", liveTestTarget,
	}, dependencies)
	return code, output.String()
}

func (harness *liveHarness) reopenLedger(t *testing.T) (*privatefs.Root, *ledger.DB) {
	t.Helper()
	root, err := openLiveTestRoot(harness.rootPath, harness.rootPath)
	if err != nil {
		t.Fatal(err)
	}
	db, err := ledger.Open(root)
	if err != nil {
		_ = root.Close()
		t.Fatal(err)
	}
	return root, db
}

func TestLiveLoadsExactlyOneMemberBeforeConstructingAdapters(t *testing.T) {
	harness := newLiveHarness(t)
	harness.archiveRun = func(ctx context.Context, explorationID, targetID, runID string) (archive.Outcome, error) {
		if explorationID != liveTestExploration || targetID != liveTestTarget || runID != "run-synthetic" {
			t.Fatalf("archive target = %q/%q/%q", explorationID, targetID, runID)
		}
		deadline, ok := ctx.Deadline()
		if !ok || time.Until(deadline) > 60*time.Minute || time.Until(deadline) < 59*time.Minute {
			t.Fatalf("invocation deadline = %v, present = %t; want 60m", deadline, ok)
		}
		return archive.Outcome{ExitCode: 0}, nil
	}
	if err := harness.run(t); err != nil {
		t.Fatalf("live run: %v", err)
	}
	if harness.detailFactoryCalls != 1 || harness.mediaFactoryCalls != 1 || harness.runnerFactoryCalls != 1 {
		t.Fatalf("adapter factories detail/media/runner = %d/%d/%d, want one", harness.detailFactoryCalls, harness.mediaFactoryCalls, harness.runnerFactoryCalls)
	}
	if got, want := harness.mediaMember.targetHosts, []string{"photos.rea.invalid"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("target media hosts = %v, want %v", got, want)
	}
	if got, want := harness.mediaMember.allowedHosts, []string{"photos.domain.invalid", "photos.rea.invalid"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("persisted media allowlist = %v, want %v", got, want)
	}
	assertLiveOrder(t, harness.events.snapshot(), "lock", "guard", "driver", "detail.factory", "media.factory", "archive")
	if _, err := os.Stat(harness.lockDir); !os.IsNotExist(err) {
		t.Fatalf("archive lock was not released: %v", err)
	}
}

func TestLiveLockPrecedesEveryCDPAndHTTPCall(t *testing.T) {
	harness := newLiveHarness(t)
	harness.archiveRun = func(ctx context.Context, _ string, _ string, _ string) (archive.Outcome, error) {
		// These are in-memory factory fakes. They stand in for the two network
		// adapters and prove both are reached only after independent lock ownership.
		detail, err := harness.dependencies.newDetail(nil)
		if err != nil {
			return archive.Outcome{}, err
		}
		if _, err := detail.FetchDetail(ctx, fetch.DetailRequest{}); err != nil {
			return archive.Outcome{}, err
		}
		media, err := harness.dependencies.newMedia(harness.mediaMember)
		if err != nil {
			return archive.Outcome{}, err
		}
		if _, err := media.FetchMedia(ctx, fetch.MediaRequest{}, io.Discard); err != nil {
			return archive.Outcome{}, err
		}
		return archive.Outcome{ExitCode: 0}, nil
	}
	if err := harness.run(t); err != nil {
		t.Fatal(err)
	}
	assertLiveOrder(t, harness.events.snapshot(), "lock", "guard", "driver", "cdp", "http")
}

func TestLiveRejectsNonMemberAndInvalidPersistedHostAllowlist(t *testing.T) {
	t.Run("non-member", func(t *testing.T) {
		harness := newLiveHarness(t)
		harness.request.TargetID = "not-a-member"
		err := harness.run(t)
		if got := fetch.PublicErrorOf(err).Class(); got != fetch.ClassVerificationFailed {
			t.Fatalf("error class = %s, want verification_failed", got)
		}
		if events := harness.events.snapshot(); len(events) != 2 || events[0] != "root" || events[1] != "ledger" {
			t.Fatalf("non-member reached operations beyond root/ledger: %v", events)
		}
	})

	for _, test := range []struct {
		name    string
		target  string
		allowed string
	}{
		{name: "empty exploration allowlist", allowed: `[]`},
		{name: "malformed exploration allowlist", allowed: `not-json`},
		{name: "target host not predeclared", allowed: `["photos.domain.invalid"]`},
		{name: "duplicate exploration host", allowed: `["photos.domain.invalid","photos.rea.invalid","photos.rea.invalid"]`},
		{name: "noncanonical exploration host", allowed: `["photos.domain.invalid","PHOTOS.REA.INVALID"]`},
		{name: "unknown target host", target: `["unknown.media.invalid"]`},
	} {
		t.Run(test.name, func(t *testing.T) {
			harness := newLiveHarness(t)
			root, db := harness.reopenLedger(t)
			if test.allowed != "" {
				if _, err := db.Exec(`UPDATE explorations SET allowed_media_hosts_json = ? WHERE exploration_id = ?`, test.allowed, liveTestExploration); err != nil {
					t.Fatal(err)
				}
			}
			if test.target != "" {
				if _, err := db.Exec(`UPDATE targets SET media_hosts_json = ? WHERE target_id = ?`, test.target, liveTestTarget); err != nil {
					t.Fatal(err)
				}
			}
			if err := db.Close(); err != nil {
				t.Fatal(err)
			}
			_ = root.Close()

			err := harness.run(t)
			if got := fetch.PublicErrorOf(err).Class(); got != fetch.ClassHostRefused {
				t.Fatalf("error class = %s, want host_refused", got)
			}
			if harness.events.count("lock") != 0 || harness.detailFactoryCalls != 0 || harness.mediaFactoryCalls != 0 {
				t.Fatalf("invalid allowlist reached lock or adapters: %v", harness.events.snapshot())
			}
		})
	}
}

func TestLiveRequiresExactLongFlagSpelling(t *testing.T) {
	for _, args := range [][]string{
		{"run", "-live", "--exploration-id", liveTestExploration, "--target-id", liveTestTarget},
		{"run", "--live", "-exploration-id", liveTestExploration, "--target-id", liveTestTarget},
		{"run", "--live", "--exploration-id", liveTestExploration, "-target-id", liveTestTarget},
		{"resume", "--live", "--exploration-id", liveTestExploration, "--target-id", liveTestTarget, "-target-id", "other-target"},
	} {
		dependencies := panicDependencies()
		if code := Run(context.Background(), args, dependencies); code == 0 {
			t.Fatalf("Run accepted non-exact or mixed-form live flags %v", args)
		}
	}
}

func TestLiveRejectsDuplicateAndExtraTargetsBeforeConstruction(t *testing.T) {
	for _, command := range []string{"run", "resume"} {
		for _, extra := range [][]string{
			{"--target-id", "other-target"},
			{"--target-id=other-target"},
			{"--exploration-id", "other-exploration"},
			{"--live"},
			{"--live=true"},
			{"other-target"},
		} {
			t.Run(command+strings.Join(extra, "_"), func(t *testing.T) {
				dependencies := panicDependencies()
				args := []string{command, "--live", "--exploration-id", liveTestExploration, "--target-id", liveTestTarget}
				args = append(args, extra...)
				if code := Run(context.Background(), args, dependencies); code == 0 {
					t.Fatalf("Run accepted duplicate/extra target arguments %v", args)
				}
			})
		}
	}
}

func TestLiveOfflineCommandsNeverConstructProductionAdapters(t *testing.T) {
	for _, test := range []struct {
		args []string
		wire func(*Dependencies)
	}{
		{args: []string{"seed", "--selection", "private.json"}, wire: func(deps *Dependencies) { deps.Seed = func(context.Context, SelectionRequest) error { return nil } }},
		{args: []string{"verify", "--exploration-id", liveTestExploration}, wire: func(deps *Dependencies) { deps.Verify = func(context.Context, VerifyRequest) error { return nil } }},
		{args: []string{"status", "--exploration-id", liveTestExploration}, wire: func(deps *Dependencies) {
			deps.Status = func(context.Context, string) (StatusSummary, error) { return StatusSummary{}, nil }
		}},
		{args: []string{"delete", "--source", "synthetic", "--listing-id", "1"}, wire: func(deps *Dependencies) {
			deps.Delete = func(context.Context, DeleteRequest) (DeleteSummary, error) { return DeleteSummary{}, nil }
		}},
	} {
		dependencies := panicDependencies()
		test.wire(&dependencies)
		dependencies.NewLive = func(context.Context, LiveRequest) (LiveRunner, error) {
			t.Fatal("offline command constructed live adapters")
			return nil, nil
		}
		if code := Run(context.Background(), test.args, dependencies); code != 0 {
			t.Fatalf("offline command %v returned %d", test.args, code)
		}
	}
}

func TestLiveBusyLockStopsBeforeGuardOrAdapterFactories(t *testing.T) {
	harness := newLiveHarness(t)
	holder := &browser.ArchiveLock{Dir: harness.lockDir, PID: 7102, ParentPID: 7001, Inspector: harness.processes}
	if err := holder.Acquire(context.Background()); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Release() }()

	err := harness.run(t)
	if !errors.Is(err, browser.ErrArchiveLockBusy) {
		t.Fatalf("error = %v, want archive lock busy", err)
	}
	if harness.events.count("guard") != 0 || harness.events.count("driver") != 0 || harness.detailFactoryCalls != 0 || harness.mediaFactoryCalls != 0 {
		t.Fatalf("busy lock reached live operations: %v", harness.events.snapshot())
	}
}

func TestLiveRefusesNonLoopbackForeignAndUnknownChrome(t *testing.T) {
	for _, test := range []struct {
		name  string
		guard func(*liveHarness) browser.BrowserGuard
	}{
		{name: "non-loopback", guard: func(harness *liveHarness) browser.BrowserGuard {
			return &browser.CDPGuard{Endpoint: "http://192.0.2.10:9222", ProfileDir: "/synthetic/dedicated-housing-profile"}
		}},
		{name: "foreign process", guard: func(harness *liveHarness) browser.BrowserGuard {
			guard, results := syntheticLiveChromeGuard()
			results.process.ProfileDir = "/synthetic/foreign-profile"
			return guard
		}},
		{name: "unknown process", guard: func(harness *liveHarness) browser.BrowserGuard {
			guard, results := syntheticLiveChromeGuard()
			results.psErr = errors.New("synthetic ps credentials")
			return guard
		}},
		{name: "unknown endpoint", guard: func(harness *liveHarness) browser.BrowserGuard {
			guard, results := syntheticLiveChromeGuard()
			results.endpointErr = errors.New("ws://user:secret@synthetic.invalid/devtools")
			return guard
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			harness := newLiveHarness(t)
			harness.guard = test.guard(harness)
			err := harness.run(t)
			if !errors.Is(err, browser.ErrCDPGuardRefused) {
				t.Fatalf("error = %v, want CDP guard refusal", err)
			}
			if harness.events.count("driver") != 0 || harness.detailFactoryCalls != 0 || harness.mediaFactoryCalls != 0 {
				t.Fatalf("guard refusal constructed adapters: %v", harness.events.snapshot())
			}
			if _, statErr := os.Stat(harness.lockDir); !os.IsNotExist(statErr) {
				t.Fatalf("guard refusal did not release lock: %v", statErr)
			}
		})
	}
}

type syntheticLiveGuardResults struct {
	endpoint    browser.EndpointInspection
	listeners   []browser.ListenerInspection
	process     browser.ProcessInspection
	profile     browser.ProfileInspection
	endpointErr error
	psErr       error
}

func syntheticLiveChromeGuard() (*browser.CDPGuard, *syntheticLiveGuardResults) {
	const endpoint = "http://127.0.0.1:9222"
	const profile = "/synthetic/dedicated-housing-profile"
	results := &syntheticLiveGuardResults{
		endpoint:  browser.EndpointInspection{Found: true, Loopback: true, Browser: "Chrome"},
		listeners: []browser.ListenerInspection{{PID: 501, Port: 9222, Loopback: true}},
		process: browser.ProcessInspection{
			Found: true, PID: 501, ExecutablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ProfileDir: profile,
		},
		profile: browser.ProfileInspection{Found: true, ExactPath: profile, OwnerPID: 501, Dedicated: true},
	}
	guard := &browser.CDPGuard{Endpoint: endpoint, ProfileDir: profile, Inspectors: browser.GuardInspectors{
		Endpoint: func(context.Context, string) (browser.EndpointInspection, error) {
			return results.endpoint, results.endpointErr
		},
		Lsof: func(context.Context, string, int) ([]browser.ListenerInspection, error) {
			return results.listeners, nil
		},
		PS:      func(context.Context, int) (browser.ProcessInspection, error) { return results.process, results.psErr },
		Profile: func(context.Context, string) (browser.ProfileInspection, error) { return results.profile, nil },
	}}
	return guard, results
}

func TestLiveStopSignalMatrix(t *testing.T) {
	for _, test := range []struct {
		name  string
		class fetch.Class
	}{
		{name: "block", class: fetch.ClassBlocked},
		{name: "body uncertainty", class: fetch.ClassBodyUnavailable},
		{name: "ambiguous body", class: fetch.ClassBodyAmbiguous},
		{name: "unknown host", class: fetch.ClassHostRefused},
		{name: "media failure", class: fetch.ClassMIMEMismatch},
		{name: "malformed media", class: fetch.ClassMalformedMedia},
		{name: "cap", class: fetch.ClassCapExceeded},
		{name: "fencing", class: fetch.ClassFenced},
		{name: "verification", class: fetch.ClassVerificationFailed},
	} {
		t.Run(test.name, func(t *testing.T) {
			harness := newLiveHarness(t)
			calls := 0
			harness.archiveRun = func(context.Context, string, string, string) (archive.Outcome, error) {
				calls++
				return archive.Outcome{ExitCode: 1, Class: test.class}, fetch.NewPublicError(test.class)
			}
			code, output := harness.runCLI(t)
			if code == 0 || output != "class="+string(test.class)+"\n" {
				t.Fatalf("code/output = %d/%q, want nonzero class=%s", code, output, test.class)
			}
			if calls != 1 || harness.events.count("guard") != 1 || harness.events.count("driver") != 1 {
				t.Fatalf("stop signal retried or rewarmed: calls=%d events=%v", calls, harness.events.snapshot())
			}
		})
	}
}

func TestLiveInvocationTimeoutIncludesWorkAndOwnedCleanup(t *testing.T) {
	harness := newLiveHarness(t)
	harness.dependencies.invocationTimeout = 40 * time.Millisecond
	started := make(chan struct{})
	release := make(chan struct{})
	returned := make(chan struct{})
	harness.archiveRun = func(ctx context.Context, _ string, _ string, _ string) (archive.Outcome, error) {
		close(started)
		<-release // deliberately ignores cancellation, like a stuck driver call
		close(returned)
		return archive.Outcome{}, ctx.Err()
	}
	begin := time.Now()
	code, output := harness.runCLI(t)
	if elapsed := time.Since(begin); elapsed > time.Second {
		t.Fatalf("invocation watchdog took %v", elapsed)
	}
	if code == 0 || output != "class=timeout\n" {
		t.Fatalf("timeout code/output = %d/%q", code, output)
	}
	select {
	case <-started:
	default:
		t.Fatal("stuck work never started")
	}
	waitForLiveEvent(t, harness.events, "driver.close", 1)
	if harness.events.count("driver.close") != 1 || harness.events.count("driver") != 1 {
		t.Fatalf("timeout did not clean up exactly one owned driver: %v", harness.events.snapshot())
	}
	if _, err := os.Stat(harness.lockDir); !os.IsNotExist(err) {
		t.Fatalf("timeout did not release lock: %v", err)
	}
	close(release)
	select {
	case <-returned:
	case <-time.After(time.Second):
		t.Fatal("synthetic stuck call did not finish after explicit release")
	}
}

func TestLiveDriverAttachmentIsInsideInvocationDeadline(t *testing.T) {
	harness := newLiveHarness(t)
	harness.dependencies.invocationTimeout = 40 * time.Millisecond
	attachmentReturned := make(chan struct{})
	harness.dependencies.newDriver = func(context.Context) (io.Closer, error) {
		harness.events.add("driver")
		time.Sleep(200 * time.Millisecond) // deliberately ignores the attachment context
		close(attachmentReturned)
		return liveCloserFunc(func() error {
			harness.events.add("driver.close")
			return nil
		}), nil
	}
	begin := time.Now()
	code, output := harness.runCLI(t)
	if elapsed := time.Since(begin); elapsed > 120*time.Millisecond {
		t.Fatalf("driver attachment escaped invocation deadline: %v", elapsed)
	}
	if code == 0 || output != "class=timeout\n" {
		t.Fatalf("attachment timeout code/output = %d/%q", code, output)
	}
	select {
	case <-attachmentReturned:
	case <-time.After(time.Second):
		t.Fatal("synthetic attachment did not return")
	}
	waitForLiveEvent(t, harness.events, "driver.close", 1)
	if harness.events.count("driver.close") != 1 || harness.detailFactoryCalls != 0 || harness.mediaFactoryCalls != 0 {
		t.Fatalf("late attachment was not cleaned up or reached adapters: %v", harness.events.snapshot())
	}
	if _, err := os.Stat(harness.lockDir); !os.IsNotExist(err) {
		t.Fatalf("attachment timeout did not release lock: %v", err)
	}
}

func TestLiveHardTimeoutClosesOwnedPageAndDoesNotAdoptLateSuccess(t *testing.T) {
	harness := newLiveHarness(t)
	harness.dependencies.invocationTimeout = 40 * time.Millisecond
	ownedPage := &syntheticLiveOwnedPage{started: make(chan struct{})}
	foreignPage := &syntheticLiveOwnedPage{}
	detailStarted := make(chan struct{})
	detailRelease := make(chan struct{})
	archiveReturned := make(chan struct{})
	driverCloseStarted := make(chan struct{})
	driverCloseRelease := make(chan struct{})
	driverCloseReturned := make(chan struct{})
	var detail fetch.DetailFetcher
	harness.dependencies.newDriver = func(context.Context) (io.Closer, error) {
		harness.events.add("driver")
		return liveCloserFunc(func() error {
			close(driverCloseStarted)
			<-driverCloseRelease
			close(driverCloseReturned)
			return nil
		}), nil
	}
	harness.dependencies.newDetail = func(driver io.Closer) (fetch.DetailFetcher, error) {
		provider, ok := driver.(interface {
			livePageOwner() func(browser.OwnedPage)
		})
		if !ok {
			return nil, errors.New("synthetic page owner unavailable")
		}
		provider.livePageOwner()(ownedPage)
		detail = liveDetailFetcherFunc(func(context.Context, fetch.DetailRequest) (fetch.DetailCapture, error) {
			close(detailStarted)
			<-detailRelease // deliberately ignores the whole-invocation context
			return fetch.DetailCapture{}, nil
		})
		return detail, nil
	}
	harness.archiveRun = func(context.Context, string, string, string) (archive.Outcome, error) {
		if _, err := detail.FetchDetail(context.Background(), fetch.DetailRequest{}); err != nil {
			close(archiveReturned)
			return archive.Outcome{}, err
		}
		close(archiveReturned)
		return archive.Outcome{ExitCode: 0}, nil
	}
	var releaseOnce sync.Once
	releaseWork := func() {
		releaseOnce.Do(func() {
			close(detailRelease)
			close(driverCloseRelease)
		})
	}
	defer releaseWork()

	begin := time.Now()
	code, output := harness.runCLI(t)
	if elapsed := time.Since(begin); elapsed > 150*time.Millisecond {
		t.Fatalf("hard timeout and owned cleanup took %v", elapsed)
	}
	if code == 0 || output != "class=timeout\n" {
		t.Fatalf("hard timeout code/output = %d/%q", code, output)
	}
	waitForLiveTestSignal(t, detailStarted, "stuck detail fetch")
	waitForLiveTestSignal(t, ownedPage.started, "archive-owned page close")
	waitForLiveTestSignal(t, driverCloseStarted, "blocking archive-owned driver close")

	releaseWork()
	waitForLiveTestSignal(t, archiveReturned, "late archive success")
	waitForLiveTestSignal(t, driverCloseReturned, "blocked driver close after explicit release")
	if ownedPage.closeCalls() != 1 || foreignPage.closeCalls() != 0 {
		t.Fatalf("owned/foreign page close calls = %d/%d", ownedPage.closeCalls(), foreignPage.closeCalls())
	}
	// The late success completed only the abandoned goroutine. The process result
	// captured above remains the timeout and no second result is adopted.
	if output != "class=timeout\n" {
		t.Fatalf("abandoned success replaced timeout output %q", output)
	}
}

func TestLiveBlockingStorageCleanupCannotExtendDeadlineOrChangeOutcome(t *testing.T) {
	harness := newLiveHarness(t)
	harness.dependencies.invocationTimeout = 40 * time.Millisecond
	ledgerCloseStarted := make(chan struct{})
	rootCloseStarted := make(chan struct{})
	cleanupRelease := make(chan struct{})
	harness.dependencies.closeLedger = func(db *ledger.DB) error {
		_ = db.Close()
		close(ledgerCloseStarted)
		<-cleanupRelease
		return errors.New("late synthetic ledger close failure")
	}
	harness.dependencies.closeRoot = func(root *privatefs.Root) error {
		_ = root.Close()
		close(rootCloseStarted)
		<-cleanupRelease
		return nil
	}
	defer func() {
		select {
		case <-cleanupRelease:
		default:
			close(cleanupRelease)
		}
	}()

	begin := time.Now()
	code, output := harness.runCLI(t)
	if elapsed := time.Since(begin); elapsed > 150*time.Millisecond {
		t.Fatalf("blocking storage cleanup extended invocation to %v", elapsed)
	}
	if code == 0 || output != "class=timeout\n" {
		t.Fatalf("cleanup timeout code/output = %d/%q", code, output)
	}
	waitForLiveTestSignal(t, ledgerCloseStarted, "ledger close invocation")
	waitForLiveTestSignal(t, rootCloseStarted, "root close invocation")
	close(cleanupRelease)
	// The late ledger error is deliberately not adopted: the invocation already
	// reached its hard deadline and returned the timeout class.
	if output != "class=timeout\n" {
		t.Fatalf("late cleanup error changed outcome to %q", output)
	}
}

func TestLiveDelistedIsNotSmokeAndNeverSelectsRemainingTarget(t *testing.T) {
	harness := newLiveHarness(t)
	calls := 0
	harness.archiveRun = func(_ context.Context, explorationID, targetID, _ string) (archive.Outcome, error) {
		calls++
		if explorationID != liveTestExploration || targetID != liveTestTarget {
			t.Fatalf("automatically selected %q/%q", explorationID, targetID)
		}
		return archive.Outcome{
			ExitCode: 0,
			Target:   &proto.TargetRunOutcome{TargetId: targetID, Outcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED},
		}, nil
	}
	code, output := harness.runCLI(t)
	if code != 0 || output != "run_id=run-synthetic\n" || calls != 1 {
		t.Fatalf("delisted code/output/calls = %d/%q/%d", code, output, calls)
	}

	// Delisting does not mutate the fixed pair or transfer evidence. A replacement
	// requires a new explicitly seeded exploration, never automatic target discovery.
	selection, err := ParseSelection(bytes.NewReader(selectionJSONBytes(t, productionSelectionDocument(t))))
	if err != nil {
		t.Fatal(err)
	}
	selection.Targets[0].TargetId = "synthetic-replacement-001"
	root, db := harness.reopenLedger(t)
	if err := ledger.SeedExploration(context.Background(), db, selection); !errors.Is(err, ledger.ErrSeedChanged) {
		t.Fatalf("changed membership was accepted: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	_ = root.Close()
}

func TestLiveSuccessAndDelistedAreOnlyZeroOutcomes(t *testing.T) {
	for _, test := range []struct {
		name    string
		outcome archive.Outcome
		code    int
	}{
		{name: "completed smoke", outcome: archive.Outcome{ExitCode: 0, Target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_SUCCESS, SmokeEvidence: &proto.TargetSmokeEvidence{SmokePassed: true}}}, code: 0},
		{name: "classified delisted", outcome: archive.Outcome{ExitCode: 0, Target: &proto.TargetRunOutcome{Outcome: proto.FetchOutcome_FETCH_OUTCOME_DELISTED}}, code: 0},
		{name: "incomplete without error", outcome: archive.Outcome{ExitCode: 1, Class: fetch.ClassVerificationFailed}, code: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			harness := newLiveHarness(t)
			harness.archiveRun = func(context.Context, string, string, string) (archive.Outcome, error) { return test.outcome, nil }
			code, _ := harness.runCLI(t)
			if code != test.code {
				t.Fatalf("exit code = %d, want %d", code, test.code)
			}
		})
	}
}

func TestSanitizedLiveLogsRejectPrivateValues(t *testing.T) {
	private := []string{
		"synthetic-address", "https://synthetic.portal.invalid/private", "synthetic-source-text",
		"synthetic-media-bytes", "ws://user:secret@127.0.0.1/devtools", "credentials",
	}
	for _, test := range []struct {
		name  string
		stage func(*liveHarness, error)
		want  string
	}{
		{name: "driver WebSocket and credentials", want: "body_unavailable", stage: func(harness *liveHarness, err error) { harness.driverErr = err }},
		{name: "archive source and media", want: "body_unavailable", stage: func(harness *liveHarness, privateErr error) {
			harness.archiveRun = func(context.Context, string, string, string) (archive.Outcome, error) {
				return archive.Outcome{ExitCode: 1}, privateErr
			}
		}},
		{name: "guard endpoint", want: "body_unavailable", stage: func(harness *liveHarness, privateErr error) {
			harness.guard = liveGuardFunc(func(context.Context) error { return privateErr })
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			harness := newLiveHarness(t)
			raw := errors.New(strings.Join(private, " "))
			test.stage(harness, raw)
			code, output := harness.runCLI(t)
			if code == 0 || output != "class="+test.want+"\n" {
				t.Fatalf("code/output = %d/%q, want closed %s", code, output, test.want)
			}
			for _, marker := range private {
				if strings.Contains(output, marker) {
					t.Fatalf("output leaked %q: %q", marker, output)
				}
			}
		})
	}
}

func TestNoSchedulerRemainingTargetOr38JobPath(t *testing.T) {
	for _, flag := range []string{"--remaining", "--remaining-target", "--all", "--jobs=38", "--schedule=@hourly", "--daemon", "--watch"} {
		dependencies := panicDependencies()
		args := []string{"run", "--live", "--exploration-id", liveTestExploration, "--target-id", liveTestTarget, flag}
		if code := Run(context.Background(), args, dependencies); code == 0 {
			t.Fatalf("accepted scheduler/worklist flag %q", flag)
		}
	}
}

func TestLiveCDPContextInstallsSubresourcePolicyBeforeCapture(t *testing.T) {
	session := &syntheticLiveCDPSession{}
	context := &livePolicyBrowserContext{
		BrowserContext: &syntheticLiveBrowserContext{session: session},
	}
	got, err := context.NewCDPSession(nil)
	if err != nil {
		t.Fatal(err)
	}
	if got != session {
		t.Fatal("policy context replaced the archive-owned CDP session")
	}
	want := []string{
		"send:Page.getFrameTree",
		"on:Fetch.requestPaused",
		"send:Network.enable",
		"send:Network.setCacheDisabled",
		"send:Fetch.enable",
	}
	if !reflect.DeepEqual(session.operations, want) {
		t.Fatalf("CDP policy operations = %v, want %v", session.operations, want)
	}
}

type syntheticLiveBrowserContext struct {
	playwright.BrowserContext
	session playwright.CDPSession
}

func (context *syntheticLiveBrowserContext) NewCDPSession(any) (playwright.CDPSession, error) {
	return context.session, nil
}

type syntheticLiveCDPSession struct {
	operations []string
}

func (session *syntheticLiveCDPSession) On(event string, _ any) {
	session.operations = append(session.operations, "on:"+event)
}

func (session *syntheticLiveCDPSession) Send(method string, _ map[string]any) (any, error) {
	session.operations = append(session.operations, "send:"+method)
	if method == "Page.getFrameTree" {
		return map[string]any{"frameTree": map[string]any{"frame": map[string]any{"id": "synthetic-frame"}}}, nil
	}
	return map[string]any{}, nil
}

func (session *syntheticLiveCDPSession) Detach() error { return nil }

func (session *syntheticLiveCDPSession) Emit(string, ...any) bool            { return false }
func (session *syntheticLiveCDPSession) ListenerCount(string) int            { return 0 }
func (session *syntheticLiveCDPSession) Once(string, any)                    {}
func (session *syntheticLiveCDPSession) RemoveListener(string, any)          {}
func (session *syntheticLiveCDPSession) RemoveListeners(string)              {}
func (session *syntheticLiveCDPSession) OnClose(func(playwright.CDPSession)) {}

func TestLiveProductionSubprocessParsersFailClosed(t *testing.T) {
	listeners, err := parseLiveLsofListeners("p501\nn127.0.0.1:9222\np502\nn*:9222\np503\nn127.0.0.1:9333\n", 9222)
	if err != nil {
		t.Fatal(err)
	}
	wantListeners := []browser.ListenerInspection{{PID: 501, Port: 9222, Loopback: true}, {PID: 502, Port: 9222, Loopback: false}}
	if !reflect.DeepEqual(listeners, wantListeners) {
		t.Fatalf("listeners = %#v, want %#v", listeners, wantListeners)
	}
	if _, err := parseLiveLsofListeners("pnot-a-pid\nn127.0.0.1:9222\n", 9222); err == nil {
		t.Fatal("malformed lsof PID was accepted")
	}

	const executable = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
	process, err := parseLivePSProcess(executable+" --remote-debugging-port=9222 --user-data-dir=/synthetic/dedicated-housing-profile\n", 501)
	if err != nil {
		t.Fatal(err)
	}
	if !process.Found || process.PID != 501 || process.ExecutablePath != executable || process.ProfileDir != "/synthetic/dedicated-housing-profile" {
		t.Fatalf("process = %#v", process)
	}
	foreign, err := parseLivePSProcess("/Applications/Chromium.app/Contents/MacOS/Chromium --user-data-dir=/synthetic/other\n", 501)
	if err != nil {
		t.Fatal(err)
	}
	if foreign.ExecutablePath == executable {
		t.Fatal("foreign executable was reported as native Chrome")
	}
	if _, err := parseLiveProfileLockOwner("synthetic-host-501"); err != nil {
		t.Fatal(err)
	}
	for _, malformed := range []string{"", "synthetic-host", "host--1", "host-not-a-pid"} {
		if _, err := parseLiveProfileLockOwner(malformed); err == nil {
			t.Fatalf("malformed profile lock %q was accepted", malformed)
		}
	}
}

func TestLiveEndpointInspectorUsesOnlySyntheticHTTPClient(t *testing.T) {
	client := &http.Client{Transport: liveRoundTripperFunc(func(request *http.Request) (*http.Response, error) {
		if request.URL.String() != "http://127.0.0.1:9222/json/version" {
			t.Fatalf("endpoint URL = %q", request.URL)
		}
		return &http.Response{
			StatusCode: http.StatusOK,
			Body:       io.NopCloser(strings.NewReader(`{"Browser":"Chrome/synthetic"}`)),
			Header:     make(http.Header),
		}, nil
	})}
	inspection, err := inspectLiveCDPEndpoint(context.Background(), "http://127.0.0.1:9222", client)
	if err != nil || !inspection.Found || !inspection.Loopback || inspection.Browser != "Chrome/synthetic" {
		t.Fatalf("endpoint inspection = %#v, %v", inspection, err)
	}
}

type liveRoundTripperFunc func(*http.Request) (*http.Response, error)

func (function liveRoundTripperFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return function(request)
}

func waitForLiveEvent(t *testing.T, events *liveEvents, entry string, count int) {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for events.count(entry) < count {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for event %q; events = %v", entry, events.snapshot())
		}
		time.Sleep(time.Millisecond)
	}
}

func waitForLiveTestSignal(t *testing.T, signal <-chan struct{}, description string) {
	t.Helper()
	select {
	case <-signal:
	case <-time.After(time.Second):
		t.Fatalf("timed out waiting for %s", description)
	}
}

func assertLiveOrder(t *testing.T, events []string, ordered ...string) {
	t.Helper()
	position := 0
	for _, expected := range ordered {
		found := -1
		for index := position; index < len(events); index++ {
			if events[index] == expected {
				found = index
				break
			}
		}
		if found < 0 {
			t.Fatalf("event %q missing or out of order in %v; want order %v", expected, events, ordered)
		}
		position = found + 1
	}
}

func TestLiveMissingMemberDoesNotCreateRunRow(t *testing.T) {
	harness := newLiveHarness(t)
	harness.request.TargetID = "not-a-member"
	_ = harness.run(t)
	root, db := harness.reopenLedger(t)
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM runs WHERE exploration_id = ?`, liveTestExploration).Scan(&count); err != nil && !errors.Is(err, sql.ErrNoRows) {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("non-member created %d runs", count)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	_ = root.Close()
}

func TestLiveSanitizedErrorFormatting(t *testing.T) {
	harness := newLiveHarness(t)
	harness.driverErr = fmt.Errorf("driver credentials=secret ws://synthetic.invalid/private")
	err := harness.run(t)
	formatted := fmt.Sprintf("%+v %#v", err, err)
	for _, private := range []string{"secret", "ws://", "synthetic.invalid"} {
		if strings.Contains(formatted, private) {
			t.Fatalf("formatted error leaked %q: %s", private, formatted)
		}
	}
}
