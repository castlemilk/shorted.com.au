package fetch

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestTransportExactHostHTTPSAndUserinfo(t *testing.T) {
	policies := []MediaHostPolicy{{Host: "MEDIA.EXAMPLE.INVALID."}}
	tests := []struct {
		name    string
		url     string
		wantErr bool
	}{
		{name: "lowercase canonical host", url: "https://media.example.invalid/photo"},
		{name: "case and trailing dot normalize", url: "https://MEDIA.EXAMPLE.INVALID./photo"},
		{name: "http refused", url: "http://media.example.invalid/photo", wantErr: true},
		{name: "userinfo refused", url: "https://user:secret@media.example.invalid/photo", wantErr: true},
		{name: "suffix prefix lookalike refused", url: "https://evildmedia.example.invalid/photo", wantErr: true},
		{name: "subdomain lookalike refused", url: "https://cdn.media.example.invalid/photo", wantErr: true},
		{name: "suffix domain lookalike refused", url: "https://media.example.invalid.attacker.test/photo", wantErr: true},
		{name: "unknown host refused", url: "https://unknown.example.invalid/photo", wantErr: true},
		{name: "nondefault port refused", url: "https://media.example.invalid:8443/photo", wantErr: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var calls atomic.Int32
			rt := roundTripFunc(func(request *http.Request) (*http.Response, error) {
				calls.Add(1)
				return syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG), nil
			})
			fetcher := newSyntheticHTTPMediaFetcher(t, policies, rt)
			_, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: test.url, DeclaredMIME: "image/png"}, io.Discard)
			if test.wantErr {
				assertPublicClass(t, err, ClassHostRefused)
				if calls.Load() != 0 {
					t.Fatalf("refused URL reached round tripper %d times", calls.Load())
				}
				return
			}
			if err != nil {
				t.Fatalf("accepted URL failed: %v", err)
			}
			if calls.Load() != 1 {
				t.Fatalf("accepted URL round trips = %d, want 1", calls.Load())
			}
		})
	}
}

func TestTransportUsesBoundedHeaderOnlyHTTPClient(t *testing.T) {
	rt := roundTripFunc(func(request *http.Request) (*http.Response, error) {
		if got := request.Header.Get("Accept-Encoding"); got != "identity" {
			t.Errorf("Accept-Encoding = %q, want identity", got)
		}
		if got := request.Header.Get("User-Agent"); got != "" {
			t.Errorf("browser/default User-Agent leaked: %q", got)
		}
		for _, header := range []string{"Cookie", "Authorization", "Sec-Fetch-Site", "Referer"} {
			if _, present := request.Header[http.CanonicalHeaderKey(header)]; present {
				t.Errorf("unexpected %s header: %q", header, request.Header.Values(header))
			}
		}
		return syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG), nil
	})
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, rt)
	if fetcher.client.Jar != nil {
		t.Fatal("HTTP client has a cookie jar")
	}
	if fetcher.transport == nil {
		t.Fatal("safe HTTP transport was not constructed")
	}
	if fetcher.transport.Proxy != nil {
		t.Fatal("HTTP transport unexpectedly uses a proxy")
	}
	if !fetcher.transport.DisableCompression {
		t.Fatal("HTTP transport did not disable compression")
	}
	if fetcher.transport.ResponseHeaderTimeout != 17*time.Second {
		t.Fatalf("response header timeout = %s, want injected 17s", fetcher.transport.ResponseHeaderTimeout)
	}
	if _, err := fetcher.FetchMedia(context.Background(), MediaRequest{
		URL: "https://media.example.invalid/photo", DeclaredMIME: "image/png",
	}, io.Discard); err != nil {
		t.Fatalf("bounded request failed: %v", err)
	}
}

func TestTransportRejectsBrowserHeadersAndAuthorization(t *testing.T) {
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{
		Host: "media.example.invalid", RequireReferer: true, RefererHost: "portal.example.invalid",
	}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
		return syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG), nil
	}))
	tests := []struct {
		name   string
		header string
		value  string
	}{
		{name: "cookie", header: "Cookie", value: "session=secret"},
		{name: "authorization", header: "Authorization", value: "Bearer secret"},
		{name: "proxy authorization", header: "Proxy-Authorization", value: "Basic secret"},
		{name: "browser fetch metadata", header: "Sec-Fetch-Site", value: "same-origin"},
		{name: "browser client hint", header: "Sec-CH-UA", value: "synthetic-browser"},
		{name: "browser user agent", header: "User-Agent", value: "Mozilla/5.0"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			request, err := http.NewRequest(http.MethodGet, "https://media.example.invalid/photo", nil)
			if err != nil {
				t.Fatal(err)
			}
			request.Header.Set("Accept", "image/png")
			request.Header.Set("Accept-Encoding", "identity")
			request.Header.Set("Referer", "https://portal.example.invalid/listing/1")
			request.Header.Set(test.header, test.value)
			assertPublicClass(t, fetcher.validateRequest(request), ClassHostRefused)
		})
	}
}

func TestTransportRefererOnlyForPredeclaredPolicy(t *testing.T) {
	tests := []struct {
		name       string
		policy     MediaHostPolicy
		referer    string
		wantErr    bool
		wantHeader string
	}{
		{
			name:    "required exact portal referer accepted",
			policy:  MediaHostPolicy{Host: "media.example.invalid", RequireReferer: true, RefererHost: "PORTAL.EXAMPLE.INVALID."},
			referer: "https://portal.example.invalid/listing/1", wantHeader: "https://portal.example.invalid/listing/1",
		},
		{
			name: "required referer missing", wantErr: true,
			policy: MediaHostPolicy{Host: "media.example.invalid", RequireReferer: true, RefererHost: "portal.example.invalid"},
		},
		{
			name: "required referer wrong host", wantErr: true,
			policy:  MediaHostPolicy{Host: "media.example.invalid", RequireReferer: true, RefererHost: "portal.example.invalid"},
			referer: "https://portal.example.invalid.attacker.test/listing/1",
		},
		{
			name: "required referer userinfo refused", wantErr: true,
			policy:  MediaHostPolicy{Host: "media.example.invalid", RequireReferer: true, RefererHost: "portal.example.invalid"},
			referer: "https://user:secret@portal.example.invalid/listing/1",
		},
		{
			name: "unrequested referer refused", wantErr: true,
			policy: MediaHostPolicy{Host: "media.example.invalid"}, referer: "https://portal.example.invalid/listing/1",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			rt := roundTripFunc(func(request *http.Request) (*http.Response, error) {
				if got := request.Header.Get("Referer"); got != test.wantHeader {
					t.Errorf("Referer = %q, want %q", got, test.wantHeader)
				}
				return syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG), nil
			})
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{test.policy}, rt)
			_, err := fetcher.FetchMedia(context.Background(), MediaRequest{
				URL: "https://media.example.invalid/photo", Referer: test.referer, DeclaredMIME: "image/png",
			}, io.Discard)
			if test.wantErr {
				assertPublicClass(t, err, ClassHostRefused)
			} else if err != nil {
				t.Fatalf("predeclared referer failed: %v", err)
			}
		})
	}
}

func TestRedirectRevalidatesEveryDestination(t *testing.T) {
	tests := []struct {
		name     string
		location string
		want     Class
	}{
		{name: "unknown host", location: "https://unknown.example.invalid/photo", want: ClassHostRefused},
		{name: "http", location: "http://media.example.invalid/photo", want: ClassHostRefused},
		{name: "userinfo", location: "https://user:secret@media.example.invalid/photo", want: ClassHostRefused},
		{name: "suffix lookalike", location: "https://media.example.invalid.attacker.test/photo", want: ClassHostRefused},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var calls atomic.Int32
			rt := roundTripFunc(func(request *http.Request) (*http.Response, error) {
				if calls.Add(1) != 1 {
					t.Fatalf("redirect destination reached round tripper: %s", request.URL)
				}
				return &http.Response{
					StatusCode: http.StatusFound,
					Header:     http.Header{"Location": []string{test.location}},
					Body:       io.NopCloser(strings.NewReader("redirect")),
					Request:    request,
				}, nil
			})
			fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, rt)
			result, err := fetcher.FetchMedia(context.Background(), MediaRequest{
				URL: "https://media.example.invalid/start", DeclaredMIME: "image/png",
			}, io.Discard)
			assertPublicClass(t, err, test.want)
			if result != (MediaResult{}) {
				t.Fatalf("failed redirect result = %+v, want zero", result)
			}
			if calls.Load() != 1 {
				t.Fatalf("round trips = %d, want only the initial request", calls.Load())
			}
		})
	}
}

func TestRedirectAllowedChainAndHeaderPolicy(t *testing.T) {
	var calls atomic.Int32
	rt := roundTripFunc(func(request *http.Request) (*http.Response, error) {
		switch calls.Add(1) {
		case 1:
			return &http.Response{
				StatusCode: http.StatusFound,
				Header:     http.Header{"Location": []string{"https://second.example.invalid/final"}},
				Body:       io.NopCloser(strings.NewReader("redirect")), Request: request,
			}, nil
		case 2:
			if got := request.URL.Hostname(); got != "second.example.invalid" {
				t.Fatalf("final host = %q", got)
			}
			if _, present := request.Header["Referer"]; present {
				t.Fatalf("Referer leaked to host that does not require it: %q", request.Header.Get("Referer"))
			}
			return syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG), nil
		default:
			t.Fatal("unexpected extra request")
			return nil, errors.New("unexpected request")
		}
	})
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{
		{Host: "media.example.invalid", RequireReferer: true, RefererHost: "portal.example.invalid"},
		{Host: "second.example.invalid"},
	}, rt)
	if _, err := fetcher.FetchMedia(context.Background(), MediaRequest{
		URL: "https://media.example.invalid/start", Referer: "https://portal.example.invalid/listing/1", DeclaredMIME: "image/png",
	}, io.Discard); err != nil {
		t.Fatalf("allowed redirect chain failed: %v", err)
	}
	if calls.Load() != 2 {
		t.Fatalf("round trips = %d, want 2", calls.Load())
	}
}

func TestRedirectLimitIsControlled(t *testing.T) {
	var calls atomic.Int32
	rt := roundTripFunc(func(request *http.Request) (*http.Response, error) {
		calls.Add(1)
		return &http.Response{
			StatusCode: http.StatusFound,
			Header:     http.Header{"Location": []string{"https://media.example.invalid/next"}},
			Body:       io.NopCloser(strings.NewReader("redirect")), Request: request,
		}, nil
	})
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, rt)
	_, err := fetcher.FetchMedia(context.Background(), MediaRequest{
		URL: "https://media.example.invalid/start", DeclaredMIME: "image/png",
	}, io.Discard)
	assertPublicClass(t, err, ClassTooManyRedirects)
	if calls.Load() != MaxNavigationRedirects+1 {
		t.Fatalf("round trips = %d, want initial plus %d redirects", calls.Load(), MaxNavigationRedirects)
	}
}

func TestDNSRejectsNonPublicAnswersBeforeRoundTrip(t *testing.T) {
	tests := []struct {
		name string
		ip   string
	}{
		{name: "IPv4 loopback", ip: "127.0.0.1"},
		{name: "IPv4 private ten", ip: "10.0.0.8"},
		{name: "IPv4 private 172", ip: "172.16.0.8"},
		{name: "IPv4 private 192", ip: "192.168.1.8"},
		{name: "IPv4 link local", ip: "169.254.1.8"},
		{name: "IPv4 unspecified", ip: "0.0.0.0"},
		{name: "IPv6 loopback", ip: "::1"},
		{name: "IPv6 private", ip: "fd00::8"},
		{name: "IPv6 link local", ip: "fe80::8"},
		{name: "IPv6 unspecified", ip: "::"},
		{name: "mapped IPv4 loopback", ip: "::ffff:127.0.0.1"},
		{name: "multicast", ip: "224.0.0.1"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var calls atomic.Int32
			fetcher := NewHTTPMediaFetcherForTest(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
				calls.Add(1)
				return syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG), nil
			}), []net.IPAddr{{IP: net.ParseIP(test.ip)}})
			_, err := fetcher.FetchMedia(context.Background(), MediaRequest{
				URL: "https://media.example.invalid/photo", DeclaredMIME: "image/png",
			}, io.Discard)
			assertPublicClass(t, err, ClassDNSRefused)
			if calls.Load() != 0 {
				t.Fatalf("refused DNS answer reached round tripper %d times", calls.Load())
			}
		})
	}
}

func TestDNSRejectsMixedAndEmptyAnswers(t *testing.T) {
	for _, test := range []struct {
		name    string
		answers []net.IPAddr
	}{
		{name: "empty"},
		{name: "public and private", answers: []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}, {IP: net.ParseIP("192.168.1.1")}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			fetcher := NewHTTPMediaFetcherForTest(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
				t.Fatal("round tripper called for refused DNS answers")
				return nil, errors.New("unreachable")
			}), test.answers)
			_, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/photo", DeclaredMIME: "image/png"}, io.Discard)
			assertPublicClass(t, err, ClassDNSRefused)
		})
	}
}

func TestDNSChangedBetweenValidationAndDialCannotBypass(t *testing.T) {
	var lookups atomic.Int32
	var dials atomic.Int32
	fetcher, err := NewHTTPMediaFetcher(MediaTransportConfig{
		Hosts: []MediaHostPolicy{{Host: "media.example.invalid"}},
		DialContext: func(context.Context, string, string) (net.Conn, error) {
			dials.Add(1)
			return nil, errors.New("dial must not happen")
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	fetcher.lookupIP = func(context.Context, string) ([]net.IPAddr, error) {
		if lookups.Add(1) == 1 {
			return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
		}
		return []net.IPAddr{{IP: net.ParseIP("127.0.0.1")}}, nil
	}
	_, err = fetcher.FetchMedia(context.Background(), MediaRequest{
		URL: "https://media.example.invalid/photo", DeclaredMIME: "image/png",
	}, io.Discard)
	assertPublicClass(t, err, ClassDNSRefused)
	if lookups.Load() < 2 {
		t.Fatalf("DNS lookups = %d, want independent validation and dial lookups", lookups.Load())
	}
	if dials.Load() != 0 {
		t.Fatalf("underlying dialer called %d times for rebinding refusal", dials.Load())
	}
}

func TestDNSDialDestinationRevalidatesImmediatelyBeforeDial(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "169.254.1.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::"} {
		t.Run(ip, func(t *testing.T) {
			var dials atomic.Int32
			fetcher, err := NewHTTPMediaFetcher(MediaTransportConfig{
				Hosts: []MediaHostPolicy{{Host: "media.example.invalid"}},
				DialContext: func(context.Context, string, string) (net.Conn, error) {
					dials.Add(1)
					return nil, errors.New("dial must not happen")
				},
			})
			if err != nil {
				t.Fatal(err)
			}
			fetcher.lookupIP = func(context.Context, string) ([]net.IPAddr, error) {
				return []net.IPAddr{{IP: net.ParseIP(ip)}}, nil
			}
			_, err = fetcher.transport.DialContext(context.Background(), "tcp", "media.example.invalid:443")
			assertPublicClass(t, err, ClassDNSRefused)
			if dials.Load() != 0 {
				t.Fatalf("underlying dialer called %d times for %s", dials.Load(), ip)
			}
		})
	}
}

func newSyntheticHTTPMediaFetcher(t *testing.T, hosts []MediaHostPolicy, rt http.RoundTripper) *HTTPMediaFetcher {
	t.Helper()
	return NewHTTPMediaFetcherForTest(t, hosts, rt, []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}})
}

func NewHTTPMediaFetcherForTest(t *testing.T, hosts []MediaHostPolicy, rt http.RoundTripper, answers []net.IPAddr) *HTTPMediaFetcher {
	t.Helper()
	fetcher, err := NewHTTPMediaFetcher(MediaTransportConfig{
		Hosts:                 hosts,
		ResponseHeaderTimeout: 17 * time.Second,
		ReadTimeout:           19 * time.Second,
		roundTripper:          rt,
		lookupIP: func(context.Context, string) ([]net.IPAddr, error) {
			return append([]net.IPAddr(nil), answers...), nil
		},
	})
	if err != nil {
		t.Fatalf("construct media fetcher: %v", err)
	}
	return fetcher
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (function roundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return function(request)
}

type failingReader struct {
	prefix []byte
	err    error
}

func (reader *failingReader) Read(buffer []byte) (int, error) {
	if len(reader.prefix) != 0 {
		count := copy(buffer, reader.prefix)
		reader.prefix = reader.prefix[count:]
		return count, nil
	}
	return 0, reader.err
}

func TestTransportErrorsDoNotLeakPrivateURL(t *testing.T) {
	const privateURL = "https://user:secret@media.example.invalid/private/photo"
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
		return nil, errors.New("private round trip failure")
	}))
	_, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: privateURL, DeclaredMIME: "image/png"}, io.Discard)
	if err == nil || strings.Contains(err.Error(), privateURL) || strings.Contains(err.Error(), "secret") {
		t.Fatalf("private URL or credentials leaked in error: %v", err)
	}
}

func TestTransportAcceptedBodyIsNotBufferCopy(t *testing.T) {
	// A read error after the validated prefix must be surfaced rather than
	// mistaken for a complete buffered response.
	fetcher := newSyntheticHTTPMediaFetcher(t, []MediaHostPolicy{{Host: "media.example.invalid"}}, roundTripFunc(func(request *http.Request) (*http.Response, error) {
		response := syntheticMediaResponse(request, http.StatusOK, "image/png", testPNG)
		response.ContentLength = -1
		response.Body = io.NopCloser(&failingReader{prefix: bytes.Clone(testPNG[:32]), err: io.ErrUnexpectedEOF})
		return response, nil
	}))
	result, err := fetcher.FetchMedia(context.Background(), MediaRequest{URL: "https://media.example.invalid/photo", DeclaredMIME: "image/png"}, io.Discard)
	assertPublicClass(t, err, ClassBodyUnavailable)
	if result != (MediaResult{}) {
		t.Fatalf("read error result = %+v, want zero", result)
	}
}
