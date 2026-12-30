package announcements

import (
	"math"
	"testing"
)

func TestClassifyAppendixCashFlowForm(t *testing.T) {
	tests := []struct {
		name     string
		headline string
		wantForm string
		wantOK   bool
	}{
		{
			name:     "standard Appendix 4C headline",
			headline: "Appendix 4C - Quarterly Cash Flow Report",
			wantForm: FormTypeAppendix4C,
			wantOK:   true,
		},
		{
			name:     "combined quarterly activities and Appendix 4C lowercase",
			headline: "Quarterly Activities/appendix 4c Cash Flow Report",
			wantForm: FormTypeAppendix4C,
			wantOK:   true,
		},
		{
			name:     "standard Appendix 5B headline",
			headline: "Quarterly Activities/Appendix 5B Cash Flow Report",
			wantForm: FormTypeAppendix5B,
			wantOK:   true,
		},
		{
			name:     "uppercase Appendix 5B with dash",
			headline: "APPENDIX 5B - MINING EXPLORATION ENTITY QUARTERLY REPORT",
			wantForm: FormTypeAppendix5B,
			wantOK:   true,
		},
		{
			name:     "rejects Appendix 3Y",
			headline: "Appendix 3Y - Change of Director's Interest Notice",
			wantForm: "",
			wantOK:   false,
		},
		{
			name:     "rejects Appendix 4E preliminary final report",
			headline: "Appendix 4E and Full Year Statutory Accounts",
			wantForm: "",
			wantOK:   false,
		},
		{
			name:     "rejects Appendix 2A",
			headline: "Application for quotation of securities - Appendix 2A",
			wantForm: "",
			wantOK:   false,
		},
		{
			name:     "rejects generic quarterly activities without 4C or 5B",
			headline: "Quarterly Activities Report - Q3 FY26",
			wantForm: "",
			wantOK:   false,
		},
		{
			name:     "rejects empty headline",
			headline: "   ",
			wantForm: "",
			wantOK:   false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			gotForm, gotOK := ClassifyAppendixCashFlowForm(tc.headline)
			if gotOK != tc.wantOK || gotForm != tc.wantForm {
				t.Fatalf("ClassifyAppendixCashFlowForm(%q) = (%q, %v), want (%q, %v)",
					tc.headline, gotForm, gotOK, tc.wantForm, tc.wantOK)
			}
		})
	}
}

func assertFloatPtr(t *testing.T, name string, got *float64, want float64) {
	t.Helper()
	if got == nil {
		t.Fatalf("%s = nil, want %v", name, want)
	}
	if math.Abs(*got-want) > 1e-6 {
		t.Fatalf("%s = %v, want %v", name, *got, want)
	}
}

func assertBoolPtr(t *testing.T, name string, got *bool, want bool) {
	t.Helper()
	if got == nil {
		t.Fatalf("%s = nil, want %v", name, want)
	}
	if *got != want {
		t.Fatalf("%s = %v, want %v", name, *got, want)
	}
}

func TestParseAppendixCashFlowText_Appendix4C_CashBurningTech(t *testing.T) {
	sample := `
Appendix 4C
Quarterly cash flow report for entities subject to Listing Rule 4.7B
Name of entity
ACME CLOUD SOFTWARE LIMITED
ABN                           Quarter ended ("current quarter")
12 345 678 901                30 September 2026

Consolidated statement of cash flows          Current quarter    Year to date (3 months)
                                              $A'000             $A'000
1. Cash flows from operating activities
1.1 Receipts from customers                   3,120              3,120
1.2 Payments for research and development     (2,870)            (2,870)
1.9 Net cash from / (used in) operating activities   (4,250)     (4,250)

4. Net increase / (decrease) in cash and cash equivalents for the period
4.6 Cash and cash equivalents at end of period       4,950       4,950

8. Estimated cash available for future operating activities      $A'000
8.1 Net cash from / (used in) operating activities (item 1.9)    (4,250)
8.2 Cash and cash equivalents at quarter end (item 4.6)          4,950
8.3 Unused finance facilities available at quarter end (item 7.5) 1,000
8.4 Total available funding (item 8.2 + item 8.3)                5,950
8.5 Estimated quarters of funding available (item 8.4 divided by item 8.1) 1.4
Note: if the entity has reported positive net operating cash flows in item 1.9, answer figure "N/A". Otherwise, a figure for the estimated quarters of funding available must be included in item 8.5.
`

	got, err := ParseAppendixCashFlowText(sample, FormTypeAppendix4C)
	if err != nil {
		t.Fatalf("ParseAppendixCashFlowText error: %v", err)
	}
	if got.FormType != FormTypeAppendix4C {
		t.Fatalf("FormType = %q, want %q", got.FormType, FormTypeAppendix4C)
	}
	if got.QuarterEndDate != "2026-09-30" {
		t.Fatalf("QuarterEndDate = %q, want 2026-09-30", got.QuarterEndDate)
	}
	if got.Currency != "AUD" || got.UnitMultiplier != 1000 {
		t.Fatalf("Currency/Multiplier = (%q, %d), want (AUD, 1000)", got.Currency, got.UnitMultiplier)
	}
	assertFloatPtr(t, "NetOperatingCashFlowAUD", got.NetOperatingCashFlowAUD, -4_250_000)
	assertFloatPtr(t, "CashAndEquivalentsAUD", got.CashAndEquivalentsAUD, 4_950_000)
	assertFloatPtr(t, "UnusedFinancingAUD", got.UnusedFinancingAUD, 1_000_000)
	assertFloatPtr(t, "TotalAvailableFundingAUD", got.TotalAvailableFundingAUD, 5_950_000)
	assertFloatPtr(t, "EstimatedQuartersFunding", got.EstimatedQuartersFunding, 1.4)
	assertBoolPtr(t, "IsCashFlowPositive", got.IsCashFlowPositive, false)
}

func TestParseAppendixCashFlowText_Appendix5B_MiningExplorerUSD(t *testing.T) {
	sample := `
Appendix 5B
Mining exploration entity or oil and gas exploration entity quarterly cash flow report
Name of entity
PILBARA FRONTIER MINERALS LTD
Quarter ended (“current quarter”)
31/03/2026

Consolidated statement of cash flows          Current quarter    Year to date (9 months)
                                              US$'000            US$'000
1. Cash flows from operating activities
1.9 Net cash from / (used in) operating activities   (1,800)     (5,100)

4. Net increase / (decrease) in cash and cash equivalents for the period
4.6 Cash and cash equivalents at end of period       11,200      11,200

8. Estimated cash available for future operating activities               US$'000
8.1 Net cash from / (used in) operating activities (item 1.9)             (1,800)
8.2 (Payments for exploration & evaluation classified as investing activities) (item 2.1(d)) (3,200)
8.3 Total relevant outgoings (item 8.1 + item 8.2)                        (5,000)
8.4 Cash and cash equivalents at quarter end (item 4.6)                   11,200
8.5 Unused finance facilities available at quarter end (item 7.5)         2,800
8.6 Total available funding (item 8.4 + item 8.5)                         14,000
8.7 Estimated quarters of funding available (item 8.6 divided by item 8.3) 2.8
Note: if the entity has reported positive net operating cash flows in item 1.9, answer figure "N/A".
`

	got, err := ParseAppendixCashFlowText(sample, FormTypeAppendix5B)
	if err != nil {
		t.Fatalf("ParseAppendixCashFlowText error: %v", err)
	}
	if got.FormType != FormTypeAppendix5B {
		t.Fatalf("FormType = %q, want %q", got.FormType, FormTypeAppendix5B)
	}
	if got.QuarterEndDate != "2026-03-31" {
		t.Fatalf("QuarterEndDate = %q, want 2026-03-31", got.QuarterEndDate)
	}
	if got.Currency != "USD" || got.UnitMultiplier != 1000 {
		t.Fatalf("Currency/Multiplier = (%q, %d), want (USD, 1000)", got.Currency, got.UnitMultiplier)
	}
	assertFloatPtr(t, "NetOperatingCashFlowAUD", got.NetOperatingCashFlowAUD, -1_800_000)
	assertFloatPtr(t, "CashAndEquivalentsAUD", got.CashAndEquivalentsAUD, 11_200_000)
	assertFloatPtr(t, "UnusedFinancingAUD", got.UnusedFinancingAUD, 2_800_000)
	assertFloatPtr(t, "TotalAvailableFundingAUD", got.TotalAvailableFundingAUD, 14_000_000)
	assertFloatPtr(t, "EstimatedQuartersFunding", got.EstimatedQuartersFunding, 2.8)
	assertBoolPtr(t, "IsCashFlowPositive", got.IsCashFlowPositive, false)
}

func TestParseAppendixCashFlowText_CashFlowPositiveNA(t *testing.T) {
	sample := `
Appendix 4C
Quarter ended ("current quarter"): 31 December 2026
Consolidated statement of cash flows   A$'000
1.9 Net cash from / (used in) operating activities   2,450   6,100
4.6 Cash and cash equivalents at end of period       18,300  18,300
8.3 Unused finance facilities available at quarter end (item 7.5) 0
8.4 Total available funding (item 8.2 + item 8.3)                18,300
8.5 Estimated quarters of funding available (item 8.4 divided by item 8.1) N/A
Note: if the entity has reported positive net operating cash flows in item 1.9, answer figure "N/A".
`

	got, err := ParseAppendixCashFlowText(sample, FormTypeAppendix4C)
	if err != nil {
		t.Fatalf("ParseAppendixCashFlowText error: %v", err)
	}
	if got.QuarterEndDate != "2026-12-31" {
		t.Fatalf("QuarterEndDate = %q, want 2026-12-31", got.QuarterEndDate)
	}
	if got.Currency != "AUD" || got.UnitMultiplier != 1000 {
		t.Fatalf("Currency/Multiplier = (%q, %d), want (AUD, 1000)", got.Currency, got.UnitMultiplier)
	}
	assertFloatPtr(t, "NetOperatingCashFlowAUD", got.NetOperatingCashFlowAUD, 2_450_000)
	assertFloatPtr(t, "CashAndEquivalentsAUD", got.CashAndEquivalentsAUD, 18_300_000)
	assertFloatPtr(t, "UnusedFinancingAUD", got.UnusedFinancingAUD, 0)
	assertFloatPtr(t, "TotalAvailableFundingAUD", got.TotalAvailableFundingAUD, 18_300_000)
	if got.EstimatedQuartersFunding != nil {
		t.Fatalf("EstimatedQuartersFunding = %v, want nil (N/A must never be coerced to 0)", *got.EstimatedQuartersFunding)
	}
	assertBoolPtr(t, "IsCashFlowPositive", got.IsCashFlowPositive, true)
}

func TestParseAppendixCashFlowText_WholeDollarsAndMissingFieldsStayNil(t *testing.T) {
	sample := `
Appendix 4C
Quarter ended ("current quarter") 30 June 2026
Consolidated statement of cash flows   $A
1.9 Net cash from / (used in) operating activities   (350,000)
4.6 Cash and cash equivalents at end of period       920,000
8.4 Total available funding (item 8.2 + item 8.3)    —
8.8 Estimated quarters of funding available          —
`

	got, err := ParseAppendixCashFlowText(sample, FormTypeAppendix4C)
	if err != nil {
		t.Fatalf("ParseAppendixCashFlowText error: %v", err)
	}
	if got.Currency != "AUD" || got.UnitMultiplier != 1 {
		t.Fatalf("Currency/Multiplier = (%q, %d), want (AUD, 1)", got.Currency, got.UnitMultiplier)
	}
	assertFloatPtr(t, "NetOperatingCashFlowAUD", got.NetOperatingCashFlowAUD, -350_000)
	assertFloatPtr(t, "CashAndEquivalentsAUD", got.CashAndEquivalentsAUD, 920_000)
	if got.UnusedFinancingAUD != nil {
		t.Fatalf("UnusedFinancingAUD = %v, want nil", *got.UnusedFinancingAUD)
	}
	if got.TotalAvailableFundingAUD != nil {
		t.Fatalf("TotalAvailableFundingAUD = %v, want nil", *got.TotalAvailableFundingAUD)
	}
	if got.EstimatedQuartersFunding != nil {
		t.Fatalf("EstimatedQuartersFunding = %v, want nil (missing must never be coerced to 0)", *got.EstimatedQuartersFunding)
	}
	if got.IsCashFlowPositive != nil {
		t.Fatalf("IsCashFlowPositive = %v, want nil", *got.IsCashFlowPositive)
	}
}

// Forms wrap the formula of items 8.4 and 8.5 over two lines. The item number left
// on the second line was read as the figure: A$8,100 of funding and 8.5 quarters.
func TestParseAppendixCashFlowText_WrappedFormulas(t *testing.T) {
	sample := `
Appendix 4C
Quarter ended ("current quarter") 30 September 2026
Consolidated statement of cash flows   $A'000
1.9 Net cash from / (used in) operating activities   (752)   (752)
4.6 Cash and cash equivalents at end of period       1,148   1,148
8.4 Total available funding (item 8.2 +
item 8.3)
1,148
8.5 Estimated quarters of funding available (item 8.4 divided by
item 8.1)
1.53
Note: if the entity has reported positive net operating cash flows in item 1.9, answer item 8.5 as "N/A".
`
	got, err := ParseAppendixCashFlowText(sample, FormTypeAppendix4C)
	if err != nil {
		t.Fatalf("ParseAppendixCashFlowText error: %v", err)
	}
	assertFloatPtr(t, "TotalAvailableFundingAUD", got.TotalAvailableFundingAUD, 1_148_000)
	assertFloatPtr(t, "EstimatedQuartersFunding", got.EstimatedQuartersFunding, 1.53)
	assertBoolPtr(t, "IsCashFlowPositive", got.IsCashFlowPositive, false)
}

func TestParseAppendixCashFlowText_ImpossibleQuartersAreNotStated(t *testing.T) {
	sample := `
Appendix 5B
Quarter ended ("current quarter") 30 September 2026
Consolidated statement of cash flows   $A'000
1.9 Net cash from / (used in) operating activities   (3,129)   (3,129)
4.6 Cash and cash equivalents at end of period       13,825   13,825
8.7 Estimated quarters of funding available (item 8.6 divided by item 8.3)
13,825
`
	got, err := ParseAppendixCashFlowText(sample, FormTypeAppendix5B)
	if err != nil {
		t.Fatalf("ParseAppendixCashFlowText error: %v", err)
	}
	if got.EstimatedQuartersFunding != nil {
		t.Fatalf("EstimatedQuartersFunding = %v, want nil", *got.EstimatedQuartersFunding)
	}
}
