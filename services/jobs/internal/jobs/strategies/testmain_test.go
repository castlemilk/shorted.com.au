package strategies

import (
	"os"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/pkg/testpostgres"
)

// TestMain removes the container the parity suite starts under
// STRATEGIES_PARITY_TESTCONTAINERS=1. It starts nothing itself.
func TestMain(m *testing.M) {
	code := testpostgres.Main(m)
	cleanupDailyTemplates()
	os.Exit(code)
}
