package influence

// AEC 1 January 2027 Funding & Disclosure Reform readiness.
//
// STATUTORY BOUNDARY (docs/influence-editorial-standards.md §2;
// aec.gov.au/FADReform):
//   - 1 July 2026: transitional rules only (NOT the $5,000 real-time scheme).
//   - 1 January 2027: Electoral Legislation Amendment (Electoral Reform) Act
//     2025 commences in full — disclosure threshold drops from $16,900
//     (FY2024-25) to $5,000, near-real-time disclosure notices begin, and
//     donation/expenditure caps take effect.
//   - Pre-2027 annual returns are right-censored at each financial year's
//     indexed annual threshold: a low declared total is a disclosure fact,
//     never a funding fact.
//   - Pre-2027 annual figures and post-2027 near-real-time figures MUST NOT be
//     merged into a single continuous line without an explicit regime split
//     and methodology annotation.

import (
	"bytes"
	"fmt"
	"io"
	"time"
)

// AECDisclosureRegime tags every donation/receipt row with its statutory
// reporting regime so downstream consumers never merge pre- and post-reform
// figures as a continuous series.
type AECDisclosureRegime string

const (
	// AECRegimePre2027Annual covers annual-return reporting prior to 1 January
	// 2027 (including the 1 July 2026 – 31 December 2026 transitional window).
	AECRegimePre2027Annual AECDisclosureRegime = "pre_2027_annual"

	// AECRegimePost2027Realtime covers the $5,000 threshold, near-real-time
	// disclosure regime commencing 1 January 2027.
	AECRegimePost2027Realtime AECDisclosureRegime = "post_2027_realtime"
)

const (
	// AECReformReferenceURL is the canonical primary-source AEC reference for
	// the Funding and Disclosure Reform.
	AECReformReferenceURL = "https://www.aec.gov.au/FADReform"

	// AECPost2027ThresholdCents is the statutory $5,000 disclosure threshold
	// commencing 1 January 2027, stored in exact integer cents.
	AECPost2027ThresholdCents int64 = 500_000
)

var (
	// AECTransitionalStartDate is 1 July 2026 (transitional rules only).
	AECTransitionalStartDate = time.Date(2026, time.July, 1, 0, 0, 0, 0, time.UTC)

	// AECReformCommencementDate is 1 January 2027 (statutory boundary for the
	// $5,000 threshold and near-real-time disclosure notices).
	AECReformCommencementDate = time.Date(2027, time.January, 1, 0, 0, 0, 0, time.UTC)
)

// aecAnnualThresholdsCents records published AEC CPI-indexed annual disclosure
// thresholds by financial_year_end (e.g., 2025 = FY2024-25 = $16,900).
// Pre-2027 figures are right-censored at the year's threshold.
var aecAnnualThresholdsCents = map[int]int64{
	2015: 1_280_000, // FY2014-15: $12,800
	2016: 1_300_000, // FY2015-16: $13,000
	2017: 1_320_000, // FY2016-17: $13,200
	2018: 1_350_000, // FY2017-18: $13,500
	2019: 1_380_000, // FY2018-19: $13,800
	2020: 1_400_000, // FY2019-20: $14,000
	2021: 1_430_000, // FY2020-21: $14,300
	2022: 1_450_000, // FY2021-22: $14,500
	2023: 1_520_000, // FY2022-23: $15,200
	2024: 1_630_000, // FY2023-24: $16,300
	2025: 1_690_000, // FY2024-25: $16,900 (last full old-scheme corpus verified 2026-08-01)
	2026: 1_690_000, // FY2025-26: pre-commencement annual threshold
}

// AECThresholdInfo describes the disclosure regime and censoring floor in force
// for a given date or financial year.
type AECThresholdInfo struct {
	Regime               AECDisclosureRegime
	ThresholdCents       int64
	ThresholdKnown       bool
	RightCensored        bool
	IsTransitionalWindow bool
	StraddlesReform      bool
}

// ClassifyAECDisclosureRegime classifies a record against the statutory
// 1 January 2027 boundary.
//
// When a transaction/event date is present, the exact calendar date governs:
//   - date >= 2027-01-01 -> post_2027_realtime
//   - date <  2027-01-01 -> pre_2027_annual (including 1 Jul – 31 Dec 2026)
//
// When no transaction date is available (e.g. annual summary returns):
//   - financialYearEnd >= 2028 (FY2027-28+) -> post_2027_realtime
//   - financialYearEnd <= 2027 (up to FY2026-27 annual return) -> pre_2027_annual
func ClassifyAECDisclosureRegime(eventDate *time.Time, financialYearEnd int) AECDisclosureRegime {
	if eventDate != nil {
		if !eventDate.UTC().Before(AECReformCommencementDate) {
			return AECRegimePost2027Realtime
		}
		return AECRegimePre2027Annual
	}
	if financialYearEnd >= 2028 {
		return AECRegimePost2027Realtime
	}
	return AECRegimePre2027Annual
}

// IsAECTransitionalWindow reports whether d falls within the 1 July 2026 –
// 31 December 2026 transitional period (pre-commencement of the $5,000 scheme).
func IsAECTransitionalWindow(d time.Time) bool {
	u := d.UTC()
	return !u.Before(AECTransitionalStartDate) && u.Before(AECReformCommencementDate)
}

// IsAECReturnStraddlingReform reports whether an Australian financial year
// (ending 30 June of financialYearEnd) crosses the 1 January 2027 boundary.
// FY2026-27 (financialYearEnd == 2027) runs 1 Jul 2026 – 30 Jun 2027.
func IsAECReturnStraddlingReform(financialYearEnd int) bool {
	return financialYearEnd == 2027
}

// AECAnnualThresholdCents returns the CPI-indexed pre-reform annual threshold
// in integer cents for financialYearEnd when known.
func AECAnnualThresholdCents(financialYearEnd int) (int64, bool) {
	v, ok := aecAnnualThresholdsCents[financialYearEnd]
	return v, ok
}

// AECThresholdFor resolves the complete statutory threshold & regime metadata
// for a record.
func AECThresholdFor(eventDate *time.Time, financialYearEnd int) AECThresholdInfo {
	regime := ClassifyAECDisclosureRegime(eventDate, financialYearEnd)
	info := AECThresholdInfo{
		Regime:          regime,
		RightCensored:   true,
		StraddlesReform: IsAECReturnStraddlingReform(financialYearEnd),
	}
	if eventDate != nil {
		info.IsTransitionalWindow = IsAECTransitionalWindow(*eventDate)
	}
	if regime == AECRegimePost2027Realtime {
		info.ThresholdCents = AECPost2027ThresholdCents
		info.ThresholdKnown = true
		return info
	}
	fyEnd := financialYearEnd
	if fyEnd == 0 && eventDate != nil {
		fyEnd = australianFYEnd(*eventDate)
	}
	if thresh, ok := AECAnnualThresholdCents(fyEnd); ok {
		info.ThresholdCents = thresh
		info.ThresholdKnown = true
	}
	return info
}

func australianFYEnd(d time.Time) int {
	u := d.UTC()
	if u.Month() >= time.July {
		return u.Year() + 1
	}
	return u.Year()
}

// SplitSeriesByAECRegime partitions a time series into pre-2027 annual and
// post-2027 near-real-time slices so callers never merge or plot across the
// 1 January 2027 threshold break as a single continuous line.
func SplitSeriesByAECRegime[T any](items []T, regimeOf func(T) AECDisclosureRegime) (pre2027 []T, post2027 []T) {
	for _, item := range items {
		if regimeOf(item) == AECRegimePost2027Realtime {
			post2027 = append(post2027, item)
		} else {
			pre2027 = append(pre2027, item)
		}
	}
	return pre2027, post2027
}

// CrossesAECReformBoundary reports whether a slice of tagged regimes spans both
// pre_2027_annual and post_2027_realtime (requiring a visual break and
// methodology annotation per docs/influence-editorial-standards.md §2).
func CrossesAECReformBoundary(regimes []AECDisclosureRegime) bool {
	var hasPre, hasPost bool
	for _, r := range regimes {
		switch r {
		case AECRegimePre2027Annual:
			hasPre = true
		case AECRegimePost2027Realtime:
			hasPost = true
		}
		if hasPre && hasPost {
			return true
		}
	}
	return false
}

// AECRealtimeNotice models one near-real-time disclosure notice row published
// under the post-1 January 2027 AEC disclosure regime. Names are stored verbatim
// alongside their normalized join keys; amounts are exact integer cents.
type AECRealtimeNotice struct {
	NoticeID          string
	DisclosureRegime  AECDisclosureRegime
	ThresholdCents    int64
	FinancialYearEnd  int
	RecipientName     string
	RecipientNameNorm string
	DonorName         string
	DonorNameNorm     string
	ReceiptType       string
	TransactionDate   *time.Time
	LodgementDate     *time.Time
	AmountCents       int64
	SourceURL         string
	SourceLicence     string
}

// ParseAECRealtimeNoticesCSV parses a post-2027 AEC disclosure notice CSV
// stream, tagging each record with its exact DisclosureRegime based on its
// transaction date (never blindly stamping post_2027_realtime on pre-2027 rows).
func ParseAECRealtimeNoticesCSV(r io.Reader, sourceURL string) ([]AECRealtimeNotice, error) {
	raw, err := io.ReadAll(r)
	if err != nil {
		return nil, fmt.Errorf("read aec realtime notices: %w", err)
	}
	reader := newAECCSVReader(bytes.TrimSpace(raw))

	headers, err := reader.Read()
	if err != nil {
		if err == io.EOF {
			return nil, fmt.Errorf("aec realtime notices CSV is empty")
		}
		return nil, fmt.Errorf("read aec realtime notices header: %w", err)
	}

	cols := struct {
		noticeID        int
		recipient       int
		donor           int
		receiptType     int
		transactionDate int
		lodgementDate   int
		amount          int
		financialYear   int
	}{
		noticeID:        columnIndex(headers, "Notice ID", "Disclosure ID", "Transaction ID", "Return ID"),
		recipient:       columnIndex(headers, "Recipient Name", "Recipient", "Party Name", "Made To"),
		donor:           columnIndex(headers, "Donor Name", "Received From", "Payer Name", "Donor"),
		receiptType:     columnIndex(headers, "Receipt Type", "Gift Type", "Disclosure Type", "Type"),
		transactionDate: columnIndex(headers, "Transaction Date", "Gift Date", "Donation Date", "Date"),
		lodgementDate:   columnIndex(headers, "Lodgement Date", "Published Date", "Disclosure Date"),
		amount:          columnIndex(headers, "Amount", "Value", "Amount (AUD)", "Gift Amount"),
		financialYear:   columnIndex(headers, "Financial Year", "FY"),
	}
	if cols.recipient < 0 || cols.donor < 0 || cols.amount < 0 {
		return nil, fmt.Errorf("required AEC realtime notice columns missing (need recipient, donor, amount)")
	}

	var out []AECRealtimeNotice
	rowNum := 0
	for {
		row, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("read aec realtime notice row %d: %w", rowNum+1, err)
		}
		rowNum++

		recipient := readAECColumn(row, cols.recipient)
		donor := readAECColumn(row, cols.donor)
		if recipient == "" && donor == "" {
			continue
		}
		amountCents, ok := parseAECAmountCents(readAECColumn(row, cols.amount))
		if !ok {
			continue
		}

		txDate := parseAECFlexibleDate(readAECColumn(row, cols.transactionDate))
		lodgedDate := parseAECFlexibleDate(readAECColumn(row, cols.lodgementDate))

		fyEnd := 0
		if cols.financialYear >= 0 {
			if y, ok := parseAECFinancialYear(readAECColumn(row, cols.financialYear)); ok {
				fyEnd = y
			}
		}
		if fyEnd == 0 && txDate != nil {
			fyEnd = australianFYEnd(*txDate)
		}

		// Classify using transaction date when available; otherwise lodgement date;
		// otherwise financial year. Never coerce pre-2027 dates into post_2027_realtime.
		dateForRegime := txDate
		if dateForRegime == nil {
			dateForRegime = lodgedDate
		}
		info := AECThresholdFor(dateForRegime, fyEnd)

		noticeID := readAECColumn(row, cols.noticeID)
		if noticeID == "" {
			txKey := ""
			if txDate != nil {
				txKey = txDate.Format("2006-01-02")
			}
			noticeID = stableRecordID("aec-rt", recipient, donor, txKey, fmt.Sprintf("%d", amountCents), fmt.Sprintf("%d", rowNum))
		}

		out = append(out, AECRealtimeNotice{
			NoticeID:          noticeID,
			DisclosureRegime:  info.Regime,
			ThresholdCents:    info.ThresholdCents,
			FinancialYearEnd:  fyEnd,
			RecipientName:     recipient,
			RecipientNameNorm: normalizeAECEntityName(recipient),
			DonorName:         donor,
			DonorNameNorm:     normalizeAECEntityName(donor),
			ReceiptType:       readAECColumn(row, cols.receiptType),
			TransactionDate:   txDate,
			LodgementDate:     lodgedDate,
			AmountCents:       amountCents,
			SourceURL:         sourceURL,
			SourceLicence:     aecLicence,
		})
	}
	return out, nil
}

func parseAECFlexibleDate(raw string) *time.Time {
	s := cleanAECText(raw)
	if s == "" {
		return nil
	}
	if t := parseAECDate(s); t != nil {
		return t
	}
	if len(s) >= 10 && s[4] == '-' && s[7] == '-' {
		if t, err := time.Parse("2006-01-02", s[:10]); err == nil {
			u := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
			return &u
		}
	}
	for _, layout := range []string{"2/1/2006", "2-Jan-2006", "02-Jan-2006", "2 Jan 2006", "02 Jan 2006"} {
		if t, err := time.ParseInLocation(layout, s, time.UTC); err == nil {
			u := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
			return &u
		}
	}
	return nil
}
