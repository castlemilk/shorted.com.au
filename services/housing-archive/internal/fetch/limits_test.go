package fetch

import (
	"bytes"
	"context"
	"errors"
	"io"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestLimitConstants(t *testing.T) {
	if DetailBodyLimit != 10*1024*1024 {
		t.Fatalf("detail limit = %d, want 10 MiB", DetailBodyLimit)
	}
	if MediaBodyLimit != 25*1024*1024 {
		t.Fatalf("media limit = %d, want 25 MiB", MediaBodyLimit)
	}
	if MaxNavigationRedirects != 5 {
		t.Fatalf("redirect limit = %d, want 5", MaxNavigationRedirects)
	}
	if NavigationTimeout != 120*time.Second {
		t.Fatalf("navigation timeout = %s, want 120s", NavigationTimeout)
	}
	if InvocationTimeout != 60*time.Minute {
		t.Fatalf("invocation timeout = %s, want 60m", InvocationTimeout)
	}
}

func TestLimitDetailBodyStopsAbove10MiB(t *testing.T) {
	body := io.NopCloser(io.LimitReader(repeatReader('d'), DetailBodyLimit+1))
	var dst countingWriter

	err := ReadDetail(context.Background(), body, &dst)
	assertPublicClass(t, err, ClassBodyTooLarge)
	if dst.n != DetailBodyLimit+1 {
		t.Fatalf("read %d bytes, want the single-byte oversize probe at %d", dst.n, DetailBodyLimit+1)
	}
}

func TestLimitMediaBodyStopsAbove25MiB(t *testing.T) {
	body := io.NopCloser(io.LimitReader(repeatReader('m'), MediaBodyLimit+1))
	var dst countingWriter

	err := ReadMedia(context.Background(), body, &dst)
	assertPublicClass(t, err, ClassOversize)
	if dst.n != MediaBodyLimit+1 {
		t.Fatalf("read %d bytes, want the single-byte oversize probe at %d", dst.n, MediaBodyLimit+1)
	}
}

func TestLimitTricklingBodyAtExactCapSucceeds(t *testing.T) {
	content := []byte("synthetic-trickled-body")
	body := &trickleReadCloser{data: content, chunk: 1}
	var dst bytes.Buffer

	if err := ReadBounded(context.Background(), body, &dst, int64(len(content)), ClassBodyTooLarge); err != nil {
		t.Fatalf("read exact-cap trickling body: %v", err)
	}
	if !bytes.Equal(dst.Bytes(), content) {
		t.Fatalf("body = %q, want %q", dst.Bytes(), content)
	}
	if !body.closed {
		t.Fatal("body was not closed")
	}
}

func TestLimitNavigationRedirectBound(t *testing.T) {
	if err := CheckRedirectCount(MaxNavigationRedirects); err != nil {
		t.Fatalf("five redirects must be allowed: %v", err)
	}
	assertPublicClass(t, CheckRedirectCount(MaxNavigationRedirects+1), ClassTooManyRedirects)
}

func TestLimitNavigationAndWholeTargetDeadlines(t *testing.T) {
	tests := []struct {
		name string
		new  func(context.Context) (context.Context, context.CancelFunc)
		want time.Duration
	}{
		{name: "navigation", new: NavigationContext, want: 120 * time.Second},
		{name: "whole target including media", new: InvocationContext, want: 60 * time.Minute},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			start := time.Now()
			ctx, cancel := test.new(context.Background())
			defer cancel()
			deadline, ok := ctx.Deadline()
			if !ok {
				t.Fatal("bounded context has no deadline")
			}
			remaining := deadline.Sub(start)
			if remaining < test.want-time.Second || remaining > test.want+time.Second {
				t.Fatalf("deadline = %s from now, want %s", remaining, test.want)
			}
		})
	}
}

func TestCancellationStopsHTTPRead(t *testing.T) {
	body := newBlockingReadCloser()
	ctx, cancel := context.WithCancel(context.Background())
	result := make(chan error, 1)
	go func() {
		result <- ReadDetail(ctx, body, io.Discard)
	}()

	select {
	case <-body.started:
	case <-time.After(2 * time.Second):
		t.Fatal("HTTP body read did not start")
	}
	cancel()

	select {
	case err := <-result:
		assertPublicClass(t, err, ClassTimeout)
		if strings.Contains(err.Error(), syntheticPrivateURL) {
			t.Fatalf("cancellation leaked a private URL: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("context cancellation did not stop the blocked HTTP read")
	}
	select {
	case <-body.closed:
	case <-time.After(2 * time.Second):
		t.Fatal("context cancellation did not close the HTTP body")
	}
}

func TestCancellationMediaReadUsesMediaCategory(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	err := ReadMedia(ctx, io.NopCloser(strings.NewReader("synthetic media")), io.Discard)
	assertPublicClass(t, err, ClassTimeout)
	if got := PublicErrorOf(err).Category(); got != CategoryMedia {
		t.Fatalf("media read cancellation category = %s, want %s", got, CategoryMedia)
	}
}

func TestCancellationWatchdogIsIndependentOfContext(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	result := make(chan error, 1)
	go func() {
		result <- RunWithWatchdog(context.Background(), 20*time.Millisecond, func() error {
			close(started)
			<-release // Deliberately ignore context cancellation like a stuck driver.
			return errors.New("driver " + syntheticWebSocketURL)
		})
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("driver call did not start")
	}

	select {
	case err := <-result:
		assertPublicClass(t, err, ClassTimeout)
		if strings.Contains(err.Error(), syntheticWebSocketURL) {
			t.Fatalf("watchdog leaked a driver URL: %v", err)
		}
	case <-time.After(2 * time.Second):
		close(release)
		t.Fatal("independent watchdog waited for the stuck driver")
	}
	close(release)
}

const (
	syntheticPrivateURL   = "https://synthetic-user:synthetic-password@detail.example.invalid/private/listing"
	syntheticWebSocketURL = "ws://synthetic-user:synthetic-password@127.0.0.1:9222/devtools/browser/synthetic-secret"
)

type repeatReader byte

func (r repeatReader) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = byte(r)
	}
	return len(p), nil
}

type countingWriter struct {
	n int64
}

func (w *countingWriter) Write(p []byte) (int, error) {
	w.n += int64(len(p))
	return len(p), nil
}

type trickleReadCloser struct {
	data   []byte
	chunk  int
	closed bool
}

func (r *trickleReadCloser) Read(p []byte) (int, error) {
	if len(r.data) == 0 {
		return 0, io.EOF
	}
	n := r.chunk
	if n > len(p) {
		n = len(p)
	}
	if n > len(r.data) {
		n = len(r.data)
	}
	copy(p, r.data[:n])
	r.data = r.data[n:]
	return n, nil
}

func (r *trickleReadCloser) Close() error {
	r.closed = true
	return nil
}

type blockingReadCloser struct {
	started   chan struct{}
	closed    chan struct{}
	startOnce sync.Once
	closeOnce sync.Once
}

func newBlockingReadCloser() *blockingReadCloser {
	return &blockingReadCloser{started: make(chan struct{}), closed: make(chan struct{})}
}

func (r *blockingReadCloser) Read([]byte) (int, error) {
	r.startOnce.Do(func() { close(r.started) })
	<-r.closed
	return 0, errors.New("read " + syntheticPrivateURL)
}

func (r *blockingReadCloser) Close() error {
	r.closeOnce.Do(func() { close(r.closed) })
	return nil
}

func assertPublicClass(t *testing.T, err error, want Class) {
	t.Helper()
	if err == nil {
		t.Fatalf("error = nil, want class %s", want)
	}
	if got := PublicErrorOf(err).Class(); got != want {
		t.Fatalf("error class = %s, want %s (error %v)", got, want, err)
	}
}
