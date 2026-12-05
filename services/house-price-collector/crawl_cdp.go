package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/mxschmitt/playwright-go"
)

// crawl_cdp.go implements the "option (b)" local-agent execution model: instead
// of the container rendering pages itself, the collector drives the HOST's
// macOS-native Chrome over the Chrome DevTools Protocol (CDP). A real,
// user-driven macOS Chrome is the only browser empirically proven to beat
// realestate.com.au's Kasada and domain.com.au's Akamai from a residential IP —
// a Linux/xvfb Chromium (even headed) is still detected.
//
// The runner container reaches the host Chrome via host.docker.internal (e.g.
// CRAWL_CDP_URL=http://host.docker.internal:9222 on Docker-Desktop-for-Mac).
// The host Chrome MUST be started with --remote-debugging-port=9222 AND a
// DEDICATED --user-data-dir (NEVER the personal profile — see the project's
// browser-automation safety rules), e.g.:
//
//	/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
//	  --remote-debugging-port=9222 \
//	  --user-data-dir="$HOME/.shorted-housing-crawl-chrome"
//
// Why reuse browser.Contexts()[0]: ConnectOverCDP attaches to the live browser,
// and its first (default) context IS the host Chrome's warm, persistent context.
// The Kasada clearance cookie + warmed profile live on the HOST and survive
// across runs, so we don't re-trigger the JS challenge every run. We reuse one
// managed work page on that shared context instead of restoring a tab per suburb.
//
// Close() detaches WITHOUT killing the host browser — it's the user's Chrome, not
// ours to terminate. We never call browser.Close() here.

// cdpSession is the small CDP surface used to minimize a work page.
type cdpSession interface {
	Send(method string, params map[string]any) (any, error)
	Detach() error
}

// workPageContext keeps page acquisition and window control testable without
// reimplementing playwright.BrowserContext's generated interface.
type workPageContext interface {
	Pages() []playwright.Page
	NewPage() (playwright.Page, error)
	NewCDPSession(page playwright.Page) (cdpSession, error)
}

type cdpBrowserContext interface {
	workPageContext
	cookieJar
	Close(options ...playwright.BrowserContextCloseOptions) error
}

// playwrightWorkContext adapts the real Playwright context to the small local
// CDP seam while retaining the real page passed to NewCDPSession.
type playwrightWorkContext struct {
	playwright.BrowserContext
}

func (c playwrightWorkContext) NewCDPSession(page playwright.Page) (cdpSession, error) {
	return c.BrowserContext.NewCDPSession(page)
}

// cdpDriver is the local Playwright driver lifecycle used by CDP attachment.
// The host browser and its warm context deliberately live outside this seam.
type cdpDriver interface {
	Stop() error
}

// cdpFetcher drives an already-running host Chrome over CDP. Like
// playwrightFetcher it is NOT safe for concurrent fetches (one shared context);
// the crawl loop is serial by design, and the mutex is belt-and-braces.
type cdpFetcher struct {
	pw                     cdpDriver
	browser                playwright.Browser
	ctx                    cdpBrowserContext
	workPage               playwright.Page
	avoidExistingPages     bool // sticky after any abandoned watchdog operation
	needsReconnect         bool
	ownedCtx               bool // true if we created the context; false if we reused the host's default context
	cfg                    crawlConfig
	connect                func(crawlConfig) (*cdpFetcher, error)
	afterWorkPageOperation func() // optional boundary hook for deterministic watchdog tests
	mu                     sync.Mutex
	closeMu                sync.Once
}

// newCDPFetcher starts the Playwright driver (the CDP client needs only the
// DRIVER, not a bundled browser) and connects over CDP to the host Chrome at
// cfg.cdpURL. It reuses the host's warm default context when present (preserving
// the Kasada clearance cookie); only if the connected browser exposes no context
// does it create a fresh, AU-localised one. A connect failure returns a clear
// error so runCrawl fails non-fatally (the official backbone is unaffected).
func newCDPFetcher(cfg crawlConfig) (*cdpFetcher, error) {
	pw, err := playwright.Run(crawlDriverRunOptions())
	if err != nil {
		return nil, fmt.Errorf("playwright driver unavailable (CDP client still needs the driver; not installed in this environment — expected only inside Dockerfile.crawl): %w: %w", errPlaywrightDriverMissing, err)
	}

	browser, err := pw.Chromium.ConnectOverCDP(cfg.cdpURL)
	if err != nil {
		_ = pw.Stop()
		return nil, fmt.Errorf("connect over CDP to %s: %w (is the host Chrome running with --remote-debugging-port and reachable via host.docker.internal?)", cfg.cdpURL, err)
	}

	// Reuse the host Chrome's warm, persistent default context (index 0). That is
	// where the Kasada clearance cookie + warmed profile live, so reusing it is
	// the whole point of option (b).
	ctxs := browser.Contexts()
	if len(ctxs) == 0 {
		// A CDP-attached Chrome with NO browser context (0 open tabs) is the
		// wedged / cold-Chrome state: warmcheck may have used the REA startup tab
		// and it has since closed. You CANNOT create a context over CDP here
		// (Browser.setDownloadBehavior → "Browser context management is not
		// supported"), so surface it clearly and recoverably instead of failing
		// with that cryptic message — runAgent maps this to rc==4 and the runner
		// kills + relaunches a clean Chrome with a REA startup tab. Stop only OUR
		// driver, NEVER the host browser (no browser.Close()).
		_ = pw.Stop()
		return nil, fmt.Errorf("host Chrome on %s has 0 browser contexts (no open tab) — the warm REA session is gone; re-warm the dedicated Chrome", cfg.cdpURL)
	}

	return &cdpFetcher{
		pw:       pw,
		browser:  browser,
		ctx:      playwrightWorkContext{BrowserContext: ctxs[0]},
		ownedCtx: false,
		cfg:      cfg,
	}, nil
}

// fetch reuses the SAME page-fetch/settle logic as playwrightFetcher (floored
// DOMContentLoaded goto, bounded networkidle settle, Content() + URL()), but keeps
// its acquired CDP work page open for the next operation. looksBlocked detection
// happens in crawl.go's fetchPage, identical for both fetchers.
func (f *cdpFetcher) fetch(ctx context.Context, url string) ([]byte, string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	// reconnectLocked nils f.ctx BEFORE it rebuilds, so a reconnect that itself
	// fails leaves this fetcher holding a nil context. Every later fetch then
	// dereferenced it inside fetchInContext and took the whole collector down
	// with a SIGSEGV — observed in prod as
	//   "invalid memory address or nil pointer dereference"
	//   main.fetchInContext(..., {0x0, 0x0}, ...) crawl_playwright.go
	// Recover the same way a dropped link does, and fail cleanly if we cannot.
	if f.ctx == nil {
		log.Printf("[cdp] no browser context (a previous reconnect failed) — rebuilding before fetch")
		if rerr := f.reconnectLocked(); rerr != nil {
			return nil, "", fmt.Errorf("cdp has no browser context and reconnect failed: %w", rerr)
		}
	}
	if f.needsReconnect {
		log.Printf("[cdp] previous watchdog invalidated the connection — rebuilding before fetch")
		if rerr := f.reconnectLocked(); rerr != nil {
			return nil, "", fmt.Errorf("cdp reconnect before fetch failed: %w", rerr)
		}
	}

	html, final, err := f.fetchGuarded(ctx, url)
	if err != nil && ctx.Err() == nil && isCDPConnLost(err) {
		// The CDP link to the host Chrome dropped mid-run (Chrome was restarted /
		// re-warmed, or the DevTools WebSocket closed). Without this, every
		// remaining suburb in the batch fails on the dead context. Reconnect ONCE
		// and retry so one dropped link doesn't burn the rest of the run.
		log.Printf("[cdp] connection lost (%v) — reconnecting to %s and retrying", err, f.cfg.cdpURL)
		if rerr := f.reconnectLocked(); rerr != nil {
			return html, final, fmt.Errorf("cdp reconnect failed: %w (original fetch error: %v)", rerr, err)
		}
		return f.fetchGuarded(ctx, url)
	}
	return html, final, err
}

// errCDPStalled is returned when a fetch blew the wall-clock watchdog. It is
// deliberately worded to match isCDPConnLost, so the existing reconnect path
// handles it: tearing the driver down via pw.Stop() is what actually unblocks a
// wedged call.
var errCDPStalled = errors.New("cdp fetch stalled: target closed by watchdog")

// errCDPScreenshotStalled is the trace-only counterpart to errCDPStalled. A
// screenshot timeout is best-effort and does not reconnect by itself, but it
// must release f.mu so the next real fetch can run (and reconnect if needed).
var errCDPScreenshotStalled = errors.New("cdp screenshot stalled: target closed by watchdog")

// errNoBrowserContext means the fetcher holds no usable context — the state a
// failed reconnect leaves behind. Worded to match isCDPConnLost so it recovers.
var errNoBrowserContext = errors.New("no browser context: browser has been closed")

// fetchGuarded runs one fetch under a HARD wall-clock bound.
//
// ctx deadlines do not save us here. playwright-go talks to its driver over a
// pipe, and a driver call that stops responding blocks on that pipe without ever
// observing ctx. Observed in prod: `-mode agent` sat at 13h02m elapsed, state
// `SN`, with zero log output and zero DB writes, while CRAWL_TIMEOUT_MIN (4h)
// never fired. The hung round held the crawl lock, so the supervisor's
// wait_for_free blocked and the whole rescan stalled while still looking alive.
//
// The stuck goroutine is intentionally abandoned rather than waited on — it is
// parked in cgo/pipe land and cannot be cancelled. The reconnect that follows
// calls pw.Stop(), which tears down the driver and releases it.
func (f *cdpFetcher) fetchGuarded(ctx context.Context, url string) ([]byte, string, error) {
	// Snapshot every shared value before starting the worker. If the watchdog
	// abandons it, the worker must not observe or mutate later fetcher state.
	bctx := f.ctx
	cachedPage := f.workPage
	avoidExistingPages := f.avoidExistingPages
	cfg := f.cfg
	afterWorkPageOperation := f.afterWorkPageOperation
	type result struct {
		html  []byte
		final string
		page  playwright.Page
		err   error
	}
	if bctx == nil {
		return nil, "", fmt.Errorf("cdp fetch: %w", errNoBrowserContext)
	}

	done := make(chan result, 1) // buffered so an abandoned goroutine can still exit
	go func() {
		var r result
		// This goroutine is ABANDONED once the watchdog fires, so it outlives the
		// caller and nothing upstream can recover for it. Convert a detached-worker
		// panic into an ordinary result instead of killing the collector.
		defer func() {
			if recovered := recover(); recovered != nil {
				r.html, r.final = nil, ""
				r.err = fmt.Errorf("cdp fetch panicked (target closed): %v", recovered)
			}
			done <- r
		}()

		page, _, err := acquireWorkPage(bctx, cachedPage, avoidExistingPages)
		if err != nil {
			r.err = fmt.Errorf("cdp work page: %w", err)
			return
		}
		r.page = page
		minimizeCDPWorkPage(cfg, bctx, page)
		r.html, r.final, r.err = fetchInPage(ctx, page, cfg, url)
		if afterWorkPageOperation != nil {
			afterWorkPageOperation()
		}
	}()

	timer := time.NewTimer(f.watchdog())
	defer timer.Stop()
	select {
	case r := <-done:
		// Receiving the non-timeout result is the linearization point that
		// authorizes post-operation minimization. A timed-out worker can only send
		// its buffered result; it never starts a post-operation CDP session.
		if r.page != nil {
			if !minimizeCDPWorkPageAfterOperation(cfg, bctx, r.page, timer) {
				f.workPage = nil
				f.avoidExistingPages = true
				f.needsReconnect = true
				log.Printf("[cdp] fetch exceeded the %s watchdog (%s) — abandoning the call and reconnecting", f.watchdog(), url)
				return nil, "", errCDPStalled
			}
			f.workPage = r.page
		}
		return r.html, r.final, r.err
	case <-timer.C:
		// The worker may remain parked in Goto/Content and finish much later. Drop
		// its page, quarantine every existing context page, and force a reconnect
		// before any later operation can adopt or reuse stalled state.
		f.workPage = nil
		f.avoidExistingPages = true
		f.needsReconnect = true
		log.Printf("[cdp] fetch exceeded the %s watchdog (%s) — abandoning the call and reconnecting", f.watchdog(), url)
		return nil, "", errCDPStalled
	}
}

// minimizeCDPWorkPageAfterOperation runs only after the mutex-held caller has
// received a non-timeout operation result. It shares the operation's timer, so a
// stuck window call preserves the existing watchdog return and recovery policy.
// The buffered completion and recovered panic keep the caller bounded without
// holding a coordination lock across a blocking CDP call.
func minimizeCDPWorkPageAfterOperation(cfg crawlConfig, bctx workPageContext, page playwright.Page, timer *time.Timer) bool {
	done := make(chan struct{}, 1)
	go func() {
		defer func() {
			if recovered := recover(); recovered != nil {
				log.Printf("[cdp] minimize work page after operation: %v", recovered)
			}
			done <- struct{}{}
		}()
		minimizeCDPWorkPage(cfg, bctx, page)
	}()
	select {
	case <-done:
		return true
	case <-timer.C:
		return false
	}
}

// acquireWorkPage selects the CDP crawler's persistent page. A healthy cached
// page remains eligible even when context pages are quarantined. Otherwise an
// existing open warm page is preferred unless quarantined, with NewPage as the
// final fallback. The bool reports a newly acquired page, not a cache hit.
func acquireWorkPage(bctx workPageContext, cached playwright.Page, avoidExistingPages bool) (playwright.Page, bool, error) {
	if cached != nil && !cached.IsClosed() {
		return cached, false, nil
	}
	if !avoidExistingPages {
		for _, page := range bctx.Pages() {
			if page != nil && !page.IsClosed() {
				return page, true, nil
			}
		}
	}
	page, err := bctx.NewPage()
	if err != nil {
		return nil, false, err
	}
	return page, true, nil
}

// minimizeCDPWorkPage best-effort minimizes a work page only for a
// collector-managed loopback Chrome. Window usability failures never fail a
// fetch, and every successfully created session gets exactly one detach attempt.
// A non-minimized read-back gets one retry, never an unbounded retry loop.
func minimizeCDPWorkPage(cfg crawlConfig, bctx workPageContext, page playwright.Page) {
	if !loadChromeConfig(cfg.cdpURL).autoWarm || !loopbackCDP(cfg.cdpURL) || truthyEnv("HOUSING_CRAWL_CHROME_ONSCREEN") {
		return
	}

	session, err := bctx.NewCDPSession(page)
	if err != nil {
		log.Printf("[cdp] minimize work page: create CDP session: %v", err)
		return
	}
	defer func() {
		if err := session.Detach(); err != nil {
			log.Printf("[cdp] minimize work page: detach: %v", err)
		}
	}()

	targetResult, err := session.Send("Target.getTargetInfo", map[string]any{})
	if err != nil {
		log.Printf("[cdp] minimize work page: Target.getTargetInfo: %v", err)
		return
	}
	targetEnvelope, ok := targetResult.(map[string]any)
	if !ok {
		log.Printf("[cdp] minimize work page: Target.getTargetInfo returned %T", targetResult)
		return
	}
	targetInfo, ok := targetEnvelope["targetInfo"].(map[string]any)
	if !ok {
		log.Printf("[cdp] minimize work page: Target.getTargetInfo has no targetInfo")
		return
	}
	targetID, ok := targetInfo["targetId"].(string)
	if !ok || targetID == "" {
		log.Printf("[cdp] minimize work page: Target.getTargetInfo has no targetId")
		return
	}

	windowResult, err := session.Send("Browser.getWindowForTarget", map[string]any{"targetId": targetID})
	if err != nil {
		log.Printf("[cdp] minimize work page: Browser.getWindowForTarget: %v", err)
		return
	}
	windowEnvelope, ok := windowResult.(map[string]any)
	if !ok {
		log.Printf("[cdp] minimize work page: Browser.getWindowForTarget returned %T", windowResult)
		return
	}
	windowID, ok := windowEnvelope["windowId"]
	if !ok || windowID == nil {
		log.Printf("[cdp] minimize work page: Browser.getWindowForTarget has no windowId")
		return
	}

	for attempt := 1; attempt <= 2; attempt++ {
		_, err = session.Send("Browser.setWindowBounds", map[string]any{
			"windowId": windowID,
			"bounds":   map[string]any{"windowState": "minimized"},
		})
		if err != nil {
			log.Printf("[cdp] minimize work page: Browser.setWindowBounds: %v", err)
			return
		}

		readBack, err := session.Send("Browser.getWindowForTarget", map[string]any{"targetId": targetID})
		if err != nil {
			log.Printf("[cdp] minimize work page: read back Browser.getWindowForTarget: %v", err)
			return
		}
		readBackEnvelope, ok := readBack.(map[string]any)
		if !ok {
			log.Printf("[cdp] minimize work page: read back Browser.getWindowForTarget returned %T", readBack)
			return
		}
		bounds, ok := readBackEnvelope["bounds"].(map[string]any)
		if !ok {
			log.Printf("[cdp] minimize work page: read back has no bounds")
			return
		}
		state, ok := bounds["windowState"].(string)
		if !ok || state == "" {
			log.Printf("[cdp] minimize work page: read back has no windowState")
			return
		}
		if state == "minimized" {
			return
		}
		if attempt == 1 {
			log.Printf("[cdp] minimize work page: window state is %q after minimize; retrying once", state)
			continue
		}
		log.Printf("[cdp] minimize work page: window state is still %q after one retry", state)
	}
}

// watchdog is the wall-clock ceiling for one page fetch: generously above the
// per-fetch timeout (a real fetch plus settle is seconds), low enough that a
// wedged driver costs one sweep instead of a day.
func (f *cdpFetcher) watchdog() time.Duration {
	if d := time.Duration(envInt("CRAWL_CDP_WATCHDOG_S", 0)) * time.Second; d > 0 {
		return d
	}
	if d := 3 * f.cfg.fetchTimeout; d > 0 {
		return d
	}
	return 3 * time.Minute
}

// reconnectLocked rebuilds the CDP client after a mid-run connection loss. It
// tears down the stale driver + any context WE created — but NEVER the host
// Chrome (no browser.Close(), same as Close) — then re-attaches via
// newCDPFetcher, which reuses the host's warm default context (the Kasada
// clearance cookie lives on the host and survives the reconnect). Must be called
// with f.mu held.
func (f *cdpFetcher) reconnectLocked() error {
	// Invalidate before attachment. A failed factory call must leave neither a
	// reusable page nor the impression that the connection is already healthy.
	f.workPage = nil
	f.needsReconnect = true
	if f.ownedCtx && f.ctx != nil {
		_ = f.ctx.Close()
	}
	if f.pw != nil {
		_ = f.pw.Stop()
	}
	f.pw, f.browser, f.ctx = nil, nil, nil
	f.workPage = nil

	connect := f.connect
	if connect == nil {
		connect = newCDPFetcher
	}
	nf, err := connect(f.cfg)
	if err != nil {
		return err
	}
	f.pw, f.browser, f.ctx, f.ownedCtx = nf.pw, nf.browser, nf.ctx, nf.ownedCtx
	f.workPage = nil
	f.needsReconnect = false
	return nil
}

// isCDPConnLost reports whether an error looks like the CDP link to the host
// Chrome dropped (as opposed to an ordinary page/navigation error) — the class
// of failure a reconnect can recover. Playwright surfaces these as substrings of
// the error message; matched case-insensitively.
func isCDPConnLost(err error) bool {
	if err == nil {
		return false
	}
	s := strings.ToLower(err.Error())
	for _, m := range []string{
		"has been closed",   // "Target page, context or browser has been closed"
		"connection closed", // driver/transport dropped
		"websocket",         // CDP WebSocket error
		"browser has been closed",
		"target closed",
		"connect over cdp",   // a reconnect that itself failed to re-attach
		"connection refused", // host Chrome not listening (restarting)
	} {
		if strings.Contains(s, m) {
			return true
		}
	}
	return false
}

// Close detaches from the host Chrome WITHOUT killing it. It stops only the
// local driver: the warm context and managed work page belong to the host Chrome
// and remain open for the existing cycle-end lifecycle owner. We deliberately do
// NOT call browser.Close(), context.Close() or page.Close(). Idempotent.
func (f *cdpFetcher) Close() {
	f.closeMu.Do(func() {
		if f.pw != nil {
			_ = f.pw.Stop()
		}
	})
}

// screenshot captures a PNG screenshot of url on the shared warm host-Chrome
// context — the debug-trace mode's optional pageScreenshotter capability (see
// crawl_trace.go). fileFetcher/playwrightFetcher do NOT implement this
// interface, so tracing safely no-ops for them; only a live -mode
// listings/-mode agent run driven by CRAWL_CDP_URL against a real warm host
// Chrome exercises the real capture. The nil-context/watchdog paths are covered
// with a synthetic BrowserContext; successful browser capture still needs an
// operator against the live host Chrome.
//
// This reuses the same managed work page as fetch and leaves it open. It performs
// an EXTRA navigation on top of the fetch that already happened for this page — an
// acceptable cost for an opt-in debug tool that the default non-tracing path never
// pays.
func (f *cdpFetcher) screenshot(ctx context.Context, url string) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if f.needsReconnect {
		log.Printf("[cdp] previous watchdog invalidated the connection — rebuilding before screenshot")
		if err := f.reconnectLocked(); err != nil {
			return nil, fmt.Errorf("cdp reconnect before screenshot failed: %w", err)
		}
	}

	// Keep the worker independent of the fetcher: after a watchdog timeout it may
	// finish late, but it can only return its page through the buffered channel.
	bctx := f.ctx
	cachedPage := f.workPage
	avoidExistingPages := f.avoidExistingPages
	cfg := f.cfg
	afterWorkPageOperation := f.afterWorkPageOperation
	if bctx == nil {
		return nil, fmt.Errorf("trace screenshot: %w", errNoBrowserContext)
	}

	type result struct {
		png  []byte
		page playwright.Page
		err  error
	}
	done := make(chan result, 1) // buffered so an abandoned worker can still exit
	go func() {
		var r result
		defer func() {
			if recovered := recover(); recovered != nil {
				r.png = nil
				r.err = fmt.Errorf("trace screenshot panicked (target closed): %v", recovered)
			}
			done <- r
		}()

		page, _, err := acquireWorkPage(bctx, cachedPage, avoidExistingPages)
		if err != nil {
			r.err = fmt.Errorf("trace screenshot work page: %w", err)
			return
		}
		r.page = page
		minimizeCDPWorkPage(cfg, bctx, page)
		defer func() {
			if afterWorkPageOperation != nil {
				afterWorkPageOperation()
			}
		}()

		gotoTimeout := float64(cfg.fetchTimeout / time.Millisecond)
		if gotoTimeout < 45000 {
			gotoTimeout = 45000
		}
		if _, err := page.Goto(url, playwright.PageGotoOptions{
			WaitUntil: playwright.WaitUntilStateDomcontentloaded,
			Timeout:   new(gotoTimeout),
		}); err != nil {
			r.err = fmt.Errorf("trace screenshot goto %s: %w", url, err)
			return
		}
		r.png, r.err = page.Screenshot(playwright.PageScreenshotOptions{FullPage: new(false)})
		if r.err != nil {
			r.err = fmt.Errorf("trace screenshot capture: %w", r.err)
		}
	}()

	timer := time.NewTimer(f.watchdog())
	defer timer.Stop()
	select {
	case r := <-done:
		// As in fetchGuarded, only this non-timeout caller result authorizes
		// post-operation window work; an abandoned screenshot worker has none.
		if r.page != nil {
			if !minimizeCDPWorkPageAfterOperation(cfg, bctx, r.page, timer) {
				f.workPage = nil
				f.avoidExistingPages = true
				f.needsReconnect = true
				log.Printf("[cdp] screenshot exceeded the %s watchdog (%s) — abandoning the call", f.watchdog(), url)
				return nil, errCDPScreenshotStalled
			}
			f.workPage = r.page
		}
		return r.png, r.err
	case <-timer.C:
		f.workPage = nil
		f.avoidExistingPages = true
		f.needsReconnect = true
		log.Printf("[cdp] screenshot exceeded the %s watchdog (%s) — abandoning the call", f.watchdog(), url)
		return nil, errCDPScreenshotStalled
	}
}

// compile-time assertions that cdpFetcher satisfies all three seams.
var (
	_ htmlFetcher       = (*cdpFetcher)(nil)
	_ crawlFetcher      = (*cdpFetcher)(nil)
	_ pageScreenshotter = (*cdpFetcher)(nil)
)
