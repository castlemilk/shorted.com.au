package main

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func suggestFetcherReturning(status int, body string, seen *[]string) *suggestHTTPFetcher {
	f := newSuggestHTTPFetcher(5 * time.Second)
	f.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		*seen = append(*seen, r.URL.String())
		return &http.Response{
			StatusCode: status,
			Body:       io.NopCloser(strings.NewReader(body)),
			Header:     http.Header{"Content-Type": []string{"application/json"}},
			Request:    r,
		}, nil
	})
	return f
}

// The scheduled resolver resolves through the browserless fetcher end to end, with
// no Playwright driver or browser, which is how it has to run on Cloud Run.
func TestSuggestHTTPFetcher_ResolvesViaSearch(t *testing.T) {
	var seen []string
	f := suggestFetcherReturning(200, syntheticSuggestJSON(), &seen)
	cr := newTestCrawler(f)
	url, gran, st := cr.resolveViaSearch(context.Background(), unitKellettsTarget, newPropertyResolveCaches(), func() {})
	if st != resolveOK || !strings.Contains(url, "-pid-5000002/") || gran != "exact" {
		t.Fatalf("resolveViaSearch = %q %q %v, want the exact 5000002 profile", url, gran, st)
	}
	if len(seen) == 0 || !strings.HasPrefix(seen[0], suggestEndpoint+"?") {
		t.Fatalf("requests = %v, want the suggest endpoint", seen)
	}
}

// A 403 or 429 from the autocomplete is a block, so the run backs off (exit 3,
// which the server mode maps to 0) instead of erroring on every address.
func TestSuggestHTTPFetcher_ForbiddenIsBlock(t *testing.T) {
	for _, code := range []int{403, 429} {
		var seen []string
		cr := newTestCrawler(suggestFetcherReturning(code, "", &seen))
		if _, _, st := cr.resolveViaSearch(context.Background(), unitKellettsTarget, newPropertyResolveCaches(), func() {}); st != resolveBlocked {
			t.Errorf("status %d: resolveViaSearch = %v, want resolveBlocked", code, st)
		}
	}
}

func TestSuggestHTTPFetcher_OtherStatusIsError(t *testing.T) {
	var seen []string
	cr := newTestCrawler(suggestFetcherReturning(500, "", &seen))
	if _, _, st := cr.resolveViaSearch(context.Background(), unitKellettsTarget, newPropertyResolveCaches(), func() {}); st != resolveErr {
		t.Errorf("status 500: resolveViaSearch = %v, want resolveErr", st)
	}
}

// The browserless fetcher requests only the autocomplete host.
func TestSuggestHTTPFetcher_RejectsOtherHosts(t *testing.T) {
	var seen []string
	f := suggestFetcherReturning(200, "{}", &seen)
	for _, u := range []string{
		"https://www.property.com.au/vic/rowville-3178/",
		"http://suggest.realestate.com.au/consumer-suggest/suggestions",
		"https://user@suggest.realestate.com.au/consumer-suggest/suggestions",
		"https://suggest.realestate.com.au.example.com/x",
	} {
		if _, _, err := f.fetch(context.Background(), u); err == nil {
			t.Errorf("fetch(%q) succeeded, want it refused", u)
		}
	}
	if len(seen) != 0 {
		t.Errorf("refused URLs still made requests: %v", seen)
	}
}
