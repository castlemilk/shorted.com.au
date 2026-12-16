package browser

import (
	"context"
	"errors"
	"net"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
)

// ErrCDPGuardRefused is the sole public guard failure. Raw endpoints, profile
// paths, process arguments and inspector errors never cross this boundary.
var ErrCDPGuardRefused = errors.New("cdp_guard_refused")

// EndpointInspection confirms an existing HTTP CDP endpoint and browser family.
type EndpointInspection struct {
	Found    bool
	Loopback bool
	Browser  string
}

// ListenerInspection is the archive-relevant result of a bounded lsof lookup.
type ListenerInspection struct {
	PID      int
	Port     int
	Loopback bool
}

// ProcessInspection is the archive-relevant result of a bounded ps lookup.
type ProcessInspection struct {
	Found          bool
	PID            int
	ExecutablePath string
	ProfileDir     string
}

// ProfileInspection binds an existing dedicated profile to one listener PID.
type ProfileInspection struct {
	Found     bool
	ExactPath string
	OwnerPID  int
	Dedicated bool
	Personal  bool
}

// GuardInspectors are deliberately injected: production adapters can bound
// lsof/ps/HTTP/profile operations, while tests remain entirely synthetic.
type GuardInspectors struct {
	Endpoint func(context.Context, string) (EndpointInspection, error)
	Lsof     func(context.Context, string, int) ([]ListenerInspection, error)
	PS       func(context.Context, int) (ProcessInspection, error)
	Profile  func(context.Context, string) (ProfileInspection, error)
}

// CDPGuard admits only an already-running native macOS Chrome using the exact
// dedicated profile and an explicit loopback HTTP endpoint. It has no launch,
// re-warm, reconnect-after-challenge or process-kill path.
type CDPGuard struct {
	Endpoint   string
	ProfileDir string
	Inspectors GuardInspectors
}

// Check verifies endpoint, listener, process and profile ownership agreement.
func (guard *CDPGuard) Check(ctx context.Context) error {
	if guard == nil || ctx.Err() != nil || guard.Inspectors.Endpoint == nil ||
		guard.Inspectors.Lsof == nil || guard.Inspectors.PS == nil || guard.Inspectors.Profile == nil {
		return ErrCDPGuardRefused
	}
	host, port, ok := explicitLoopbackHTTPEndpoint(guard.Endpoint)
	if !ok || !validDedicatedProfilePath(guard.ProfileDir) {
		return ErrCDPGuardRefused
	}

	endpoint, err := guard.Inspectors.Endpoint(ctx, guard.Endpoint)
	if err != nil || !endpoint.Found || !endpoint.Loopback || !nativeChromeBrowser(endpoint.Browser) {
		return ErrCDPGuardRefused
	}
	listeners, err := guard.Inspectors.Lsof(ctx, host, port)
	if err != nil || len(listeners) != 1 {
		return ErrCDPGuardRefused
	}
	listener := listeners[0]
	if listener.PID <= 0 || listener.Port != port || !listener.Loopback {
		return ErrCDPGuardRefused
	}
	process, err := guard.Inspectors.PS(ctx, listener.PID)
	if err != nil || !process.Found || process.PID != listener.PID ||
		process.ExecutablePath != nativeMacOSChromePath || process.ProfileDir != guard.ProfileDir {
		return ErrCDPGuardRefused
	}
	profile, err := guard.Inspectors.Profile(ctx, guard.ProfileDir)
	if err != nil || !profile.Found || profile.ExactPath != guard.ProfileDir ||
		!profile.Dedicated || profile.Personal || profile.OwnerPID != listener.PID {
		return ErrCDPGuardRefused
	}
	if ctx.Err() != nil {
		return ErrCDPGuardRefused
	}
	return nil
}

const nativeMacOSChromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

func nativeChromeBrowser(browser string) bool {
	return browser == "Chrome" || strings.HasPrefix(browser, "Chrome/")
}

func explicitLoopbackHTTPEndpoint(raw string) (string, int, bool) {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme != "http" || parsed.User != nil || parsed.RawQuery != "" ||
		parsed.ForceQuery || parsed.Fragment != "" || parsed.Host == "" {
		return "", 0, false
	}
	host := parsed.Hostname()
	loopback := strings.EqualFold(host, "localhost")
	if ip := net.ParseIP(host); ip != nil {
		loopback = ip.IsLoopback()
	} else if !loopback {
		return "", 0, false
	}
	port, err := strconv.Atoi(parsed.Port())
	if err != nil || port <= 0 || port > 65535 {
		return "", 0, false
	}
	return host, port, loopback
}

func validDedicatedProfilePath(profile string) bool {
	if profile == "" || !filepath.IsAbs(profile) || filepath.Clean(profile) != profile {
		return false
	}
	// Never accept the default personal profile or any named profile below it,
	// regardless of which synthetic or production inspector supplied the result.
	return !strings.Contains(profile, "/Library/Application Support/Google/Chrome")
}
