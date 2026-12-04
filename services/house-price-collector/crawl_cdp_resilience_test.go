package main

import (
	"bytes"
	"context"
	"errors"
	"log"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mxschmitt/playwright-go"
)

// cdpPageBlock parks one real page operation until the test releases it. The
// page is acquired successfully before the block, so watchdog tests exercise
// Goto/Content/Screenshot rather than a stuck NewPage call.
type cdpPageBlock struct {
	started  chan struct{}
	release  chan struct{}
	finished chan struct{}
	once     sync.Once
}

func newCDPPageBlock() *cdpPageBlock {
	return &cdpPageBlock{
		started:  make(chan struct{}),
		release:  make(chan struct{}),
		finished: make(chan struct{}),
	}
}

func (b *cdpPageBlock) wait() {
	close(b.started)
	<-b.release
	close(b.finished)
}

func (b *cdpPageBlock) unblock() {
	b.once.Do(func() { close(b.release) })
}

func waitForCDPPageBlock(t *testing.T, ch <-chan struct{}, description string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(10 * time.Second):
		t.Fatalf("timed out waiting for %s", description)
	}
}

type controlledCDPPage struct {
	*fakeCrawlPage
	gotoBlock       *cdpPageBlock
	contentBlock    *cdpPageBlock
	screenshotBlock *cdpPageBlock
}

func (p *controlledCDPPage) Goto(url string, options ...playwright.PageGotoOptions) (playwright.Response, error) {
	response, err := p.fakeCrawlPage.Goto(url, options...)
	if p.gotoBlock != nil {
		p.gotoBlock.wait()
	}
	return response, err
}

func (p *controlledCDPPage) Content() (string, error) {
	if p.contentBlock != nil {
		p.contentBlock.wait()
	}
	return p.fakeCrawlPage.Content()
}

func (p *controlledCDPPage) Screenshot(options ...playwright.PageScreenshotOptions) ([]byte, error) {
	if p.screenshotBlock != nil {
		p.screenshotBlock.wait()
	}
	return p.fakeCrawlPage.Screenshot(options...)
}

type fakeCDPDriver struct {
	stopCalls int
}

func (d *fakeCDPDriver) Stop() error {
	d.stopCalls++
	return nil
}

// TestCDPFetch_NilContextDoesNotPanic is the regression for the prod SIGSEGV.
//
// reconnectLocked nils f.ctx BEFORE rebuilding, so a reconnect that itself fails
// leaves the fetcher holding a nil context. Every later fetch then dereferenced it
// inside fetchInContext and killed the whole collector:
//
//	runtime error: invalid memory address or nil pointer dereference
//	main.fetchInContext(..., {0x0, 0x0}, ...)
//
// A dead CDP link must degrade to an error, never a crash: one unreachable Chrome
// should cost the run, not the process.
func TestCDPFetch_NilContextDoesNotPanic(t *testing.T) {
	// Port 1 is reserved and never listening, so the internal reconnect is
	// guaranteed to fail — exactly the state that used to panic.
	f := &cdpFetcher{cfg: crawlConfig{cdpURL: "http://127.0.0.1:1", fetchTimeout: time.Second}}

	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("fetch with a nil browser context must not panic, got: %v", r)
		}
	}()

	_, _, err := f.fetch(context.Background(), "https://example.com/")
	if err == nil {
		t.Fatalf("expected a clean error when there is no browser context and reconnect fails")
	}
	if !strings.Contains(err.Error(), "no browser context") {
		t.Fatalf("error should name the nil-context cause, got: %v", err)
	}
}

// TestCDPStalledIsTreatedAsConnLost keeps the watchdog wired to recovery. The
// watchdog error only helps if isCDPConnLost matches it, because tearing the
// driver down via pw.Stop() on the reconnect path is what actually releases a
// wedged call.
func TestCDPStalledIsTreatedAsConnLost(t *testing.T) {
	if !isCDPConnLost(errCDPStalled) {
		t.Fatalf("errCDPStalled must be recognised as a lost connection so the reconnect path runs; message was %q", errCDPStalled)
	}
}

// TestCDPWatchdog_Bounds covers the wall-clock ceiling that a ctx deadline cannot
// provide. playwright-go blocks on its driver pipe without observing ctx, which is
// how `-mode agent` reached 13h02m elapsed with CRAWL_TIMEOUT_MIN set to 4h.
func TestCDPWatchdog_Bounds(t *testing.T) {
	t.Setenv("CRAWL_CDP_WATCHDOG_S", "")
	f := &cdpFetcher{cfg: crawlConfig{fetchTimeout: 60 * time.Second}}
	if got := f.watchdog(); got != 3*time.Minute {
		t.Errorf("watchdog should default to 3x the fetch timeout, got %s", got)
	}

	// Never zero: a zero timer would fire instantly and fail every fetch.
	bare := &cdpFetcher{cfg: crawlConfig{}}
	if got := bare.watchdog(); got <= 0 {
		t.Errorf("watchdog must never be zero or negative, got %s", got)
	}

	t.Setenv("CRAWL_CDP_WATCHDOG_S", "45")
	if got := f.watchdog(); got != 45*time.Second {
		t.Errorf("CRAWL_CDP_WATCHDOG_S must override, got %s", got)
	}
}

// TestCDPFetchGuarded_NilContextIsAnErrorNotAPanic covers the detached-goroutine
// hazard. fetchGuarded's worker is ABANDONED when the watchdog fires, so it
// outlives its caller and no recover() upstream can ever catch it — an unrecovered
// panic there would kill the collector from a goroutine whose stack points away
// from the real cause. A nil context must be rejected before we ever spawn it.
func TestCDPFetchGuarded_NilContextIsAnErrorNotAPanic(t *testing.T) {
	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("fetchGuarded must not panic on a nil context, got: %v", r)
		}
	}()
	f := &cdpFetcher{cfg: crawlConfig{fetchTimeout: time.Second}}
	if _, _, err := f.fetchGuarded(context.Background(), "https://example.com/"); err == nil {
		t.Fatalf("expected an error for a nil browser context")
	} else if !isCDPConnLost(err) {
		t.Fatalf("a nil-context error must be recoverable via the reconnect path, got: %v", err)
	}
}

func TestCDPScreenshot_NilContextIsAnErrorNotAPanic(t *testing.T) {
	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("screenshot must not panic on a nil browser context, got: %v", r)
		}
	}()

	f := &cdpFetcher{cfg: crawlConfig{fetchTimeout: time.Millisecond}}
	if _, err := f.screenshot(context.Background(), "https://example.com/"); err == nil {
		t.Fatal("expected an error for a nil browser context")
	} else if !strings.Contains(err.Error(), "no browser context") {
		t.Fatalf("error should name the nil-context cause, got: %v", err)
	}
}

func TestCDPScreenshot_WatchdogReleasesFetcherLock(t *testing.T) {
	disableWorkPageMinimization(t)
	block := newCDPPageBlock()
	page := &controlledCDPPage{
		fakeCrawlPage:   &fakeCrawlPage{screenshotPNG: []byte("late png")},
		screenshotBlock: block,
	}
	f := &cdpFetcher{
		ctx:      &fakeWorkContext{},
		workPage: page,
		cfg:      crawlConfig{fetchTimeout: time.Millisecond},
	}
	t.Cleanup(block.unblock)
	done := make(chan error, 1)
	go func() {
		_, err := f.screenshot(context.Background(), "https://example.com/")
		done <- err
	}()

	select {
	case err := <-done:
		if err == nil || !strings.Contains(err.Error(), "stalled") {
			t.Fatalf("hung screenshot should return a stalled error, got: %v", err)
		}
	case <-time.After(10 * time.Second):
		// The watchdog is 1ms; 10s only bounds "it never returned", not its speed.
		t.Fatal("hung screenshot exceeded its wall-clock watchdog")
	}

	if !f.mu.TryLock() {
		t.Fatal("screenshot watchdog must release the fetcher lock for later fetches")
	}
	f.mu.Unlock()
	block.unblock()
	waitForCDPPageBlock(t, block.finished, "abandoned screenshot completion")
}

// fakeWorkContext implements the small workPageContext seam. Its pages still
// satisfy playwright.Page through fakeCrawlPage's embedded generated interface.
type fakeWorkContext struct {
	pages              []playwright.Page
	newPage            playwright.Page
	newPageErr         error
	newPageCalls       int
	session            cdpSession
	newCDPSessionErr   error
	newCDPSessionCalls int
	closeCalls         int
}

func (c *fakeWorkContext) Pages() []playwright.Page { return c.pages }

func (c *fakeWorkContext) Close(options ...playwright.BrowserContextCloseOptions) error {
	c.closeCalls++
	return nil
}

func (c *fakeWorkContext) Cookies(urls ...string) ([]playwright.Cookie, error) { return nil, nil }

func (c *fakeWorkContext) ClearCookies(options ...playwright.BrowserContextClearCookiesOptions) error {
	return nil
}

func (c *fakeWorkContext) NewPage() (playwright.Page, error) {
	c.newPageCalls++
	if c.newPageErr != nil {
		return nil, c.newPageErr
	}
	if c.newPage == nil {
		return nil, errors.New("unexpected NewPage call")
	}
	return c.newPage, nil
}

func (c *fakeWorkContext) NewCDPSession(page playwright.Page) (cdpSession, error) {
	c.newCDPSessionCalls++
	if c.newCDPSessionErr != nil {
		return nil, c.newCDPSessionErr
	}
	if c.session == nil {
		return nil, errors.New("unexpected NewCDPSession call")
	}
	return c.session, nil
}

type fakeCDPSession struct {
	failMethod  string
	detachErr   error
	commands    []string
	params      []map[string]any
	detachCalls int
}

func (s *fakeCDPSession) Send(method string, params map[string]any) (any, error) {
	s.commands = append(s.commands, method)
	s.params = append(s.params, params)
	if method == s.failMethod {
		return nil, errors.New(method + " failed")
	}
	switch method {
	case "Target.getTargetInfo":
		return map[string]any{"targetInfo": map[string]any{"targetId": "target-1"}}, nil
	case "Browser.getWindowForTarget":
		return map[string]any{"windowId": float64(17)}, nil
	case "Browser.setWindowBounds":
		return map[string]any{}, nil
	default:
		return nil, errors.New("unexpected CDP method: " + method)
	}
}

func (s *fakeCDPSession) Detach() error {
	s.detachCalls++
	return s.detachErr
}

func disableWorkPageMinimization(t *testing.T) {
	t.Helper()
	t.Setenv("CRAWL_AUTO_WARM", "false")
	t.Setenv("HOUSING_CRAWL_CHROME_ONSCREEN", "")
}

func TestCDPWorkPageReusesExistingOpenPage(t *testing.T) {
	disableWorkPageMinimization(t)
	page := &fakeCrawlPage{html: "<html>warm</html>", finalURL: "https://example.com/warm"}
	bctx := &fakeWorkContext{pages: []playwright.Page{page}}
	f := &cdpFetcher{
		ctx: bctx,
		cfg: crawlConfig{cdpURL: "http://127.0.0.1:9222", fetchTimeout: time.Second},
	}

	for i := 0; i < 2; i++ {
		html, finalURL, err := f.fetch(context.Background(), "https://example.com/warm")
		if err != nil {
			t.Fatalf("fetch %d returned an error: %v", i+1, err)
		}
		if string(html) != page.html || finalURL != page.finalURL {
			t.Fatalf("fetch %d returned unexpected content", i+1)
		}
	}
	if bctx.newPageCalls != 0 {
		t.Errorf("NewPage calls = %d, want 0 for an existing warm page", bctx.newPageCalls)
	}
	if f.workPage != playwright.Page(page) {
		t.Errorf("cached work page was not the existing warm page")
	}
	if len(page.gotoURLs) != 2 || page.closeCalls != 0 {
		t.Errorf("warm page gotos/closes = %d/%d, want 2/0", len(page.gotoURLs), page.closeCalls)
	}
}

func TestCDPWorkPageCreatesOnceThenReuses(t *testing.T) {
	disableWorkPageMinimization(t)
	page := &fakeCrawlPage{html: "<html>created</html>", finalURL: "https://example.com/"}
	bctx := &fakeWorkContext{newPage: page}
	f := &cdpFetcher{ctx: bctx, cfg: crawlConfig{fetchTimeout: time.Second}}

	for i := 0; i < 2; i++ {
		if _, _, err := f.fetch(context.Background(), "https://example.com/"); err != nil {
			t.Fatalf("fetch %d returned an error: %v", i+1, err)
		}
	}
	if bctx.newPageCalls != 1 {
		t.Errorf("NewPage calls = %d, want exactly 1 across two fetches", bctx.newPageCalls)
	}
	if f.workPage != playwright.Page(page) {
		t.Errorf("created page was not cached for reuse")
	}
	if page.closeCalls != 0 {
		t.Errorf("CDP work page Close calls = %d, want 0", page.closeCalls)
	}
}

func TestCDPWorkPageReusesCachedPageWhileContextPagesQuarantined(t *testing.T) {
	disableWorkPageMinimization(t)
	page := &fakeCrawlPage{html: "<html>healthy replacement</html>", finalURL: "https://example.com/"}
	bctx := &fakeWorkContext{pages: []playwright.Page{&fakeCrawlPage{}}}
	f := &cdpFetcher{
		ctx:                bctx,
		workPage:           page,
		avoidExistingPages: true,
		cfg:                crawlConfig{fetchTimeout: time.Second},
	}

	if _, _, err := f.fetch(context.Background(), "https://example.com/"); err != nil {
		t.Fatalf("fetch returned an error: %v", err)
	}
	if bctx.newPageCalls != 0 || f.workPage != playwright.Page(page) {
		t.Errorf("sticky context-page quarantine must not disable healthy cached-page reuse")
	}
	if len(bctx.pages[0].(*fakeCrawlPage).gotoURLs) != 0 {
		t.Errorf("quarantined context page was navigated")
	}
}

func TestCDPWorkPageClosedPageIsReplaced(t *testing.T) {
	disableWorkPageMinimization(t)
	closed := &fakeCrawlPage{closed: true}
	replacement := &fakeCrawlPage{html: "<html>replacement</html>", finalURL: "https://example.com/"}
	bctx := &fakeWorkContext{newPage: replacement}
	f := &cdpFetcher{ctx: bctx, workPage: closed, cfg: crawlConfig{fetchTimeout: time.Second}}

	defer func() {
		if recovered := recover(); recovered != nil {
			t.Fatalf("closed cached page must not cause a nil dereference: %v", recovered)
		}
	}()
	html, _, err := f.fetch(context.Background(), "https://example.com/")
	if err != nil {
		t.Fatalf("fetch with a closed cached page returned an error: %v", err)
	}
	if string(html) != replacement.html {
		t.Errorf("fetch used the closed page instead of its replacement")
	}
	if bctx.newPageCalls != 1 || f.workPage != playwright.Page(replacement) {
		t.Errorf("closed page replacement NewPage/cache = %d/%v, want 1/replacement", bctx.newPageCalls, f.workPage)
	}
}

func TestCDPWorkPageMinimizationFailuresAreTolerated(t *testing.T) {
	tests := []struct {
		name         string
		failMethod   string
		detachErr    error
		wantCommands []string
		wantLog      bool
	}{
		{
			name: "success",
			wantCommands: []string{
				"Target.getTargetInfo",
				"Browser.getWindowForTarget",
				"Browser.setWindowBounds",
			},
		},
		{
			name:         "target info failure",
			failMethod:   "Target.getTargetInfo",
			wantCommands: []string{"Target.getTargetInfo"},
			wantLog:      true,
		},
		{
			name:         "get window failure",
			failMethod:   "Browser.getWindowForTarget",
			wantCommands: []string{"Target.getTargetInfo", "Browser.getWindowForTarget"},
			wantLog:      true,
		},
		{
			name:       "set bounds failure",
			failMethod: "Browser.setWindowBounds",
			wantCommands: []string{
				"Target.getTargetInfo",
				"Browser.getWindowForTarget",
				"Browser.setWindowBounds",
			},
			wantLog: true,
		},
		{
			name:      "detach failure",
			detachErr: errors.New("detach failed"),
			wantLog:   true,
			wantCommands: []string{
				"Target.getTargetInfo",
				"Browser.getWindowForTarget",
				"Browser.setWindowBounds",
			},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("CRAWL_AUTO_WARM", "true")
			t.Setenv("HOUSING_CRAWL_CHROME_ONSCREEN", "")
			page := &fakeCrawlPage{html: "<html>still fetched</html>", finalURL: "https://example.com/final"}
			session := &fakeCDPSession{failMethod: tc.failMethod, detachErr: tc.detachErr}
			bctx := &fakeWorkContext{pages: []playwright.Page{page}, session: session}
			f := &cdpFetcher{
				ctx: bctx,
				cfg: crawlConfig{cdpURL: "http://localhost:9222", fetchTimeout: time.Second},
			}

			var logs bytes.Buffer
			previousLogWriter := log.Writer()
			log.SetOutput(&logs)
			defer log.SetOutput(previousLogWriter)

			html, finalURL, err := f.fetch(context.Background(), "https://example.com/start")
			if err != nil {
				t.Fatalf("window-control failure must preserve a successful fetch: %v", err)
			}
			if string(html) != page.html || finalURL != page.finalURL {
				t.Errorf("window-control failure changed the fetch result")
			}
			if bctx.newCDPSessionCalls != 1 {
				t.Errorf("NewCDPSession calls = %d, want 1", bctx.newCDPSessionCalls)
			}
			if !reflect.DeepEqual(session.commands, tc.wantCommands) {
				t.Errorf("CDP commands = %v, want %v", session.commands, tc.wantCommands)
			}
			if session.detachCalls != 1 {
				t.Errorf("Detach calls = %d, want exactly 1", session.detachCalls)
			}
			if tc.wantLog && logs.Len() == 0 {
				t.Errorf("tolerated window-control failure was not logged")
			}
		})
	}
}

func TestCDPWorkPageMinimizesWithExpectedCommands(t *testing.T) {
	t.Setenv("CRAWL_AUTO_WARM", "true")
	t.Setenv("HOUSING_CRAWL_CHROME_ONSCREEN", "")
	page := &fakeCrawlPage{html: "<html>minimized</html>", finalURL: "https://example.com/"}
	session := &fakeCDPSession{}
	bctx := &fakeWorkContext{pages: []playwright.Page{page}, session: session}
	f := &cdpFetcher{
		ctx: bctx,
		cfg: crawlConfig{cdpURL: "http://127.0.0.1:9222", fetchTimeout: time.Second},
	}

	for i := 0; i < 2; i++ {
		if _, _, err := f.fetch(context.Background(), "https://example.com/"); err != nil {
			t.Fatalf("fetch %d returned an error: %v", i+1, err)
		}
	}
	if bctx.newCDPSessionCalls != 1 {
		t.Fatalf("NewCDPSession calls = %d, want once per acquired page", bctx.newCDPSessionCalls)
	}
	wantParams := []map[string]any{
		{},
		{"targetId": "target-1"},
		{"windowId": float64(17), "bounds": map[string]any{"windowState": "minimized"}},
	}
	if !reflect.DeepEqual(session.params, wantParams) {
		t.Errorf("CDP params = %#v, want %#v", session.params, wantParams)
	}
	if session.detachCalls != 1 {
		t.Errorf("Detach calls = %d, want 1", session.detachCalls)
	}
}

func TestCDPWorkPageMinimizeGate(t *testing.T) {
	tests := []struct {
		name     string
		cdpURL   string
		autoWarm string
		onScreen string
	}{
		{name: "remote CDP", cdpURL: "http://192.0.2.10:9222", autoWarm: "true"},
		{name: "auto warm disabled", cdpURL: "http://127.0.0.1:9222", autoWarm: "false"},
		{name: "on screen override", cdpURL: "http://localhost:9222", autoWarm: "true", onScreen: "true"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("CRAWL_AUTO_WARM", tc.autoWarm)
			t.Setenv("HOUSING_CRAWL_CHROME_ONSCREEN", tc.onScreen)
			page := &fakeCrawlPage{html: "<html>unmanaged window</html>", finalURL: "https://example.com/"}
			bctx := &fakeWorkContext{pages: []playwright.Page{page}}
			f := &cdpFetcher{
				ctx: bctx,
				cfg: crawlConfig{cdpURL: tc.cdpURL, fetchTimeout: time.Second},
			}

			if _, _, err := f.fetch(context.Background(), "https://example.com/"); err != nil {
				t.Fatalf("fetch returned an error: %v", err)
			}
			if bctx.newCDPSessionCalls != 0 {
				t.Errorf("NewCDPSession calls = %d, want 0 outside the managed minimization gate", bctx.newCDPSessionCalls)
			}
		})
	}
}

func TestCDPWorkPageScreenshotReusesCachedPage(t *testing.T) {
	disableWorkPageMinimization(t)
	page := &fakeCrawlPage{screenshotPNG: []byte("png"), finalURL: "https://example.com/"}
	bctx := &fakeWorkContext{}
	f := &cdpFetcher{ctx: bctx, workPage: page, cfg: crawlConfig{fetchTimeout: time.Second}}

	png, err := f.screenshot(context.Background(), "https://example.com/")
	if err != nil {
		t.Fatalf("screenshot returned an error: %v", err)
	}
	if string(png) != "png" || page.screenshotCalls != 1 {
		t.Errorf("screenshot result/calls = %q/%d, want png/1", png, page.screenshotCalls)
	}
	if bctx.newPageCalls != 0 || page.closeCalls != 0 {
		t.Errorf("cached-page screenshot NewPage/Close = %d/%d, want 0/0", bctx.newPageCalls, page.closeCalls)
	}
	if len(page.gotoURLs) != 1 {
		t.Errorf("trace screenshot should retain its extra Goto, got %d", len(page.gotoURLs))
	}
}

func TestCDPFetchWatchdogReconnectQuarantinesStalledPage(t *testing.T) {
	disableWorkPageMinimization(t)
	block := newCDPPageBlock()
	stalled := &controlledCDPPage{
		fakeCrawlPage: &fakeCrawlPage{html: "stale", finalURL: "https://example.com/stale"},
		gotoBlock:     block,
	}
	t.Cleanup(block.unblock)
	oldCtx := &fakeWorkContext{pages: []playwright.Page{stalled}}
	replacement := &fakeCrawlPage{html: "fresh", finalURL: "https://example.com/fresh"}
	newCtx := &fakeWorkContext{
		pages:   []playwright.Page{stalled},
		newPage: replacement,
	}
	reconnects := 0
	f := &cdpFetcher{
		ctx:      oldCtx,
		workPage: stalled,
		cfg:      crawlConfig{fetchTimeout: time.Millisecond},
	}
	f.connect = func(cfg crawlConfig) (*cdpFetcher, error) {
		reconnects++
		return &cdpFetcher{ctx: newCtx, cfg: cfg}, nil
	}

	html, finalURL, err := f.fetch(context.Background(), "https://example.com/")
	if err != nil {
		t.Fatalf("fetch should reconnect once and retry on a fresh page: %v", err)
	}
	if string(html) != replacement.html || finalURL != replacement.finalURL {
		t.Fatalf("retry used the stalled page instead of its replacement: %q, %q", html, finalURL)
	}
	if reconnects != 1 || newCtx.newPageCalls != 1 {
		t.Fatalf("reconnects/NewPage = %d/%d, want 1/1", reconnects, newCtx.newPageCalls)
	}
	if f.workPage != playwright.Page(replacement) || !f.avoidExistingPages || f.needsReconnect {
		t.Errorf("post-retry state workPage=%p quarantine=%v needsReconnect=%v", f.workPage, f.avoidExistingPages, f.needsReconnect)
	}

	// Let the abandoned first Goto finish only after the retry has adopted its
	// replacement. Its buffered late result must never overwrite that page.
	block.unblock()
	waitForCDPPageBlock(t, block.finished, "abandoned fetch completion")
	if f.workPage != playwright.Page(replacement) {
		t.Fatal("late completion of the abandoned fetch overwrote the replacement work page")
	}

	if _, _, err := f.fetch(context.Background(), "https://example.com/next"); err != nil {
		t.Fatalf("subsequent fetch on healthy replacement failed: %v", err)
	}
	if reconnects != 1 || newCtx.newPageCalls != 1 {
		t.Errorf("healthy replacement was not reused: reconnects/NewPage = %d/%d, want 1/1", reconnects, newCtx.newPageCalls)
	}
	if !f.avoidExistingPages {
		t.Error("context-page quarantine must remain sticky across reconnect and later fetches")
	}
	if replacement.closeCalls != 0 || stalled.closeCalls != 0 {
		t.Errorf("successful fetch closed a work page: replacement/stalled = %d/%d", replacement.closeCalls, stalled.closeCalls)
	}
}

func TestCDPScreenshotWatchdogReconnectsBeforeNextOperation(t *testing.T) {
	disableWorkPageMinimization(t)
	block := newCDPPageBlock()
	stalled := &controlledCDPPage{
		fakeCrawlPage:   &fakeCrawlPage{html: "stale", screenshotPNG: []byte("stale png")},
		screenshotBlock: block,
	}
	t.Cleanup(block.unblock)
	oldCtx := &fakeWorkContext{pages: []playwright.Page{stalled}}
	replacement := &fakeCrawlPage{html: "fresh", finalURL: "https://example.com/fresh"}
	newCtx := &fakeWorkContext{pages: []playwright.Page{stalled}, newPage: replacement}
	reconnects := 0
	f := &cdpFetcher{
		ctx:      oldCtx,
		workPage: stalled,
		cfg:      crawlConfig{fetchTimeout: time.Millisecond},
	}
	f.connect = func(cfg crawlConfig) (*cdpFetcher, error) {
		reconnects++
		return &cdpFetcher{ctx: newCtx, cfg: cfg}, nil
	}

	png, err := f.screenshot(context.Background(), "https://example.com/")
	if err != errCDPScreenshotStalled || png != nil {
		t.Fatalf("screenshot timeout = (%q, %v), want the direct screenshot-stalled error", png, err)
	}
	if reconnects != 0 {
		t.Fatalf("screenshot watchdog reconnected by itself %d times", reconnects)
	}
	if f.workPage != nil || !f.avoidExistingPages || !f.needsReconnect {
		t.Fatalf("screenshot timeout state workPage=%p quarantine=%v needsReconnect=%v; want nil/true/true", f.workPage, f.avoidExistingPages, f.needsReconnect)
	}

	// The next operation owns the rebuild. The first Screenshot is still parked,
	// so selecting it again would either hang or adopt an abandoned worker's page.
	html, _, err := f.fetch(context.Background(), "https://example.com/")
	if err != nil || string(html) != replacement.html {
		t.Fatalf("fetch after screenshot timeout = (%q, %v), want fresh replacement", html, err)
	}
	if reconnects != 1 || newCtx.newPageCalls != 1 {
		t.Fatalf("next-operation reconnects/NewPage = %d/%d, want 1/1", reconnects, newCtx.newPageCalls)
	}
	if f.workPage != playwright.Page(replacement) || f.needsReconnect || !f.avoidExistingPages {
		t.Errorf("replacement adoption state is incorrect after screenshot recovery")
	}
	block.unblock()
	waitForCDPPageBlock(t, block.finished, "abandoned screenshot completion")
	if f.workPage != playwright.Page(replacement) {
		t.Error("late screenshot completion overwrote the healthy replacement")
	}
	if replacement.closeCalls != 0 || stalled.closeCalls != 0 {
		t.Errorf("watchdog recovery closed a page: replacement/stalled = %d/%d", replacement.closeCalls, stalled.closeCalls)
	}
}

func TestCDPReconnectFailureAndGuardedRetryAdoption(t *testing.T) {
	disableWorkPageMinimization(t)
	stale := &fakeCrawlPage{html: "stale"}
	oldCtx := &fakeWorkContext{pages: []playwright.Page{stale}}
	contentBlock := newCDPPageBlock()
	replacement := &controlledCDPPage{
		fakeCrawlPage: &fakeCrawlPage{html: "fresh", finalURL: "https://example.com/fresh"},
		contentBlock:  contentBlock,
	}
	t.Cleanup(contentBlock.unblock)
	newCtx := &fakeWorkContext{newPage: replacement}
	attempts := 0
	f := &cdpFetcher{
		ctx:            oldCtx,
		workPage:       stale,
		needsReconnect: true,
		cfg:            crawlConfig{fetchTimeout: time.Second},
	}
	f.connect = func(cfg crawlConfig) (*cdpFetcher, error) {
		attempts++
		if attempts == 1 {
			return nil, errors.New("synthetic reconnect failure")
		}
		return &cdpFetcher{ctx: newCtx, cfg: cfg}, nil
	}

	if _, _, err := f.fetch(context.Background(), "https://example.com/"); err == nil {
		t.Fatal("fetch should surface the failed reconnect")
	}
	if f.workPage != nil || !f.needsReconnect {
		t.Fatalf("failed reconnect left workPage=%p needsReconnect=%v; want nil/true", f.workPage, f.needsReconnect)
	}

	type fetchResult struct {
		html []byte
		err  error
	}
	done := make(chan fetchResult, 1)
	go func() {
		html, _, err := f.fetch(context.Background(), "https://example.com/")
		done <- fetchResult{html: html, err: err}
	}()
	waitForCDPPageBlock(t, contentBlock.started, "guarded retry Content call")
	if f.workPage != nil {
		t.Error("replacement was cached before its guarded operation completed")
	}
	if f.needsReconnect {
		t.Error("successful context reattachment should clear needsReconnect before guarded page use")
	}

	contentBlock.unblock()
	waitForCDPPageBlock(t, contentBlock.finished, "guarded retry completion")
	result := <-done
	if result.err != nil || string(result.html) != "fresh" {
		t.Fatalf("guarded retry = (%q, %v), want fresh content", result.html, result.err)
	}
	if f.workPage != playwright.Page(replacement) || f.needsReconnect {
		t.Errorf("successful retry did not adopt replacement and clear reconnect state")
	}

	// Disable the one-shot block and prove a later operation neither reconnects nor
	// creates another page.
	replacement.contentBlock = nil
	if _, _, err := f.fetch(context.Background(), "https://example.com/next"); err != nil {
		t.Fatalf("later fetch failed: %v", err)
	}
	if attempts != 2 || newCtx.newPageCalls != 1 {
		t.Errorf("reconnect attempts/NewPage = %d/%d, want 2/1 (one failure, one success)", attempts, newCtx.newPageCalls)
	}
}

func TestCDPScreenshotClosedWorkPageIsReplaced(t *testing.T) {
	disableWorkPageMinimization(t)
	closed := &fakeCrawlPage{closed: true}
	replacement := &fakeCrawlPage{screenshotPNG: []byte("replacement png"), finalURL: "https://example.com/"}
	bctx := &fakeWorkContext{newPage: replacement}
	f := &cdpFetcher{ctx: bctx, workPage: closed, cfg: crawlConfig{fetchTimeout: time.Second}}

	defer func() {
		if recovered := recover(); recovered != nil {
			t.Fatalf("closed cached page must not cause a nil dereference: %v", recovered)
		}
	}()
	png, err := f.screenshot(context.Background(), "https://example.com/")
	if err != nil || string(png) != "replacement png" {
		t.Fatalf("screenshot with closed cached page = (%q, %v)", png, err)
	}
	if bctx.newPageCalls != 1 || f.workPage != playwright.Page(replacement) {
		t.Errorf("closed-page screenshot replacement NewPage/cache = %d/%p, want 1/%p", bctx.newPageCalls, f.workPage, replacement)
	}
	if closed.closeCalls != 0 || replacement.closeCalls != 0 {
		t.Errorf("screenshot closed a page: old/replacement = %d/%d", closed.closeCalls, replacement.closeCalls)
	}
}

func TestCDPCloseStopsOnlyLocalDriver(t *testing.T) {
	driver := &fakeCDPDriver{}
	warmCtx := &fakeWorkContext{}
	workPage := &fakeCrawlPage{}
	f := &cdpFetcher{
		pw:       driver,
		ctx:      warmCtx,
		workPage: workPage,
		ownedCtx: true, // even an owned context is not closed by the CDP detach path
	}

	f.Close()
	f.Close()
	if driver.stopCalls != 1 {
		t.Errorf("driver Stop calls = %d, want exactly 1", driver.stopCalls)
	}
	if warmCtx.closeCalls != 0 || workPage.closeCalls != 0 {
		t.Errorf("CDP Close closed context/page = %d/%d, want 0/0", warmCtx.closeCalls, workPage.closeCalls)
	}
}
