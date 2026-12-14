package browser

import (
	"context"
	"errors"
	"os"
	"runtime"
	"testing"
	"time"
)

func TestProcessIdentityCurrentProcess(t *testing.T) {
	inspector := SystemProcessInspector{}
	identity, found, err := inspector.InspectProcess(context.Background(), os.Getpid())
	if runtime.GOOS != "darwin" {
		if found || !errors.Is(err, ErrProcessUnknown) {
			t.Fatalf("non-macOS inspection = (%+v, %t, %v), want fail-closed process_unknown", identity, found, err)
		}
		return
	}
	if err != nil || !found {
		t.Fatalf("inspect current process: found=%t err=%v", found, err)
	}
	if identity.PID != os.Getpid() || identity.ProcessStart <= 0 || identity.BootID == "" {
		t.Fatalf("current process identity = %+v", identity)
	}
	if identity.ProcessStart >= time.Now().Add(time.Second).UnixNano() {
		t.Fatalf("process start %d is in the future", identity.ProcessStart)
	}

	again, found, err := inspector.InspectProcess(context.Background(), os.Getpid())
	if err != nil || !found || again != identity {
		t.Fatalf("process identity is not stable: first=%+v second=%+v found=%t err=%v", identity, again, found, err)
	}
}

func TestProcessIdentityMissingProcess(t *testing.T) {
	inspector := SystemProcessInspector{}
	identity, found, err := inspector.InspectProcess(context.Background(), int(^uint32(0)>>1))
	if runtime.GOOS != "darwin" {
		if found || !errors.Is(err, ErrProcessUnknown) {
			t.Fatalf("non-macOS inspection = (%+v, %t, %v), want fail-closed process_unknown", identity, found, err)
		}
		return
	}
	if err != nil || found || identity != (ProcessIdentity{}) {
		t.Fatalf("missing process = (%+v, %t, %v), want not found", identity, found, err)
	}
}

func TestProcessIdentityRejectsInvalidPID(t *testing.T) {
	for _, pid := range []int{0, -1} {
		identity, found, err := (SystemProcessInspector{}).InspectProcess(context.Background(), pid)
		if found || !errors.Is(err, ErrProcessUnknown) || identity != (ProcessIdentity{}) {
			t.Fatalf("PID %d = (%+v, %t, %v), want process_unknown", pid, identity, found, err)
		}
	}
}

func TestProcessIdentityHonorsContextCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	identity, found, err := (SystemProcessInspector{}).InspectProcess(ctx, os.Getpid())
	if found || !errors.Is(err, context.Canceled) || identity != (ProcessIdentity{}) {
		t.Fatalf("canceled inspection = (%+v, %t, %v), want context cancellation", identity, found, err)
	}
}
