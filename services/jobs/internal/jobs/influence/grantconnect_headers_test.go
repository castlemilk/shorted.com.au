package influence

import (
	"context"
	"net/http"
	"net/http/httptest"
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
