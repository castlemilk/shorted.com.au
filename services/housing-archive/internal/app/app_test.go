package app

import (
	"bytes"
	"context"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestRunGateOfflineCommandsNeverConstructLiveDependencies(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		args []string
		wire func(*Dependencies, *int)
	}{
		{
			name: "seed",
			args: []string{"seed", "--selection", "private-selection.json"},
			wire: func(deps *Dependencies, calls *int) {
				deps.Seed = func(_ context.Context, request SelectionRequest) error {
					*calls++
					if request.SelectionPath != "private-selection.json" {
						t.Fatalf("selection path = %q", request.SelectionPath)
					}
					return nil
				}
			},
		},
		{
			name: "verify",
			args: []string{"verify", "--exploration-id", "exploration-1", "--run-id", "run-1", "--mode", "partial"},
			wire: func(deps *Dependencies, calls *int) {
				deps.Verify = func(_ context.Context, request VerifyRequest) error {
					*calls++
					want := VerifyRequest{ExplorationID: "exploration-1", RunID: "run-1", Mode: "partial"}
					if request != want {
						t.Fatalf("verify request = %#v, want %#v", request, want)
					}
					return nil
				}
			},
		},
		{
			name: "status",
			args: []string{"status", "--exploration-id", "exploration-1"},
			wire: func(deps *Dependencies, calls *int) {
				deps.Status = func(_ context.Context, explorationID string) (StatusSummary, error) {
					*calls++
					if explorationID != "exploration-1" {
						t.Fatalf("exploration ID = %q", explorationID)
					}
					return StatusSummary{}, nil
				}
			},
		},
		{
			name: "dry-run delete",
			args: []string{"delete", "--source", "synthetic", "--listing-id", "listing-1"},
			wire: func(deps *Dependencies, calls *int) {
				deps.Delete = func(_ context.Context, request DeleteRequest) (DeleteSummary, error) {
					*calls++
					want := DeleteRequest{Source: "synthetic", ListingID: "listing-1", Apply: false}
					if request != want {
						t.Fatalf("delete request = %#v, want %#v", request, want)
					}
					return DeleteSummary{}, nil
				}
			},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			deps := panicDependencies()
			calls := 0
			test.wire(&deps, &calls)
			var output bytes.Buffer
			deps.Writer = &output

			if code := Run(context.Background(), test.args, deps); code != 0 {
				t.Fatalf("Run() code = %d, output = %q", code, output.String())
			}
			if calls != 1 {
				t.Fatalf("offline dependency calls = %d, want 1", calls)
			}
		})
	}
}

func TestRunGateLiveRefusesMissingFlagsAndExtraTargets(t *testing.T) {
	t.Parallel()

	for _, command := range []string{"run", "resume"} {
		t.Run(command, func(t *testing.T) {
			tests := []struct {
				name string
				args []string
			}{
				{name: "without live", args: []string{command, "--exploration-id", "exploration-1", "--target-id", "target-1"}},
				{name: "without exploration ID", args: []string{command, "--live", "--target-id", "target-1"}},
				{name: "without target ID", args: []string{command, "--live", "--exploration-id", "exploration-1"}},
				{name: "unknown extra target", args: []string{command, "--live", "--exploration-id", "exploration-1", "--target-id", "target-1", "target-2"}},
			}
			for _, test := range tests {
				t.Run(test.name, func(t *testing.T) {
					deps := panicDependencies()
					var output bytes.Buffer
					deps.Writer = &output
					if code := Run(context.Background(), test.args, deps); code == 0 {
						t.Fatalf("Run() code = 0, output = %q", output.String())
					}
					if strings.Contains(output.String(), "target-1") || strings.Contains(output.String(), "target-2") {
						t.Fatalf("refusal leaked target ID in output %q", output.String())
					}
				})
			}
		})
	}
}

func TestRunGateLiveConstructsExactlyOneTarget(t *testing.T) {
	t.Parallel()

	for _, command := range []string{"run", "resume"} {
		t.Run(command, func(t *testing.T) {
			deps := panicDependencies()
			newLiveCalls := 0
			runCalls := 0
			deps.NewLive = func(_ context.Context, request LiveRequest) (LiveRunner, error) {
				newLiveCalls++
				want := LiveRequest{
					ExplorationID: "exploration-1",
					TargetID:      "target-1",
					Resume:        command == "resume",
					Live:          true,
					Limits:        DefaultLimits(),
				}
				if !reflect.DeepEqual(request, want) {
					t.Fatalf("live request = %#v, want %#v", request, want)
				}
				return liveRunnerFunc(func(context.Context) error {
					runCalls++
					return nil
				}), nil
			}
			var output bytes.Buffer
			deps.Writer = &output

			args := []string{command, "--live", "--exploration-id", "exploration-1", "--target-id", "target-1"}
			if code := Run(context.Background(), args, deps); code != 0 {
				t.Fatalf("Run() code = %d, output = %q", code, output.String())
			}
			if newLiveCalls != 1 || runCalls != 1 {
				t.Fatalf("NewLive calls = %d, runner calls = %d; want 1 each", newLiveCalls, runCalls)
			}
			if got, want := output.String(), "run_id=run-synthetic\n"; got != want {
				t.Fatalf("successful run output = %q, want %q", got, want)
			}
		})
	}
}

func TestRunGateRejectsUnsafeAndSchedulerFlags(t *testing.T) {
	t.Parallel()

	root := filepath.Join(t.TempDir(), "housing-property-archive")
	tests := []struct {
		name string
		flag string
	}{
		{name: "root override", flag: "--root=" + root},
		{name: "fixture", flag: "--fixture=synthetic"},
		{name: "auto warm", flag: "--auto-warm"},
		{name: "all targets", flag: "--all"},
		{name: "schedule", flag: "--schedule=@daily"},
		{name: "cron", flag: "--cron=0 0 * * *"},
		{name: "interval", flag: "--interval=1h"},
		{name: "every", flag: "--every=1h"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			deps := panicDependencies()
			args := []string{"run", "--live", "--exploration-id", "exploration-1", "--target-id", "target-1", test.flag}
			if code := Run(context.Background(), args, deps); code == 0 {
				t.Fatalf("Run() accepted forbidden flag %q", test.flag)
			}
		})
	}

	if _, err := os.Stat(root); !os.IsNotExist(err) {
		t.Fatalf("refused root exists or stat failed unexpectedly: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "ledger.sqlite")); !os.IsNotExist(err) {
		t.Fatalf("refused ledger exists or stat failed unexpectedly: %v", err)
	}
}

func TestRunGateUsesFreshFlagSets(t *testing.T) {
	t.Parallel()

	for range 2 {
		deps := panicDependencies()
		deps.NewLive = func(context.Context, LiveRequest) (LiveRunner, error) {
			return liveRunnerFunc(func(context.Context) error { return nil }), nil
		}
		args := []string{"run", "--live", "--exploration-id", "exploration-1", "--target-id", "target-1"}
		if code := Run(context.Background(), args, deps); code != 0 {
			t.Fatalf("Run() code = %d on repeated invocation", code)
		}
	}
}

func TestFinalizeVerifyRequestBindsExplorationAndSecondRun(t *testing.T) {
	t.Parallel()

	deps := panicDependencies()
	calls := 0
	deps.Verify = func(_ context.Context, request VerifyRequest) error {
		calls++
		want := VerifyRequest{ExplorationID: "exploration-1", RunID: "run-second", Mode: "final", Finalize: true}
		if request != want {
			t.Fatalf("verify request = %#v, want %#v", request, want)
		}
		return nil
	}
	args := []string{"verify", "--mode", "final", "--finalize", "--exploration-id", "exploration-1", "--run-id", "run-second"}
	if code := Run(context.Background(), args, deps); code != 0 {
		t.Fatalf("Run() code = %d, want zero", code)
	}
	if calls != 1 {
		t.Fatalf("Verify calls = %d, want 1", calls)
	}
}

func TestFinalizeRejectsPartialPreFinalAndMissingIDs(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		args []string
	}{
		{name: "partial", args: []string{"verify", "--mode", "partial", "--finalize", "--exploration-id", "exploration-1", "--run-id", "run-second"}},
		{name: "pre-final", args: []string{"verify", "--mode", "pre-final", "--finalize", "--exploration-id", "exploration-1", "--run-id", "run-second"}},
		{name: "missing exploration ID", args: []string{"verify", "--mode", "final", "--finalize", "--run-id", "run-second"}},
		{name: "missing run ID", args: []string{"verify", "--mode", "final", "--finalize", "--exploration-id", "exploration-1"}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			deps := panicDependencies()
			calls := 0
			deps.Verify = func(context.Context, VerifyRequest) error {
				calls++
				return nil
			}
			var output bytes.Buffer
			deps.Writer = &output
			if code := Run(context.Background(), test.args, deps); code != 2 {
				t.Fatalf("Run() code = %d, output %q; want invalid invocation 2", code, output.String())
			}
			if calls != 0 {
				t.Fatalf("invalid finalize invocation reached Verify %d times", calls)
			}
		})
	}
}

func TestFinalizeOmittedKeepsFinalVerificationReadOnly(t *testing.T) {
	t.Parallel()

	deps := panicDependencies()
	deps.Verify = func(_ context.Context, request VerifyRequest) error {
		want := VerifyRequest{ExplorationID: "exploration-1", RunID: "run-second", Mode: "final", Finalize: false}
		if request != want {
			t.Fatalf("verify request = %#v, want read-only %#v", request, want)
		}
		return nil
	}
	args := []string{"verify", "--mode", "final", "--exploration-id", "exploration-1", "--run-id", "run-second"}
	if code := Run(context.Background(), args, deps); code != 0 {
		t.Fatalf("Run() code = %d, want zero", code)
	}
}

func TestArchiveLimits(t *testing.T) {
	t.Parallel()

	want := Limits{
		DetailBytes:          10 * 1024 * 1024,
		MaxRedirects:         5,
		NavigationTimeout:    120 * time.Second,
		InvocationTimeout:    60 * time.Minute,
		MediaBytes:           25 * 1024 * 1024,
		MaxDiscoveredEntries: 100,
		ExplorationBytes:     500 * 1024 * 1024,
	}
	if got := DefaultLimits(); got != want {
		t.Fatalf("DefaultLimits() = %#v, want %#v", got, want)
	}
}

type liveRunnerFunc func(context.Context) error

func (function liveRunnerFunc) Run(ctx context.Context) error {
	return function(ctx)
}

func (function liveRunnerFunc) RunID() string { return "run-synthetic" }

func panicDependencies() Dependencies {
	panicCall := func() {
		panic("unexpected dependency construction or call")
	}
	return Dependencies{
		Seed: func(context.Context, SelectionRequest) error {
			panicCall()
			return nil
		},
		NewLive: func(context.Context, LiveRequest) (LiveRunner, error) {
			panicCall()
			return nil, nil
		},
		Verify: func(context.Context, VerifyRequest) error {
			panicCall()
			return nil
		},
		Delete: func(context.Context, DeleteRequest) (DeleteSummary, error) {
			panicCall()
			return DeleteSummary{}, nil
		},
		Status: func(context.Context, string) (StatusSummary, error) {
			panicCall()
			return StatusSummary{}, nil
		},
		Writer: io.Discard,
	}
}
