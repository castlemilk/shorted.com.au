package influence

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAPHFetchDownloadURLUsesUnblockedMediaCDN(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{
			"https://www.aph.gov.au/-/media/03_Senators_and_Members/32_Members/Register/48p/AB/Albanese_48P.pdf",
			"https://static.aph.gov.au/-/media/03_Senators_and_Members/32_Members/Register/48p/AB/Albanese_48P.pdf",
		},
		{
			"https://aph.gov.au/-/media/ABC123.ashx",
			"https://static.aph.gov.au/-/media/ABC123.ashx",
		},
		{
			"https://www.aph.gov.au/-/media/x/y.pdf?rev=123",
			"https://static.aph.gov.au/-/media/x/y.pdf?rev=123",
		},
		{
			"https://interests-register-api-public.aph.gov.au/api/members/316915/statement/48",
			"https://interests-register-api-public.aph.gov.au/api/members/316915/statement/48",
		},
		{
			"https://static.aph.gov.au/-/media/x/y.pdf",
			"https://static.aph.gov.au/-/media/x/y.pdf",
		},
		{
			// Non-media pages keep canonical host (never downloaded as PDFs, and never mis-routed).
			"https://www.aph.gov.au/Senators_and_Members/Members/Register",
			"https://www.aph.gov.au/Senators_and_Members/Members/Register",
		},
	}
	for _, tc := range cases {
		if got := aphFetchDownloadURL(tc.in); got != tc.want {
			t.Errorf("aphFetchDownloadURL(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestFetchAPHPageUsesInjectedClientForNonAPHWebHosts(t *testing.T) {
	hits := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if ua := r.Header.Get("User-Agent"); ua != registerUserAgent {
			t.Errorf("User-Agent = %q, want collector identity %q", ua, registerUserAgent)
		}
		_, _ = w.Write([]byte("<html><body><table><tr><td>x</td></tr></table></body></html>"))
	}))
	defer srv.Close()

	doc, err := fetchAPHPage(t.Context(), srv.Client(), srv.URL+"/page")
	if err != nil {
		t.Fatalf("fetchAPHPage: %v", err)
	}
	if hits != 1 || doc.Find("table").Length() != 1 {
		t.Fatalf("hits=%d table=%d, want 1 hit and 1 table via injected client", hits, doc.Find("table").Length())
	}
}

func TestIsAPHWebHTMLPageOnlyMatchesAPHWebOrigin(t *testing.T) {
	cases := map[string]bool{
		"https://www.aph.gov.au/Senators_and_Members/Members/Register":                true,
		"http://aph.gov.au/Senators_and_Members/Members/Register":                     true,
		"https://static.aph.gov.au/-/media/x/y.pdf":                                   false,
		"https://interests-register-api-public.aph.gov.au/api/members/1/statement/48": false,
		"http://127.0.0.1:8080/page":                                                  false,
		":bad":                                                                        false,
	}
	for in, want := range cases {
		if got := isAPHWebHTMLPage(in); got != want {
			t.Errorf("isAPHWebHTMLPage(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestDiscoverOnlyModeNeverFetchesOrLoads(t *testing.T) {
	// The scheduled VKE CronJob runs `-mode register-discover` weekly. Pin that
	// it can never pull PDFs or invoke register-load (which purges statements
	// whose extract_status <> 'extracted').
	src := aecJobSource(t)
	cases := modeSwitchCases(t, src)
	body, ok := cases["register-discover"]
	if !ok {
		t.Fatal(`-mode register-discover is not wired in job.go`)
	}
	if !strings.Contains(body, "runRegisterDiscover") {
		t.Errorf("register-discover does not run discovery: %q", body)
	}
	if strings.Contains(body, "runRegisterFetch") || strings.Contains(body, "runRegisterLoad") {
		t.Errorf("register-discover must never fetch PDFs or load/purge statements: %q", body)
	}
	allBody := cases["all"]
	if strings.Contains(allBody, "runRegisterDiscover") || strings.Contains(allBody, "runRegisterFetch") || strings.Contains(allBody, "runRegisterLoad") {
		t.Error("register modes must stay out of -mode all")
	}
}

// TestLiveAPHDiscoverAndFetchSmoke exercises the real APH listing discovery
// (stealth native HTML) and real PDF fetch (static CDN + statement API host,
// plain collector identity, zero 403s). Gated behind RUN_LIVE=1, no DB writes.
func TestLiveAPHDiscoverAndFetchSmoke(t *testing.T) {
	if os.Getenv("RUN_LIVE") != "1" {
		t.Skip("set RUN_LIVE=1 to hit live APH endpoints")
	}
	t.Setenv("REGISTER_CACHE_DIR", t.TempDir())

	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()

	client := newAPHClient()
	house, err := discoverHouseRegisterDocuments(ctx, client)
	if err != nil {
		t.Fatalf("live house discover: %v", err)
	}
	if len(house) < 500 {
		t.Fatalf("house discover returned %d documents, want >=500", len(house))
	}
	senate, err := discoverSenateRegisterVolumes(ctx, client)
	if err != nil {
		t.Fatalf("live senate discover: %v", err)
	}
	if len(senate) < 10 {
		t.Fatalf("senate discover returned %d documents, want >=10", len(senate))
	}
	t.Logf("live APH discovery: %d house docs, %d senate docs", len(house), len(senate))

	sink, err := newLocalSink(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	// 1. One API-host statement PDF (canonical source_url on interests-register-api-public).
	var apiDoc, mediaDoc *RegisterDocument
	for i := range house {
		d := &house[i]
		if apiDoc == nil && strings.HasPrefix(d.SourceURL, "https://interests-register-api-public.aph.gov.au/") {
			apiDoc = d
		}
		if mediaDoc == nil && strings.HasPrefix(d.SourceURL, "https://www.aph.gov.au/-/media/") {
			mediaDoc = d
		}
	}
	if apiDoc == nil || mediaDoc == nil {
		t.Fatalf("expected both API and media PDF links on live listing (api=%v media=%v)", apiDoc != nil, mediaDoc != nil)
	}
	for _, d := range []*RegisterDocument{apiDoc, mediaDoc} {
		res, err := fetchRegisterDocument(ctx, client, PendingDocument{SourceURL: d.SourceURL}, sink)
		if err != nil {
			t.Fatalf("live PDF fetch for %s: %v", d.SourceURL, err)
		}
		if res.HTTPStatus != http.StatusOK || res.ByteSize == 0 {
			t.Fatalf("fetch %s: status=%d bytes=%d", d.SourceURL, res.HTTPStatus, res.ByteSize)
		}
		t.Logf("fetched %s via %s: %d bytes, sha=%.12s", d.SourceURL, aphFetchDownloadURL(d.SourceURL), res.ByteSize, res.SHA256)
		// Prove file is on local sink and named by sha (no .tmp left behind).
		if _, err := os.Stat(filepath.Join(sink.(*localSink).dir, res.SHA256+".pdf")); err != nil {
			t.Fatalf("sink file missing: %v", err)
		}
	}
}
