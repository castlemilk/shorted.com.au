//go:build integration

package shorts

import (
	"os"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/pkg/testpostgres"
)

// TestMain removes the shared Postgres container if a store fixture started it.
func TestMain(m *testing.M) {
	os.Exit(testpostgres.Main(m))
}
