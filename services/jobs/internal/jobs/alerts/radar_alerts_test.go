package alerts

import (
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/pkg/alertevents"
)

func TestEvaluateRadarConditions(t *testing.T) {
	dates := []Date{"2026-10-16", "2026-10-15"}
	rows := map[Date]map[string]float64{
		"2026-10-16": {"SX2": 4.20, "LTR": 9.80, "CXO": 7.50, "ZIP": 3.10},
		"2026-10-15": {"SX2": 4.00, "LTR": 9.50, "CXO": 7.40, "ZIP": 3.00},
	}
	companies := map[string]CompanyInfo{
		"SX2": {Name: "Southern Cross Gold", Industry: "Materials"},
		"LTR": {Name: "Liontown Resources", Industry: "Materials"},
		"CXO": {Name: "Core Lithium", Industry: "Materials"},
		"ZIP": {Name: "Zip Co", Industry: "Financials"},
	}
	snap := NewSnapshot(dates, rows, companies)

	snap.SetCapitalRaisings([]CapitalRaisingFiling{
		{Date: "2026-10-16", Code: "SX2", RaisingType: "placement", Headline: "Institutional Placement to raise A$75M"},
		{Date: "2026-10-15", Code: "ZIP", RaisingType: "spp", Headline: "Old Share Purchase Plan"},
	})

	pctHigh := 2.45
	pctLow := 0.40
	snap.SetGrossShortSales([]GrossShortSaleReading{
		{Date: "2026-10-16", Code: "LTR", GrossShortShares: 1_820_000, GrossShortPct: &pctHigh},
		{Date: "2026-10-16", Code: "CXO", GrossShortShares: 120_000, GrossShortPct: &pctLow},
		{Date: "2026-10-16", Code: "ZIP", GrossShortShares: 900_000, GrossShortPct: nil}, // missing issued capital must never fire
	})

	qtrsLow := 1.4
	qtrsHealthy := 6.5
	qtrsPos := 0.8
	cashAUD := 4_200_000.0
	snap.SetCashRunwayFilings([]CashRunwayFiling{
		{Date: "2026-10-16", Code: "CXO", FormType: "appendix_4c", EstimatedQuarters: &qtrsLow, IsCashFlowPositive: false, CashAndEquiv: &cashAUD, Currency: "AUD"},
		{Date: "2026-10-16", Code: "LTR", FormType: "appendix_5b", EstimatedQuarters: &qtrsHealthy, IsCashFlowPositive: false},
		// Cash-flow positive filing must not trigger low-runway alert even if estimated quarters is small.
		{Date: "2026-10-16", Code: "SX2", FormType: "appendix_4c", EstimatedQuarters: &qtrsPos, IsCashFlowPositive: true},
		// Missing estimated_quarters_funding must remain NULL and never trigger.
		{Date: "2026-10-16", Code: "ZIP", FormType: "appendix_4c", EstimatedQuarters: nil, IsCashFlowPositive: false},
	})

	thrGross := 1.0
	thrRunway := 2.0
	plan := Plan{Daily: []DailyEval{{Date: "2026-10-16", Prev: "2026-10-15"}}}
	monitors := []Monitor{
		{ID: "m-cap-stock", UserID: "u1", Scope: alertevents.ScopeStock, Target: "SX2", Condition: alertevents.ConditionCapitalRaising, Cadence: alertevents.CadenceDaily},
		{ID: "m-cap-old", UserID: "u1", Scope: alertevents.ScopeStock, Target: "ZIP", Condition: alertevents.ConditionCapitalRaising, Cadence: alertevents.CadenceDaily},
		{ID: "m-cap-ind", UserID: "u1", Scope: alertevents.ScopeIndustry, Target: "Materials", Condition: alertevents.ConditionCapitalRaising, Cadence: alertevents.CadenceDaily},
		{ID: "m-gross-stock", UserID: "u1", Scope: alertevents.ScopeStock, Target: "LTR", Condition: alertevents.ConditionGrossShortSpike, Threshold: &thrGross, Cadence: alertevents.CadenceDaily},
		{ID: "m-gross-nil", UserID: "u1", Scope: alertevents.ScopeStock, Target: "ZIP", Condition: alertevents.ConditionGrossShortSpike, Threshold: &thrGross, Cadence: alertevents.CadenceDaily},
		{ID: "m-gross-ind", UserID: "u1", Scope: alertevents.ScopeIndustry, Target: "Materials", Condition: alertevents.ConditionGrossShortSpike, Threshold: &thrGross, Cadence: alertevents.CadenceDaily},
		{ID: "m-runway-stock", UserID: "u1", Scope: alertevents.ScopeStock, Target: "CXO", Condition: alertevents.ConditionCashRunwayBelow, Threshold: &thrRunway, Cadence: alertevents.CadenceDaily},
		{ID: "m-runway-pos", UserID: "u1", Scope: alertevents.ScopeStock, Target: "SX2", Condition: alertevents.ConditionCashRunwayBelow, Threshold: &thrRunway, Cadence: alertevents.CadenceDaily},
		{ID: "m-runway-nil", UserID: "u1", Scope: alertevents.ScopeStock, Target: "ZIP", Condition: alertevents.ConditionCashRunwayBelow, Threshold: &thrRunway, Cadence: alertevents.CadenceDaily},
		{ID: "m-runway-ind", UserID: "u1", Scope: alertevents.ScopeIndustry, Target: "Materials", Condition: alertevents.ConditionCashRunwayBelow, Threshold: &thrRunway, Cadence: alertevents.CadenceDaily},
	}

	cands := Evaluate(monitors, snap, plan)
	if len(cands) != 6 {
		t.Fatalf("expected 6 candidates (old/nil/positive/below-threshold monitors must not fire), got %d", len(cands))
	}

	byID := make(map[string]Candidate, len(cands))
	for _, c := range cands {
		byID[c.Monitor.ID] = c
	}

	if got := byID["m-cap-stock"].Payload.Companies[0].FilingSummary; !strings.Contains(got, "Placement · Institutional Placement") {
		t.Fatalf("unexpected capital raising summary: %q", got)
	}
	if got := byID["m-gross-stock"].Payload.Companies[0].FilingSummary; !strings.Contains(got, "T+1 gross short 2.45% (1.82M shs)") {
		t.Fatalf("unexpected gross short summary: %q", got)
	}
	if got := byID["m-runway-stock"].Payload.Companies[0].FilingSummary; !strings.Contains(got, "Appendix 4C · 1.4 qtrs runway (A$4.20M cash)") {
		t.Fatalf("unexpected cash runway summary: %q", got)
	}
	if len(byID["m-gross-ind"].Payload.Companies) != 1 || byID["m-gross-ind"].Payload.Companies[0].Code != "LTR" {
		t.Fatalf("expected only LTR in Materials gross short industry alert, got %+v", byID["m-gross-ind"].Payload.Companies)
	}
	if len(byID["m-runway-ind"].Payload.Companies) != 1 || byID["m-runway-ind"].Payload.Companies[0].Code != "CXO" {
		t.Fatalf("expected only CXO in Materials cash runway industry alert, got %+v", byID["m-runway-ind"].Payload.Companies)
	}

	// Render every stock and industry email (plain text + HTML) and verify deep links.
	for _, cand := range cands {
		msg := messageOf(cand)
		r, err := renderMessage("https://shorted.com.au", "test-secret", cand.Monitor.ID, msg)
		if err != nil {
			t.Fatalf("renderMessage(%s) failed: %v", cand.Monitor.ID, err)
		}
		if r.Subject == "" || r.Text == "" || r.HTML == "" {
			t.Fatalf("renderMessage(%s) returned empty fields", cand.Monitor.ID)
		}
		switch cand.Monitor.ID {
		case "m-cap-stock":
			if !strings.Contains(r.Text, "/capital-raisings?stock=SX2") {
				t.Fatalf("expected /capital-raisings link in text email: %s", r.Text)
			}
		case "m-gross-stock":
			if !strings.Contains(r.Text, "/short-flow?stock=LTR") {
				t.Fatalf("expected /short-flow link in text email: %s", r.Text)
			}
		case "m-runway-stock":
			if !strings.Contains(r.Text, "/cash-runway?stock=CXO") {
				t.Fatalf("expected /cash-runway link in text email: %s", r.Text)
			}
		}
	}
}
