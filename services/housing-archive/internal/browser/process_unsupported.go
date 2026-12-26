//go:build !darwin

package browser

import (
	"context"
	"errors"
	"fmt"
)

// ErrProcessUnknown is the closed error class for process inspection failures.
// Unsupported production platforms never infer liveness from a PID alone.
var ErrProcessUnknown = errors.New("process_unknown")

type ProcessIdentity struct {
	PID          int
	ProcessStart int64
	BootID       string
}

type ProcessInspector interface {
	InspectProcess(context.Context, int) (identity ProcessIdentity, found bool, err error)
}

// SystemProcessInspector fails closed on non-macOS production systems.
type SystemProcessInspector struct{}

func (SystemProcessInspector) InspectProcess(ctx context.Context, pid int) (ProcessIdentity, bool, error) {
	return inspectProcess(ctx, pid)
}

func inspectProcess(ctx context.Context, _ int) (ProcessIdentity, bool, error) {
	if err := ctx.Err(); err != nil {
		return ProcessIdentity{}, false, err
	}
	return ProcessIdentity{}, false, fmt.Errorf("%w: unsupported platform", ErrProcessUnknown)
}
