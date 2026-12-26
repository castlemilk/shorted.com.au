//go:build darwin

package browser

import (
	"context"
	"errors"
	"fmt"
	"math"

	"golang.org/x/sys/unix"
)

// ErrProcessUnknown is the closed error class for process inspection failures.
// A missing process is reported separately through the found result.
var ErrProcessUnknown = errors.New("process_unknown")

// ProcessIdentity distinguishes a process from a later process that reuses its
// PID. ProcessStart is the OS-reported start time in Unix nanoseconds.
type ProcessIdentity struct {
	PID          int
	ProcessStart int64
	BootID       string
}

// ProcessInspector permits deterministic lease tests without consulting the
// host process table. Production uses SystemProcessInspector.
type ProcessInspector interface {
	InspectProcess(context.Context, int) (identity ProcessIdentity, found bool, err error)
}

// SystemProcessInspector reads macOS kernel process and boot identity.
type SystemProcessInspector struct{}

func (SystemProcessInspector) InspectProcess(ctx context.Context, pid int) (ProcessIdentity, bool, error) {
	return inspectProcess(ctx, pid)
}

func inspectProcess(ctx context.Context, pid int) (ProcessIdentity, bool, error) {
	if err := ctx.Err(); err != nil {
		return ProcessIdentity{}, false, err
	}
	if pid <= 0 {
		return ProcessIdentity{}, false, fmt.Errorf("%w: invalid pid", ErrProcessUnknown)
	}
	boot, err := unix.SysctlTimeval("kern.boottime")
	if err != nil {
		return ProcessIdentity{}, false, fmt.Errorf("%w: boot identity: %v", ErrProcessUnknown, err)
	}
	processes, err := unix.SysctlKinfoProcSlice("kern.proc.pid", pid)
	if errors.Is(err, unix.ESRCH) {
		return ProcessIdentity{}, false, nil
	}
	if err != nil {
		return ProcessIdentity{}, false, fmt.Errorf("%w: process lookup: %v", ErrProcessUnknown, err)
	}
	if len(processes) == 0 {
		return ProcessIdentity{}, false, nil
	}
	if len(processes) != 1 || processes[0].Proc.P_pid != int32(pid) {
		return ProcessIdentity{}, false, fmt.Errorf("%w: inconsistent process lookup", ErrProcessUnknown)
	}
	start, err := unixNanoseconds(processes[0].Proc.P_starttime.Sec, int64(processes[0].Proc.P_starttime.Usec))
	if err != nil || start <= 0 {
		return ProcessIdentity{}, false, fmt.Errorf("%w: invalid process start", ErrProcessUnknown)
	}
	bootID, err := bootIdentity(boot.Sec, int64(boot.Usec))
	if err != nil {
		return ProcessIdentity{}, false, err
	}
	if err := ctx.Err(); err != nil {
		return ProcessIdentity{}, false, err
	}
	return ProcessIdentity{PID: pid, ProcessStart: start, BootID: bootID}, true, nil
}

func unixNanoseconds(seconds, microseconds int64) (int64, error) {
	if seconds < 0 || microseconds < 0 || microseconds >= 1_000_000 || seconds > (math.MaxInt64-microseconds*1_000)/1_000_000_000 {
		return 0, fmt.Errorf("%w: invalid kernel timestamp", ErrProcessUnknown)
	}
	return seconds*1_000_000_000 + microseconds*1_000, nil
}

func bootIdentity(seconds, microseconds int64) (string, error) {
	if _, err := unixNanoseconds(seconds, microseconds); err != nil || seconds <= 0 {
		return "", fmt.Errorf("%w: invalid boot identity", ErrProcessUnknown)
	}
	return fmt.Sprintf("%d.%06d", seconds, microseconds), nil
}
