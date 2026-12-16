package app

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
)

func TestDeleteDryRunPrintsCountsOnlyAndDoesNotApply(t *testing.T) {
	t.Parallel()

	deps := panicDependencies()
	calls := 0
	deps.Delete = func(_ context.Context, request DeleteRequest) (DeleteSummary, error) {
		calls++
		want := DeleteRequest{Source: "rea", ListingID: "synthetic-listing", Apply: false}
		if request != want {
			t.Fatalf("Delete request = %#v, want %#v", request, want)
		}
		return DeleteSummary{Targets: 1, Observations: 3, Artifacts: 2}, nil
	}
	var output bytes.Buffer
	deps.Writer = &output

	args := []string{"delete", "--source", "rea", "--listing-id", "synthetic-listing"}
	if code := Run(context.Background(), args, deps); code != 0 {
		t.Fatalf("Run() code = %d, output = %q", code, output.String())
	}
	if calls != 1 {
		t.Fatalf("Delete calls = %d, want 1", calls)
	}
	if got, want := output.String(), "targets=1 observations=3 artifacts=2\n"; got != want {
		t.Fatalf("dry-run output = %q, want %q", got, want)
	}
	if strings.Contains(output.String(), "synthetic-listing") || strings.Contains(output.String(), "rea") {
		t.Fatalf("dry-run output leaked private selection fields: %q", output.String())
	}
}

func TestDeleteApplyAndBrowserFailureReturnClosedCountsOnlyResult(t *testing.T) {
	t.Parallel()

	t.Run("apply", func(t *testing.T) {
		deps := panicDependencies()
		deps.Delete = func(_ context.Context, request DeleteRequest) (DeleteSummary, error) {
			if !request.Apply {
				t.Fatal("--apply was not forwarded")
			}
			return DeleteSummary{Targets: 1, Observations: 1, Artifacts: 1}, nil
		}
		var output bytes.Buffer
		deps.Writer = &output
		args := []string{"delete", "--source", "domain", "--listing-id", "synthetic-domain", "--apply"}
		if code := Run(context.Background(), args, deps); code != 0 {
			t.Fatalf("Run() code = %d, output = %q", code, output.String())
		}
		if got := output.String(); got != "targets=1 observations=1 artifacts=1\n" {
			t.Fatalf("applied output = %q", got)
		}
	})

	t.Run("browser cleanup failure after archive deletion", func(t *testing.T) {
		deps := panicDependencies()
		archiveDeleted := false
		deps.Delete = func(context.Context, DeleteRequest) (DeleteSummary, error) {
			// The dependency has committed archive deletion before its synthetic
			// browser cleanup fails. Run must not attempt a restoration.
			archiveDeleted = true
			return DeleteSummary{Targets: 1}, errors.New("synthetic browser cleanup failed")
		}
		var output bytes.Buffer
		deps.Writer = &output
		args := []string{"delete", "--source", "domain", "--listing-id", "must-not-be-printed", "--apply"}
		if code := Run(context.Background(), args, deps); code != 1 {
			t.Fatalf("Run() code = %d, output = %q; want operation failure 1", code, output.String())
		}
		if !archiveDeleted {
			t.Fatal("synthetic archive deletion was rolled back or never reached")
		}
		if output.String() != "class=operation_failed\n" || strings.Contains(output.String(), "must-not-be-printed") {
			t.Fatalf("failure output = %q", output.String())
		}
	})
}
