// Package cashrunway checks the figures read from an ASX Appendix 4C or 5B
// quarterly cash flow report against each other.
//
// The figures are read from the text of a PDF, where a form's own item number
// ("divided by item 8.1") or the dollar line above can be taken for the answer.
// A figure that cannot be right becomes nil, which every reader shows as "not
// stated": it is never replaced by an estimate.
package cashrunway

import (
	"math"
	"time"
)

// Figures are one report's figures, in whole units of its currency.
type Figures struct {
	NetOperatingCashFlow  *float64
	CashAndEquivalents    *float64
	UnusedFinancing       *float64
	TotalAvailableFunding *float64
	QuartersOfFunding     *float64
	// CashFlowPositive is true when the report answers "N/A" for the quarters.
	CashFlowPositive *bool
	// UnitMultiplier is 1000 for a report in thousands.
	UnitMultiplier int64
}

const (
	// The largest quarterly amount believed. These forms are for small, early
	// companies: more means whole dollars were read as thousands.
	largestAmount = 1e9
	// A report in whole dollars does not move less than this in a quarter.
	smallestWholeDollarAmount = 1000
	// A company states its quarters rounded, from figures it may round too.
	roundingShare = 1.1
	roundingRoom  = 0.1
)

// Clean drops the figures that cannot be right, and says a company is cash-flow
// positive when its operating cash flow is above zero.
func Clean(f Figures) Figures {
	f.NetOperatingCashFlow = amount(f.NetOperatingCashFlow, f.UnitMultiplier)
	f.CashAndEquivalents = amount(f.CashAndEquivalents, f.UnitMultiplier)
	f.UnusedFinancing = amount(f.UnusedFinancing, f.UnitMultiplier)
	f.TotalAvailableFunding = amount(f.TotalAvailableFunding, f.UnitMultiplier)

	stated := f.QuartersOfFunding
	f.QuartersOfFunding = quarters(f)

	switch {
	case f.NetOperatingCashFlow != nil && *f.NetOperatingCashFlow > 0:
		f.CashFlowPositive = boolPtr(true)
	case stated != nil && f.QuartersOfFunding == nil && f.NetOperatingCashFlow == nil:
		// "Not positive" was only known from a number that was not the answer.
		f.CashFlowPositive = nil
	}
	return f
}

// QuarterEndIsPossible reports whether a quarter had ended when its report was
// lodged. A report lodged in October is not for the quarter to December.
func QuarterEndIsPossible(quarterEnd, announced time.Time) bool {
	return !quarterEnd.After(announced)
}

func amount(v *float64, unit int64) *float64 {
	if v == nil || *v == 0 {
		return v
	}
	size := math.Abs(*v)
	if math.IsNaN(size) || size >= largestAmount {
		return nil
	}
	if unit == 1 && size < smallestWholeDollarAmount {
		return nil
	}
	// A report in thousands has whole thousands: "8.1" is an item number.
	if unit == 1000 {
		inThousands := size / 1000
		if inThousands < 10 && math.Abs(inThousands-math.Round(inThousands)) > 1e-6 {
			return nil
		}
	}
	return v
}

func quarters(f Figures) *float64 {
	q := f.QuartersOfFunding
	if q == nil || *q < 0 || math.IsNaN(*q) || math.IsInf(*q, 0) {
		return nil
	}
	funding := available(f)
	// The dollar line above, read a second time.
	if funding != nil && *funding != 0 && f.UnitMultiplier > 0 &&
		math.Abs(*funding/float64(f.UnitMultiplier)-*q) < 1e-6 {
		return nil
	}
	if spend := f.NetOperatingCashFlow; spend != nil {
		// The form asks for "N/A" when operating cash flow is positive.
		if *spend > 0 {
			return nil
		}
		if *spend < 0 && funding != nil {
			// Exploration spending (5B) only shortens the runway, so this is the most
			// that either form can state.
			if *q > *funding/-*spend*roundingShare+roundingRoom {
				return nil
			}
			return q
		}
	}
	if isItemNumber(*q) {
		return nil
	}
	return q
}

// available is the total funding, or what it adds up from.
func available(f Figures) *float64 {
	if f.TotalAvailableFunding != nil {
		return f.TotalAvailableFunding
	}
	if f.CashAndEquivalents == nil {
		return nil
	}
	total := *f.CashAndEquivalents
	if f.UnusedFinancing != nil {
		total += *f.UnusedFinancing
	}
	return &total
}

// isItemNumber reports whether a figure is one of the numbers that section 8 of
// the forms gives its own lines, 8.1 to 8.9.
func isItemNumber(v float64) bool {
	tenths := v * 10
	return tenths > 80.5 && tenths < 89.5 && math.Abs(tenths-math.Round(tenths)) < 1e-6
}

func boolPtr(v bool) *bool { return &v }
