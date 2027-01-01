package browser

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
)

type syntheticBrowserGuard struct {
	mu    sync.Mutex
	calls int
	err   error
}

func (guard *syntheticBrowserGuard) Check(context.Context) error {
	guard.mu.Lock()
	defer guard.mu.Unlock()
	guard.calls++
	return guard.err
}

func (guard *syntheticBrowserGuard) count() int {
	guard.mu.Lock()
	defer guard.mu.Unlock()
	return guard.calls
}

type syntheticCloseLog struct {
	mu      sync.Mutex
	entries []string
}

func (log *syntheticCloseLog) add(entry string) {
	log.mu.Lock()
	defer log.mu.Unlock()
	log.entries = append(log.entries, entry)
}

func (log *syntheticCloseLog) snapshot() []string {
	log.mu.Lock()
	defer log.mu.Unlock()
	return append([]string(nil), log.entries...)
}

type syntheticOwnedCloser struct {
	name   string
	log    *syntheticCloseLog
	mu     sync.Mutex
	closed int
}

func (closer *syntheticOwnedCloser) Close() error {
	closer.mu.Lock()
	closer.closed++
	closer.mu.Unlock()
	closer.log.add(closer.name)
	return nil
}

func (closer *syntheticOwnedCloser) count() int {
	closer.mu.Lock()
	defer closer.mu.Unlock()
	return closer.closed
}

type syntheticInvocation struct {
	lock         *ArchiveLock
	guard        *syntheticBrowserGuard
	driver       *syntheticOwnedCloser
	page         *syntheticOwnedCloser
	foreign      *syntheticOwnedCloser
	log          *syntheticCloseLog
	driverCalls  int
	requestCalls int
	newDriver    func(context.Context) (io.Closer, error)
	newRequest   func(context.Context, io.Closer) (BrowserRequest, error)
}

func newSyntheticInvocation(t *testing.T) *syntheticInvocation {
	t.Helper()
	processes := newSyntheticArchiveProcesses()
	lock := newSyntheticArchiveLock(filepath.Join(t.TempDir(), "crawl.lockdir"), 601, 1, processes)
	log := &syntheticCloseLog{}
	fixture := &syntheticInvocation{
		lock:    lock,
		guard:   &syntheticBrowserGuard{},
		driver:  &syntheticOwnedCloser{name: "driver.close", log: log},
		page:    &syntheticOwnedCloser{name: "page.close", log: log},
		foreign: &syntheticOwnedCloser{name: "foreign.close", log: log},
		log:     log,
	}
	fixture.newDriver = func(context.Context) (io.Closer, error) {
		fixture.driverCalls++
		return fixture.driver, nil
	}
	fixture.newRequest = func(context.Context, io.Closer) (BrowserRequest, error) {
		fixture.requestCalls++
		return BrowserRequest{Page: fixture.page, Call: func(context.Context) error { return nil }}, nil
	}
	return fixture
}

func (fixture *syntheticInvocation) config(timeout time.Duration) GuardedInvocation {
	return GuardedInvocation{
		Lock:              fixture.lock,
		Guard:             fixture.guard,
		NewDriver:         fixture.newDriver,
		NewRequest:        fixture.newRequest,
		InvocationTimeout: timeout,
	}
}

func TestWatchdogBusyLockPrecedesGuardDriverAndRequestFactories(t *testing.T) {
	fixture := newSyntheticInvocation(t)
	processes := fixture.lock.Inspector.(*syntheticArchiveProcesses)
	other := newSyntheticArchiveLock(fixture.lock.Dir, 602, 1, processes)
	acquireSyntheticArchiveLock(t, other)

	err := fixture.config(time.Second).Run(context.Background())
	if !errors.Is(err, ErrArchiveLockBusy) {
		t.Fatalf("Run() error = %v, want ErrArchiveLockBusy", err)
	}
	if fixture.guard.count() != 0 || fixture.driverCalls != 0 || fixture.requestCalls != 0 {
		t.Fatalf("busy lock reached guard/driver/request: %d/%d/%d", fixture.guard.count(), fixture.driverCalls, fixture.requestCalls)
	}
	if fixture.driver.count() != 0 || fixture.page.count() != 0 || fixture.foreign.count() != 0 {
		t.Fatal("busy lock closed resources it does not own")
	}
	if err := other.Release(); err != nil {
		t.Fatal(err)
	}
}

func TestWatchdogGuardRefusalReleasesOnlyAcquiredLock(t *testing.T) {
	fixture := newSyntheticInvocation(t)
	fixture.guard.err = ErrCDPGuardRefused
	err := fixture.config(time.Second).Run(context.Background())
	if !errors.Is(err, ErrCDPGuardRefused) {
		t.Fatalf("Run() error = %v, want guard refusal", err)
	}
	if fixture.driverCalls != 0 || fixture.requestCalls != 0 {
		t.Fatalf("guard refusal constructed driver/request: %d/%d", fixture.driverCalls, fixture.requestCalls)
	}
	if fixture.lock.Owned() || syntheticLockDirExists(fixture.lock.Dir) {
		t.Fatal("guard refusal did not release its independently acquired lock")
	}
	if fixture.driver.count() != 0 || fixture.page.count() != 0 || fixture.foreign.count() != 0 {
		t.Fatal("guard refusal closed uncreated or foreign resources")
	}
}

func TestWatchdogInvocationDeadlineAbandonsContextIgnoringDriver(t *testing.T) {
	fixture := newSyntheticInvocation(t)
	started := make(chan struct{})
	release := make(chan struct{})
	returned := make(chan struct{})
	fixture.newRequest = func(context.Context, io.Closer) (BrowserRequest, error) {
		fixture.requestCalls++
		return BrowserRequest{Page: fixture.page, Call: func(ctx context.Context) error {
			close(started)
			<-release // Deliberately ignores ctx, like a stuck Playwright driver call.
			close(returned)
			return ctx.Err()
		}}, nil
	}
	begin := time.Now()
	err := fixture.config(40 * time.Millisecond).Run(context.Background())
	if elapsed := time.Since(begin); elapsed > time.Second {
		t.Fatalf("watchdog waited for the stuck driver for %v", elapsed)
	}
	assertSyntheticRetryableClass(t, err, fetch.ClassTimeout)
	select {
	case <-started:
	default:
		t.Fatal("stuck driver never started")
	}
	if fixture.driverCalls != 1 || fixture.requestCalls != 1 {
		t.Fatalf("timeout auto-rewarmed or retried: driver/request = %d/%d", fixture.driverCalls, fixture.requestCalls)
	}
	if got := fixture.log.snapshot(); !syntheticOperationsEqual(got, []string{"page.close", "driver.close"}) {
		t.Fatalf("owned cleanup order = %v, want page then driver only", got)
	}
	if fixture.driver.count() != 1 || fixture.page.count() != 1 || fixture.foreign.count() != 0 {
		t.Fatalf("cleanup counts driver/page/foreign = %d/%d/%d", fixture.driver.count(), fixture.page.count(), fixture.foreign.count())
	}
	if fixture.lock.Owned() || syntheticLockDirExists(fixture.lock.Dir) {
		t.Fatal("watchdog timeout did not release the archive lock")
	}
	close(release)
	select {
	case <-returned:
	case <-time.After(time.Second):
		t.Fatal("abandoned synthetic driver did not finish after explicit test release")
	}
}

func TestWatchdogNavigationHasIndependentWallClockDeadline(t *testing.T) {
	fixture := newSyntheticInvocation(t)
	acquireSyntheticArchiveLock(t, fixture.lock)
	watchdog := &BrowserWatchdog{
		Driver:            fixture.driver,
		Page:              fixture.page,
		Lock:              fixture.lock,
		InvocationTimeout: time.Hour,
		NavigationTimeout: 35 * time.Millisecond,
	}
	release := make(chan struct{})
	returned := make(chan struct{})
	err := watchdog.Run(context.Background(), func(context.Context) error {
		return watchdog.Navigate(context.Background(), func(context.Context) error {
			<-release
			close(returned)
			return nil
		})
	})
	assertSyntheticRetryableClass(t, err, fetch.ClassTimeout)
	if fixture.driver.count() != 1 || fixture.page.count() != 1 || fixture.lock.Owned() || syntheticLockDirExists(fixture.lock.Dir) {
		t.Fatalf("navigation timeout cleanup driver/page/owned/dir = %d/%d/%t/%t", fixture.driver.count(), fixture.page.count(), fixture.lock.Owned(), syntheticLockDirExists(fixture.lock.Dir))
	}
	close(release)
	select {
	case <-returned:
	case <-time.After(time.Second):
		t.Fatal("stuck navigation did not finish after explicit test release")
	}
}

func TestWatchdogBlockStopsLiveWorkWithoutRewarm(t *testing.T) {
	fixture := newSyntheticInvocation(t)
	workCalls := 0
	fixture.newRequest = func(context.Context, io.Closer) (BrowserRequest, error) {
		fixture.requestCalls++
		return BrowserRequest{Page: fixture.page, Call: func(context.Context) error {
			workCalls++
			return fetch.NewPublicError(fetch.ClassBlocked)
		}}, nil
	}
	err := fixture.config(time.Second).Run(context.Background())
	assertSyntheticRetryableClass(t, err, fetch.ClassBlocked)
	if workCalls != 1 || fixture.driverCalls != 1 || fixture.requestCalls != 1 || fixture.guard.count() != 1 {
		t.Fatalf("block work/guard/driver/request calls = %d/%d/%d/%d, want one attempt and no rewarm", workCalls, fixture.guard.count(), fixture.driverCalls, fixture.requestCalls)
	}
	if fixture.driver.count() != 1 || fixture.page.count() != 1 || fixture.foreign.count() != 0 || syntheticLockDirExists(fixture.lock.Dir) {
		t.Fatal("block did not clean up exactly the archive-owned resources and lock")
	}
}

func TestWatchdogSuccessClosesOwnedResourcesOnce(t *testing.T) {
	fixture := newSyntheticInvocation(t)
	if err := fixture.config(time.Second).Run(context.Background()); err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if got := fixture.log.snapshot(); !syntheticOperationsEqual(got, []string{"page.close", "driver.close"}) {
		t.Fatalf("success cleanup = %v", got)
	}
	if fixture.driver.count() != 1 || fixture.page.count() != 1 || fixture.foreign.count() != 0 || fixture.lock.Owned() || syntheticLockDirExists(fixture.lock.Dir) {
		t.Fatal("success did not release exactly the archive-owned resources and lock")
	}
}

func TestWatchdogDefaultsToSixtyMinuteInvocationAnd120SecondNavigation(t *testing.T) {
	watchdog := &BrowserWatchdog{}
	if watchdog.invocationDeadline() != fetch.InvocationTimeout {
		t.Fatalf("default invocation deadline = %v, want %v", watchdog.invocationDeadline(), fetch.InvocationTimeout)
	}
	if watchdog.navigationDeadline() != fetch.NavigationTimeout {
		t.Fatalf("default navigation deadline = %v, want %v", watchdog.navigationDeadline(), fetch.NavigationTimeout)
	}
}

func assertSyntheticRetryableClass(t *testing.T, err error, class fetch.Class) {
	t.Helper()
	if err == nil {
		t.Fatalf("error = nil, want retryable %s", class)
	}
	public := fetch.PublicErrorOf(err)
	if public.Class() != class || !public.Retryable() {
		t.Fatalf("error = %v, want class=%s retryable=true", err, class)
	}
}

func syntheticLockDirExists(dir string) bool {
	_, err := os.Stat(dir)
	return err == nil
}

func syntheticOperationsEqual(left, right []string) bool {
	if len(left) != len(right) {
		return false
	}
	for index := range left {
		if left[index] != right[index] {
			return false
		}
	}
	return true
}
