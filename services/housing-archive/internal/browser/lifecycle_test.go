package browser

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	_ "github.com/mattn/go-sqlite3"
)

type lifecycleTestLock struct {
	acquired int
	released int
	owned    bool
}

func (lock *lifecycleTestLock) Acquire(context.Context) error {
	lock.acquired++
	lock.owned = true
	return nil
}

func (lock *lifecycleTestLock) Release() error {
	lock.released++
	lock.owned = false
	return nil
}

type fakeDedicatedLifecycle struct {
	mu                    sync.Mutex
	profileDir            string
	lock                  *lifecycleTestLock
	running               bool
	closeStops            bool
	processErr            error
	cdp                   DedicatedCDPInspection
	closeCalls            int
	signalCalls           []int
	processCalls          int
	stopAfterProcessCalls int
}

func (fake *fakeDedicatedLifecycle) inspectors() DedicatedPurgeInspectors {
	return DedicatedPurgeInspectors{
		Profile: func(_ context.Context, path string) (ProfileInspection, error) {
			return ProfileInspection{Found: true, ExactPath: path, OwnerPID: 42, Dedicated: true}, nil
		},
		Processes: func(context.Context) ([]DedicatedProcess, error) {
			fake.mu.Lock()
			defer fake.mu.Unlock()
			fake.processCalls++
			if fake.stopAfterProcessCalls > 0 && fake.processCalls >= fake.stopAfterProcessCalls {
				fake.running = false
			}
			if fake.processErr != nil {
				return nil, fake.processErr
			}
			if !fake.running {
				return nil, nil
			}
			return []DedicatedProcess{{
				PID: 42, ExecutablePath: nativeMacOSChromePath, ProfileDir: fake.profileDir, Main: true,
			}}, nil
		},
		CDP: func(context.Context) (DedicatedCDPInspection, error) {
			fake.mu.Lock()
			defer fake.mu.Unlock()
			if !fake.running {
				return DedicatedCDPInspection{}, nil
			}
			inspection := fake.cdp
			if inspection.Browser == "" {
				inspection = DedicatedCDPInspection{
					Running: true, Loopback: true, Browser: "Chrome/ synthetic",
					ProfileDir: fake.profileDir, OwnerPID: 42,
				}
			}
			return inspection, nil
		},
		CloseCDP: func(context.Context) error {
			fake.mu.Lock()
			defer fake.mu.Unlock()
			if !fake.lock.owned {
				return errors.New("CDP close without archive lock")
			}
			fake.closeCalls++
			if fake.closeStops && fake.stopAfterProcessCalls == 0 {
				fake.running = false
			}
			return nil
		},
		Signal: func(_ context.Context, pid int) error {
			fake.mu.Lock()
			defer fake.mu.Unlock()
			if !fake.lock.owned {
				return errors.New("process signal without archive lock")
			}
			fake.signalCalls = append(fake.signalCalls, pid)
			fake.running = false
			return nil
		},
	}
}

func TestDedicatedPurgeStopsExactChromeAndPurgesOnlyCrawlState(t *testing.T) {
	profile := newDedicatedPurgeProfile(t)
	lock := &lifecycleTestLock{}
	fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, running: true, closeStops: true}
	var output bytes.Buffer
	summary, err := PurgeDedicated(context.Background(), DedicatedPurgeRequest{
		ProfileDir: profile, SourceHosts: []string{"source.invalid"}, CDNHosts: []string{"cdn.invalid"},
		Lock: lock, Inspectors: fake.inspectors(), Writer: &output,
	})
	if err != nil {
		t.Fatalf("PurgeDedicated: %v", err)
	}
	if summary.CacheDirectories != 2 || summary.HistoryVisits != 3 || summary.HistoryURLs != 2 {
		t.Fatalf("purge summary = %+v, want 2 cache dirs, 3 visits, 2 URLs", summary)
	}
	if fake.closeCalls != 1 || len(fake.signalCalls) != 0 {
		t.Fatalf("CDP close/signals = %d/%v, want one validated close and no process signal", fake.closeCalls, fake.signalCalls)
	}
	if lock.acquired != 1 || lock.released != 1 {
		t.Fatalf("lock acquire/release = %d/%d, want 1/1", lock.acquired, lock.released)
	}
	for _, relative := range []string{"Default/Cache", "GPUCache"} {
		if _, err := os.Lstat(filepath.Join(profile, filepath.FromSlash(relative))); !os.IsNotExist(err) {
			t.Fatalf("allowlisted cache %q survives: %v", relative, err)
		}
	}
	for _, relative := range []string{"Default/Network/Cookies", "Preferences", "Local State"} {
		if _, err := os.Stat(filepath.Join(profile, filepath.FromSlash(relative))); err != nil {
			t.Fatalf("non-cache browser state %q was touched: %v", relative, err)
		}
	}
	assertDedicatedHistoryRows(t, profile, map[string]int{
		"https://other.invalid/keep":               1,
		"https://cdn.invalid.evil.invalid/keep":    1,
		"https://source.invalid.evil.invalid/keep": 1,
		"https://cdn.invalid:443/keep":             1,
	})
	if strings.Contains(output.String(), "source.invalid") || strings.Contains(output.String(), profile) {
		t.Fatalf("purge log contains a host or profile path: %q", output.String())
	}
	if output.String() != "cache_directories=2 history_visits=3 history_urls=2\n" {
		t.Fatalf("purge log = %q", output.String())
	}
}

func TestDedicatedPurgeAlreadyStoppedUsesNoLaunchOrSignal(t *testing.T) {
	profile := newDedicatedPurgeProfile(t)
	lock := &lifecycleTestLock{}
	fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, closeStops: true}
	if _, err := PurgeDedicated(context.Background(), DedicatedPurgeRequest{
		ProfileDir: profile, SourceHosts: []string{"source.invalid"}, Lock: lock, Inspectors: fake.inspectors(),
	}); err != nil {
		t.Fatalf("PurgeDedicated stopped profile: %v", err)
	}
	if fake.closeCalls != 0 || len(fake.signalCalls) != 0 {
		t.Fatalf("stopped profile received close/signals: %d/%v", fake.closeCalls, fake.signalCalls)
	}
}

func TestDedicatedPurgeFallsBackOnlyToExactMainProcess(t *testing.T) {
	profile := newDedicatedPurgeProfile(t)
	lock := &lifecycleTestLock{}
	fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, running: true, closeStops: true}
	// A dedicated process without a CDP listener can be stopped only by its
	// exact, already matched main PID. No process discovery or launch fallback exists.
	fake.cdp = DedicatedCDPInspection{Running: false}
	// The fake derives a running CDP response while running, so use inspectors
	// with an explicit stopped CDP inspector for this fallback case.
	inspectors := fake.inspectors()
	inspectors.CDP = func(context.Context) (DedicatedCDPInspection, error) {
		return DedicatedCDPInspection{}, nil
	}
	if _, err := PurgeDedicated(context.Background(), DedicatedPurgeRequest{
		ProfileDir: profile, SourceHosts: []string{"source.invalid"}, Lock: lock, Inspectors: inspectors,
	}); err != nil {
		t.Fatalf("PurgeDedicated exact process fallback: %v", err)
	}
	if fake.closeCalls != 0 || len(fake.signalCalls) != 1 || fake.signalCalls[0] != 42 {
		t.Fatalf("close/signals = %d/%v, want only exact PID 42", fake.closeCalls, fake.signalCalls)
	}
}

func TestDedicatedPurgeWaitsForDelayedGracefulExit(t *testing.T) {
	profile := newDedicatedPurgeProfile(t)
	lock := &lifecycleTestLock{}
	fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, running: true, closeStops: true, stopAfterProcessCalls: 3}
	started := time.Now()
	_, err := PurgeDedicated(context.Background(), DedicatedPurgeRequest{
		ProfileDir: profile, SourceHosts: []string{"source.invalid"}, Lock: lock, Inspectors: fake.inspectors(),
		StopTimeout: 250 * time.Millisecond, PollInterval: time.Millisecond,
	})
	if err != nil {
		t.Fatalf("PurgeDedicated delayed exit: %v", err)
	}
	if fake.processCalls < 3 || fake.closeCalls != 1 || len(fake.signalCalls) != 0 {
		t.Fatalf("delayed-exit process/close/signals = %d/%d/%v", fake.processCalls, fake.closeCalls, fake.signalCalls)
	}
	if elapsed := time.Since(started); elapsed < time.Millisecond {
		t.Fatalf("delayed exit returned without a polling delay: %s", elapsed)
	}
	if _, err := os.Lstat(filepath.Join(profile, "Default", "Cache")); !os.IsNotExist(err) {
		t.Fatalf("cache was not pruned after delayed stopped confirmation: %v", err)
	}
}

func TestDedicatedPurgeNeverExitingTimesOutWithoutSignalOrPurge(t *testing.T) {
	profile := newDedicatedPurgeProfile(t)
	lock := &lifecycleTestLock{}
	fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, running: true, closeStops: false}
	started := time.Now()
	_, err := PurgeDedicated(context.Background(), DedicatedPurgeRequest{
		ProfileDir: profile, SourceHosts: []string{"source.invalid"}, Lock: lock, Inspectors: fake.inspectors(),
		StopTimeout: 20 * time.Millisecond, PollInterval: time.Millisecond,
	})
	if !errors.Is(err, ErrDedicatedPurgeRefused) || !errors.Is(err, ErrDedicatedPurgeTimeout) {
		t.Fatalf("never-exiting error = %v, want closed refusal and timeout", err)
	}
	if elapsed := time.Since(started); elapsed > time.Second {
		t.Fatalf("never-exiting stop exceeded bounded wait: %s", elapsed)
	}
	if fake.closeCalls != 1 || len(fake.signalCalls) != 0 {
		t.Fatalf("never-exiting close/signals = %d/%v", fake.closeCalls, fake.signalCalls)
	}
	if _, statErr := os.Stat(filepath.Join(profile, "Default", "Cache")); statErr != nil {
		t.Fatalf("never-exiting profile cache was pruned: %v", statErr)
	}
	assertDedicatedHistoryRows(t, profile, map[string]int{
		"https://source.invalid/listing/1":         2,
		"https://cdn.invalid/photo.jpg":            1,
		"https://other.invalid/keep":               1,
		"https://cdn.invalid.evil.invalid/keep":    1,
		"https://source.invalid.evil.invalid/keep": 1,
		"https://cdn.invalid:443/keep":             1,
	})
}

func TestDedicatedPurgeNeverExitingForeignProcessGetsNoCloseOrSignal(t *testing.T) {
	profile := newDedicatedPurgeProfile(t)
	lock := &lifecycleTestLock{}
	fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, running: true, closeStops: false}
	fake.cdp = DedicatedCDPInspection{
		Running: true, Loopback: true, Browser: "Chrome/ synthetic", ProfileDir: "/foreign/profile", OwnerPID: 99,
	}
	_, err := PurgeDedicated(context.Background(), DedicatedPurgeRequest{
		ProfileDir: profile, SourceHosts: []string{"source.invalid"}, Lock: lock, Inspectors: fake.inspectors(),
		StopTimeout: 20 * time.Millisecond, PollInterval: time.Millisecond,
	})
	if !errors.Is(err, ErrDedicatedPurgeRefused) {
		t.Fatalf("foreign never-exiting error = %v", err)
	}
	if fake.closeCalls != 0 || len(fake.signalCalls) != 0 {
		t.Fatalf("foreign process received close/signals: %d/%v", fake.closeCalls, fake.signalCalls)
	}
	if _, statErr := os.Stat(filepath.Join(profile, "Default", "Cache")); statErr != nil {
		t.Fatalf("foreign-running profile cache was pruned: %v", statErr)
	}
}

func TestDedicatedPurgeRefusesUnsafePersonalForeignAndUnknownProfiles(t *testing.T) {
	for _, test := range []struct {
		name      string
		configure func(t *testing.T, profile string, fake *fakeDedicatedLifecycle) string
		wantClose int
	}{
		{
			name: "symlink profile",
			configure: func(t *testing.T, profile string, fake *fakeDedicatedLifecycle) string {
				t.Helper()
				parent := t.TempDir()
				link := filepath.Join(parent, "dedicated-link")
				if err := os.Symlink(profile, link); err != nil {
					t.Fatal(err)
				}
				return link
			},
		},
		{
			name: "personal profile",
			configure: func(t *testing.T, _ string, fake *fakeDedicatedLifecycle) string {
				t.Helper()
				personal := filepath.Join(t.TempDir(), "Library", "Application Support", "Google", "Chrome", "Default")
				if err := os.MkdirAll(personal, 0o700); err != nil {
					t.Fatal(err)
				}
				fake.profileDir = personal
				return personal
			},
		},
		{
			name: "foreign CDP owner",
			configure: func(_ *testing.T, _ string, fake *fakeDedicatedLifecycle) string {
				fake.cdp = DedicatedCDPInspection{
					Running: true, Loopback: true, Browser: "Chrome/ synthetic", ProfileDir: "/foreign/profile", OwnerPID: 99,
				}
				return fake.profileDir
			},
		},
		{
			name: "unknown process inspection",
			configure: func(_ *testing.T, _ string, fake *fakeDedicatedLifecycle) string {
				fake.processErr = ErrProcessUnknown
				return fake.profileDir
			},
		},
		{
			name: "chrome still running after close",
			configure: func(_ *testing.T, _ string, fake *fakeDedicatedLifecycle) string {
				fake.closeStops = false
				return fake.profileDir
			},
			wantClose: 1,
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			profile := newDedicatedPurgeProfile(t)
			lock := &lifecycleTestLock{}
			fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, running: true, closeStops: true}
			requestedProfile := test.configure(t, profile, fake)
			_, err := PurgeDedicated(context.Background(), DedicatedPurgeRequest{
				ProfileDir: requestedProfile, SourceHosts: []string{"source.invalid"}, CDNHosts: []string{"cdn.invalid"},
				Lock: lock, Inspectors: fake.inspectors(), StopTimeout: 20 * time.Millisecond, PollInterval: time.Millisecond,
			})
			if !errors.Is(err, ErrDedicatedPurgeRefused) {
				t.Fatalf("PurgeDedicated error = %v, want ErrDedicatedPurgeRefused", err)
			}
			if fake.closeCalls != test.wantClose || len(fake.signalCalls) != 0 {
				t.Fatalf("unsafe close/signals = %d/%v", fake.closeCalls, fake.signalCalls)
			}
			if _, statErr := os.Stat(filepath.Join(profile, "Default", "Cache")); statErr != nil {
				t.Fatalf("refusal pruned dedicated cache: %v", statErr)
			}
			assertDedicatedHistoryRows(t, profile, map[string]int{
				"https://source.invalid/listing/1":         2,
				"https://cdn.invalid/photo.jpg":            1,
				"https://other.invalid/keep":               1,
				"https://cdn.invalid.evil.invalid/keep":    1,
				"https://source.invalid.evil.invalid/keep": 1,
				"https://cdn.invalid:443/keep":             1,
			})
		})
	}
}

func TestDedicatedPurgeRefusesSymlinkedCacheWithoutFollowingIt(t *testing.T) {
	profile := newDedicatedPurgeProfile(t)
	foreign := t.TempDir()
	foreignFile := filepath.Join(foreign, "keep")
	if err := os.WriteFile(foreignFile, []byte("unchanged"), 0o600); err != nil {
		t.Fatal(err)
	}
	cache := filepath.Join(profile, "Default", "Cache")
	if err := os.RemoveAll(cache); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(foreign, cache); err != nil {
		t.Fatal(err)
	}
	lock := &lifecycleTestLock{}
	fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, closeStops: true}
	_, err := PurgeDedicated(context.Background(), DedicatedPurgeRequest{
		ProfileDir: profile, SourceHosts: []string{"source.invalid"}, Lock: lock, Inspectors: fake.inspectors(),
	})
	if !errors.Is(err, ErrDedicatedPurgeRefused) {
		t.Fatalf("PurgeDedicated symlinked cache error = %v", err)
	}
	if contents, readErr := os.ReadFile(foreignFile); readErr != nil || string(contents) != "unchanged" {
		t.Fatalf("foreign symlink target changed: %q, %v", contents, readErr)
	}
}

func TestDedicatedPurgeRefusesSymlinkedHistorySidecarsBeforeSQLiteOpen(t *testing.T) {
	for _, sidecar := range []string{"History-wal", "History-shm"} {
		t.Run(sidecar, func(t *testing.T) {
			profile := newDedicatedPurgeProfile(t)
			foreign := filepath.Join(t.TempDir(), "foreign-sidecar")
			if err := os.WriteFile(foreign, []byte("must remain unchanged"), 0o600); err != nil {
				t.Fatal(err)
			}
			historyBefore, err := os.ReadFile(filepath.Join(profile, "Default", "History"))
			if err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(foreign, filepath.Join(profile, "Default", sidecar)); err != nil {
				t.Fatal(err)
			}
			originalOpen := openDedicatedHistorySQLite
			opens := 0
			openDedicatedHistorySQLite = func(driverName, dataSourceName string) (*sql.DB, error) {
				opens++
				return originalOpen(driverName, dataSourceName)
			}
			defer func() { openDedicatedHistorySQLite = originalOpen }()

			lock := &lifecycleTestLock{}
			fake := &fakeDedicatedLifecycle{profileDir: profile, lock: lock, closeStops: true}
			_, err = PurgeDedicated(context.Background(), DedicatedPurgeRequest{
				ProfileDir: profile, SourceHosts: []string{"source.invalid"}, Lock: lock, Inspectors: fake.inspectors(),
			})
			if !errors.Is(err, ErrDedicatedPurgeRefused) {
				t.Fatalf("PurgeDedicated sidecar error = %v, want refusal", err)
			}
			if opens != 0 {
				t.Fatalf("SQLite open called %d times before symlinked sidecar refusal", opens)
			}
			contents, readErr := os.ReadFile(foreign)
			if readErr != nil || string(contents) != "must remain unchanged" {
				t.Fatalf("foreign sidecar target read/modified: %q, %v", contents, readErr)
			}
			historyAfter, readErr := os.ReadFile(filepath.Join(profile, "Default", "History"))
			if readErr != nil || !bytes.Equal(historyBefore, historyAfter) {
				t.Fatalf("main History changed during sidecar refusal: %v", readErr)
			}
		})
	}
}

func newDedicatedPurgeProfile(t *testing.T) string {
	t.Helper()
	profile := filepath.Join(t.TempDir(), "synthetic-dedicated-chrome")
	for _, directory := range []string{"Default/Cache", "GPUCache", "Default/Network"} {
		if err := os.MkdirAll(filepath.Join(profile, filepath.FromSlash(directory)), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	for _, relative := range []string{"Default/Cache/cache-entry", "GPUCache/shader", "Default/Network/Cookies", "Preferences", "Local State"} {
		if err := os.WriteFile(filepath.Join(profile, filepath.FromSlash(relative)), []byte("synthetic"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	history := openDedicatedHistoryTest(t, profile)
	urls := []struct {
		url    string
		visits int
	}{
		{url: "https://source.invalid/listing/1", visits: 2},
		{url: "https://cdn.invalid/photo.jpg", visits: 1},
		{url: "https://other.invalid/keep", visits: 1},
		{url: "https://cdn.invalid.evil.invalid/keep", visits: 1},
		{url: "https://source.invalid.evil.invalid/keep", visits: 1},
		{url: "https://cdn.invalid:443/keep", visits: 1},
	}
	for index, record := range urls {
		result, err := history.Exec(`INSERT INTO urls (id, url, title) VALUES (?, ?, '')`, index+1, record.url)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := result.LastInsertId()
		for visit := 0; visit < record.visits; visit++ {
			if _, err := history.Exec(`INSERT INTO visits (url, visit_time) VALUES (?, ?)`, id, visit); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := history.Close(); err != nil {
		t.Fatal(err)
	}
	return profile
}

func openDedicatedHistoryTest(t *testing.T, profile string) *sql.DB {
	t.Helper()
	path := filepath.Join(profile, "Default", "History")
	db, err := sql.Open("sqlite3", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT NOT NULL, title TEXT);
		CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER NOT NULL, visit_time INTEGER);
		PRAGMA journal_mode = WAL`); err != nil {
		_ = db.Close()
		t.Fatal(err)
	}
	if err := os.Chmod(path, 0o600); err != nil {
		t.Fatal(err)
	}
	return db
}

func assertDedicatedHistoryRows(t *testing.T, profile string, want map[string]int) {
	t.Helper()
	db, err := sql.Open("sqlite3", filepath.Join(profile, "Default", "History"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	rows, err := db.Query(`SELECT urls.url, count(visits.id) FROM urls LEFT JOIN visits ON visits.url = urls.id GROUP BY urls.id, urls.url`)
	if err != nil {
		t.Fatal(err)
	}
	got := make(map[string]int)
	for rows.Next() {
		var url string
		var visits int
		if err := rows.Scan(&url, &visits); err != nil {
			_ = rows.Close()
			t.Fatal(err)
		}
		got[url] = visits
	}
	if err := rows.Close(); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("history URL visit counts = %#v, want %#v", got, want)
	}
}
