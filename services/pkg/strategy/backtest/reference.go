package backtest

import (
	"errors"
	"math"
	"sort"

	"cloud.google.com/go/civil"

	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/features"
	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/instrument"
	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/spec"
)

// LiquidDV20AUD is the liquidity floor of the same-data reference: a 20-session
// dollar volume of at least A$250,000.
const LiquidDV20AUD = 250000

// Basis is a return basis. A total-return curve is never chained onto a
// price-return one.
type Basis string

// The two bases. Every canonical run, its variants and the paper track are total.
const (
	BasisTotal Basis = "total"
	BasisPrice Basis = "price"
)

// Series is a daily curve with the basis it was measured on.
type Series struct {
	Basis Basis
	Curve Curve
}

var errNoSessions = errors.New("backtest: no sessions to measure")

// refPosition is one equal-weight holding of the reference on the P&L basis.
type refPosition struct {
	units   float64 // notional / entry P&L price, as the simulator counts units
	lastPL  float64 // last P&L-basis price
	missing int     // consecutive sessions without a priced bar
}

// refPath carries a code's pricing basis from one recorded session to the next.
type refPath struct {
	prev *features.Bar
	mult float64
}

type refQuote struct {
	pl, mult, div float64
}

func (p *refPath) advance(bar *features.Bar, dividend float64, price4dp civil.Date) refQuote {
	if bar == nil {
		return refQuote{}
	}
	var prev features.Bar
	if p.prev != nil {
		prev = *p.prev
	}
	basis := ClassifyBar(prev, *bar, p.prev != nil, bar.Date, price4dp)
	credited := dividend > 0 && basis.Unadjusted
	if basis.TotalReturn && !credited {
		p.mult *= math.Exp(basis.RK)
	}
	quote := refQuote{pl: bar.Close * p.mult, mult: p.mult}
	if credited {
		quote.div = dividend
	}
	p.prev = bar
	return quote
}

// Reference is the same-data reference of recipe r: equal weight across the
// recipe's reference universe on the first recorded session of each month, held
// until the next month's first session, priced on the P&L basis from the same
// rows, with no costs. A held code with no bar for the stale-exit run exits at its
// last mark and its share stays in cash until the next rebalance, as a delisting
// does for the strategy. The reference does not remove survivorship bias: its
// universe is the codes with rows in the window.
//
// The curve starts on the window's first session with the recipe's capital.
func Reference(in Inputs, s spec.Spec, r spec.Recipe, sessions []civil.Date) (Series, error) {
	if len(sessions) == 0 {
		return Series{}, errNoSessions
	}
	rs, err := newReportSet(in, s)
	if err != nil {
		return Series{}, err
	}
	return referenceFrom(rs, s, r, sessions)
}

// referenceFrom is Reference over a report set built for the run.
func referenceFrom(rs *reportSet, s spec.Spec, r spec.Recipe, sessions []civil.Date) (Series, error) {
	if len(sessions) == 0 {
		return Series{}, errNoSessions
	}
	pin := rs.pin
	price4dp, err := civil.ParseDate(s.Data.Price4dpFrom)
	if err != nil || price4dp.IsZero() {
		return Series{}, errors.New("backtest: the version has no price_4dp_from")
	}
	// Only today's quotes and the previous pricing basis are needed to mark a
	// holding. Keep dividends on their effective session, including ex-dates
	// before the window that the existing rule assigns to its first session.
	dividends := make(map[int]map[string]float64)
	for _, code := range pin.Codes {
		for _, div := range pin.Dividends[code] {
			k := sort.Search(len(sessions), func(i int) bool { return !sessions[i].Before(div.ExDate) })
			if k < len(sessions) {
				if dividends[k] == nil {
					dividends[k] = make(map[string]float64)
				}
				dividends[k][code] += div.AmountPerShare
			}
		}
	}
	paths := make([]refPath, len(pin.Codes))
	for i := range paths {
		paths[i].mult = 1
	}
	quotes := make(map[string]refQuote, len(pin.Codes))
	advance := func(k int, t civil.Date) map[string]refQuote {
		for i, code := range pin.Codes {
			quotes[code] = paths[i].advance(barOn(pin.Bars[code], t), dividends[k][code], price4dp)
		}
		return quotes
	}
	members := func(_ int, t civil.Date) []string {
		return referenceMembers(rs, s, r, t, quotes)
	}
	return Series{Basis: BasisTotal, Curve: referenceCurve(r.Capital, sessions, advance, members)}, nil
}

// referenceCurve is the equal-weight holding of the reference over the recorded
// sessions. members returns the codes held from a rebalance session, which is the
// first session and each first session of a later month. The holdings are marked
// at each close, their dividends are credited to cash, and a holding with no bar
// for the stale-exit run is sold at its last mark into cash, which stays there
// until the next rebalance. A rebalance sells everything at the close and buys the
// members in equal weight at it, so the equity is unchanged by the trade.
func referenceCurve(capital float64, sessions []civil.Date, advance func(int, civil.Date) map[string]refQuote,
	members func(k int, t civil.Date) []string) Curve {
	cash := capital
	holdings := map[string]*refPosition{}
	out := Curve{Dates: make([]civil.Date, 0, len(sessions)), Values: make([]float64, 0, len(sessions))}
	for k, t := range sessions {
		quotes := advance(k, t)
		for _, code := range sortedKeys(holdings) {
			pos := holdings[code]
			tr := quotes[code]
			if tr.pl > 0 {
				pos.lastPL = tr.pl
				pos.missing = 0
				if tr.div > 0 {
					cash += tr.div * pos.units * tr.mult
				}
				continue
			}
			pos.missing++
			if pos.missing >= defaultStaleSessions {
				cash += pos.units * pos.lastPL
				delete(holdings, code)
			}
		}
		if k == 0 || t.Month != sessions[k-1].Month || t.Year != sessions[k-1].Year {
			equity := cash
			for _, code := range sortedKeys(holdings) {
				equity += holdings[code].units * holdings[code].lastPL
			}
			holdings = map[string]*refPosition{}
			cash = equity
			if codes := members(k, t); len(codes) > 0 {
				per := equity / float64(len(codes))
				for _, code := range codes {
					pl := quotes[code].pl
					holdings[code] = &refPosition{units: per / pl, lastPL: pl}
				}
				cash = equity - per*float64(len(codes))
			}
		}
		equity := cash
		for _, code := range sortedKeys(holdings) {
			equity += holdings[code].units * holdings[code].lastPL
		}
		out.Dates = append(out.Dates, t)
		out.Values = append(out.Values, equity)
	}
	return out
}

// referenceMembers are the codes the reference holds from a rebalance: priced on
// the session, ordinary on the universe's rule, at or above the liquidity floor on
// the session's 20-session dollar volume, and, for the Crowded-Short reference,
// reporting at least the qualifying short position in R*(t). The result is sorted,
// so equal weight never depends on map order.
func referenceMembers(rs *reportSet, s spec.Spec, r spec.Recipe, t civil.Date, quotes map[string]refQuote) []string {
	pin := rs.pin
	var qual map[string]bool
	if r.Reference == spec.ReferenceCrowdedShorts {
		qual = map[string]bool{}
		for _, code := range rs.qualifying(rs.ordinaryRows(t), CoverageMinPct) {
			qual[code] = true
		}
	}
	var out []string
	for _, code := range pin.Codes {
		if quotes[code].pl <= 0 {
			continue
		}
		if qual != nil && !qual[code] {
			continue
		}
		row, _ := rs.newestRow(code, t)
		if instrument.IneligibleReason(code, row.Product, rs.mkt.Names[code], row.Issued, rs.mkt.ETPs, true) != "" {
			continue
		}
		pf, ok := features.AsOf(pin.Bars[code], pin.XJO, t, s.Features)
		if !ok || pf.DollarVolume20d == nil || *pf.DollarVolume20d < LiquidDV20AUD {
			continue
		}
		out = append(out, code)
	}
	return out
}

// newestRow is the code's newest ASIC row dated on or before t, the row the
// universe reads for its product and shares. ok is false when there is none.
func (rs *reportSet) newestRow(code string, t civil.Date) (features.ASICRow, bool) {
	idxs := rs.byCode[code]
	i := sort.Search(len(idxs), func(i int) bool { return rs.mkt.ASIC[idxs[i]].ReportDate.After(t) })
	if i == 0 {
		return features.ASICRow{}, false
	}
	return rs.mkt.ASIC[idxs[i-1]], true
}
