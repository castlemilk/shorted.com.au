package main

import (
	"bytes"
	"context"
	"errors"
	"log"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/mxschmitt/playwright-go"
)

type stalledScreenshotContext struct {
	playwright.BrowserContext
}

func (stalledScreenshotContext) Pages() []playwright.Page { return nil }

func (stalledScreenshotContext) NewPage() (playwright.Page, error) {
	select {}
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
	f := &cdpFetcher{
		ctx: playwrightWorkContext{BrowserContext: stalledScreenshotContext{}},
		cfg: crawlConfig{fetchTimeout: time.Millisecond},
	}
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
}

func (c *fakeWorkContext) Pages() []playwright.Page { return c.pages }

func (c *fakeWorkContext) Close(options ...playwright.BrowserContextCloseOptions) error { return nil }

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
