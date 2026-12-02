package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/mxschmitt/playwright-go"
)

// The collector owns one headless Chromium process. Each fetch uses a new
// context, with no browser profile, reusable clearance or signing into a page.
// Source extractors read the HTML and embedded data. Publisher scripts do not
// need to run, including scripts that attempt to resolve a challenge.
const settleCap = 12 * time.Second // legacy CDP tests use fetchInContext

var errPublisherAccessDenied = errors.New("publisher access denied")
var errCrawlBrowserUnavailable = errors.New("bundled Playwright Chromium unavailable")

type playwrightFetcher struct {
	pw      *playwright.Playwright
	browser playwright.Browser
	cfg     crawlConfig
	denied  map[string]error
	mu      sync.Mutex
	closeMu sync.Once
}

func newPlaywrightFetcher(cfg crawlConfig) (*playwrightFetcher, error) {
	pw, err := playwright.Run(crawlDriverRunOptions())
	if err != nil {
		return nil, fmt.Errorf("playwright driver unavailable: %w: %w", errPlaywrightDriverMissing, err)
	}
	browser, err := pw.Chromium.Launch(playwright.BrowserTypeLaunchOptions{Headless: new(true)})
	if err != nil {
		_ = pw.Stop()
		return nil, fmt.Errorf("%w; install the matching Playwright headless shell: %w", errCrawlBrowserUnavailable, err)
	}
	return &playwrightFetcher{pw: pw, browser: browser, cfg: cfg, denied: make(map[string]error)}, nil
}

func (f *playwrightFetcher) fetch(ctx context.Context, rawURL string) ([]byte, string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return nil, "", err
	}

	target, err := url.Parse(rawURL)
	if err != nil || target.Host == "" || target.User != nil ||
		(target.Scheme != "http" && target.Scheme != "https") {
		return nil, "", errors.New("crawl requires a valid HTTP(S) publisher URL")
	}
	host := strings.ToLower(target.Host)
	if denied := f.denied[host]; denied != nil {
		return nil, "", denied
	}
	if restrictedConsumerPublisher(target.Hostname()) {
		return nil, "", f.deny(host, "consumer-site conditions prohibit automated collection; a licensed source is required")
	}

	bctx, err := f.browser.NewContext(playwright.BrowserNewContextOptions{
		JavaScriptEnabled: new(false),
		Locale:            new("en-AU"),
		TimezoneId:        new("Australia/Sydney"),
	})
	if err != nil {
		return nil, "", fmt.Errorf("new isolated browser context: %w", err)
	}
	defer func() { _ = bctx.Close() }()

	page, err := bctx.NewPage()
	if err != nil {
		return nil, "", fmt.Errorf("new page: %w", err)
	}
	if err := blockPublisherHosts(bctx, page, restrictedConsumerHosts); err != nil {
		return nil, "", fmt.Errorf("apply browser request policy: %w", err)
	}
	timeout := f.cfg.fetchTimeout
	if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) < timeout {
		timeout = time.Until(deadline)
	}
	if timeout <= 0 {
		return nil, "", context.DeadlineExceeded
	}
	response, err := page.Goto(rawURL, playwright.PageGotoOptions{
		WaitUntil: playwright.WaitUntilStateDomcontentloaded,
		Timeout:   new(float64(timeout) / float64(time.Millisecond)),
	})
	if err != nil {
		if isBlockError(err) {
			return nil, page.URL(), f.deny(host, "navigation denied")
		}
		return nil, "", fmt.Errorf("navigate to publisher: %w", err)
	}
	finalURL := page.URL()
	if response == nil {
		return nil, finalURL, errors.New("publisher returned no main document response")
	}
	status := response.Status()
	switch status {
	case 401, 403, 407, 429, 451:
		return nil, finalURL, f.deny(host, fmt.Sprintf("HTTP %d", status))
	}
	if value, _ := response.HeaderValue("cf-mitigated"); strings.EqualFold(value, "challenge") {
		return nil, finalURL, f.deny(host, "challenge response")
	}
	html, err := page.Content()
	if err != nil {
		return nil, finalURL, fmt.Errorf("content: %w", err)
	}
	if looksBlocked([]byte(html), finalURL) {
		return nil, finalURL, f.deny(host, "challenge or access-denied document")
	}
	if status < 200 || status >= 300 {
		return nil, finalURL, fmt.Errorf("publisher HTTP %d", status)
	}
	return []byte(html), finalURL, nil
}

// These are the exact consumer hosts used by the listings and property
// extractors, including the consumer address-suggestion endpoint. The
// published REA Group and Domain conditions restrict automated collection:
// https://about.realestate.com.au/terms-use/
// https://www.domain.com.au/group/conditions-of-use/
// Licensed API hosts have separate terms; this is not a suffix wildcard.
var restrictedConsumerHosts = []string{
	"realestate.com.au", "www.realestate.com.au", "suggest.realestate.com.au",
	"domain.com.au", "www.domain.com.au", "property.com.au", "www.property.com.au",
}

func restrictedConsumerPublisher(host string) bool {
	return slices.Contains(restrictedConsumerHosts, strings.ToLower(strings.TrimSuffix(host, ".")))
}

func blockPublisherHosts(bctx playwright.BrowserContext, page playwright.Page, hosts []string) error {
	// Use the Chromium network stack on the collector-owned page so the
	// restriction also applies after redirects. Playwright route handlers
	// see only the first URL of a redirect chain.
	session, err := bctx.NewCDPSession(page)
	if err != nil {
		return err
	}
	patterns := make([]map[string]string, 0, 4*len(hosts))
	for _, host := range hosts {
		for _, authority := range []string{host, host + ":*", host + ".", host + ".:*"} {
			patterns = append(patterns, map[string]string{"urlPattern": "*://" + authority + "/*"})
		}
	}
	session.On("Fetch.requestPaused", func(event map[string]any) {
		// Send asynchronously so the Playwright event receiver can process
		// the command reply. A paused request never continues on an error.
		go func() {
			_, _ = session.Send("Fetch.failRequest", map[string]any{
				"requestId": event["requestId"], "errorReason": "BlockedByClient",
			})
		}()
	})
	_, err = session.Send("Fetch.enable", map[string]any{"patterns": patterns})
	return err
}

func (f *playwrightFetcher) deny(host, reason string) error {
	err := fmt.Errorf("%w at %s (%s); no further requests to this publisher in this run", errPublisherAccessDenied, host, reason)
	f.denied[host] = err
	log.Printf("[crawl] %v", err)
	return err
}

// fetchInContext is the SHARED page-fetch/settle logic used by BOTH browser
// fetchers (the self-launched persistent Chromium and the CDP-to-host-Chrome
// fetcher). It opens a fresh page on the given BrowserContext, navigates with a
// floored DOMContentLoaded timeout, waits a bounded network-idle settle (Kasada/
// Akamai beacons keep the network "busy", so the settle is best-effort), and
// returns the rendered DOM + final URL. Bounded by the page timeout and the
// caller's context; it never hangs. The same looksBlocked detection (in crawl.go's
// fetchPage) classifies the result for both fetchers.
func fetchInContext(ctx context.Context, bctx playwright.BrowserContext, cfg crawlConfig, url string) ([]byte, string, error) {
	if ctx.Err() != nil {
		return nil, "", ctx.Err()
	}

	page, err := bctx.NewPage()
	if err != nil {
		return nil, "", fmt.Errorf("new page: %w", err)
	}
	defer func() { _ = page.Close() }()

	gotoTimeout := float64(cfg.fetchTimeout / time.Millisecond)
	if gotoTimeout < 45000 {
		gotoTimeout = 45000 // floor: a real first navigation through a JS challenge is slow
	}
	if _, err := page.Goto(url, playwright.PageGotoOptions{
		WaitUntil: playwright.WaitUntilStateDomcontentloaded,
		Timeout:   new(gotoTimeout),
	}); err != nil {
		return nil, "", fmt.Errorf("goto %s: %w", url, err)
	}

	// Bounded settle wait: try for networkidle but tolerate the (common) timeout —
	// Kasada/Akamai beacons keep the network "busy" indefinitely.
	_ = page.WaitForLoadState(playwright.PageWaitForLoadStateOptions{
		State:   playwright.LoadStateNetworkidle,
		Timeout: playwright.Float(float64(settleCap / time.Millisecond)),
	})

	html, err := page.Content()
	if err != nil {
		return nil, "", fmt.Errorf("content: %w", err)
	}
	return []byte(html), page.URL(), nil
}

// Close tears down the owned browser process and driver once. Serialize
// teardown with an in-flight page so its context can close first.
func (f *playwrightFetcher) Close() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.closeMu.Do(func() {
		if f.browser != nil {
			_ = f.browser.Close()
		}
		if f.pw != nil {
			_ = f.pw.Stop()
		}
	})
}

// --- block detection (shared by the orchestration in crawl.go) ---

// isBlockError reports whether a fetch error looks like an anti-bot block (vs a
// transient network/timeout error). Playwright surfaces HTTP status only via the
// Response object, so a hard 403/429 navigation generally still resolves with a
// body; the textual heuristics in looksBlocked catch those. Here we only treat an
// explicit access-denied style navigation error as a block.
func isBlockError(err error) bool {
	if err == nil {
		return false
	}
	// A gateway-reported block/poison, and a lost warm-Chrome clearance, both
	// back off the per-site circuit breaker (repeated needs_rewarm → exit-3 rewarm).
	if errors.Is(err, errPublisherAccessDenied) || errors.Is(err, errGatewayBlocked) || errors.Is(err, errGatewayNeedsRewarm) {
		return true
	}
	msg := strings.ToLower(err.Error())
	for _, s := range []string{"err_http_response_code_failure", "403", "429", "access denied", "net::err_blocked"} {
		if strings.Contains(msg, s) {
			return true
		}
	}
	// context cancellation/timeout is NOT a block — let it be a transient error.
	return false
}

// blockMarkers are fragments that appear on a Kasada/Akamai challenge or
// access-denied interstitial (rather than a real suburb page). A rendered DOM
// containing one of these — or a redirect to a challenge URL — is treated as a
// block so the circuit breaker can back off.
// NOTE: do NOT match the bare vendor name "kasada" — realestate.com.au (which USES
// Kasada) references it in the SDK on EVERY legitimate page, so matching it
// discarded every real REA page as a false "block". Match only actual
// challenge/denied interstitial markers; a genuine block is also caught downstream
// by "no listings/medians extracted".
var blockMarkers = []string{
	`"status":"kpsdk_init"`,
	"challenge-platform/",
	"px-captcha",
	"/_incapsula_",
	"access denied",
	"are you a human",
	"please enable javascript and cookies",
	"reference #", // Akamai access-denied interstitial
	"request unsuccessful. incapsula",
}

// looksBlocked inspects the rendered HTML and final URL for anti-bot interstitial
// markers. It is conservative (substring match on lowercased content) and only
// used to trip the circuit breaker — never to mutate stored data.
func looksBlocked(html []byte, finalURL string) bool {
	if len(html) == 0 {
		return true
	}
	lower := strings.ToLower(string(html))
	for _, m := range blockMarkers {
		if strings.Contains(lower, m) {
			return true
		}
	}
	u := strings.ToLower(finalURL)
	if strings.Contains(u, "/distil_") || strings.Contains(u, "challenge") {
		return true
	}
	return false
}

// compile-time assertions that playwrightFetcher satisfies both seams.
var (
	_ htmlFetcher  = (*playwrightFetcher)(nil)
	_ crawlFetcher = (*playwrightFetcher)(nil)
)
