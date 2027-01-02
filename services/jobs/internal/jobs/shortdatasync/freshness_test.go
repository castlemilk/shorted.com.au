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

func TestTradingDaysBetween(t *testing.T) {
	for _, tc := range []struct {
		from, to string
		want     int
	}{
		{"2026-12-16", "2026-12-16", 0},
		{"2026-12-16", "2026-12-15", 0},
		{"2026-12-18", "2026-12-21", 1}, // Fri to Mon skips the weekend
		{"2026-12-16", "2026-12-22", 4}, // normal ASIC T+4 lag
		{"2026-12-21", "2027-01-01", 6}, // skips Dec 25, Dec 28 (observed), Jan 1
		{"2026-12-24", "2027-01-05", 5}, // Dec 29, 30, 31, Jan 4, Jan 5
		{"2026-12-16", "2026-12-29", 7}, // 7 trading days (past 6-day ceiling)
	} {
		if got := tradingDaysBetween(isoDay(tc.from), isoDay(tc.to)); got != tc.want {
			t.Errorf("tradingDaysBetween(%s, %s) = %d, want %d", tc.from, tc.to, got, tc.want)
		}
	}
}

func TestStaleError(t *testing.T) {
	// Four trading days behind is ASIC's normal T+4 lag; six leaves two trading
	// days of slack across holiday clusters (matching shorts-data-freshness.mjs).
	if err := staleError(isoDay("2026-12-16"), isoDay("2026-12-22")); err != nil {
		t.Errorf("normal lag: want no error, got %v", err)
	}
	if err := staleError(isoDay("2026-12-24"), isoDay("2027-01-05")); err != nil {
		t.Errorf("holiday lag (5 trading days): want no error, got %v", err)
	}
	if err := staleError(isoDay("2026-12-21"), isoDay("2027-01-01")); err != nil {
		t.Errorf("Christmas/New Year boundary (6 trading days): want no error, got %v", err)
	}
	err := staleError(isoDay("2026-12-16"), isoDay("2026-12-29"))
	if err == nil || !strings.Contains(err.Error(), "2026-12-16") || !strings.Contains(err.Error(), "7 trading days") {
		t.Fatalf("seven trading days stale: want an error naming the date and trading days, got %v", err)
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

func TestDiscoverSyncFilesFindsUnindexedPublishedCSVs(t *testing.T) {
	var probedPaths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/short-selling-data.json" {
			// Frozen index stopping at 2026-12-21 (real late-Dec 2026 failure mode).
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"date":20261221,"version":"001"},{"date":20261218,"version":"001"}]`))
			return
		}
		probedPaths = append(probedPaths, r.Method+" "+r.URL.Path)
		switch r.URL.Path {
		case "/RR20261222-001-SSDailyAggShortPos.csv", "/RR20261223-001-SSDailyAggShortPos.csv":
			w.Header().Set("Content-Type", "text/csv")
			w.WriteHeader(http.StatusOK)
		default:
			w.Header().Set("Content-Type", "text/html")
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	files, err := discoverSyncFiles(
		context.Background(),
		srv.Client(),
		srv.URL+"/short-selling-data.json",
		srv.URL+"/",
		isoDay("2026-12-22"),
		isoDay("2027-01-01"),
		true,
	)
	if err != nil {
		t.Fatalf("discoverSyncFiles: %v", err)
	}
	if len(files) != 2 || files[0].Date != 20261223 || files[1].Date != 20261222 {
		t.Fatalf("files = %+v, want [20261223, 20261222]", files)
	}
	// Holidays (Dec 25, Dec 28, Jan 1) and weekends must never be probed.
	for _, p := range probedPaths {
		if strings.Contains(p, "20261225") || strings.Contains(p, "20261228") || strings.Contains(p, "20270101") {
			t.Errorf("probed ASX holiday %q", p)
		}
	}
}

func TestDiscoverSyncFilesFallsBackWhenIndexReturns403(t *testing.T) {
	t.Run("discovers published CSVs despite 403 index", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/short-selling-data.json" {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			if r.URL.Path == "/RR20261222-001-SSDailyAggShortPos.csv" {
				w.Header().Set("Content-Type", "text/csv")
				w.WriteHeader(http.StatusOK)
				return
			}
			w.WriteHeader(http.StatusNotFound)
		}))
		defer srv.Close()

		files, err := discoverSyncFiles(context.Background(), srv.Client(),
			srv.URL+"/short-selling-data.json", srv.URL+"/",
			isoDay("2026-12-22"), isoDay("2026-12-24"), true)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if len(files) != 1 || files[0].Date != 20261222 {
			t.Fatalf("files = %+v, want [20261222]", files)
		}
	})

	t.Run("403 index with clean 404 probes on populated table returns empty without error", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/short-selling-data.json" {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			w.WriteHeader(http.StatusNotFound)
		}))
		defer srv.Close()

		files, err := discoverSyncFiles(context.Background(), srv.Client(),
			srv.URL+"/short-selling-data.json", srv.URL+"/",
			isoDay("2026-12-24"), isoDay("2026-12-29"), true)
		if err != nil {
			t.Fatalf("want nil error (freshness gate owns staleness), got %v", err)
		}
		if len(files) != 0 {
			t.Fatalf("want 0 files, got %+v", files)
		}
	})

	t.Run("403 index with 403 CSV probes returns indexUnavailableError", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusForbidden)
		}))
		defer srv.Close()

		_, err := discoverSyncFiles(context.Background(), srv.Client(),
			srv.URL+"/short-selling-data.json", srv.URL+"/",
			isoDay("2026-12-22"), isoDay("2026-12-24"), true)
		var noIndex *indexUnavailableError
		if !errors.As(err, &noIndex) {
			t.Fatalf("want indexUnavailableError when both index and CSVs return 403, got %v", err)
		}
	})

	t.Run("403 index on empty table returns indexUnavailableError", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/short-selling-data.json" {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			w.WriteHeader(http.StatusNotFound)
		}))
		defer srv.Close()

		_, err := discoverSyncFiles(context.Background(), srv.Client(),
			srv.URL+"/short-selling-data.json", srv.URL+"/",
			isoDay("2026-12-24"), isoDay("2026-12-29"), false)
		var noIndex *indexUnavailableError
		if !errors.As(err, &noIndex) {
			t.Fatalf("want indexUnavailableError on empty-table initial load, got %v", err)
		}
	})
}

func TestProbeFileExistsFallbackOn405AndRejectsHTML(t *testing.T) {
	t.Run("405 HEAD falls back to ranged GET", func(t *testing.T) {
		var methods []string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			methods = append(methods, r.Method)
			if r.Method == http.MethodHead {
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			w.Header().Set("Content-Type", "text/csv")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write([]byte("Product,Product Code\n"))
		}))
		defer srv.Close()

		ok, err := probeFileExists(context.Background(), srv.Client(), srv.URL+"/RR20261222-001-SSDailyAggShortPos.csv")
		if err != nil || !ok {
			t.Fatalf("probeFileExists = (%v, %v), want (true, nil)", ok, err)
		}
		if len(methods) != 2 || methods[0] != http.MethodHead || methods[1] != http.MethodGet {
			t.Fatalf("methods = %v, want [HEAD GET]", methods)
		}
	})

	t.Run("soft-200 HTML page is not treated as a CSV", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		ok, err := probeFileExists(context.Background(), srv.Client(), srv.URL+"/RR20261224-001-SSDailyAggShortPos.csv")
		if err != nil || ok {
			t.Fatalf("probeFileExists = (%v, %v), want (false, nil)", ok, err)
		}
	})
}

func TestFinalizeSyncStatusMarksFailureOnRunError(t *testing.T) {
	db := &fakeDB{}
	rec := newRecorder(&pgStore{db: db}, "run-stale")

	finalizeSyncStatus(context.Background(), rec, 0, errors.New("short data is stale: newest 2026-12-21"))
	if len(db.calls) != 1 {
		t.Fatalf("exec calls = %d, want 1", len(db.calls))
	}
	if !strings.Contains(db.calls[0].SQL, "status = 'failed'") {
		t.Errorf("want failed status update on run error, got SQL: %s", db.calls[0].SQL)
	}
	if got := db.calls[0].Args[1]; got != "short data is stale: newest 2026-12-21" {
		t.Errorf("error_message arg = %v, want staleness error", got)
	}

	db2 := &fakeDB{}
	rec2 := newRecorder(&pgStore{db: db2}, "run-ok")
	finalizeSyncStatus(context.Background(), rec2, 749, nil)
	if len(db2.calls) != 1 || !strings.Contains(db2.calls[0].SQL, "status = $2") {
		t.Fatalf("expected Complete update on nil runErr, got %+v", db2.calls)
	}
	if got := db2.calls[0].Args[1]; got != statusCompleted {
		t.Errorf("status arg = %v, want %q", got, statusCompleted)
	}
}
