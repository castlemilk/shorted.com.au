package cashrunway

import (
	"testing"
	"time"
)

func num(v float64) *float64 { return &v }

// The first five are figures that the site showed on 30 December 2026.
func TestCleanQuarters(t *testing.T) {
	tests := []struct {
		name     string
		in       Figures
		quarters *float64
	}{
		{"the funding line read as quarters", Figures{NetOperatingCashFlow: num(-3_129_000), TotalAvailableFunding: num(13_825_000), QuartersOfFunding: num(13825), UnitMultiplier: 1000}, nil},
		{"the funding line, with no cash flow to check", Figures{TotalAvailableFunding: num(836_000), QuartersOfFunding: num(836), UnitMultiplier: 1000}, nil},
		{"an item number for both lines", Figures{NetOperatingCashFlow: num(-752_000), CashAndEquivalents: num(1_148_000), TotalAvailableFunding: num(8100), QuartersOfFunding: num(8.5), UnitMultiplier: 1000}, nil},
		{"more than the funding can last", Figures{NetOperatingCashFlow: num(-3_281_000), TotalAvailableFunding: num(1_159_000), QuartersOfFunding: num(8.6), UnitMultiplier: 1000}, nil},
		{"operating cash flow is positive", Figures{NetOperatingCashFlow: num(3_514_000), QuartersOfFunding: num(8.5), UnitMultiplier: 1000}, nil},
		{"an item number, with nothing to check it by", Figures{QuartersOfFunding: num(8.5), UnitMultiplier: 1000}, nil},
		{"a true 8.5 quarters stays", Figures{NetOperatingCashFlow: num(-1_000_000), TotalAvailableFunding: num(8_500_000), QuartersOfFunding: num(8.5), UnitMultiplier: 1000}, num(8.5)},
		{"a long runway stays", Figures{NetOperatingCashFlow: num(-1_339_000), TotalAvailableFunding: num(41_308_000), QuartersOfFunding: num(30.8), UnitMultiplier: 1000}, num(30.8)},
		{"a short runway stays", Figures{NetOperatingCashFlow: num(-2_073_000), TotalAvailableFunding: num(288_000), QuartersOfFunding: num(0.12), UnitMultiplier: 1000}, num(0.12)},
		{"exploration spending shortens it", Figures{NetOperatingCashFlow: num(-1_800_000), TotalAvailableFunding: num(14_000_000), QuartersOfFunding: num(2.8), UnitMultiplier: 1000}, num(2.8)},
		{"only the quarters are known", Figures{TotalAvailableFunding: num(31_000), QuartersOfFunding: num(0.02), UnitMultiplier: 1000}, num(0.02)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Clean(tt.in).QuartersOfFunding
			switch {
			case got == nil && tt.quarters == nil:
			case got == nil || tt.quarters == nil:
				t.Fatalf("quarters = %v, want %v", got, tt.quarters)
			case *got != *tt.quarters:
				t.Fatalf("quarters = %v, want %v", *got, *tt.quarters)
			}
		})
	}
}

func TestCleanAmounts(t *testing.T) {
	tests := []struct {
		name string
		v    float64
		unit int64
		kept bool
	}{
		{"item 8.1 read as thousands", 8100, 1000, false},
		{"item 4.3 read as thousands", 4300, 1000, false},
		{"three thousand", 3000, 1000, true},
		{"nothing at all", 0, 1000, true},
		{"8.1 million", 8_100_000, 1_000_000, true},
		{"thousands read as dollars", 169, 1, false},
		{"dollars", -350_000, 1, true},
		{"dollars read as thousands", -1_377_319_000, 1000, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Clean(Figures{NetOperatingCashFlow: num(tt.v), UnitMultiplier: tt.unit}).NetOperatingCashFlow
			if (got != nil) != tt.kept {
				t.Fatalf("kept = %v, want %v", got != nil, tt.kept)
			}
		})
	}
}

func TestCleanCashFlowPositive(t *testing.T) {
	yes, no := true, false
	if got := Clean(Figures{NetOperatingCashFlow: num(3_514_000), QuartersOfFunding: num(8.5), CashFlowPositive: &no, UnitMultiplier: 1000}); got.CashFlowPositive == nil || !*got.CashFlowPositive {
		t.Fatal("a company with positive operating cash flow is not marked positive")
	}
	if got := Clean(Figures{CashFlowPositive: &yes, UnitMultiplier: 1000}); got.CashFlowPositive == nil || !*got.CashFlowPositive {
		t.Fatal("a report's own N/A was dropped")
	}
	if got := Clean(Figures{QuartersOfFunding: num(8.5), CashFlowPositive: &no, UnitMultiplier: 1000}); got.CashFlowPositive != nil {
		t.Fatal("'not positive' rests on a number that was refused")
	}
}

func TestQuarterEndIsPossible(t *testing.T) {
	lodged := time.Date(2026, 10, 30, 0, 0, 0, 0, time.UTC)
	if QuarterEndIsPossible(time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC), lodged) {
		t.Fatal("a quarter to December cannot be reported in October")
	}
	if !QuarterEndIsPossible(time.Date(2026, 9, 30, 0, 0, 0, 0, time.UTC), lodged) {
		t.Fatal("the quarter to September can be reported in October")
	}
}
