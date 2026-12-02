package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mxschmitt/playwright-go"
)

func TestBackgroundChromiumLoopback(t *testing.T) {
	if os.Getenv("CRAWL_TEST_BACKGROUND_CHROMIUM") != "1" {
		t.Skip("set CRAWL_TEST_BACKGROUND_CHROMIUM=1 with the pinned Playwright driver and Chromium headless shell installed")
	}
	var denialRequests, scriptRequests, browserRequests atomic.Int32
	var cookieSeen, headlessSeen atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		browserRequests.Add(1)
		if r.Header.Get("Cookie") != "" {
			cookieSeen.Store(true)
		}
		if strings.Contains(r.UserAgent(), "HeadlessChrome/") {
			headlessSeen.Store(true)
		}
		w.Header().Set("Content-Type", "text/html")
		switch r.URL.Path {
		case "/authorized":
			http.SetCookie(w, &http.Cookie{Name: "fixture", Value: "per-request"})
			_, _ = fmt.Fprint(w, `<html><body><main>Authorized suburb</main><script>fetch("/script-executed")</script></body></html>`)
		case "/forbidden":
			denialRequests.Add(1)
			w.WriteHeader(http.StatusForbidden)
			_, _ = fmt.Fprint(w, `<html><body>Unmarked denial</body></html>`)
		case "/throttled":
			denialRequests.Add(1)
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = fmt.Fprint(w, `<html><body>Rate limit</body></html>`)
		case "/challenge":
			denialRequests.Add(1)
			_, _ = fmt.Fprint(w, `<html><body>Are you a human?<script>fetch("/script-executed")</script></body></html>`)
		case "/script-executed":
			scriptRequests.Add(1)
		}
	}))
	defer srv.Close()

	var legacyRequests atomic.Int32
	legacy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		legacyRequests.Add(1)
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer legacy.Close()
	profile := t.TempDir()
	marker := filepath.Join(profile, "Personal Browser Marker")
	if err := os.WriteFile(marker, []byte("unchanged"), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CRAWL_CDP_URL", legacy.URL)
	t.Setenv("CRAWL_GATEWAY_URL", "")
	t.Setenv("CRAWL_FETCH_MODE", "")
	t.Setenv("CRAWL_PROFILE_DIR", profile)
	t.Setenv("HOUSING_CRAWL_CHROME_PROFILE", profile)
	cfg := loadCrawlConfig()
	cfg.fetchTimeout = 5 * time.Second
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	denials := []string{"/forbidden", "/throttled", "/challenge"}
	for _, deny := range denials {
		t.Run(deny, func(t *testing.T) {
			f, err := newCrawlFetcher(cfg)
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			for range 2 {
				html, finalURL, outcome := fetchAndClassify(ctx, f, srv.URL+"/authorized")
				if outcome != outcomeOK || finalURL != srv.URL+"/authorized" || !strings.Contains(string(html), "Authorized suburb") {
					t.Fatalf("authorized fetch outcome=%v url=%q html=%q", outcome, finalURL, html)
				}
			}
			for range 2 {
				html, _, err := f.fetch(ctx, srv.URL+deny)
				if len(html) != 0 || !errors.Is(err, errPublisherAccessDenied) || !isBlockError(err) {
					t.Fatalf("denial html=%q error=%v", html, err)
				}
			}
			_, _, err = f.fetch(ctx, srv.URL+"/authorized")
			if !errors.Is(err, errPublisherAccessDenied) {
				t.Fatalf("subsequent request to denied publisher error=%v", err)
			}
			browser := f.(*playwrightFetcher).browser
			if contexts := browser.Contexts(); len(contexts) != 0 {
				t.Fatalf("browser retained %d contexts", len(contexts))
			}
			f.Close()
			f.Close()
			if browser.IsConnected() {
				t.Fatal("owned browser still connected after close")
			}
		})
	}
	if cookieSeen.Load() || !headlessSeen.Load() || scriptRequests.Load() != 0 ||
		denialRequests.Load() != int32(len(denials)) || browserRequests.Load() != 3*int32(len(denials)) {
		t.Fatalf("fixture requests=%d denial requests=%d script requests=%d cookie=%t headless=%t",
			browserRequests.Load(), denialRequests.Load(), scriptRequests.Load(), cookieSeen.Load(), headlessSeen.Load())
	}
	entries, err := os.ReadDir(profile)
	if err != nil || len(entries) != 1 || legacyRequests.Load() != 0 {
		t.Fatalf("legacy endpoint requests=%d; profile entries=%v (err=%v)", legacyRequests.Load(), entries, err)
	}
	if contents, err := os.ReadFile(marker); err != nil || string(contents) != "unchanged" {
		t.Fatal("legacy profile was modified")
	}
}

func TestBackgroundChromiumBlocksRedirectToRestrictedHost(t *testing.T) {
	if os.Getenv("CRAWL_TEST_BACKGROUND_CHROMIUM") != "1" {
		t.Skip("requires pinned Playwright Chromium")
	}
	var redirected atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/redirect" {
			http.Redirect(w, r, "http://"+strings.Replace(r.Host, "127.0.0.1:", "localhost:", 1)+"/restricted", http.StatusFound)
			return
		}
		redirected.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	f, err := newPlaywrightFetcher(crawlConfig{})
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	bctx, err := f.browser.NewContext()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = bctx.Close() }()
	page, err := bctx.NewPage()
	if err != nil {
		t.Fatal(err)
	}
	if err := blockPublisherHosts(bctx, page, []string{"localhost"}); err != nil {
		t.Fatal(err)
	}
	if _, err := page.Goto(srv.URL+"/redirect", playwright.PageGotoOptions{Timeout: new(5000.0)}); err == nil {
		t.Fatal("redirect to restricted host succeeded")
	}
	if redirected.Load() != 0 {
		t.Fatalf("restricted redirect made %d requests", redirected.Load())
	}
}

// No browser is installed or started by this test. An accidental navigation
// would reach the nil browser and fail the test before making any request.
func TestBackgroundBrowserRefusesRestrictedConsumerHosts(t *testing.T) {
	f := &playwrightFetcher{denied: make(map[string]error)}
	for _, rawURL := range []string{
		"https://realestate.com.au/", "https://www.realestate.com.au/buy",
		"https://suggest.realestate.com.au/consumer-suggest/suggestions",
		"https://domain.com.au/", "https://www.domain.com.au./",
		"https://property.com.au/", "https://WWW.PROPERTY.COM.AU:443/",
	} {
		html, _, outcome := fetchAndClassify(context.Background(), f, rawURL)
		if outcome != outcomeBlocked || len(html) != 0 {
			t.Errorf("%s: outcome=%v, html=%q", rawURL, outcome, html)
		}
	}
	for _, host := range []string{"api.domain.com.au", "partner.realestate.com.au", "fixture.example.test"} {
		if restrictedConsumerPublisher(host) {
			t.Errorf("consumer host restriction matched unrelated host %s", host)
		}
	}
}
