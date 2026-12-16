package app

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/archive"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/cas"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/ledger"
	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/privatefs"
	proto "github.com/castlemilk/shorted.com.au/services/housing-archive/internal/proto/housingarchive/v1"
	"github.com/mxschmitt/playwright-go"
)

const (
	defaultLiveCDPEndpoint = "http://127.0.0.1:9222"
	liveChromeProfileName  = ".shorted-housing-crawl-chrome"
	liveNativeChromePath   = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
	liveInspectorTimeout   = 5 * time.Second
)

// targetArchiveRunner is the one-member archive operation constructed only
// after lock acquisition, Chrome ownership checks and driver attachment.
type targetArchiveRunner interface {
	Run(context.Context, string, string, string) (archive.Outcome, error)
}

// liveMember contains no address, source text, media bytes or requested URL.
// The archive runner loads those private fields directly from the same member.
type liveMember struct {
	explorationID string
	targetID      string
	refererHost   string
	allowedHosts  []string
	targetHosts   []string
}

// liveDependencies makes every side-effecting boundary replaceable by
// subprocess/factory fakes. Production uses productionLiveDependencies only.
type liveDependencies struct {
	openRoot         func() (*privatefs.Root, error)
	openLedger       func(*privatefs.Root) (*ledger.DB, error)
	closeLedger      func(*ledger.DB) error
	closeRoot        func(*privatefs.Root) error
	newLock          func() *browser.ArchiveLock
	newGuard         func() browser.BrowserGuard
	newDriver        func(context.Context) (io.Closer, error)
	newDetail        func(io.Closer) (fetch.DetailFetcher, error)
	newMedia         func(liveMember) (fetch.MediaFetcher, error)
	newArchiveRunner func(*ledger.DB, *privatefs.Root, fetch.DetailFetcher, fetch.MediaFetcher) targetArchiveRunner
	newRunID         func() (string, error)

	// invocationTimeout is a same-package synthetic watchdog override. Production
	// leaves it zero, which always selects the fixed 60-minute limit.
	invocationTimeout time.Duration
}

// NewLive opens the exact private root and one durable member. Browser and HTTP
// adapters are constructed later by GuardedInvocation, after its independent
// lock and dedicated-Chrome guard have both succeeded.
func NewLive(ctx context.Context, request LiveRequest) (LiveRunner, error) {
	return newLiveWithDependencies(ctx, request, productionLiveDependencies())
}

func newLiveWithDependencies(ctx context.Context, request LiveRequest, dependencies liveDependencies) (LiveRunner, error) {
	if !request.Live || !internalSelectionID.MatchString(request.ExplorationID) ||
		!internalSelectionID.MatchString(request.TargetID) {
		return nil, fetch.NewPublicError(fetch.ClassVerificationFailed)
	}
	if request.Limits == (Limits{}) {
		request.Limits = DefaultLimits()
	}
	if request.Limits != DefaultLimits() || !validLiveDependencies(dependencies) {
		return nil, fetch.NewPublicError(fetch.ClassVerificationFailed)
	}

	root, err := dependencies.openRoot()
	if err != nil || root == nil {
		return nil, fetch.NewError(fetch.ClassVerificationFailed, err)
	}
	db, err := dependencies.openLedger(root)
	if err != nil || db == nil {
		_ = root.Close()
		return nil, fetch.NewError(fetch.ClassSQLiteFailure, err)
	}
	member, err := loadLiveMember(ctx, db, request.ExplorationID, request.TargetID)
	if err != nil {
		_ = db.Close()
		_ = root.Close()
		return nil, err
	}

	invocationTimeout := DefaultLimits().InvocationTimeout
	if dependencies.invocationTimeout > 0 {
		invocationTimeout = dependencies.invocationTimeout
	}
	invocation := browser.GuardedInvocation{
		Lock:              dependencies.newLock(),
		Guard:             dependencies.newGuard(),
		InvocationTimeout: invocationTimeout,
		NavigationTimeout: DefaultLimits().NavigationTimeout,
	}
	tracker := &liveDriverTracker{}
	invocation.NewDriver = func(ctx context.Context) (io.Closer, error) {
		driver, err := dependencies.newDriver(ctx)
		if driver != nil {
			tracker.set(driver)
		}
		if ctx.Err() != nil {
			_ = tracker.Close()
			return nil, fetch.NewError(fetch.ClassTimeout, ctx.Err())
		}
		if err != nil || driver == nil {
			_ = tracker.Close()
			return nil, err
		}
		return tracker, nil
	}
	invocation.NewRequest = func(ctx context.Context, driver io.Closer) (browser.BrowserRequest, error) {
		if err := ctx.Err(); err != nil {
			return browser.BrowserRequest{}, fetch.NewError(fetch.ClassTimeout, err)
		}
		detail, err := dependencies.newDetail(driver)
		if err != nil || detail == nil {
			return browser.BrowserRequest{}, fetch.NewError(fetch.ClassBodyUnavailable, err)
		}
		if err := ctx.Err(); err != nil {
			return browser.BrowserRequest{}, fetch.NewError(fetch.ClassTimeout, err)
		}
		media, err := dependencies.newMedia(member)
		if err != nil || media == nil {
			return browser.BrowserRequest{}, fetch.NewError(fetch.ClassHostRefused, err)
		}
		if err := ctx.Err(); err != nil {
			return browser.BrowserRequest{}, fetch.NewError(fetch.ClassTimeout, err)
		}
		runner := dependencies.newArchiveRunner(db, root, detail, media)
		if runner == nil {
			return browser.BrowserRequest{}, fetch.NewPublicError(fetch.ClassVerificationFailed)
		}
		runID, err := dependencies.newRunID()
		if err != nil || runID == "" {
			return browser.BrowserRequest{}, fetch.NewError(fetch.ClassVerificationFailed, err)
		}
		if err := ctx.Err(); err != nil {
			return browser.BrowserRequest{}, fetch.NewError(fetch.ClassTimeout, err)
		}
		return browser.BrowserRequest{Call: func(ctx context.Context) error {
			outcome, err := runner.Run(ctx, member.explorationID, member.targetID, runID)
			if err != nil {
				return sanitizeLiveError(err)
			}
			if outcome.ExitCode != 0 {
				class := outcome.Class
				if class == "" {
					class = fetch.ClassVerificationFailed
				}
				return fetch.NewPublicError(class)
			}
			successfulRunID := outcome.Target.GetRunId()
			if successfulRunID == "" {
				successfulRunID = runID
			}
			tracker.setRunID(successfulRunID)
			return nil
		}}, nil
	}
	if dependencies.closeLedger == nil {
		dependencies.closeLedger = func(db *ledger.DB) error { return db.Close() }
	}
	if dependencies.closeRoot == nil {
		dependencies.closeRoot = func(root *privatefs.Root) error { return root.Close() }
	}
	return &liveRunner{
		invocation: invocation, db: db, root: root, invocationTimeout: invocationTimeout, tracker: tracker,
		closeLedger: dependencies.closeLedger, closeRoot: dependencies.closeRoot,
	}, nil
}

func validLiveDependencies(dependencies liveDependencies) bool {
	return dependencies.openRoot != nil && dependencies.openLedger != nil && dependencies.newLock != nil &&
		dependencies.newGuard != nil && dependencies.newDriver != nil && dependencies.newDetail != nil &&
		dependencies.newMedia != nil && dependencies.newArchiveRunner != nil && dependencies.newRunID != nil
}

type liveRunner struct {
	invocation        browser.GuardedInvocation
	invocationTimeout time.Duration
	db                *ledger.DB
	root              *privatefs.Root
	tracker           *liveDriverTracker
	closeLedger       func(*ledger.DB) error
	closeRoot         func(*privatefs.Root) error
}

// liveDriverTracker makes page/driver cleanup idempotent across the capture,
// browser watchdog and outer invocation deadline. Close only initiates owned
// asynchronous cleanup; a blocking driver can never extend the hard deadline.
type liveDriverTracker struct {
	mu     sync.Mutex
	driver io.Closer
	page   browser.OwnedPage
	runID  string
	closed bool
}

func (tracker *liveDriverTracker) set(driver io.Closer) {
	tracker.mu.Lock()
	tracker.driver = driver
	closed := tracker.closed
	tracker.mu.Unlock()
	if closed {
		go func() { _ = driver.Close() }()
	}
}

func (tracker *liveDriverTracker) livePageOwner() func(browser.OwnedPage) {
	return func(page browser.OwnedPage) {
		if page == nil {
			return
		}
		tracker.mu.Lock()
		tracker.page = page
		closed := tracker.closed
		tracker.mu.Unlock()
		if closed {
			page.CloseAsync()
		}
	}
}

func (tracker *liveDriverTracker) Close() error {
	tracker.mu.Lock()
	if tracker.closed {
		tracker.mu.Unlock()
		return nil
	}
	tracker.closed = true
	page, driver := tracker.page, tracker.driver
	tracker.mu.Unlock()
	if page != nil {
		page.CloseAsync()
	}
	if driver != nil {
		go func() { _ = driver.Close() }()
	}
	return nil
}

func (tracker *liveDriverTracker) liveBrowserContext() playwright.BrowserContext {
	tracker.mu.Lock()
	driver := tracker.driver
	tracker.mu.Unlock()
	provider, ok := driver.(interface {
		liveBrowserContext() playwright.BrowserContext
	})
	if !ok {
		return nil
	}
	return provider.liveBrowserContext()
}

func (runner *liveRunner) RunID() string {
	if runner == nil || runner.tracker == nil {
		return ""
	}
	runner.tracker.mu.Lock()
	defer runner.tracker.mu.Unlock()
	return runner.tracker.runID
}

func (tracker *liveDriverTracker) setRunID(runID string) {
	tracker.mu.Lock()
	defer tracker.mu.Unlock()
	tracker.runID = runID
}

func (runner *liveRunner) Run(ctx context.Context) error {
	if runner == nil || runner.db == nil || runner.root == nil || runner.tracker == nil ||
		runner.closeLedger == nil || runner.closeRoot == nil {
		return fetch.NewPublicError(fetch.ClassVerificationFailed)
	}
	invocationContext, cancel := context.WithTimeout(ctx, runner.invocationTimeout)
	defer cancel()
	deadline, _ := invocationContext.Deadline()
	result := make(chan error, 1)
	go func() {
		result <- runner.invocation.Run(invocationContext)
	}()
	timer := time.NewTimer(runner.invocationTimeout)
	defer timer.Stop()

	var resultErr error
	expired := false
	select {
	case err := <-result:
		if invocationContext.Err() != nil {
			expired = true
			resultErr = fetch.NewError(fetch.ClassTimeout, invocationContext.Err())
		} else {
			resultErr = sanitizeLiveError(err)
		}
	case <-invocationContext.Done():
		expired = true
		resultErr = fetch.NewError(fetch.ClassTimeout, invocationContext.Err())
	case <-timer.C:
		expired = true
		resultErr = fetch.NewError(fetch.ClassTimeout, context.DeadlineExceeded)
	}
	if expired {
		_ = runner.tracker.Close()
		_ = runner.invocation.Lock.Release()
		deadline = time.Now()
	}

	closeErr, cleanupExpired := runner.closeStorage(deadline)
	if cleanupExpired {
		if resultErr == nil {
			resultErr = fetch.NewPublicError(fetch.ClassTimeout)
		}
	} else if resultErr == nil && closeErr != nil {
		resultErr = fetch.NewError(fetch.ClassSQLiteFailure, closeErr)
	}
	return resultErr
}

// closeStorage starts both owned storage closes independently and waits only
// inside the remaining invocation budget. Results are buffered so late closes
// are never adopted after the deadline and their goroutines are not blocked.
func (runner *liveRunner) closeStorage(deadline time.Time) (error, bool) {
	results := make(chan error, 2)
	go func() { results <- runner.closeLedger(runner.db) }()
	go func() { results <- runner.closeRoot(runner.root) }()
	remaining := time.Until(deadline)
	if remaining <= 0 {
		return nil, true
	}
	timer := time.NewTimer(remaining)
	defer timer.Stop()
	var closeErrors []error
	for received := 0; received < 2; received++ {
		select {
		case err := <-results:
			if err != nil {
				closeErrors = append(closeErrors, err)
			}
		case <-timer.C:
			return errors.Join(closeErrors...), true
		}
	}
	return errors.Join(closeErrors...), false
}

func sanitizeLiveError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, browser.ErrArchiveLockBusy) || errors.Is(err, browser.ErrArchiveLockUnknown) ||
		errors.Is(err, browser.ErrCDPGuardRefused) {
		return err
	}
	if errors.Is(err, browser.ErrProcessUnknown) {
		return fetch.NewError(fetch.ClassVerificationFailed, err)
	}
	return fetch.NewError(fetch.PublicErrorOf(err).Class(), err)
}

func loadLiveMember(ctx context.Context, db *ledger.DB, explorationID, targetID string) (liveMember, error) {
	member := liveMember{explorationID: explorationID, targetID: targetID}
	var source, targetHostsJSON, allowedHostsJSON string
	caps := &proto.ArchiveCaps{}
	err := db.QueryRowContext(ctx, `SELECT
		t.source, t.media_hosts_json, e.allowed_media_hosts_json,
		e.detail_bytes, e.max_redirects, e.navigation_timeout_ms, e.invocation_timeout_ms,
		e.media_bytes, e.max_discovered_entries, e.exploration_bytes
		FROM exploration_targets m
		JOIN targets t ON t.target_id = m.target_id
		JOIN explorations e ON e.exploration_id = m.exploration_id
		WHERE m.exploration_id = ? AND m.target_id = ?`, explorationID, targetID).Scan(
		&source, &targetHostsJSON, &allowedHostsJSON, &caps.DetailBytes, &caps.MaxRedirects,
		&caps.NavigationTimeoutMs, &caps.InvocationTimeoutMs, &caps.MediaBytes,
		&caps.MaxDiscoveredEntries, &caps.ExplorationBytes,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return liveMember{}, fetch.NewError(fetch.ClassVerificationFailed, err)
	}
	if err != nil {
		return liveMember{}, fetch.NewError(fetch.ClassSQLiteFailure, err)
	}
	if !fixedLiveCaps(caps) {
		return liveMember{}, fetch.NewPublicError(fetch.ClassVerificationFailed)
	}
	switch source {
	case "rea":
		member.refererHost = reaProductionHost
	case "domain":
		member.refererHost = domainProductionHost
	default:
		return liveMember{}, fetch.NewPublicError(fetch.ClassVerificationFailed)
	}
	member.targetHosts, err = decodeLiveHosts(targetHostsJSON)
	if err != nil {
		return liveMember{}, fetch.NewError(fetch.ClassHostRefused, err)
	}
	member.allowedHosts, err = decodeLiveHosts(allowedHostsJSON)
	if err != nil {
		return liveMember{}, fetch.NewError(fetch.ClassHostRefused, err)
	}
	allowed := make(map[string]struct{}, len(member.allowedHosts))
	for _, host := range member.allowedHosts {
		allowed[host] = struct{}{}
	}
	for _, host := range member.targetHosts {
		if _, predeclared := allowed[host]; !predeclared {
			return liveMember{}, fetch.NewPublicError(fetch.ClassHostRefused)
		}
	}
	return member, nil
}

func fixedLiveCaps(caps *proto.ArchiveCaps) bool {
	limits := DefaultLimits()
	return caps != nil && caps.GetDetailBytes() == limits.DetailBytes &&
		caps.GetMaxRedirects() == uint32(limits.MaxRedirects) &&
		caps.GetNavigationTimeoutMs() == limits.NavigationTimeout.Milliseconds() &&
		caps.GetInvocationTimeoutMs() == limits.InvocationTimeout.Milliseconds() &&
		caps.GetMediaBytes() == limits.MediaBytes &&
		caps.GetMaxDiscoveredEntries() == uint32(limits.MaxDiscoveredEntries) &&
		caps.GetExplorationBytes() == limits.ExplorationBytes
}

func decodeLiveHosts(raw string) ([]string, error) {
	var hosts []string
	if err := json.Unmarshal([]byte(raw), &hosts); err != nil || len(hosts) == 0 {
		return nil, errors.New("invalid persisted media hosts")
	}
	for index, host := range hosts {
		if !validSelectionMediaHost(host) || (index > 0 && hosts[index-1] >= host) {
			return nil, errors.New("invalid persisted media hosts")
		}
	}
	return hosts, nil
}

func productionLiveDependencies() liveDependencies {
	return liveDependencies{
		openRoot:   privatefs.OpenLiveRoot,
		openLedger: ledger.Open,
		newLock:    func() *browser.ArchiveLock { return browser.NewArchiveLock("") },
		newGuard:   newLiveCDPGuard,
		newDriver: func(context.Context) (io.Closer, error) {
			return connectLiveCDPDriver(liveCDPEndpoint())
		},
		newDetail: func(driver io.Closer) (fetch.DetailFetcher, error) {
			provider, ok := driver.(interface {
				liveBrowserContext() playwright.BrowserContext
			})
			if !ok || provider.liveBrowserContext() == nil {
				return nil, errors.New("archive CDP context unavailable")
			}
			owner, ok := driver.(interface {
				livePageOwner() func(browser.OwnedPage)
			})
			if !ok {
				return nil, errors.New("archive page owner unavailable")
			}
			context := &livePolicyBrowserContext{BrowserContext: provider.liveBrowserContext()}
			return browser.NewCDPDetailFetcherWithPageOwner(context, owner.livePageOwner()), nil
		},
		newMedia: newLiveHTTPMediaFetcher,
		newArchiveRunner: func(db *ledger.DB, root *privatefs.Root, detail fetch.DetailFetcher, media fetch.MediaFetcher) targetArchiveRunner {
			return &archive.Runner{
				DB: db, Store: &cas.Store{Root: root, DB: db}, Detail: detail, Media: media,
				Lease: &ledger.Lease{DB: db},
			}
		},
		newRunID: randomLiveRunID,
	}
}

func randomLiveRunID() (string, error) {
	var identity [16]byte
	if _, err := io.ReadFull(rand.Reader, identity[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(identity[:]), nil
}

func liveCDPEndpoint() string {
	if endpoint := os.Getenv("CRAWL_CDP_URL"); endpoint != "" {
		return endpoint
	}
	return defaultLiveCDPEndpoint
}

func liveChromeProfile() string {
	if profile := os.Getenv("HOUSING_CRAWL_CHROME_PROFILE"); profile != "" {
		return profile
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, liveChromeProfileName)
}

func newLiveCDPGuard() browser.BrowserGuard {
	client := &http.Client{
		Transport: &http.Transport{Proxy: nil},
		Timeout:   liveInspectorTimeout,
	}
	return &browser.CDPGuard{
		Endpoint: liveCDPEndpoint(), ProfileDir: liveChromeProfile(),
		Inspectors: browser.GuardInspectors{
			Endpoint: func(ctx context.Context, endpoint string) (browser.EndpointInspection, error) {
				return inspectLiveCDPEndpoint(ctx, endpoint, client)
			},
			Lsof:    inspectLiveLsof,
			PS:      inspectLivePS,
			Profile: inspectLiveProfile,
		},
	}
}

type liveHTTPDoer interface {
	Do(*http.Request) (*http.Response, error)
}

func inspectLiveCDPEndpoint(ctx context.Context, endpoint string, client liveHTTPDoer) (browser.EndpointInspection, error) {
	if client == nil || !liveLoopbackHTTPEndpoint(endpoint) {
		return browser.EndpointInspection{}, errors.New("invalid CDP endpoint")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(endpoint, "/")+"/json/version", nil)
	if err != nil {
		return browser.EndpointInspection{}, errors.New("construct CDP inspection")
	}
	response, err := client.Do(request)
	if err != nil {
		return browser.EndpointInspection{}, errors.New("inspect CDP endpoint")
	}
	if response == nil || response.Body == nil || response.StatusCode != http.StatusOK {
		if response != nil && response.Body != nil {
			_ = response.Body.Close()
		}
		return browser.EndpointInspection{}, errors.New("CDP endpoint unavailable")
	}
	defer func() { _ = response.Body.Close() }()
	var document struct {
		Browser string `json:"Browser"`
	}
	decoder := json.NewDecoder(io.LimitReader(response.Body, 64*1024))
	if err := decoder.Decode(&document); err != nil || document.Browser == "" {
		return browser.EndpointInspection{}, errors.New("CDP browser identity unavailable")
	}
	return browser.EndpointInspection{Found: true, Loopback: true, Browser: document.Browser}, nil
}

func liveLoopbackHTTPEndpoint(raw string) bool {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme != "http" || parsed.User != nil {
		return false
	}
	host := parsed.Hostname()
	if strings.EqualFold(host, "localhost") {
		return parsed.Port() != ""
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback() && parsed.Port() != ""
}

func inspectLiveLsof(ctx context.Context, _ string, port int) ([]browser.ListenerInspection, error) {
	output, err := runLiveInspectorCommand(ctx, "/usr/sbin/lsof", "-nP", "-iTCP:"+strconv.Itoa(port), "-sTCP:LISTEN", "-Fpn")
	if err != nil {
		return nil, err
	}
	return parseLiveLsofListeners(string(output), port)
}

func parseLiveLsofListeners(output string, port int) ([]browser.ListenerInspection, error) {
	if port <= 0 || port > 65535 {
		return nil, errors.New("invalid listener port")
	}
	var listeners []browser.ListenerInspection
	currentPID := 0
	for line := range strings.SplitSeq(output, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		switch line[0] {
		case 'p':
			pid, err := strconv.Atoi(line[1:])
			if err != nil || pid <= 0 {
				return nil, errors.New("invalid listener PID")
			}
			currentPID = pid
		case 'n':
			if currentPID <= 0 {
				return nil, errors.New("listener has no PID")
			}
			host, listenerPort, err := parseLiveListenerName(line[1:])
			if err != nil {
				return nil, err
			}
			if listenerPort != port {
				continue
			}
			loopback := strings.EqualFold(host, "localhost")
			if ip := net.ParseIP(host); ip != nil {
				loopback = ip.IsLoopback()
			}
			listeners = append(listeners, browser.ListenerInspection{PID: currentPID, Port: listenerPort, Loopback: loopback})
		}
	}
	return listeners, nil
}

func parseLiveListenerName(raw string) (string, int, error) {
	host, portText, err := net.SplitHostPort(raw)
	if err != nil {
		return "", 0, errors.New("invalid listener address")
	}
	port, err := strconv.Atoi(portText)
	if err != nil || port <= 0 || port > 65535 || host == "" {
		return "", 0, errors.New("invalid listener address")
	}
	return host, port, nil
}

func inspectLivePS(ctx context.Context, pid int) (browser.ProcessInspection, error) {
	output, err := runLiveInspectorCommand(ctx, "/bin/ps", "-p", strconv.Itoa(pid), "-ww", "-o", "args=")
	if err != nil {
		return browser.ProcessInspection{}, err
	}
	return parseLivePSProcess(string(output), pid)
}

func parseLivePSProcess(output string, pid int) (browser.ProcessInspection, error) {
	command := strings.TrimSpace(output)
	if command == "" {
		return browser.ProcessInspection{}, nil
	}
	if pid <= 0 || strings.Contains(command, "\n") {
		return browser.ProcessInspection{}, errors.New("ambiguous process inspection")
	}
	process := browser.ProcessInspection{Found: true, PID: pid}
	if command == liveNativeChromePath || strings.HasPrefix(command, liveNativeChromePath+" ") {
		process.ExecutablePath = liveNativeChromePath
	}
	profile, err := liveProfileFromCommand(command)
	if err != nil {
		return browser.ProcessInspection{}, err
	}
	process.ProfileDir = profile
	return process, nil
}

func liveProfileFromCommand(command string) (string, error) {
	profile := ""
	for _, field := range strings.Fields(command) {
		if !strings.HasPrefix(field, "--user-data-dir=") {
			continue
		}
		if profile != "" {
			return "", errors.New("ambiguous Chrome profile")
		}
		profile = strings.TrimPrefix(field, "--user-data-dir=")
		if profile == "" || !filepath.IsAbs(profile) || filepath.Clean(profile) != profile {
			return "", errors.New("invalid Chrome profile")
		}
	}
	return profile, nil
}

func inspectLiveProfile(_ context.Context, profilePath string) (browser.ProfileInspection, error) {
	info, err := os.Lstat(profilePath)
	if os.IsNotExist(err) {
		return browser.ProfileInspection{}, nil
	}
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return browser.ProfileInspection{}, errors.New("unsafe Chrome profile")
	}
	resolved, err := filepath.EvalSymlinks(profilePath)
	if err != nil || resolved != profilePath {
		return browser.ProfileInspection{}, errors.New("chrome profile path is not exact")
	}
	lockTarget, err := os.Readlink(filepath.Join(profilePath, "SingletonLock"))
	if err != nil {
		return browser.ProfileInspection{}, errors.New("chrome profile owner unavailable")
	}
	ownerPID, err := parseLiveProfileLockOwner(lockTarget)
	if err != nil {
		return browser.ProfileInspection{}, err
	}
	return browser.ProfileInspection{
		Found: true, ExactPath: profilePath, OwnerPID: ownerPID,
		Dedicated: filepath.Base(profilePath) == liveChromeProfileName,
		Personal:  strings.Contains(profilePath, "/Library/Application Support/Google/Chrome"),
	}, nil
}

func parseLiveProfileLockOwner(target string) (int, error) {
	separator := strings.LastIndex(target, "-")
	if separator <= 0 || separator == len(target)-1 || strings.HasSuffix(target[:separator], "-") {
		return 0, errors.New("invalid Chrome profile owner")
	}
	pid, err := strconv.Atoi(target[separator+1:])
	if err != nil || pid <= 0 {
		return 0, errors.New("invalid Chrome profile owner")
	}
	return pid, nil
}

func runLiveInspectorCommand(ctx context.Context, name string, args ...string) ([]byte, error) {
	commandContext, cancel := context.WithTimeout(ctx, liveInspectorTimeout)
	defer cancel()
	output, err := exec.CommandContext(commandContext, name, args...).Output()
	if err != nil {
		return nil, errors.New("chrome inspector subprocess failed")
	}
	return output, nil
}

type liveCDPSession interface {
	On(string, any)
	Send(string, map[string]any) (any, error)
	Detach() error
}

// livePolicyBrowserContext installs cache and subresource controls when the
// archive-owned CDP session is created, before CDPDetailFetcher can navigate.
// Every other BrowserContext method forwards to the existing warmed context.
type livePolicyBrowserContext struct {
	playwright.BrowserContext
}

func (context *livePolicyBrowserContext) NewCDPSession(page any) (playwright.CDPSession, error) {
	if context == nil || context.BrowserContext == nil {
		return nil, browser.ErrSubresourcePolicy
	}
	session, err := context.BrowserContext.NewCDPSession(page)
	if err != nil {
		return nil, browser.ErrSubresourcePolicy
	}
	if err := prepareLiveSubresourcePolicy(session); err != nil {
		_ = session.Detach()
		return nil, browser.ErrSubresourcePolicy
	}
	return session, nil
}

func prepareLiveSubresourcePolicy(session liveCDPSession) error {
	if session == nil {
		return browser.ErrSubresourcePolicy
	}
	response, err := session.Send("Page.getFrameTree", map[string]any{})
	if err != nil {
		return browser.ErrSubresourcePolicy
	}
	document, ok := response.(map[string]any)
	if !ok {
		return browser.ErrSubresourcePolicy
	}
	frameTree, ok := document["frameTree"].(map[string]any)
	if !ok {
		return browser.ErrSubresourcePolicy
	}
	frame, ok := frameTree["frame"].(map[string]any)
	if !ok {
		return browser.ErrSubresourcePolicy
	}
	frameID, ok := frame["id"].(string)
	if !ok || frameID == "" {
		return browser.ErrSubresourcePolicy
	}
	return browser.PrepareSubresourcePolicy(session, frameID)
}

type liveCDPDriver struct {
	playwright *playwright.Playwright
	context    playwright.BrowserContext
	closeOnce  sync.Once
	closeErr   error
}

func (driver *liveCDPDriver) liveBrowserContext() playwright.BrowserContext {
	return driver.context
}

func (driver *liveCDPDriver) Close() error {
	driver.closeOnce.Do(func() {
		if driver.playwright != nil {
			driver.closeErr = driver.playwright.Stop()
		}
	})
	return driver.closeErr
}

func connectLiveCDPDriver(endpoint string) (*liveCDPDriver, error) {
	driver, err := playwright.Run()
	if err != nil {
		return nil, errors.New("archive Playwright driver unavailable")
	}
	connected, err := driver.Chromium.ConnectOverCDP(endpoint)
	if err != nil {
		_ = driver.Stop()
		return nil, errors.New("archive CDP attachment refused")
	}
	contexts := connected.Contexts()
	if len(contexts) != 1 || contexts[0] == nil {
		_ = driver.Stop()
		return nil, errors.New("archive warmed Chrome context unavailable")
	}
	return &liveCDPDriver{playwright: driver, context: contexts[0]}, nil
}

func newLiveHTTPMediaFetcher(member liveMember) (fetch.MediaFetcher, error) {
	policies := make([]fetch.MediaHostPolicy, 0, len(member.targetHosts))
	for _, host := range member.targetHosts {
		policies = append(policies, fetch.MediaHostPolicy{
			Host: host, RequireReferer: true, RefererHost: member.refererHost,
		})
	}
	return fetch.NewHTTPMediaFetcher(fetch.MediaTransportConfig{Hosts: policies})
}

func liveErrorClass(err error) string {
	switch {
	case errors.Is(err, browser.ErrArchiveLockBusy):
		return "archive_lock_busy"
	case errors.Is(err, browser.ErrArchiveLockUnknown):
		return "archive_lock_unknown"
	case errors.Is(err, browser.ErrCDPGuardRefused):
		return "cdp_guard_refused"
	}
	class := fetch.PublicErrorOf(err).Class()
	switch class {
	case fetch.ClassBlocked, fetch.ClassTimeout, fetch.ClassBodyEmpty, fetch.ClassBodyUnavailable,
		fetch.ClassBodyAmbiguous, fetch.ClassBodyTooLarge, fetch.ClassTooManyRedirects,
		fetch.ClassIdentityMismatch, fetch.ClassIdentityAmbiguous, fetch.ClassMediaDiscoveryUncertain,
		fetch.ClassHostRefused, fetch.ClassDNSRefused, fetch.ClassHTTPStatus, fetch.ClassMIMEMismatch,
		fetch.ClassMalformedMedia, fetch.ClassOversize, fetch.ClassCapExceeded, fetch.ClassFenced,
		fetch.ClassCASCorrupt, fetch.ClassSQLiteFailure, fetch.ClassVerificationFailed:
		return string(class)
	default:
		return string(fetch.ClassVerificationFailed)
	}
}

func liveOperationFailed(writer io.Writer, err error) int {
	writeClass(writer, liveErrorClass(err))
	return 1
}
