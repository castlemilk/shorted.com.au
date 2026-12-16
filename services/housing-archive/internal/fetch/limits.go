package fetch

import (
	"context"
	"io"
	"time"
)

const (
	DetailBodyLimit        int64 = 10 * 1024 * 1024
	MediaBodyLimit         int64 = 25 * 1024 * 1024
	MaxNavigationRedirects       = 5
	NavigationTimeout            = 120 * time.Second
	InvocationTimeout            = 60 * time.Minute
)

// ReadDetail consumes and closes a detail body, reading only one byte beyond
// the cap to distinguish an exact-cap body from an oversize body.
func ReadDetail(ctx context.Context, body io.ReadCloser, dst io.Writer) error {
	return readBounded(ctx, body, dst, DetailBodyLimit, ClassBodyTooLarge, OperationDetail)
}

// ReadMedia consumes and closes a media body with the independent media cap.
func ReadMedia(ctx context.Context, body io.ReadCloser, dst io.Writer) error {
	return readBounded(ctx, body, dst, MediaBodyLimit, ClassOversize, OperationMedia)
}

// ReadBounded makes body closure follow context cancellation so a blocked HTTP
// read can stop. All errors crossing this boundary are sanitized. Its generic
// form retains the original detail-operation default.
func ReadBounded(ctx context.Context, body io.ReadCloser, dst io.Writer, limit int64, oversize Class) error {
	return readBounded(ctx, body, dst, limit, oversize, OperationDetail)
}

func readBounded(ctx context.Context, body io.ReadCloser, dst io.Writer, limit int64, oversize Class, operation Operation) error {
	if body == nil {
		return NewPublicErrorForOperation(ClassBodyUnavailable, operation)
	}
	finished := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			_ = body.Close()
		case <-finished:
		}
	}()
	defer close(finished)
	defer func() { _ = body.Close() }()

	reader := &contextReader{ctx: ctx, reader: body}
	written, err := io.Copy(dst, io.LimitReader(reader, limit+1))
	if ctx.Err() != nil {
		return NewPublicErrorForOperation(ClassTimeout, operation)
	}
	if err != nil {
		return PublicErrorOfForOperation(err, operation)
	}
	if written > limit {
		return NewPublicErrorForOperation(oversize, operation)
	}
	return nil
}

type contextReader struct {
	ctx    context.Context
	reader io.Reader
}

func (r *contextReader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.reader.Read(p)
}

// CheckRedirectCount rejects the redirect that exceeds the navigation bound.
func CheckRedirectCount(redirects int) error {
	if redirects > MaxNavigationRedirects {
		return NewPublicError(ClassTooManyRedirects)
	}
	return nil
}

// NavigationContext bounds one navigation independently of the whole target.
func NavigationContext(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, NavigationTimeout)
}

// InvocationContext bounds one whole target, including all media work.
func InvocationContext(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, InvocationTimeout)
}

// RunWithWatchdog abandons a driver call at an independent wall-clock deadline.
// The buffered result avoids blocking a call that eventually returns. Resource
// cleanup for an abandoned live driver belongs to the browser watchdog owner.
func RunWithWatchdog(ctx context.Context, timeout time.Duration, call func() error) error {
	result := make(chan error, 1)
	go func() {
		result <- call()
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()

	select {
	case err := <-result:
		if err != nil {
			return PublicErrorOf(err)
		}
		return nil
	case <-ctx.Done():
		return NewPublicError(ClassTimeout)
	case <-timer.C:
		return NewPublicError(ClassTimeout)
	}
}
