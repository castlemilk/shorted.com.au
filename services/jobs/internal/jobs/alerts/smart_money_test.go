package alerts

import (
	"strings"
	"testing"

	"github.com/castlemilk/shorted.com.au/services/pkg/alertevents"
)

func TestEvaluateSmartMoneyFilings(t *testing.T) {
	dates := []Date{"2026-10-16", "2026-10-15"}
	rows := map[Date]map[string]float64{
		"2026-10-16": {"PLS": 13.80, "BOE": 18.60},
		"2026-10-15": {"PLS": 14.10, "BOE": 18.20},
	}
	companies := map[string]CompanyInfo{
		"PLS": {Name: "Pilbara Minerals", Industry: "Materials"},
		"BOE": {Name: "Boss Energy", Industry: "Energy"},
		"NEW": {Name: "New Listing Ltd", Industry: "Materials"},
	}
	snap := NewSnapshot(dates, rows, companies)
	val := 506000.0
	snap.SetDirectorTrades([]DirectorTradeFiling{
		{Date: "2026-10-16", Code: "PLS", DirectorName: "Dale Henderson", TradeType: "buy", SharesTraded: 125000, TotalValue: &val},
		{Date: "2026-10-15", Code: "BOE", DirectorName: "Old Trade", TradeType: "sell", SharesTraded: 50000},
		{Date: "2026-10-16", Code: "NEW", DirectorName: "Jane Doe", TradeType: "buy", SharesTraded: 10000},
	})
	prevPct, presPct := 6.40, 7.60
	snap.SetSubstantialNotices([]SubstantialHolderFiling{
		{Date: "2026-10-16", Code: "BOE", Form: "604", HolderName: "Paradice Investment Mgmt", PreviousPct: &prevPct, PresentPct: &presPct},
		{Date: "2026-10-16", Code: "PLS", Form: "605", HolderName: "State Street", Ceased: true},
	})

	plan := Plan{Daily: []DailyEval{{Date: "2026-10-16", Prev: "2026-10-15"}}}
	monitors := []Monitor{
		{ID: "m-dir-stock", UserID: "u1", Scope: alertevents.ScopeStock, Target: "PLS", Condition: alertevents.ConditionDirectorTrade, Cadence: alertevents.CadenceDaily},
		{ID: "m-dir-old", UserID: "u1", Scope: alertevents.ScopeStock, Target: "BOE", Condition: alertevents.ConditionDirectorTrade, Cadence: alertevents.CadenceDaily},
		{ID: "m-dir-ind", UserID: "u1", Scope: alertevents.ScopeIndustry, Target: "Materials", Condition: alertevents.ConditionDirectorTrade, Cadence: alertevents.CadenceDaily},
		{ID: "m-sub-stock", UserID: "u1", Scope: alertevents.ScopeStock, Target: "BOE", Condition: alertevents.ConditionSubstantialHolder, Cadence: alertevents.CadenceDaily},
		{ID: "m-sub-ind", UserID: "u1", Scope: alertevents.ScopeIndustry, Target: "Materials", Condition: alertevents.ConditionSubstantialHolder, Cadence: alertevents.CadenceDaily},
	}

	cands := Evaluate(monitors, snap, plan)
	if len(cands) != 4 {
		t.Fatalf("expected 4 candidates (BOE old director trade must not fire), got %d", len(cands))
	}

	if cands[0].Monitor.ID != "m-dir-stock" {
		t.Fatalf("expected m-dir-stock first, got %s", cands[0].Monitor.ID)
	}
	if !strings.Contains(cands[0].Payload.Companies[0].FilingSummary, "Dale Henderson buy") {
		t.Fatalf("unexpected director summary: %q", cands[0].Payload.Companies[0].FilingSummary)
	}
	if cands[0].Latest == nil || *cands[0].Latest != 13.80 {
		t.Fatalf("expected PLS short context 13.80, got %v", cands[0].Latest)
	}

	// Materials industry director monitor matches both NEW (even with no short reading) and PLS.
	if cands[1].Monitor.ID != "m-dir-ind" || len(cands[1].Payload.Companies) != 2 {
		t.Fatalf("expected Materials director alert with 2 companies, got %+v", cands[1])
	}

	// BOE Form 604 substantial holder stock alert
	if cands[2].Monitor.ID != "m-sub-stock" {
		t.Fatalf("expected m-sub-stock, got %s", cands[2].Monitor.ID)
	}
	if !strings.Contains(cands[2].Payload.Companies[0].FilingSummary, "Form 604 · Paradice Investment Mgmt (6.40% → 7.60%)") {
		t.Fatalf("unexpected substantial summary: %q", cands[2].Payload.Companies[0].FilingSummary)
	}

	// Materials Form 605 ceased alert
	if cands[3].Monitor.ID != "m-sub-ind" || !strings.Contains(cands[3].Payload.Companies[0].FilingSummary, "Form 605 · State Street (ceased)") {
		t.Fatalf("unexpected industry substantial candidate: %+v", cands[3])
	}

	// Render both stock and industry filing emails (plain text + HTML) without panicking.
	for _, cand := range cands {
		msg := messageOf(cand)
		r, err := renderMessage("https://shorted.com.au", "test-secret", cand.Monitor.ID, msg)
		if err != nil {
			t.Fatalf("renderMessage(%s) failed: %v", cand.Monitor.ID, err)
		}
		if r.Subject == "" || r.Text == "" || r.HTML == "" {
			t.Fatalf("renderMessage(%s) returned empty fields", cand.Monitor.ID)
		}
		if cand.Monitor.ID == "m-dir-stock" && !strings.Contains(r.Text, "/insider-trading/PLS") {
			t.Fatalf("expected /insider-trading/PLS link in text email: %s", r.Text)
		}
		if cand.Monitor.ID == "m-sub-stock" && !strings.Contains(r.Text, "/shorts/BOE/company") {
			t.Fatalf("expected /shorts/BOE/company link in text email: %s", r.Text)
		}
	}
}
