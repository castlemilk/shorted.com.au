package ownership

import (
	"testing"
	"time"
)

// TestPHDPeriodHeld keeps a fund's stored holdings when they are already the
// period a fetch would read now, and only then.
func TestPHDPeriodHeld(t *testing.T) {
	dec23 := time.Date(2026, 12, 23, 13, 0, 0, 0, time.UTC) // reads the June 2026 period
	mar31 := time.Date(2027, 3, 31, 13, 0, 0, 0, time.UTC)  // reads the December 2026 period
	for _, tc := range []struct {
		stored string
		now    time.Time
		want   bool
	}{
		{"2026-06-30", dec23, true},
		{"2026-12-31", dec23, true},
		{"2025-12-31", dec23, false},
		{"", dec23, false},
		{"2026-06-30", mar31, false},
		{"2026-12-31", mar31, true},
	} {
		if got := phdPeriodHeld(tc.stored, tc.now); got != tc.want {
			t.Errorf("stored %q at %s: %v, want %v", tc.stored, tc.now.Format("2006-01-02"), got, tc.want)
		}
	}
}
