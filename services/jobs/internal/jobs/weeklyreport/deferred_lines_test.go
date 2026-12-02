package weeklyreport

import (
	"strings"
	"testing"
)

// Every row below is as ASIC published it (RR<date>-001-SSDailyAggShortPos.csv).

var (
	gmd1125  = issueLine{Code: "GMD", Name: "GENESIS MINERALS ORDINARY", Total: 1175119863, Short: 244407875}
	gmdn1125 = issueLine{Code: "GMDN", Name: "GENESIS MINERALS DEF EX VAU", Total: 803445620, Short: 70701}
	// GMD's total in issue on 2026-11-17, the day before GMDN first appears.
	gmdHistory = deferredHistory{FirstSeen: "2026-11-18", ParentTotalBefore: 1175089328, HasParentBefore: true}
)

func TestDeferredPairs(t *testing.T) {
	lines := []issueLine{
		gmd1125, gmdn1125,
		{Code: "PLS", Name: "PLS GROUP LTD ORDINARY", Total: 3225946768},
		{Code: "ZIP", Name: "ZIP CO LTD.. ORDINARY", Total: 1245921802, Short: 205866},
		{Code: "ZIPDC", Name: "ZIP CO LTD.. DEFERRED SETTLEMENT", Total: 249191788},
		// Rights are not shares in issue (2026-11-04).
		{Code: "ADX", Name: "ADX ENERGY LTD ORDINARY", Total: 1083863398},
		{Code: "ADXR", Name: "ADX ENERGY LTD RIGHTS 18-NOV-26 DEF", Total: 433545360},
		// A code prefix alone is not a relationship.
		{Code: "LOT", Name: "LOTUS RESOURCES LTD ORDINARY", Total: 547045342},
		{Code: "LOTDA", Name: "SOMEONE ELSE LTD DEFERRED SETTLEMENT", Total: 547045342},
		// A deferred line with no ordinary line beside it.
		{Code: "XYZDA", Name: "XYZ LTD DEFERRED SETTLEMENT", Total: 1000},
	}
	got := map[string]string{}
	for _, p := range deferredPairs(lines) {
		got[p.Parent.Code] = p.Deferred.Code
	}
	if len(got) != 2 || got["GMD"] != "GMDN" || got["ZIP"] != "ZIPDC" {
		t.Fatalf("want GMD/GMDN and ZIP/ZIPDC only, got %v", got)
	}
}

func TestWithholdReason(t *testing.T) {
	pdiHistory := deferredHistory{FirstSeen: "2026-08-26", ParentTotalBefore: 4940077185, HasParentBefore: true}
	pdidb := func(short float64) issueLine {
		return issueLine{Code: "PDIDB", Name: "PDI GOLD LTD DEFERRED SETTLEMENT", Total: 988015437, Short: short}
	}
	pdi := func(total, short float64) issueLine {
		return issueLine{Code: "PDI", Name: "PDI GOLD LTD ORDINARY", Total: total, Short: short}
	}

	cases := []struct {
		name string
		pair deferredPair
		hist deferredHistory
		date string
		want bool
	}{
		// 20.80% on a total that leaves the 803m Vault shares out.
		{"GMD while GMDN is separate", deferredPair{gmd1125, gmdn1125}, gmdHistory, "2026-11-25", true},
		// 2026-11-26: GMDN is still listed, but GMD's total is 1,978,158,119 and it reads 7.16%.
		{"GMD once the shares have joined", deferredPair{
			issueLine{Code: "GMD", Name: "GENESIS MINERALS ORDINARY", Total: 1978158119, Short: 141718899},
			issueLine{Code: "GMDN", Name: "GENESIS MINERALS DEF EX VAU", Total: 803038256, Short: 70701},
		}, gmdHistory, "2026-11-26", false},
		// Consolidation, before the switch: PDI read 0.00% days after 3.60%.
		{"PDI before its consolidation switches", deferredPair{pdi(4940077185, 183535), pdidb(24921563)}, pdiHistory, "2026-09-01", true},
		// The switch day: total already 988m, positions still split (1.30%).
		{"PDI on the switch day", deferredPair{pdi(988014707, 12860196), pdidb(9389317)}, pdiHistory, "2026-09-04", true},
		{"PDI the session after", deferredPair{pdi(988014707, 33139961), pdidb(9993)}, pdiHistory, "2026-09-07", false},
		// ASIC still listed PDIDB (8,633 short) in late November. A lookback
		// that starts after the switch sees an unchanged total; age clears it.
		{"PDI with a leftover deferred row", deferredPair{pdi(988695371, 51800098), pdidb(8633)},
			deferredHistory{FirstSeen: "2026-07-27", ParentTotalBefore: 988695371, HasParentBefore: true}, "2026-11-24", false},
		// ZIP read 0.02% on 2026-11-25 after 8.52% on 2026-11-20.
		{"ZIP mid consolidation", deferredPair{
			issueLine{Code: "ZIP", Name: "ZIP CO LTD.. ORDINARY", Total: 1245921802, Short: 205866},
			issueLine{Code: "ZIPDC", Name: "ZIP CO LTD.. DEFERRED SETTLEMENT", Total: 249191788, Short: 0},
		}, deferredHistory{FirstSeen: "2026-11-23", ParentTotalBefore: 1245921802, HasParentBefore: true}, "2026-11-25", true},
		{"no earlier row for the ordinary line", deferredPair{gmd1125, gmdn1125}, deferredHistory{FirstSeen: "2026-11-18"}, "2026-11-25", true},
		{"history unreadable", deferredPair{gmd1125, gmdn1125}, deferredHistory{}, "2026-11-25", true},
	}
	for _, tc := range cases {
		reason, got := withholdReason(tc.pair, tc.hist, tc.date)
		if got != tc.want {
			t.Errorf("%s: withheld = %v, want %v (%s)", tc.name, got, tc.want, reason)
		}
		if got && reason == "" {
			t.Errorf("%s: a withheld stock must carry its reason", tc.name)
		}
		if strings.Contains(reason, "%") {
			t.Errorf("%s: the reason must not carry a percentage: %s", tc.name, reason)
		}
	}
}

// The W48 report as published named GMD most shorted at 20.80%. With the
// guard PLS leads on ASIC's own figure and GMD is in no list.
func TestDropWithheldTakesGMDOutOfTheLists(t *testing.T) {
	current := []stockRow{
		{Code: "GMD", Name: "GENESIS MINERALS ORDINARY", ShortPct: 20.80, ShortShares: 244407875},
		{Code: "PLS", Name: "PLS GROUP LTD ORDINARY", ShortPct: 19.39, ShortShares: 625460299},
		{Code: "LOT", Name: "LOTUS RESOURCES LTD ORDINARY", ShortPct: 17.08, ShortShares: 93425586},
	}
	previous := []stockRow{
		{Code: "PLS", Name: "PLS GROUP LTD ORDINARY", ShortPct: 17.88},
		{Code: "GMD", Name: "GENESIS MINERALS ORDINARY", ShortPct: 8.58},
	}
	reason, ok := withholdReason(deferredPair{gmd1125, gmdn1125}, gmdHistory, "2026-11-25")
	if !ok {
		t.Fatal("GMD must be withheld on 2026-11-25")
	}
	withheld := map[string]withheldStock{"GMD": {Code: "GMD", Name: gmd1125.Name, Date: "2026-11-25", Reason: reason}}
	cur, prev := dropWithheld(current, withheld), dropWithheld(previous, withheld)

	top := buildTopStocks(cur, prev)
	if len(top) != 2 || top[0].Code != "PLS" || top[0].ShortPct != 19.39 || top[0].Rank != 1 {
		t.Fatalf("want PLS first with ASIC's own figure, got %+v", top)
	}
	if stats := calculateStats(cur, prev); stats.MaxShortCode != "PLS" {
		t.Errorf("max short code: want PLS, got %s", stats.MaxShortCode)
	}
	prevMap := map[string]float64{}
	for _, s := range prev {
		prevMap[s.Code] = s.ShortPct
	}
	for _, c := range moverCandidates(cur, prevMap) {
		if c.Code == "GMD" {
			t.Error("GMD must not be a mover candidate")
		}
	}
	if len(current) != 3 || len(previous) != 2 {
		t.Error("the input rows must not be modified")
	}
	if got := dropWithheld(current, nil); len(got) != 3 {
		t.Error("nothing withheld must return every row")
	}

	data := &ReportData{ExtraContext: "existing"}
	applyWithheld(data, withheld)
	if len(data.WithheldCodes) != 1 || data.WithheldCodes[0] != "GMD" {
		t.Fatalf("withheld codes: got %v", data.WithheldCodes)
	}
	for _, want := range []string{"existing", "GMD (GENESIS MINERALS ORDINARY), on 2026-11-25", "GMDN", "803445620", "1175119863", "Do not rank"} {
		if !strings.Contains(data.ExtraContext, want) {
			t.Errorf("note is missing %q:\n%s", want, data.ExtraContext)
		}
	}
	if strings.Contains(data.ExtraContext, "%") || strings.Contains(data.ExtraContext, "20.8") {
		t.Errorf("the note must not carry the withheld figure:\n%s", data.ExtraContext)
	}
	if !validCodeSet(data)["GMD"] {
		t.Error("the quality checker must accept a withheld code as real")
	}

	empty := &ReportData{}
	applyWithheld(empty, nil)
	if empty.ExtraContext != "" || empty.WithheldCodes != nil {
		t.Errorf("nothing withheld must change nothing, got %+v", empty)
	}
}
