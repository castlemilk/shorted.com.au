package features

import (
	"math"
	"testing"

	"cloud.google.com/go/civil"

	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/calendar"
)

// suspectsOf runs CASuspects over bars with the given rows for the code and the
// test calendar and the re-sync boundary of the live data.
func suspectsOf(t *testing.T, bars []Bar, rows []ASICRow) []CASuspect {
	t.Helper()
	return CASuspects(bars, rows, testCalendar(t), mustDate(t, "2026-09-29"))
}

// jumpAt returns bars from first with the close multiplied by ratio from index
// at onwards, so the bar at at moves by ratio against its predecessor.
func jumpAt(t *testing.T, first string, n, at int, ratio float64) []Bar {
	t.Helper()
	bars := barsFrom(t, first, n)
	for i := at; i < n; i++ {
		bars[i].Close *= ratio
		bars[i].AdjClose *= ratio
	}
	return bars
}

// TestCAGuardNeedsCorroboration: a large move is a suspect only with evidence
// the move is a share change: a zero-volume artifact, an up-jump at an integer
// ratio after the re-sync boundary, or a report pair that corroborates it. Real
// large moves without evidence stay in the history.
func TestCAGuardNeedsCorroboration(t *testing.T) {
	t.Run("uncorroborated up-jump before the boundary is kept", func(t *testing.T) {
		bars := jumpAt(t, "2026-09-01", 10, 3, 2.0)
		if got := suspectsOf(t, bars, nil); len(got) != 0 {
			t.Errorf("suspects = %+v, want none", got)
		}
	})
	t.Run("uncorroborated down-jump after the boundary is kept", func(t *testing.T) {
		bars := jumpAt(t, "2026-10-05", 10, 3, 0.5)
		if got := suspectsOf(t, bars, nil); len(got) != 0 {
			t.Errorf("suspects = %+v, want none", got)
		}
	})
	t.Run("uncorroborated move with no integer ratio is kept", func(t *testing.T) {
		bars := jumpAt(t, "2026-10-05", 10, 3, 1.85)
		if got := suspectsOf(t, bars, nil); len(got) != 0 {
			t.Errorf("suspects = %+v, want none", got)
		}
	})
	t.Run("a move under the threshold is never a suspect", func(t *testing.T) {
		bars := jumpAt(t, "2026-10-05", 10, 3, 1.5)
		bars[3].Volume = 0
		if got := suspectsOf(t, bars, nil); len(got) != 0 {
			t.Errorf("suspects = %+v, want none", got)
		}
	})
	t.Run("zero-volume artifact is known at its own bar", func(t *testing.T) {
		bars := jumpAt(t, "2026-10-05", 10, 3, 0.5)
		bars[3].Volume = 0
		got := suspectsOf(t, bars, nil)
		if len(got) != 1 || got[0].Kind != CAZeroVolume || got[0].KnownAt != bars[3].Date {
			t.Errorf("suspects = %+v, want one zero-volume suspect known on %s", got, bars[3].Date)
		}
	})
	t.Run("corroborated split is known when its later report is public", func(t *testing.T) {
		bars := jumpAt(t, "2026-10-05", 10, 3, 0.1)
		rows := []ASICRow{
			{Code: "ABC", ReportDate: bars[2].Date, Issued: 100_000_000},
			{Code: "ABC", ReportDate: bars[3].Date, Issued: 1_000_000_000},
		}
		got := suspectsOf(t, bars, rows)
		if len(got) != 1 || got[0].Kind != CACorroborated {
			t.Fatalf("suspects = %+v, want one corroborated suspect", got)
		}
		// The later report, dated bars[3], is public on the fourth session after
		// it, which is bars[7] in this run of weekdays.
		if got[0].KnownAt != bars[7].Date {
			t.Errorf("KnownAt = %s, want %s (the report's publication date)", got[0].KnownAt, bars[7].Date)
		}
	})
	t.Run("a share change the price does not mirror is not corroborated", func(t *testing.T) {
		bars := jumpAt(t, "2026-10-05", 10, 3, 0.5)
		rows := []ASICRow{
			{Code: "ABC", ReportDate: bars[2].Date, Issued: 100_000_000},
			{Code: "ABC", ReportDate: bars[3].Date, Issued: 1_000_000_000},
		}
		if got := suspectsOf(t, bars, rows); len(got) != 0 {
			t.Errorf("suspects = %+v, want none: 0.5 x 10 is not 1", got)
		}
	})
	t.Run("a report pair outside the window does not corroborate", func(t *testing.T) {
		bars := jumpAt(t, "2026-10-05", 14, 3, 0.1)
		rows := []ASICRow{
			{Code: "ABC", ReportDate: bars[9].Date, Issued: 100_000_000},
			{Code: "ABC", ReportDate: bars[10].Date, Issued: 1_000_000_000},
		}
		if got := suspectsOf(t, bars, rows); len(got) != 0 {
			t.Errorf("suspects = %+v, want none: the reports are seven sessions away", got)
		}
	})
	t.Run("a report pair with no publication date does not corroborate", func(t *testing.T) {
		// Reports on the 27th and 29th of February 2024, with no index session
		// from March to the end of April, so the later report has no publication
		// date. The 10x share step and the 10x price fall on the 28th would
		// otherwise be known on the 28th, before the report is public.
		cal := gapCalendar(t)
		bars := barsFrom(t, "2024-02-20", 7) // 20, 21, 22, 23, 26, 27 and 28 February
		bars[6].Close /= 10
		bars[6].AdjClose /= 10
		rows := []ASICRow{
			{Code: "ABC", ReportDate: mustDate(t, "2024-02-27"), Issued: 100_000_000},
			{Code: "ABC", ReportDate: mustDate(t, "2024-02-29"), Issued: 1_000_000_000},
		}
		if got := CASuspects(bars, rows, cal, mustDate(t, "2026-09-29")); len(got) != 0 {
			t.Errorf("suspects = %+v, want none: the corroborating report has no publication date", got)
		}
	})
	t.Run("an infinite share count does not corroborate", func(t *testing.T) {
		// Inf over Inf is NaN, which passes neither guard. The share counts are
		// unusable, so the 1.9x fall is not corroborated.
		bars := jumpAt(t, "2026-10-05", 10, 3, 1/1.9)
		rows := []ASICRow{
			{Code: "ABC", ReportDate: bars[2].Date, Issued: math.Inf(1)},
			{Code: "ABC", ReportDate: bars[3].Date, Issued: math.Inf(1)},
		}
		if got := suspectsOf(t, bars, rows); len(got) != 0 {
			t.Errorf("suspects = %+v, want none: infinite share counts cannot corroborate", got)
		}
	})
}

// gapCalendar is a calendar whose index dates run through February 2024 and
// resume in May, with ASIC reports on the 27th and 29th of February. From the
// 1st of March no session falls within the publication walk.
func gapCalendar(t *testing.T) *calendar.Calendar {
	t.Helper()
	var index []civil.Date
	for _, span := range [][2]string{{"2024-02-01", "2024-02-29"}, {"2024-05-01", "2024-05-31"}} {
		for d, end := mustDate(t, span[0]), mustDate(t, span[1]); !d.After(end); d = d.AddDays(1) {
			if w := d.Weekday(); w != 0 && w != 6 {
				index = append(index, d)
			}
		}
	}
	asic := []civil.Date{mustDate(t, "2024-02-27"), mustDate(t, "2024-02-29")}
	return calendar.New(index, asic, calendar.PublicationLagSessions)
}

// TestCAUpjumpRatios: an up-jump after the boundary is a suspect when its ratio
// is an integer of at least two within 3%. Down-jumps never are without
// corroboration.
func TestCAUpjumpRatios(t *testing.T) {
	tests := []struct {
		ratio float64
		want  bool
	}{
		{2.0, true},
		{2.02, true},
		{1.97, true},
		// Exactly 3% from an integer, which the decimal reading includes.
		{1.94, true},
		{2.06, true},
		{3.0, true},
		{4.0, true},
		{1.93, false},
		{2.07, false},
		{2.9, false},
		{2.5, false},
		{1.8, false},
	}
	for _, tc := range tests {
		bars := jumpAt(t, "2026-10-05", 10, 3, tc.ratio)
		got := suspectsOf(t, bars, nil)
		if has := len(got) == 1 && got[0].Kind == CAUpjump; has != tc.want {
			t.Errorf("ratio %v: up-jump suspect = %v, want %v (suspects %+v)", tc.ratio, has, tc.want, got)
		}
	}
	bars := jumpAt(t, "2026-10-05", 10, 3, 0.5)
	if got := suspectsOf(t, bars, nil); len(got) != 0 {
		t.Errorf("down-jump 0.5 after the boundary: suspects %+v, want none", got)
	}
}

// TestCABasisChangeMakesDaysToCoverUnknown: a suspect dated after the report
// and known by the decision date makes the report's days to cover unknown,
// while the reading itself stays reported. Known only after the decision date,
// it does not.
func TestCABasisChangeMakesDaysToCoverUnknown(t *testing.T) {
	cal := testCalendar(t)
	_, rows := septemberReports(t)
	reports := NewReports(rows, nil)
	asOf := mustDate(t, "2026-10-06")
	bars := barsFrom(t, "2026-09-09", 21)

	known := []CASuspect{{Date: mustDate(t, "2026-10-01"), KnownAt: mustDate(t, "2026-10-02"), Kind: CACorroborated}}
	got := ShortReadingV1("ABC", asOf, cal, reports, bars, known, StaleAfterSessions)
	if got.Status != StatusReported {
		t.Fatalf("status = %q, want reported", got.Status)
	}
	if got.DaysToCover != nil || got.DaysToCoverReason != ReasonBasisChange {
		t.Errorf("days to cover = %v reason %q, want unknown for %s", got.DaysToCover, got.DaysToCoverReason, ReasonBasisChange)
	}

	later := []CASuspect{{Date: mustDate(t, "2026-10-01"), KnownAt: civil.Date{Year: 2026, Month: 10, Day: 7}, Kind: CACorroborated}}
	got = ShortReadingV1("ABC", asOf, cal, reports, bars, later, StaleAfterSessions)
	if got.DaysToCover == nil || *got.DaysToCover != 0.5 {
		t.Errorf("days to cover = %v (reason %q), want 0.5: 500 positions over a 1,000 mean", got.DaysToCover, got.DaysToCoverReason)
	}
}

// TestCAUpjumpFromBoundary: an integer up-jump is a suspect on or after the
// re-sync boundary and not before it. 29 September is the boundary; the bar
// dated 28 September carries the same jump and is not a suspect.
func TestCAUpjumpFromBoundary(t *testing.T) {
	on := jumpAt(t, "2026-09-21", 10, 6, 2.0)
	if on[6].Date != mustDate(t, "2026-09-29") {
		t.Fatalf("bar 6 is %s, want 2026-09-29", on[6].Date)
	}
	got := suspectsOf(t, on, nil)
	if len(got) != 1 || got[0].Kind != CAUpjump || got[0].Date != on[6].Date {
		t.Errorf("on the boundary: suspects %+v, want one up-jump on 29 September", got)
	}

	before := jumpAt(t, "2026-09-21", 10, 5, 2.0)
	if got := suspectsOf(t, before, nil); len(got) != 0 {
		t.Errorf("the day before the boundary: suspects %+v, want none", got)
	}
}

// TestCACorroborationWindow: a report pair three sessions from the bar
// corroborates it, and a pair four sessions away does not.
func TestCACorroborationWindow(t *testing.T) {
	bars := jumpAt(t, "2026-10-05", 14, 7, 0.1)
	after := ASICRow{Code: "ABC", ReportDate: bars[7].Date, Issued: 1_000_000_000}

	inWindow := []ASICRow{{Code: "ABC", ReportDate: bars[4].Date, Issued: 100_000_000}, after}
	if got := suspectsOf(t, bars, inWindow); len(got) != 1 || got[0].Kind != CACorroborated {
		t.Errorf("pair three sessions before the bar: suspects %+v, want one corroborated", got)
	}

	outside := []ASICRow{{Code: "ABC", ReportDate: bars[3].Date, Issued: 100_000_000}, after}
	if got := suspectsOf(t, bars, outside); len(got) != 0 {
		t.Errorf("pair four sessions before the bar: suspects %+v, want none", got)
	}
}

// TestCAJumpAcrossUnpricedRow: the move is measured between the priced bars on
// either side of a row whose close is not a price. A doubling from 100 to 200
// across the dropped row is an up-jump at an integer ratio after the re-sync
// boundary, so it is a suspect on the bar that carries the new price.
func TestCAJumpAcrossUnpricedRow(t *testing.T) {
	bars := barsFrom(t, "2026-09-21", 10)
	for i := range bars {
		if i >= 6 {
			bars[i].Close = 200
		}
	}
	bars[5].Close = 0
	got := suspectsOf(t, bars, nil)
	if len(got) != 1 || got[0].Kind != CAUpjump || got[0].Date != bars[6].Date {
		t.Fatalf("suspects = %+v, want one upjump on %v", got, bars[6].Date)
	}
}

func TestCASuspectsComparesAcrossMissingCloses(t *testing.T) {
	bars := jumpAt(t, "2026-10-05", 10, 5, 0.1)
	bars[0].Close = 0
	bars[3].Close = math.NaN()
	bars[4].Close = 0
	rows := []ASICRow{
		{ReportDate: bars[5].Date, Issued: 1_000},
		{ReportDate: bars[2].Date, Issued: 100},
	}
	got := suspectsOf(t, bars, rows)
	if len(got) != 1 || got[0].Kind != CACorroborated || got[0].Date != bars[5].Date {
		t.Fatalf("suspects = %+v, want one corroborated split on %s", got, bars[5].Date)
	}
	if rows[0].Issued != 1_000 {
		t.Fatal("sorting the corroborating reports changed the caller’s input")
	}
}

func TestCASuspectsFlatHistoryAllocations(t *testing.T) {
	bars := barsFrom(t, "2026-09-01", 500)
	rows := make([]ASICRow, len(bars))
	for i := range bars {
		rows[i] = ASICRow{ReportDate: bars[i].Date, Issued: 100}
	}
	cal := testCalendar(t)
	allocs := testing.AllocsPerRun(10, func() {
		if got := CASuspects(bars, rows, cal, bars[0].Date); len(got) != 0 {
			t.Fatalf("flat history produced %+v", got)
		}
	})
	if allocs != 0 {
		t.Errorf("flat history allocated %.0f times, want zero", allocs)
	}
}
