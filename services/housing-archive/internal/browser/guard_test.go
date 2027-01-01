package browser

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
)

const (
	syntheticGuardEndpoint  = "http://127.0.0.1:9222"
	syntheticGuardProfile   = "/synthetic/dedicated-housing-profile"
	syntheticChromeBinary   = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
	syntheticPersonalChrome = "/Users/synthetic/Library/Application Support/Google/Chrome"
)

type syntheticGuardResults struct {
	endpoint    EndpointInspection
	listeners   []ListenerInspection
	process     ProcessInspection
	profile     ProfileInspection
	endpointErr error
	lsofErr     error
	psErr       error
	profileErr  error
	calls       *[]string
}

func newSyntheticCDPGuard() (*CDPGuard, *syntheticGuardResults) {
	calls := make([]string, 0, 4)
	results := &syntheticGuardResults{
		endpoint:  EndpointInspection{Found: true, Loopback: true, Browser: "Chrome"},
		listeners: []ListenerInspection{{PID: 501, Port: 9222, Loopback: true}},
		process:   ProcessInspection{Found: true, PID: 501, ExecutablePath: syntheticChromeBinary, ProfileDir: syntheticGuardProfile},
		profile:   ProfileInspection{Found: true, ExactPath: syntheticGuardProfile, OwnerPID: 501, Dedicated: true},
		calls:     &calls,
	}
	guard := &CDPGuard{Endpoint: syntheticGuardEndpoint, ProfileDir: syntheticGuardProfile}
	guard.Inspectors = GuardInspectors{
		Endpoint: func(_ context.Context, endpoint string) (EndpointInspection, error) {
			*results.calls = append(*results.calls, "endpoint")
			if endpoint != syntheticGuardEndpoint {
				return EndpointInspection{}, errors.New("unexpected synthetic endpoint")
			}
			return results.endpoint, results.endpointErr
		},
		Lsof: func(_ context.Context, host string, port int) ([]ListenerInspection, error) {
			*results.calls = append(*results.calls, "lsof")
			if host != "127.0.0.1" || port != 9222 {
				return nil, errors.New("unexpected synthetic listener query")
			}
			return append([]ListenerInspection(nil), results.listeners...), results.lsofErr
		},
		PS: func(_ context.Context, pid int) (ProcessInspection, error) {
			*results.calls = append(*results.calls, "ps")
			if pid != 501 {
				return ProcessInspection{}, errors.New("unexpected synthetic process query")
			}
			return results.process, results.psErr
		},
		Profile: func(_ context.Context, profile string) (ProfileInspection, error) {
			*results.calls = append(*results.calls, "profile")
			if profile != guard.ProfileDir {
				return ProfileInspection{}, errors.New("unexpected synthetic profile query")
			}
			return results.profile, results.profileErr
		},
	}
	return guard, results
}

func TestCDPGuardRequiresSuccessfulAgreeingInspections(t *testing.T) {
	guard, results := newSyntheticCDPGuard()
	if err := guard.Check(context.Background()); err != nil {
		t.Fatalf("Check() error = %v", err)
	}
	if got, want := strings.Join(*results.calls, ","), "endpoint,lsof,ps,profile"; got != want {
		t.Fatalf("inspection order = %q, want %q", got, want)
	}
}

func TestCDPGuardRejectsNonExplicitLoopbackAndPersonalProfiles(t *testing.T) {
	for _, test := range []struct {
		name   string
		edit   func(*CDPGuard, *syntheticGuardResults)
		secret string
	}{
		{name: "empty endpoint", edit: func(guard *CDPGuard, _ *syntheticGuardResults) { guard.Endpoint = "" }},
		{name: "TLS endpoint is not explicit HTTP", edit: func(guard *CDPGuard, _ *syntheticGuardResults) { guard.Endpoint = "https://127.0.0.1:9222" }, secret: "https://"},
		{name: "WebSocket endpoint", edit: func(guard *CDPGuard, _ *syntheticGuardResults) {
			guard.Endpoint = "ws://127.0.0.1:9222/devtools/browser/secret"
		}, secret: "devtools"},
		{name: "remote endpoint", edit: func(guard *CDPGuard, _ *syntheticGuardResults) { guard.Endpoint = "http://192.0.2.10:9222" }, secret: "192.0.2.10"},
		{name: "non-loopback hostname", edit: func(guard *CDPGuard, _ *syntheticGuardResults) { guard.Endpoint = "http://example.invalid:9222" }, secret: "example.invalid"},
		{name: "credentials", edit: func(guard *CDPGuard, _ *syntheticGuardResults) { guard.Endpoint = "http://user:secret@127.0.0.1:9222" }, secret: "secret"},
		{name: "missing port", edit: func(guard *CDPGuard, _ *syntheticGuardResults) { guard.Endpoint = "http://127.0.0.1" }},
		{name: "relative profile", edit: func(guard *CDPGuard, _ *syntheticGuardResults) { guard.ProfileDir = "relative/profile" }, secret: "relative"},
		{name: "personal default profile", edit: func(guard *CDPGuard, results *syntheticGuardResults) {
			guard.ProfileDir = syntheticPersonalChrome
			results.profile.ExactPath = syntheticPersonalChrome
			results.process.ProfileDir = syntheticPersonalChrome
		}, secret: "Application Support"},
		{name: "personal named profile", edit: func(guard *CDPGuard, results *syntheticGuardResults) {
			guard.ProfileDir = syntheticPersonalChrome + "/Profile 1"
			results.profile.ExactPath = guard.ProfileDir
			results.process.ProfileDir = guard.ProfileDir
		}, secret: "Profile 1"},
	} {
		t.Run(test.name, func(t *testing.T) {
			guard, results := newSyntheticCDPGuard()
			test.edit(guard, results)
			err := guard.Check(context.Background())
			assertSyntheticGuardRefusal(t, err, test.secret)
			if len(*results.calls) != 0 {
				t.Fatalf("invalid local configuration reached inspectors: %v", *results.calls)
			}
		})
	}
}

func TestCDPGuardEveryLookupFailureRefusesAttachment(t *testing.T) {
	for _, test := range []struct {
		name string
		edit func(*syntheticGuardResults)
	}{
		{name: "endpoint lookup error", edit: func(results *syntheticGuardResults) { results.endpointErr = errors.New("secret endpoint argv") }},
		{name: "endpoint absent", edit: func(results *syntheticGuardResults) { results.endpoint.Found = false }},
		{name: "endpoint not loopback", edit: func(results *syntheticGuardResults) { results.endpoint.Loopback = false }},
		{name: "endpoint not Chrome", edit: func(results *syntheticGuardResults) { results.endpoint.Browser = "Chromium" }},
		{name: "lsof error", edit: func(results *syntheticGuardResults) { results.lsofErr = errors.New("secret lsof failure") }},
		{name: "lsof empty", edit: func(results *syntheticGuardResults) { results.listeners = nil }},
		{name: "lsof ambiguous", edit: func(results *syntheticGuardResults) {
			results.listeners = append(results.listeners, ListenerInspection{PID: 502, Port: 9222, Loopback: true})
		}},
		{name: "listener wrong port", edit: func(results *syntheticGuardResults) { results.listeners[0].Port = 9223 }},
		{name: "listener non-loopback", edit: func(results *syntheticGuardResults) { results.listeners[0].Loopback = false }},
		{name: "listener invalid PID", edit: func(results *syntheticGuardResults) { results.listeners[0].PID = 0 }},
		{name: "ps error", edit: func(results *syntheticGuardResults) { results.psErr = errors.New("secret ps failure") }},
		{name: "ps absent", edit: func(results *syntheticGuardResults) { results.process.Found = false }},
		{name: "ps PID disagreement", edit: func(results *syntheticGuardResults) { results.process.PID = 502 }},
		{name: "Chromium is not native Chrome", edit: func(results *syntheticGuardResults) {
			results.process.ExecutablePath = "/Applications/Chromium.app/Contents/MacOS/Chromium"
		}},
		{name: "Playwright browser is not native Chrome", edit: func(results *syntheticGuardResults) {
			results.process.ExecutablePath = "/synthetic/Library/Caches/ms-playwright/chromium/chrome"
		}},
		{name: "process profile disagreement", edit: func(results *syntheticGuardResults) { results.process.ProfileDir = "/synthetic/other-profile" }},
		{name: "profile lookup error", edit: func(results *syntheticGuardResults) { results.profileErr = errors.New("secret profile failure") }},
		{name: "profile absent", edit: func(results *syntheticGuardResults) { results.profile.Found = false }},
		{name: "profile exact path disagreement", edit: func(results *syntheticGuardResults) {
			results.profile.ExactPath = "/synthetic/dedicated-housing-profile-other"
		}},
		{name: "profile not dedicated", edit: func(results *syntheticGuardResults) { results.profile.Dedicated = false }},
		{name: "profile marked personal", edit: func(results *syntheticGuardResults) { results.profile.Personal = true }},
		{name: "profile owner disagreement", edit: func(results *syntheticGuardResults) { results.profile.OwnerPID = 502 }},
	} {
		t.Run(test.name, func(t *testing.T) {
			guard, results := newSyntheticCDPGuard()
			test.edit(results)
			err := guard.Check(context.Background())
			assertSyntheticGuardRefusal(t, err, "secret")
		})
	}
}

func TestCDPGuardMissingInspectorsAndCancellationRefuse(t *testing.T) {
	guard, _ := newSyntheticCDPGuard()
	guard.Inspectors.Lsof = nil
	assertSyntheticGuardRefusal(t, guard.Check(context.Background()), "")

	guard, _ = newSyntheticCDPGuard()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	assertSyntheticGuardRefusal(t, guard.Check(ctx), "")
}

func assertSyntheticGuardRefusal(t *testing.T, err error, secret string) {
	t.Helper()
	if !errors.Is(err, ErrCDPGuardRefused) {
		t.Fatalf("guard error = %v, want ErrCDPGuardRefused", err)
	}
	formatted := fmt.Sprintf("%+v %#v", err, err)
	if strings.Contains(formatted, syntheticGuardEndpoint) || strings.Contains(formatted, syntheticGuardProfile) || strings.Contains(formatted, "501") {
		t.Fatalf("guard leaked endpoint, profile or PID: %q", formatted)
	}
	if secret != "" && strings.Contains(formatted, secret) {
		t.Fatalf("guard leaked raw private detail %q in %q", secret, formatted)
	}
}
