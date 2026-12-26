package browser

import (
	"context"
	"errors"
	"io"
	"sync"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/fetch"
)

// BrowserGuard is implemented by CDPGuard and deterministic synthetic guards.
type BrowserGuard interface {
	Check(context.Context) error
}

// BrowserRequest binds one unit of live work to its archive-owned page. Driver
// and page adapters are closers so cleanup never discovers or kills foreign
// Chrome processes or pages.
type BrowserRequest struct {
	Page io.Closer
	Call func(context.Context) error
}

// GuardedInvocation acquires the independent lock and verifies CDP ownership
// before either factory is called. There is deliberately no retry or re-warm
// loop around any stage.
type GuardedInvocation struct {
	Lock              *ArchiveLock
	Guard             BrowserGuard
	NewDriver         func(context.Context) (io.Closer, error)
	NewRequest        func(context.Context, io.Closer) (BrowserRequest, error)
	InvocationTimeout time.Duration
	NavigationTimeout time.Duration
}

var errBrowserInvocation = errors.New("browser_invocation_failed")

// Run executes at most one guarded request. Early failures release only the
// lock acquired here; after construction, BrowserWatchdog owns ordered cleanup.
func (invocation GuardedInvocation) Run(ctx context.Context) error {
	if invocation.Lock == nil || invocation.Guard == nil || invocation.NewDriver == nil || invocation.NewRequest == nil {
		return fetch.NewError(fetch.ClassBodyUnavailable, errBrowserInvocation)
	}
	if err := invocation.Lock.Acquire(ctx); err != nil {
		return err
	}
	if err := invocation.Guard.Check(ctx); err != nil {
		_ = invocation.Lock.Release()
		return err
	}
	driver, err := invocation.NewDriver(ctx)
	if err != nil || driver == nil {
		if driver != nil {
			_ = driver.Close()
		}
		_ = invocation.Lock.Release()
		return sanitizeBrowserCallError(err)
	}
	request, err := invocation.NewRequest(ctx, driver)
	if err != nil || request.Call == nil {
		if request.Page != nil {
			_ = request.Page.Close()
		}
		_ = driver.Close()
		_ = invocation.Lock.Release()
		return sanitizeBrowserCallError(err)
	}
	watchdog := &BrowserWatchdog{
		Driver: driver, Page: request.Page, Lock: invocation.Lock,
		InvocationTimeout: invocation.InvocationTimeout,
		NavigationTimeout: invocation.NavigationTimeout,
	}
	return watchdog.Run(ctx, request.Call)
}

func sanitizeBrowserCallError(err error) error {
	if err == nil {
		err = errBrowserInvocation
	}
	public := fetch.PublicErrorOf(err)
	return fetch.NewError(public.Class(), err)
}

// BrowserWatchdog owns exactly one archive driver, optional page and lock.
// Invocation and navigation use independent wall-clock timers; neither relies
// on a driver respecting context cancellation.
type BrowserWatchdog struct {
	Driver            io.Closer
	Page              io.Closer
	Lock              *ArchiveLock
	InvocationTimeout time.Duration
	NavigationTimeout time.Duration

	cleanupOnce sync.Once
	cleanupErr  error
}

func (watchdog *BrowserWatchdog) invocationDeadline() time.Duration {
	if watchdog != nil && watchdog.InvocationTimeout > 0 {
		return watchdog.InvocationTimeout
	}
	return fetch.InvocationTimeout
}

func (watchdog *BrowserWatchdog) navigationDeadline() time.Duration {
	if watchdog != nil && watchdog.NavigationTimeout > 0 {
		return watchdog.NavigationTimeout
	}
	return fetch.NavigationTimeout
}

// Run bounds a whole one-target invocation and always closes owned resources in
// page/driver order before releasing the independently acquired lock.
func (watchdog *BrowserWatchdog) Run(ctx context.Context, call func(context.Context) error) error {
	if call == nil {
		_ = watchdog.cleanup()
		return fetch.NewError(fetch.ClassBodyUnavailable, errBrowserInvocation)
	}
	err, expired := runBrowserDeadline(ctx, watchdog.invocationDeadline(), call)
	if expired {
		_ = watchdog.cleanup()
		return fetch.NewError(fetch.ClassTimeout, context.DeadlineExceeded)
	}
	cleanupErr := watchdog.cleanup()
	if err != nil {
		return sanitizeBrowserCallError(err)
	}
	if cleanupErr != nil {
		return cleanupErr
	}
	return nil
}

// Navigate applies a separate navigation deadline. A stall abandons the stuck
// call and tears down only this watchdog's owned resources. A normal result is
// returned to the surrounding invocation without prematurely closing the page.
func (watchdog *BrowserWatchdog) Navigate(ctx context.Context, call func(context.Context) error) error {
	if call == nil {
		return fetch.NewError(fetch.ClassBodyUnavailable, errBrowserInvocation)
	}
	err, expired := runBrowserDeadline(ctx, watchdog.navigationDeadline(), call)
	if expired {
		_ = watchdog.cleanup()
		return fetch.NewError(fetch.ClassTimeout, context.DeadlineExceeded)
	}
	if err != nil {
		return sanitizeBrowserCallError(err)
	}
	return nil
}

func runBrowserDeadline(ctx context.Context, timeout time.Duration, call func(context.Context) error) (error, bool) {
	if err := ctx.Err(); err != nil {
		return err, true
	}
	result := make(chan error, 1)
	go func() {
		result <- call(ctx)
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case err := <-result:
		return err, false
	case <-ctx.Done():
		return ctx.Err(), true
	case <-timer.C:
		return context.DeadlineExceeded, true
	}
}

func (watchdog *BrowserWatchdog) cleanup() error {
	if watchdog == nil {
		return nil
	}
	watchdog.cleanupOnce.Do(func() {
		if watchdog.Page != nil {
			_ = watchdog.Page.Close()
		}
		if watchdog.Driver != nil {
			_ = watchdog.Driver.Close()
		}
		if watchdog.Lock != nil {
			watchdog.cleanupErr = watchdog.Lock.Release()
		}
	})
	return watchdog.cleanupErr
}
