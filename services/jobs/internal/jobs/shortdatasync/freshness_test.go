package shortdatasync

// freshness_test.go covers the two ways a sync that wrote nothing now fails:
// an unreadable ASIC index, and short data older than ASIC's lag explains.

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func isoDay(s string) time.Time {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return t
}

func TestWeekdaysBetween(t *testing.T) {
	for _, tc := range []struct {
		from, to string
		want     int
	}{
		{"2026-12-16", "2026-12-16", 0},
		{"2026-12-16", "2026-12-15", 0},
		{"2026-12-18", "2026-12-21", 1}, // Fri to Mon skips the weekend
		{"2026-12-16", "2026-12-22", 4}, // a normal ASIC lag
		{"2026-12-16", "2026-12-25", 7},
		{"2026-12-16", "2026-12-29", 9},
	} {
		if got := weekdaysBetween(isoDay(tc.from), isoDay(tc.to)); got != tc.want {
			t.Errorf("weekdaysBetween(%s, %s) = %d, want %d", tc.from, tc.to, got, tc.want)
		}
	}
}

func TestStaleError(t *testing.T) {
	// Four weekdays behind is ASIC's normal lag; eight covers the Christmas
	// and New Year holidays.
	if err := staleError(isoDay("2026-12-16"), isoDay("2026-12-22")); err != nil {
		t.Errorf("normal lag: want no error, got %v", err)
	}
	if err := staleError(isoDay("2026-12-24"), isoDay("2027-01-05")); err != nil {
		t.Errorf("holiday lag (8 weekdays): want no error, got %v", err)
	}
	err := staleError(isoDay("2026-12-16"), isoDay("2026-12-29"))
	if err == nil || !strings.Contains(err.Error(), "2026-12-16") {
		t.Fatalf("ten days stale: want an error naming the date, got %v", err)
	}
}

func TestASICRequestsSendBrowserHeaders(t *testing.T) {
	var gotUA, gotAccept string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotUA, gotAccept = r.UserAgent(), r.Header.Get("Accept")
		if strings.HasPrefix(gotUA, "Go-http-client") {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		_, _ = w.Write([]byte("a,b\n"))
	}))
	defer srv.Close()

	if _, err := downloadFile(context.Background(), srv.Client(), srv.URL); err != nil {
		t.Fatalf("downloadFile: %v", err)
	}
	if gotUA != asicUserAgent {
		t.Errorf("User-Agent = %q, want the browser agent", gotUA)
	}
	if !strings.Contains(gotAccept, "text/csv") {
		t.Errorf("Accept = %q, want text/csv", gotAccept)
	}
}

func TestIndexUnavailableErrorUnwraps(t *testing.T) {
	cause := errors.New("asic index: unexpected status 403")
	var err error = &indexUnavailableError{err: cause}
	var noIndex *indexUnavailableError
	if !errors.As(err, &noIndex) || !errors.Is(err, cause) {
		t.Fatalf("indexUnavailableError must match errors.As and unwrap to its cause")
	}
}
