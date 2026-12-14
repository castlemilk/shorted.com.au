// Command shorted is the single batch-job binary: `shorted <job> [flags]`.
//
// Every scheduled collector/crawler/report tool becomes a subcommand of this
// one binary and one container image, per docs/jobs-consolidation-plan.md.
// Dispatch is stdlib flag.FlagSet-per-subcommand — deliberately no CLI
// framework dependency.
//
//	shorted                      list the available jobs
//	shorted influence -mode tax  run a job with its own flags
//	shorted reports coverage -h  nested job groups
//	shorted -verbose reports sync -limit 10
//
// Global flags (-dry-run, -verbose) go BEFORE the job name and become the
// default for the matching per-job flag, so existing per-job invocations are
// unchanged.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"strconv"

	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/alerts"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/announcements"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/cronreporter"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/discovery"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/economy"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/influence"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/keymetrics"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/marketdata"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/news"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/ownership"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/picks"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/reportextract"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/reports"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/review"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/shortdatasync"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/signals"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/strategies"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/weeklyreport"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/pdfchild"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/runner"
	"github.com/castlemilk/shorted.com.au/services/pkg/jobruntime"
)

// jobs is the registry of everything this binary can run.
func jobs() *runner.Registry {
	return runner.NewRegistry(
		alerts.Job(),
		announcements.Job(),
		cronreporter.Job(),
		discovery.Job(),
		economy.Job(),
		reportextract.DirectorTradesJob(),
		influence.Job(),
		keymetrics.Job(),
		marketdata.Group(),
		news.Job(),
		ownership.Job(),
		picks.Job(),
		reportextract.Group(),
		reports.Group(),
		review.Job(),
		shortdatasync.Job(),
		strategies.Job(),
		signals.Job(),
		weeklyreport.Job(),
	)
}

func main() {
	// A PDF reader child (package pdfchild) is this binary started with one
	// environment variable; it reads stdin and exits before any flag parsing.
	if handled, code := pdfchild.Serve(map[string]pdfchild.Extract{
		reportextract.PDFTextMode: reportextract.ExtractPDFText,
		ownership.PDFLayoutMode:   ownership.LayoutText,
	}); handled {
		os.Exit(code)
	}

	if err := jobruntime.ApplyMemoryBudget(); err != nil {
		log.Print(err)
		os.Exit(2)
	}
	os.Exit(run())
}

func run() int {
	log.SetFlags(log.LstdFlags | log.Lmsgprefix)

	registry := jobs()

	root := flag.NewFlagSet("shorted", flag.ContinueOnError)
	root.SetOutput(os.Stderr)
	dryRun := root.Bool("dry-run", false, "Global default for per-job -dry-run (jobs that support it)")
	verbose := root.Bool("verbose", false, "Global default for per-job -verbose (jobs that support it)")
	maxWorkers := root.Int("max-workers", 0, "Maximum concurrent workers per job phase (defaults to SHORTED_MAX_WORKERS)")
	profileDir := root.String("profile-dir", "", "Create a new private directory for Go CPU, heap, block and mutex profiles")
	root.Usage = func() {
		registry.PrintUsage(os.Stderr, "shorted")
		fmt.Fprintf(os.Stderr, "\nGlobal flags (before the job name):\n")
		root.PrintDefaults()
	}

	if err := root.Parse(os.Args[1:]); err != nil {
		// flag prints the error/usage itself.
		return 2
	}

	if root.NArg() == 0 {
		root.Usage()
		return 2
	}

	if raw := os.Getenv("SHORTED_MAX_WORKERS"); raw != "" {
		ceiling, err := strconv.Atoi(raw)
		if err != nil || ceiling < 1 {
			fmt.Fprintln(os.Stderr, "SHORTED_MAX_WORKERS must be a positive integer")
			return 2
		}
		if *maxWorkers == 0 || ceiling < *maxWorkers {
			*maxWorkers = ceiling
		}
	}
	if *maxWorkers < 0 {
		fmt.Fprintln(os.Stderr, "-max-workers must be nonnegative")
		return 2
	}
	ctx, stop := runner.SignalContext(context.Background())
	defer stop()
	ctx = runner.WithGlobals(ctx, runner.Globals{DryRun: *dryRun, Verbose: *verbose, MaxWorkers: *maxWorkers})

	finish, err := jobruntime.StartProfiles(*profileDir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	err = registry.Dispatch(ctx, "shorted", root.Args(), os.Stderr)
	if profileErr := finish(); profileErr != nil {
		fmt.Fprintln(os.Stderr, profileErr)
		if err == nil {
			return 1
		}
	}
	switch {
	case err == nil:
		return 0
	case errors.Is(err, runner.ErrUsage):
		return 2
	default:
		// ExitCodeOf is 1 for ordinary failures; a job that needs a caller to
		// branch on the code returns a *runner.ExitCodeError instead of calling
		// os.Exit, so its deferred cleanup and the runner's end-of-job line
		// still happen.
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		return runner.ExitCodeOf(err)
	}
}
