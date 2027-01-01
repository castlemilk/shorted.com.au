package main

import (
	"bytes"
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/app"
)

func TestArchiveDependenciesWireConcreteDelete(t *testing.T) {
	dependencies := archiveDependencies()
	if dependencies.Delete == nil {
		t.Fatal("archive CLI delete dependency is nil")
	}
	if dependencies.NewLive == nil || dependencies.Writer == nil {
		t.Fatal("existing live/writer dependencies were not preserved")
	}
}

func TestArchiveDependenciesWireConcreteSeedAndVerify(t *testing.T) {
	dependencies := archiveDependencies()
	if dependencies.Seed == nil || dependencies.Verify == nil {
		t.Fatal("archive CLI seed/verify dependencies are nil")
	}
	if reflect.ValueOf(dependencies.Seed).Pointer() != reflect.ValueOf(app.NewSeed).Pointer() {
		t.Fatal("archive CLI seed dependency is not app.NewSeed")
	}
	if reflect.ValueOf(dependencies.Verify).Pointer() != reflect.ValueOf(app.NewVerify).Pointer() {
		t.Fatal("archive CLI verify dependency is not app.NewVerify")
	}
}

func TestArchiveDependenciesWireConcreteStatus(t *testing.T) {
	dependencies := archiveDependencies()
	if dependencies.Status == nil {
		t.Fatal("archive CLI status dependency is nil")
	}
	if reflect.ValueOf(dependencies.Status).Pointer() != reflect.ValueOf(app.NewStatus).Pointer() {
		t.Fatal("archive CLI status dependency is not app.NewStatus")
	}
}

func TestArchiveCLIStatusOutputsCountsOnly(t *testing.T) {
	dependencies := archiveDependencies()
	privateExploration := "synthetic-private-exploration"
	dependencies.Status = func(_ context.Context, explorationID string) (app.StatusSummary, error) {
		if explorationID != privateExploration {
			t.Fatalf("status exploration identity was not preserved: %q", explorationID)
		}
		return app.StatusSummary{
			Explorations: 1, Targets: 2, Runs: 3, Artifacts: 4,
			OriginalBytes: 1000, CompressedBytes: 400, RemainingBytes: 9000, FreeBytes: 123456,
			Outcomes: map[string]int{"fetch_success": 2, "media_downloaded": 4, "run_succeeded": 2},
		}, nil
	}
	var output bytes.Buffer
	dependencies.Writer = &output

	code := app.Run(context.Background(), []string{"status", "--exploration-id", privateExploration}, dependencies)
	if code != 0 {
		t.Fatalf("status CLI code = %d, output = %q", code, output.String())
	}
	want := "explorations=1 targets=2 runs=3 artifacts=4 original_bytes=1000 compressed_bytes=400 remaining_bytes=9000 free_bytes=123456\n" +
		"outcome.fetch_success=2\n" +
		"outcome.media_downloaded=4\n" +
		"outcome.run_succeeded=2\n"
	if output.String() != want {
		t.Fatalf("status CLI output = %q, want %q", output.String(), want)
	}
	if strings.Contains(output.String(), privateExploration) {
		t.Fatalf("status CLI leaked exploration identity: %q", output.String())
	}
}
