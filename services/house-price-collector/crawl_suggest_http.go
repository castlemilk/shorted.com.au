package main

// crawl_suggest_http.go is the browserless fetcher for -mode server-property-resolve.
//
// The scheduled resolver only calls REA's public address autocomplete, a few KB of
// JSON per query (see fetchSuggestions). The design runs it on Cloud Run with no
// browser (docs/superpowers/specs/2026-10-27-fleet-managed-housing-crawl-design.md,
// "Where each mode runs"), and the Cloud Run image is distroless with no Playwright
// driver or Chromium. Starting the Playwright fetcher there fails before the first
// address and the run exits 7, so the server mode uses this plain HTTP client.
// The rig's -mode property-resolve keeps its browser fetcher.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// suggestHost is the only host the browserless fetcher will request.
const suggestHost = "suggest.realestate.com.au"

// suggestBodyLimit bounds a response read; a suggest response is a few KB.
const suggestBodyLimit = 1 << 20

var errSuggestHostNotAllowed = errors.New("browserless fetcher only requests the public address autocomplete")

type suggestHTTPFetcher struct {
	client *http.Client
}

func newSuggestHTTPFetcher(timeout time.Duration) *suggestHTTPFetcher {
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	return &suggestHTTPFetcher{client: &http.Client{Timeout: timeout}}
}

func (f *suggestHTTPFetcher) fetch(ctx context.Context, rawURL string) ([]byte, string, error) {
	u, err := url.Parse(rawURL)
	if err != nil || u.Scheme != "https" || !strings.EqualFold(u.Host, suggestHost) || u.User != nil {
		return nil, "", errSuggestHostNotAllowed
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "shorted-housing-property-resolve/1")
	resp, err := f.client.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer func() { _ = resp.Body.Close() }()
	finalURL := rawURL
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL.String()
	}
	if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
		// isBlockError reads 403 and 429 as a block, so the run backs off (exit 3 -> 0).
		return nil, finalURL, fmt.Errorf("suggest autocomplete returned %d", resp.StatusCode)
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return nil, finalURL, fmt.Errorf("suggest autocomplete returned status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, suggestBodyLimit))
	if err != nil {
		return nil, finalURL, err
	}
	return body, finalURL, nil
}

func (f *suggestHTTPFetcher) Close() {}

var (
	_ htmlFetcher  = (*suggestHTTPFetcher)(nil)
	_ crawlFetcher = (*suggestHTTPFetcher)(nil)
)
