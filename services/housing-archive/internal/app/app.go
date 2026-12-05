package app

import (
	"context"
	"flag"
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
	Outcomes        map[string]int
}

type LiveRunner interface {
	Run(context.Context) error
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
	if flags.Parse(args) != nil || flags.NArg() != 0 || !*live || *explorationID == "" || *targetID == "" {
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
	if err != nil || runner == nil {
		return operationFailed(writer)
	}
	if runner.Run(ctx) != nil {
		return operationFailed(writer)
	}
	return 0
}

func runVerify(ctx context.Context, args []string, dependencies Dependencies, writer io.Writer) int {
	flags := newFlagSet("verify")
	explorationID := flags.String("exploration-id", "", "exploration ID")
	runID := flags.String("run-id", "", "run ID")
	mode := flags.String("mode", "partial", "verification mode")
	if flags.Parse(args) != nil || flags.NArg() != 0 || *explorationID == "" {
		return invalidInvocation(writer)
	}
	if dependencies.Verify == nil {
		return operationFailed(writer)
	}
	request := VerifyRequest{ExplorationID: *explorationID, RunID: *runID, Mode: *mode}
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
	if _, err := dependencies.Delete(ctx, request); err != nil {
		return operationFailed(writer)
	}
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
	if _, err := dependencies.Status(ctx, *explorationID); err != nil {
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
