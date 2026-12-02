// Package jobruntime configures resource budgets shared by the Go job binaries.
package jobruntime

import (
	"fmt"
	"os"
	"runtime/debug"
	"strconv"
)

// ApplyMemoryBudget reserves one quarter of the container for stacks outside Go,
// native libraries and other processes. Explicit operator tuning takes precedence.
func ApplyMemoryBudget() error {
	raw := os.Getenv("SHORTED_CONTAINER_MEMORY_BYTES")
	if raw == "" || os.Getenv("GOMEMLIMIT") != "" {
		return nil
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < 4 {
		return fmt.Errorf("SHORTED_CONTAINER_MEMORY_BYTES must be a positive container byte limit of at least 4")
	}
	debug.SetMemoryLimit(n - n/4)
	return nil
}
