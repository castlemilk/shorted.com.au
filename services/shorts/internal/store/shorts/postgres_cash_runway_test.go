package shorts

import "testing"

func TestCheckedCashRunway(t *testing.T) {
	n := func(v float64) *float64 { return &v }
	rows := []AppendixCashRunwayItem{
		{StockCode: "BGE", TotalAvailableFundingAUD: n(31_000), EstimatedQuartersFunding: n(0.02), UnitMultiplier: 1000},
		{StockCode: "GAP", NetOperatingCashFlowAUD: n(3_514_000), TotalAvailableFundingAUD: n(8100), EstimatedQuartersFunding: n(8.5), UnitMultiplier: 1000},
		{StockCode: "ATH", NetOperatingCashFlowAUD: n(-1_339_000), TotalAvailableFundingAUD: n(41_308_000), EstimatedQuartersFunding: n(30.8), UnitMultiplier: 1000},
		{StockCode: "ATR", NetOperatingCashFlowAUD: n(-3_129_000), TotalAvailableFundingAUD: n(13_825_000), EstimatedQuartersFunding: n(13825), UnitMultiplier: 1000},
	}

	all := checkedCashRunway(rows, nil)
	var order string
	for _, r := range all {
		order += r.StockCode + " "
	}
	if order != "BGE ATH GAP ATR " {
		t.Fatalf("order = %q: a refused runway must not come before a stated one", order)
	}
	if all[2].IsCashFlowPositive == nil || !*all[2].IsCashFlowPositive || all[2].TotalAvailableFundingAUD != nil {
		t.Fatalf("GAP = %+v, want cash-flow positive and no funding figure", all[2])
	}

	if short := checkedCashRunway(rows, n(10)); len(short) != 1 || short[0].StockCode != "BGE" {
		t.Fatalf("up to 10 quarters = %+v, want BGE alone", short)
	}
}
