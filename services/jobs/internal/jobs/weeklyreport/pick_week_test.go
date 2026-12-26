package weeklyreport

import (
	"context"
	"testing"
	"time"
)

func TestPreviousWeekSlug(t *testing.T) {
	for _, tc := range []struct {
		now  time.Time
		want string
	}{
		{time.Date(2026, 12, 25, 11, 0, 0, 0, time.UTC), "2026-W51"},
		{time.Date(2027, 1, 1, 11, 0, 0, 0, time.UTC), "2026-W52"},
		{time.Date(2027, 1, 8, 11, 0, 0, 0, time.UTC), "2026-W53"},
	} {
		if got := previousWeekSlug(tc.now); got != tc.want {
			t.Errorf("previousWeekSlug(%s) = %s, want %s", tc.now.Format("2006-01-02"), got, tc.want)
		}
	}
}

func TestPickWeeklySlug(t *testing.T) {
	set := func(slugs ...string) func(context.Context, string) bool {
		m := map[string]bool{}
		for _, s := range slugs {
			m[s] = true
		}
		return func(_ context.Context, s string) bool { return m[s] }
	}
	ctx := context.Background()
	for _, tc := range []struct {
		name            string
		hasData, stored []string
		want            string
	}{
		{"current week has data", []string{"W52", "W51"}, nil, "W52"},
		{"holiday week: previous week not reported yet", []string{"W51"}, nil, "W51"},
		{"holiday week: previous week already reported", []string{"W51"}, []string{"W51"}, "W52"},
		{"no data at all: keep the current week and fail", nil, nil, "W52"},
	} {
		if got := pickWeeklySlug(ctx, "W52", "W51", set(tc.hasData...), set(tc.stored...)); got != tc.want {
			t.Errorf("%s: got %s, want %s", tc.name, got, tc.want)
		}
	}
}
