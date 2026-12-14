package weeklyreport

import (
	"context"
	"fmt"
	"log"
	"math"
	"regexp"
	"sort"
	"strings"
	"time"
)

// A report-level guard, never a data-level one: ASIC's figures are stored and
// served exactly as published. During a scrip merger, a placement or a share
// consolidation the affected shares trade on a deferred settlement line of
// their own, and for those days ASIC's file splits one company across two
// lines. The ordinary line's percent is then not comparable with any other
// stock's, in either direction:
//
//   - GMD, November 2026: 803m shares issued for Vault Minerals sat on GMDN
//     while the positions against them were reported on GMD. GMD read 20.80%
//     on 1.175bn shares, then 7.16% the day the deferred shares joined it.
//   - ZIP, PDI, CMW, 2026: a consolidation moved the positions to the deferred
//     line first. ZIP read 0.02% days after 8.52%.
//
// A stock in that state is withheld from the report's rankings and
// comparisons. Its figure is never adjusted or estimated.

const (
	// deferredSplitShare: the ordinary line is withheld while the deferred
	// line still carries this share of the two lines' short positions.
	deferredSplitShare = 0.10
	// deferredTotalTolerance: the ordinary line's total in issue counts as
	// unchanged within this fraction of its value before the deferred line.
	deferredTotalTolerance = 0.01
	// deferredLookbackDays bounds the search for a deferred line's first day;
	// deferredStaleDays is the age past which a line is a leftover row (ASIC
	// kept PDIDB for months after its consolidation), not a changeover.
	deferredLookbackDays = 120
	deferredStaleDays    = 45
)

var (
	deferredLineRe = regexp.MustCompile(`(?i)\bDEF(ERRED)?\b`)
	// Rights, options and warrants are not shares in issue.
	notSharesRe = regexp.MustCompile(`(?i)\b(RIGHTS?|OPTIONS?|WARRANTS?)\b`)
)

// issueLine is one row of ASIC's daily file: any product, not only the ranked ones.
type issueLine struct {
	Code  string
	Name  string
	Total float64 // TOTAL_PRODUCT_IN_ISSUE (0 = unknown)
	Short float64 // REPORTED_SHORT_POSITIONS
}

// deferredPair is an ordinary line and a deferred settlement line of the same issuer.
type deferredPair struct {
	Parent   issueLine
	Deferred issueLine
}

// deferredHistory is what the store knows about a pair before the report date.
type deferredHistory struct {
	FirstSeen         string  // first date the deferred line appears in the lookback (YYYY-MM-DD)
	ParentTotalBefore float64 // the ordinary line's total in issue on its last date before FirstSeen
	HasParentBefore   bool
}

// withheldStock records why a stock was left out of a report's rankings.
type withheldStock struct {
	Code   string
	Name   string
	Date   string
	Reason string
}

func firstWord(s string) string {
	if f := strings.Fields(s); len(f) > 0 {
		return strings.ToUpper(f[0])
	}
	return ""
}

// deferredPairs finds the deferred settlement lines of shares on one date and
// the ordinary line each belongs to: the line whose code is the longest proper
// prefix of the deferred code (three characters or more) and whose name starts
// with the same word. A code prefix alone is not a relationship.
func deferredPairs(lines []issueLine) []deferredPair {
	ordinary := make(map[string]issueLine, len(lines))
	for _, l := range lines {
		if !deferredLineRe.MatchString(l.Name) {
			ordinary[l.Code] = l
		}
	}
	var pairs []deferredPair
	for _, l := range lines {
		if !deferredLineRe.MatchString(l.Name) || notSharesRe.MatchString(l.Name) {
			continue
		}
		for n := len(l.Code) - 1; n >= 3; n-- {
			if parent, ok := ordinary[l.Code[:n]]; ok && firstWord(parent.Name) == firstWord(l.Name) {
				pairs = append(pairs, deferredPair{Parent: parent, Deferred: l})
				break
			}
		}
	}
	return pairs
}

// withholdReason decides whether the ordinary line of a pair is withheld on date.
func withholdReason(p deferredPair, h deferredHistory, date string) (string, bool) {
	// Positions still split across the two lines (the days around a
	// consolidation's switch), whatever the line's age.
	if both := p.Parent.Short + p.Deferred.Short; both > 0 && p.Deferred.Short >= deferredSplitShare*both {
		return fmt.Sprintf("short positions are split between %s (%.0f) and its deferred settlement line %s (%.0f)",
			p.Parent.Code, p.Parent.Short, p.Deferred.Code, p.Deferred.Short), true
	}
	d, err1 := time.Parse("2006-01-02", date)
	first, err2 := time.Parse("2006-01-02", h.FirstSeen)
	if err1 != nil || err2 != nil {
		return fmt.Sprintf("ASIC lists a deferred settlement line %s beside %s and its history could not be read", p.Deferred.Code, p.Parent.Code), true
	}
	if d.Sub(first) > deferredStaleDays*24*time.Hour {
		return "", false // a leftover row long after the changeover
	}
	if !h.HasParentBefore || h.ParentTotalBefore <= 0 || p.Parent.Total <= 0 {
		return fmt.Sprintf("ASIC lists a deferred settlement line %s (%.0f units) beside %s, whose total product in issue before that line appeared is unknown",
			p.Deferred.Code, p.Deferred.Total, p.Parent.Code), true
	}
	if math.Abs(p.Parent.Total-h.ParentTotalBefore) <= deferredTotalTolerance*h.ParentTotalBefore {
		return fmt.Sprintf("ASIC lists a deferred settlement line %s (%s, %.0f units, since %s) and %s's total product in issue (%.0f) has not changed since before that line appeared",
			p.Deferred.Code, p.Deferred.Name, p.Deferred.Total, h.FirstSeen, p.Parent.Code, p.Parent.Total), true
	}
	return "", false // the ordinary line's total has moved: the changeover is done
}

// dropWithheld removes withheld codes, keeping the order of the rest.
func dropWithheld(rows []stockRow, withheld map[string]withheldStock) []stockRow {
	if len(withheld) == 0 {
		return rows
	}
	kept := make([]stockRow, 0, len(rows))
	for _, r := range rows {
		if _, ok := withheld[r.Code]; !ok {
			kept = append(kept, r)
		}
	}
	return kept
}

// withheldNote is the prompt text that tells the writer what was withheld and why.
func withheldNote(withheld map[string]withheldStock) string {
	if len(withheld) == 0 {
		return ""
	}
	codes := make([]string, 0, len(withheld))
	for code := range withheld {
		codes = append(codes, code)
	}
	sort.Strings(codes)
	var sb strings.Builder
	sb.WriteString("WITHHELD FROM RANKINGS (not in the tables above, on purpose):\n")
	for _, code := range codes {
		w := withheld[code]
		fmt.Fprintf(&sb, "- %s (%s), on %s: %s.\n", w.Code, w.Name, w.Date, w.Reason)
	}
	sb.WriteString("While a company is split across an ordinary line and a deferred settlement line, ASIC's short percentage for the ordinary line is not comparable with other stocks. ")
	sb.WriteString("Do not rank these stocks, call them most shorted, or cite a short percentage or a change for them. You may say in one sentence that they were withheld and why.\n")
	return sb.String()
}

// getIssueLines reads every product line of one date's ASIC file.
func (c *DataCollector) getIssueLines(ctx context.Context, date string) ([]issueLine, error) {
	queryCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	rows, err := c.db.Query(queryCtx, `
		SELECT "PRODUCT_CODE", COALESCE("PRODUCT", ''),
		       COALESCE("TOTAL_PRODUCT_IN_ISSUE", 0), COALESCE("REPORTED_SHORT_POSITIONS", 0)
		FROM shorts
		WHERE "DATE" >= $1 AND "DATE" <= $2
	`, date+" 00:00:00", date+" 23:59:59")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var lines []issueLine
	for rows.Next() {
		var l issueLine
		if err := rows.Scan(&l.Code, &l.Name, &l.Total, &l.Short); err != nil {
			return nil, err
		}
		l.Code = strings.TrimSpace(l.Code)
		lines = append(lines, l)
	}
	return lines, rows.Err()
}

// getDeferredHistory reads when a deferred line first appeared in the lookback
// and the ordinary line's total in issue on its last date before that.
func (c *DataCollector) getDeferredHistory(ctx context.Context, p deferredPair, date string) (deferredHistory, error) {
	queryCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	var h deferredHistory
	var before *float64
	err := c.db.QueryRow(queryCtx, `
		WITH first AS (
			SELECT MIN("DATE") AS d FROM shorts
			WHERE "PRODUCT_CODE" = $1
			  AND "DATE" >= $3::text::timestamp - make_interval(days => $4::int)
			  AND "DATE" <= ($3::text || ' 23:59:59')::timestamp
		)
		SELECT (SELECT d::date::text FROM first),
		       (SELECT "TOTAL_PRODUCT_IN_ISSUE" FROM shorts
		         WHERE "PRODUCT_CODE" = $2 AND "DATE" < (SELECT d::date FROM first)
		         ORDER BY "DATE" DESC LIMIT 1)
	`, p.Deferred.Code, p.Parent.Code, date, deferredLookbackDays).Scan(&h.FirstSeen, &before)
	if err != nil {
		return h, err
	}
	if before != nil {
		h.ParentTotalBefore, h.HasParentBefore = *before, true
	}
	return h, nil
}

// withholdDeferred drops, from both sides of a period comparison, every stock
// that is split across a deferred settlement line on either date (a level on
// the report date, or a change measured from or to such a level, would
// mislead). A failed read of a date's lines is logged and nothing is withheld
// for it, like the other enrichment; a pair whose history cannot be read is
// withheld.
func (c *DataCollector) withholdDeferred(ctx context.Context, reportDate, previousDate string, current, previous []stockRow) ([]stockRow, []stockRow, map[string]withheldStock) {
	withheld := make(map[string]withheldStock)
	// The report date is read last so its record wins when both dates match.
	for _, date := range []string{previousDate, reportDate} {
		lines, err := c.getIssueLines(ctx, date)
		if err != nil {
			log.Printf("WARNING: deferred settlement line check failed for %s, nothing withheld: %v", date, err)
			continue
		}
		for _, p := range deferredPairs(lines) {
			h, err := c.getDeferredHistory(ctx, p, date)
			if err != nil {
				log.Printf("WARNING: no history for deferred line %s on %s: %v", p.Deferred.Code, date, err)
			}
			if reason, ok := withholdReason(p, h, date); ok {
				withheld[p.Parent.Code] = withheldStock{Code: p.Parent.Code, Name: p.Parent.Name, Date: date, Reason: reason}
				log.Printf("Withheld %s from rankings on %s: %s", p.Parent.Code, date, reason)
			}
		}
	}
	return dropWithheld(current, withheld), dropWithheld(previous, withheld), withheld
}

// applyWithheld records the withheld stocks on the report data: the note for
// the writer, and the codes the quality checker accepts as real.
func applyWithheld(data *ReportData, withheld map[string]withheldStock) {
	note := withheldNote(withheld)
	if note == "" {
		return
	}
	for code := range withheld {
		data.WithheldCodes = append(data.WithheldCodes, code)
	}
	sort.Strings(data.WithheldCodes)
	if data.ExtraContext != "" {
		data.ExtraContext += "\n\n"
	}
	data.ExtraContext += note
}
