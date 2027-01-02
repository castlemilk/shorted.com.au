package influence

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// Every GrantConnect request sends the browser headers, the form's first GET included.
func TestGrantConnectFormSendsBrowserHeaders(t *testing.T) {
	var got http.Header
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got == nil {
			got = r.Header.Clone()
		}
		w.WriteHeader(http.StatusForbidden)
	}))
	defer srv.Close()

	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	_, _, _, err := prepareGrantConnectDownload(context.Background(), srv.Client(), srv.URL, start, start.AddDate(0, 1, -1))
	if err == nil {
		t.Fatal("want the 403 reported as an error")
	}
	var shutdownErr *grantConnectPlannedShutdownError
	if errors.As(err, &shutdownErr) {
		t.Fatalf("plain 403 must not be misclassified as planned shutdown: %v", err)
	}
	if got.Get("User-Agent") != grantConnectUA {
		t.Errorf("User-Agent = %q", got.Get("User-Agent"))
	}
	if got.Get("Accept-Language") == "" {
		t.Error("Accept-Language not sent")
	}
	if got.Get("Accept") != grantConnectHTMLAccept {
		t.Errorf("Accept = %q", got.Get("Accept"))
	}
}

func TestGrantConnectDetectsPlannedShutdownWithoutRetries(t *testing.T) {
	stubGrantConnectDelays(t)
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		w.Header().Set("Content-Type", "text/html")
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`<!DOCTYPE html><html><head><title>Planned Shutdown</title></head><body>
<h1><b>GrantConnect</b> Planned Shutdown</h1>
<p>The Department of Finance is taking proactive steps to protect its digital services over the Christmas and New Year shutdown period.</p>
<p>As a precautionary measure, some Finance systems, including AusTender, GrantConnect, Supplier Portal and CRIIS will be offline from</p>
<p><b>5pm Thursday 24 December 2026 until 5pm Sunday 3 January 2027 AEDT</b></p>
</body></html>`))
	}))
	defer srv.Close()

	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC)
	_, _, err := collectGrantConnectRange(context.Background(), srv.URL, start, end, 0)
	if err == nil {
		t.Fatal("expected planned shutdown error")
	}
	var shutdownErr *grantConnectPlannedShutdownError
	if !errors.As(err, &shutdownErr) {
		t.Fatalf("error = %v, want *grantConnectPlannedShutdownError", err)
	}
	if !strings.Contains(shutdownErr.Window, "3 January 2027") {
		t.Errorf("shutdown window = %q, want reopen date extracted", shutdownErr.Window)
	}
	if got := hits.Load(); got != 1 {
		t.Errorf("HTTP attempts = %d, want 1 (must not retry against a planned shutdown)", got)
	}
}
