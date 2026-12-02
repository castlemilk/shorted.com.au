package jobruntime

import (
	"runtime/debug"
	"testing"
)

func TestMemoryBudget(t *testing.T) {
	original := debug.SetMemoryLimit(-1)
	t.Cleanup(func() { debug.SetMemoryLimit(original) })
	for _, tc := range []struct {
		name, bytes, override string
		want                  int64
		bad                   bool
	}{
		{"container", "536870912", "", 402653184, false},
		{"explicit", "536870912", "384MiB", original, false},
		{"local", "", "", original, false},
		{"invalid", "-4", "", original, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			debug.SetMemoryLimit(original)
			t.Setenv("SHORTED_CONTAINER_MEMORY_BYTES", tc.bytes)
			t.Setenv("GOMEMLIMIT", tc.override)
			if err := ApplyMemoryBudget(); (err != nil) != tc.bad {
				t.Fatalf("unexpected error %v", err)
			}
			if got := debug.SetMemoryLimit(-1); got != tc.want {
				t.Fatalf("limit %d, want %d", got, tc.want)
			}
		})
	}
}
