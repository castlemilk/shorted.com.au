package influence

import (
	"strings"
	"testing"
)

func TestGrantConnectParseCSVAndResolveExactABN(t *testing.T) {
	csvData := "\xEF\xBB\xBFGrantConnect Export Generated 2026-08-01\n" +
		"GA ID,Agency,Grant Opportunity,Recipient,Recipient ABN,Value (AUD),Approval Date,Start Date,End Date,Recipient State,Recipient Postcode\n" +
		"GA-2025-001,Department of Industry,Modern Manufacturing Initiative,BHP Group Limited,49 004 028 077,\"$12,500,000.50\",15-Mar-2025,01/04/2025,2027-06-30,Victoria,3000\n" +
		"GA-2025-002,Department of Health,Medical Research Future Fund,BHP Group Limited,99 999 999 999,450000,20/03/2025,01/05/2025,30/06/2026,NSW,2000\n" +
		"GA-2025-003,Department of Defence,Defence Innovation Hub,Small Regional Co Pty Ltd,NULL,N/A,01 Apr 2025,,,qld,4000\n" +
		"GA-2025-004,Department of Energy,Clean Tech Fund,AGL Energy Limited,74-115-061-375,\"AUD 1,200,000\",2025-02-10,2025-03-01,2026-03-01,New South Wales,2000\n"

	parsed, err := parseGrantConnectCSV(strings.NewReader(csvData), "https://www.grants.gov.au/export.csv")
	if err != nil {
		t.Fatalf("parseGrantConnectCSV: %v", err)
	}
	if len(parsed) != 4 {
		t.Fatalf("parsed %d rows, want 4", len(parsed))
	}

	// Before spine resolution, every parsed row must default to unmatched with empty StockCode.
	for _, r := range parsed {
		if r.MatchConfidence != GrantMatchUnmatched || r.StockCode != "" {
			t.Errorf("pre-resolution row %s = (%q, %q), want (unmatched, \"\")", r.GrantAwardID, r.MatchConfidence, r.StockCode)
		}
		if r.Source != grantConnectTableSource || r.SourceLicence != grantConnectLicence {
			t.Errorf("row %s provenance = (%q, %q)", r.GrantAwardID, r.Source, r.SourceLicence)
		}
	}

	// ABR/company-metadata exact ABN spine.
	spine := map[string]EntityMapping{
		"49004028077": {ABN: "49004028077", StockCode: "BHP", CompanyName: "BHP Group Limited"},
		"74115061375": {ABN: "74115061375", StockCode: "AGL", CompanyName: "AGL Energy Limited"},
	}

	resolved, matched, unmatched := resolveGrantAwardsToASX(parsed, spine)
	if matched != 2 || unmatched != 2 {
		t.Fatalf("counts = (%d matched, %d unmatched), want (2, 2)", matched, unmatched)
	}

	byID := map[string]GrantAwardRow{}
	for _, r := range resolved {
		byID[r.GrantAwardID] = r
	}

	// GA-2025-001: exact ABN match -> BHP, formatted value & dates parsed, state normalized.
	r1 := byID["GA-2025-001"]
	if r1.StockCode != "BHP" || r1.MatchConfidence != GrantMatchExactABN {
		t.Errorf("GA-2025-001 match = (%q, %q), want (BHP, exact_abn)", r1.StockCode, r1.MatchConfidence)
	}
	if r1.GranteeABN != "49004028077" {
		t.Errorf("GA-2025-001 ABN = %q, want 49004028077", r1.GranteeABN)
	}
	if r1.ValueAUD == nil || *r1.ValueAUD != 12500000.50 {
		t.Errorf("GA-2025-001 ValueAUD = %v, want 12500000.50", r1.ValueAUD)
	}
	if r1.ApprovalDate == nil || r1.ApprovalDate.Format("2006-01-02") != "2025-03-15" {
		t.Errorf("GA-2025-001 ApprovalDate = %v, want 2025-03-15", r1.ApprovalDate)
	}
	if r1.StartDate == nil || r1.StartDate.Format("2006-01-02") != "2025-04-01" {
		t.Errorf("GA-2025-001 StartDate = %v, want 2025-04-01", r1.StartDate)
	}
	if r1.EndDate == nil || r1.EndDate.Format("2006-01-02") != "2027-06-30" {
		t.Errorf("GA-2025-001 EndDate = %v, want 2027-06-30", r1.EndDate)
	}
	if r1.StateCode != "VIC" || r1.Postcode != "3000" {
		t.Errorf("GA-2025-001 location = (%q, %q), want (VIC, 3000)", r1.StateCode, r1.Postcode)
	}

	// GA-2025-002: IDENTICAL name "BHP Group Limited" but DIFFERENT ABN -> MUST STAY UNMATCHED (never fuzzy-join!).
	r2 := byID["GA-2025-002"]
	if r2.StockCode != "" || r2.MatchConfidence != GrantMatchUnmatched {
		t.Errorf("GA-2025-002 must NOT fuzzy-join on name when ABN does not match spine: got (%q, %q)", r2.StockCode, r2.MatchConfidence)
	}

	// GA-2025-003: NULL ABN and N/A value -> missing stays nil/empty, never zero!
	r3 := byID["GA-2025-003"]
	if r3.GranteeABN != "" || r3.StockCode != "" || r3.MatchConfidence != GrantMatchUnmatched {
		t.Errorf("GA-2025-003 unexpected match/abn: %+v", r3)
	}
	if r3.ValueAUD != nil {
		t.Errorf("GA-2025-003 ValueAUD = %v, want nil (missing distinct from zero)", *r3.ValueAUD)
	}
	if r3.StateCode != "QLD" {
		t.Errorf("GA-2025-003 StateCode = %q, want QLD", r3.StateCode)
	}

	// GA-2025-004: hyphenated ABN + "AUD 1,200,000" + full state name.
	r4 := byID["GA-2025-004"]
	if r4.StockCode != "AGL" || r4.MatchConfidence != GrantMatchExactABN || r4.GranteeABN != "74115061375" {
		t.Errorf("GA-2025-004 match = (%q, %q, %q)", r4.StockCode, r4.MatchConfidence, r4.GranteeABN)
	}
	if r4.ValueAUD == nil || *r4.ValueAUD != 1200000 {
		t.Errorf("GA-2025-004 ValueAUD = %v, want 1200000", r4.ValueAUD)
	}
	if r4.StateCode != "NSW" {
		t.Errorf("GA-2025-004 StateCode = %q, want NSW", r4.StateCode)
	}
}

func TestGrantConnectABNNormalization(t *testing.T) {
	cases := map[string]string{
		"49 004 028 077": "49004028077",
		"49-004-028-077": "49004028077",
		"49004028077":    "49004028077",
		"00 000 000 000": "",
		"12345":          "",
		"NULL":           "",
		"":               "",
	}
	for in, want := range cases {
		if got := normalizeGrantABN(in); got != want {
			t.Errorf("normalizeGrantABN(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestGrantConnectIdempotentDeduplicationByAwardID(t *testing.T) {
	csvData := "GA ID,Agency,Grant Opportunity,Recipient,Recipient ABN,Value (AUD),Approval Date\n" +
		"GA-DUP-1,Dept A,Program X,Acme Ltd,49 004 028 077,100000,2025-01-01\n" +
		"GA-DUP-1,Dept A,Program X,Acme Ltd,49 004 028 077,150000,2025-01-01\n"

	parsed, err := parseGrantConnectCSV(strings.NewReader(csvData), "https://example.test/grants.csv")
	if err != nil {
		t.Fatalf("parseGrantConnectCSV: %v", err)
	}
	spine := map[string]EntityMapping{
		"49004028077": {ABN: "49004028077", StockCode: "BHP"},
	}
	resolved, matched, unmatched := resolveGrantAwardsToASX(parsed, spine)
	if len(resolved) != 1 || matched != 1 || unmatched != 0 {
		t.Fatalf("deduplicated = (%d rows, %d matched, %d unmatched), want (1, 1, 0)", len(resolved), matched, unmatched)
	}
	if resolved[0].ValueAUD == nil || *resolved[0].ValueAUD != 150000 {
		t.Errorf("expected latest amendment row to win dedup, got %v", resolved[0].ValueAUD)
	}
}

func TestGrantConnectRejectsMissingHeader(t *testing.T) {
	_, err := parseGrantConnectCSV(strings.NewReader("Foo,Bar\n1,2\n"), "https://example.test/bad.csv")
	if err == nil {
		t.Fatal("expected error for missing required GrantConnect header columns")
	}
}

func TestGrantConnectModeWiring(t *testing.T) {
	src := aecJobSource(t)
	cases := modeSwitchCases(t, src)
	body, ok := cases["grants"]
	if !ok {
		t.Fatal(`-mode grants is not wired in job.go`)
	}
	if !strings.Contains(body, "grants") {
		t.Errorf("grants case does not run grants collector: %q", body)
	}
	if strings.Count(src, "grants") < 4 {
		t.Error("grants is missing from -mode flag usage or unknown-mode error")
	}
}
