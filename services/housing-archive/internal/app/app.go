package app

import (
	"context"
	"flag"
	"fmt"
	"io"
	"time"
)

// Dependencies keeps command parsing separate from storage and live acquisition.
// NewLive is the only seam permitted to construct network or browser adapters.
type Dependencies struct {
	Seed    func(context.Context, SelectionRequest) error
	NewLive func(context.Context, LiveRequest) (LiveRunner, error)
	Verify  func(context.Context, VerifyRequest) error
	Delete  func(context.Context, DeleteRequest) (DeleteSummary, error)
	Status  func(context.Context, string) (StatusSummary, error)
	Writer  io.Writer
}

type SelectionRequest struct {
	SelectionPath string
}

type LiveRequest struct {
	ExplorationID string
	TargetID      string
	Resume        bool
	Live          bool
	Limits        Limits
}

type VerifyRequest struct {
	ExplorationID string
	RunID         string
	Mode          string
	Finalize      bool
}

type DeleteRequest struct {
	Source    string
	ListingID string
	Apply     bool
}

type DeleteSummary struct {
	Targets      int
	Observations int
	Artifacts    int
}

type StatusSummary struct {
	Explorations    int
	Targets         int
	Runs            int
	Artifacts       int
	OriginalBytes   int64
	CompressedBytes int64
	RemainingBytes  int64
	FreeBytes       int64
	Members         []StatusMember
	Outcomes        map[string]int
}

// StatusMember exposes only the internal run binding needed for verification;
// target, source, listing and exploration identities stay out of status output.
type StatusMember struct {
	SmokeRunID    string
	SmokeSequence int
}

type LiveRunner interface {
	Run(context.Context) error
	// RunID is meaningful only after Run succeeds. Failed runs never print it.
	RunID() string
}

type Limits struct {
	DetailBytes          int64
	MaxRedirects         int
	NavigationTimeout    time.Duration
	InvocationTimeout    time.Duration
	MediaBytes           int64
	MaxDiscoveredEntries int
	ExplorationBytes     int64
}

func DefaultLimits() Limits {
	return Limits{
		DetailBytes:          10 * 1024 * 1024,
		MaxRedirects:         5,
		NavigationTimeout:    120 * time.Second,
		InvocationTimeout:    60 * time.Minute,
		MediaBytes:           25 * 1024 * 1024,
		MaxDiscoveredEntries: 100,
		ExplorationBytes:     500 * 1024 * 1024,
	}
}

// Run parses one command without touching the archive root. Live dependencies
// are constructed only after every explicit one-target live gate has passed.
func Run(ctx context.Context, args []string, dependencies Dependencies) int {
	writer := dependencies.Writer
	if writer == nil {
		writer = io.Discard
	}
	if len(args) == 0 {
		return invalidInvocation(writer)
	}

	switch args[0] {
	case "seed":
		return runSeed(ctx, args[1:], dependencies, writer)
	case "run", "resume":
		return runLive(ctx, args[0], args[1:], dependencies, writer)
	case "verify":
		return runVerify(ctx, args[1:], dependencies, writer)
	case "delete":
		return runDelete(ctx, args[1:], dependencies, writer)
	case "status":
		return runStatus(ctx, args[1:], dependencies, writer)
	default:
		return invalidInvocation(writer)
	}
}

func runSeed(ctx context.Context, args []string, dependencies Dependencies, writer io.Writer) int {
	flags := newFlagSet("seed")
	selection := flags.String("selection", "", "local selection JSON")
	if flags.Parse(args) != nil || flags.NArg() != 0 || *selection == "" {
		return invalidInvocation(writer)
	}
	if dependencies.Seed == nil {
		return operationFailed(writer)
	}
	if dependencies.Seed(ctx, SelectionRequest{SelectionPath: *selection}) != nil {
		return operationFailed(writer)
	}
	return 0
}

func runLive(ctx context.Context, command string, args []string, dependencies Dependencies, writer io.Writer) int {
	flags := newFlagSet(command)
	live := flags.Bool("live", false, "explicitly authorize live acquisition")
	explorationID := flags.String("exploration-id", "", "exploration ID")
	targetID := flags.String("target-id", "", "one target ID")
	if invalidLiveFlagSpelling(args) || duplicateLiveFlags(args) || flags.Parse(args) != nil || flags.NArg() != 0 || !*live || *explorationID == "" || *targetID == "" {
		return invalidInvocation(writer)
	}
	if dependencies.NewLive == nil {
		return operationFailed(writer)
	}

	request := LiveRequest{
		ExplorationID: *explorationID,
		TargetID:      *targetID,
		Resume:        command == "resume",
		Live:          true,
		Limits:        DefaultLimits(),
	}
	runner, err := dependencies.NewLive(ctx, request)
	if err != nil {
		return liveOperationFailed(writer, err)
	}
	if runner == nil {
		return liveOperationFailed(writer, nil)
	}
	if err := runner.Run(ctx); err != nil {
		return liveOperationFailed(writer, err)
	}
	runID := runner.RunID()
	if !internalSelectionID.MatchString(runID) {
		return operationFailed(writer)
	}
	if _, err := fmt.Fprintf(writer, "run_id=%s\n", runID); err != nil {
		return operationFailed(writer)
	}
	return 0
}

// Live acquisition has one exact spelling; the flag package's single-dash
// aliases and mixed-form duplicates are not alternate live entry points.
func invalidLiveFlagSpelling(args []string) bool {
	for _, argument := range args {
		if len(argument) != 0 && argument[0] == '-' && (len(argument) == 1 || argument[1] != '-') {
			return true
		}
	}
	return false
}

// The flag package accepts repeated values and keeps the last one. Live target
// selection is not allowed to be ambiguous, even when both values are identical.
func duplicateLiveFlags(args []string) bool {
	seen := make(map[string]bool, 3)
	for _, argument := range args {
		name := ""
		switch {
		case argument == "--live" || len(argument) > len("--live=") && argument[:len("--live=")] == "--live=":
			name = "live"
		case argument == "--exploration-id" || len(argument) > len("--exploration-id=") && argument[:len("--exploration-id=")] == "--exploration-id=":
			name = "exploration-id"
		case argument == "--target-id" || len(argument) > len("--target-id=") && argument[:len("--target-id=")] == "--target-id=":
			name = "target-id"
		}
		if name == "" {
			continue
		}
		if seen[name] {
			return true
		}
		seen[name] = true
	}
	return false
}

func runVerify(ctx context.Context, args []string, dependencies Dependencies, writer io.Writer) int {
	flags := newFlagSet("verify")
	explorationID := flags.String("exploration-id", "", "exploration ID")
	runID := flags.String("run-id", "", "run ID")
	mode := flags.String("mode", "partial", "verification mode")
	finalize := flags.Bool("finalize", false, "publish manifest-bound final completion")
	if flags.Parse(args) != nil || flags.NArg() != 0 || *explorationID == "" ||
		(*finalize && (*mode != "final" || *runID == "")) {
		return invalidInvocation(writer)
	}
	if dependencies.Verify == nil {
		return operationFailed(writer)
	}
	request := VerifyRequest{ExplorationID: *explorationID, RunID: *runID, Mode: *mode, Finalize: *finalize}
	if dependencies.Verify(ctx, request) != nil {
		return operationFailed(writer)
	}
	return 0
}

func runDelete(ctx context.Context, args []string, dependencies Dependencies, writer io.Writer) int {
	flags := newFlagSet("delete")
	source := flags.String("source", "", "source")
	listingID := flags.String("listing-id", "", "listing ID")
	apply := flags.Bool("apply", false, "apply takedown")
	if flags.Parse(args) != nil || flags.NArg() != 0 || *source == "" || *listingID == "" {
		return invalidInvocation(writer)
	}
	if dependencies.Delete == nil {
		return operationFailed(writer)
	}
	request := DeleteRequest{Source: *source, ListingID: *listingID, Apply: *apply}
	summary, err := dependencies.Delete(ctx, request)
	if err != nil {
		return operationFailed(writer)
	}
	// Takedown reports aggregate counts only; source and listing identity never
	// cross the CLI's output boundary.
	_, _ = fmt.Fprintf(writer, "targets=%d observations=%d artifacts=%d\n", summary.Targets, summary.Observations, summary.Artifacts)
	return 0
}

func runStatus(ctx context.Context, args []string, dependencies Dependencies, writer io.Writer) int {
	flags := newFlagSet("status")
	explorationID := flags.String("exploration-id", "", "exploration ID")
	if flags.Parse(args) != nil || flags.NArg() != 0 || *explorationID == "" {
		return invalidInvocation(writer)
	}
	if dependencies.Status == nil {
		return operationFailed(writer)
	}
	summary, err := dependencies.Status(ctx, *explorationID)
	if err != nil {
		return operationFailed(writer)
	}
	if err := formatStatusSummary(writer, summary); err != nil {
		return operationFailed(writer)
	}
	return 0
}

func newFlagSet(name string) *flag.FlagSet {
	flags := flag.NewFlagSet(name, flag.ContinueOnError)
	// Flag package diagnostics can echo supplied values. Emit only closed classes.
	flags.SetOutput(io.Discard)
	return flags
}

func invalidInvocation(writer io.Writer) int {
	writeClass(writer, "invalid_invocation")
	return 2
}

func operationFailed(writer io.Writer) int {
	writeClass(writer, "operation_failed")
	return 1
}

func writeClass(writer io.Writer, class string) {
	_, _ = io.WriteString(writer, "class="+class+"\n")
}
