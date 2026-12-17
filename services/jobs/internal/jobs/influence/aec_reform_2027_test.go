package influence

import (
	"strings"
	"testing"
	"time"
)

func TestAECReformClassifyBoundary(t *testing.T) {
	d := func(y int, m time.Month, day int) *time.Time {
		v := time.Date(y, m, day, 0, 0, 0, 0, time.UTC)
		return &v
	}

	cases := []struct {
		name           string
		date           *time.Time
		fyEnd          int
		wantRegime     AECDisclosureRegime
		wantThreshold  int64
		wantKnown      bool
		wantTransition bool
	}{
		{
			name:          "FY2024-25 dated pre-reform",
			date:          d(2025, time.March, 15),
			fyEnd:         2025,
			wantRegime:    AECRegimePre2027Annual,
			wantThreshold: 1_690_000,
			wantKnown:     true,
		},
		{
			name:           "1 July 2026 transitional start is still pre_2027_annual",
			date:           d(2026, time.July, 1),
			fyEnd:          2027,
			wantRegime:     AECRegimePre2027Annual,
			wantThreshold:  0,
			wantKnown:      false,
			wantTransition: true,
		},
		{
			name:           "31 Dec 2026 day before commencement is still pre_2027_annual",
			date:           d(2026, time.December, 31),
			fyEnd:          2027,
			wantRegime:     AECRegimePre2027Annual,
			wantThreshold:  0,
			wantKnown:      false,
			wantTransition: true,
		},
		{
			name:          "1 Jan 2027 exact commencement switches to post_2027_realtime $5,000",
			date:          d(2027, time.January, 1),
			fyEnd:         2027,
			wantRegime:    AECRegimePost2027Realtime,
			wantThreshold: 500_000,
			wantKnown:     true,
		},
		{
			name:          "Undated FY2024-25 annual return",
			date:          nil,
			fyEnd:         2025,
			wantRegime:    AECRegimePre2027Annual,
			wantThreshold: 1_690_000,
			wantKnown:     true,
		},
		{
			name:          "Undated FY2027-28 return is entirely post-reform",
			date:          nil,
			fyEnd:         2028,
			wantRegime:    AECRegimePost2027Realtime,
			wantThreshold: 500_000,
			wantKnown:     true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			info := AECThresholdFor(tc.date, tc.fyEnd)
			if info.Regime != tc.wantRegime {
				t.Errorf("Regime = %q, want %q", info.Regime, tc.wantRegime)
			}
			if info.ThresholdKnown != tc.wantKnown {
				t.Errorf("ThresholdKnown = %v, want %v", info.ThresholdKnown, tc.wantKnown)
			}
			if info.ThresholdCents != tc.wantThreshold {
				t.Errorf("ThresholdCents = %d, want %d", info.ThresholdCents, tc.wantThreshold)
			}
			if info.IsTransitionalWindow != tc.wantTransition {
				t.Errorf("IsTransitionalWindow = %v, want %v", info.IsTransitionalWindow, tc.wantTransition)
			}
			if !info.RightCensored {
				t.Error("RightCensored must always be true")
			}
		})
	}

	if !IsAECReturnStraddlingReform(2027) {
		t.Error("FY2026-27 (end=2027) must be flagged as straddling the 1 Jan 2027 reform")
	}
	if IsAECReturnStraddlingReform(2025) || IsAECReturnStraddlingReform(2028) {
		t.Error("FY2024-25 and FY2027-28 do not straddle the 1 Jan 2027 reform")
	}
}

func TestAECReformParseRealtimeNoticesAndRegimeSplit(t *testing.T) {
	csvData := "\xEF\xBB\xBFNotice ID,Recipient Name,Donor Name,Gift Type,Transaction Date,Lodgement Date,Amount (AUD)\n" +
		"N-2027-001,Australian Labor Party (NSW),BHP Group Limited,Donation,15/01/2027,20/01/2027,\"$7,500\"\n" +
		"N-2026-999,Liberal Party of Australia,Woodside Energy Group Ltd,Donation,2026-12-20,2027-01-05,25000\n" +
		"N-2027-002,Australian Greens,Acme   Holdings Pty Ltd,Refund,2027-02-01,2027-02-04,-1500\n"

	notices, err := ParseAECRealtimeNoticesCSV(strings.NewReader(csvData), "https://transparency.aec.gov.au/RealtimeNotices")
	if err != nil {
		t.Fatalf("ParseAECRealtimeNoticesCSV: %v", err)
	}
	if len(notices) != 3 {
		t.Fatalf("parsed %d notices, want 3", len(notices))
	}

	// Row 1: post-1 Jan 2027 -> post_2027_realtime, $5,000 threshold.
	if notices[0].DisclosureRegime != AECRegimePost2027Realtime {
		t.Errorf("row 0 regime = %q, want %q", notices[0].DisclosureRegime, AECRegimePost2027Realtime)
	}
	if notices[0].ThresholdCents != AECPost2027ThresholdCents {
		t.Errorf("row 0 threshold = %d, want %d", notices[0].ThresholdCents, AECPost2027ThresholdCents)
	}
	if notices[0].AmountCents != 750_000 {
		t.Errorf("row 0 amount_cents = %d, want 750000", notices[0].AmountCents)
	}
	if notices[0].DonorName != "BHP Group Limited" || notices[0].DonorNameNorm != "BHP" {
		t.Errorf("row 0 donor verbatim/norm = (%q, %q)", notices[0].DonorName, notices[0].DonorNameNorm)
	}
	if notices[0].SourceLicence != aecLicence {
		t.Errorf("row 0 licence = %q, want %q", notices[0].SourceLicence, aecLicence)
	}

	// Row 2: transaction date 2026-12-20 (pre-1 Jan 2027) even though lodged in Jan 2027 -> pre_2027_annual!
	if notices[1].DisclosureRegime != AECRegimePre2027Annual {
		t.Errorf("row 1 regime = %q, want %q (pre-2027 transaction must not be coerced into post-2027)", notices[1].DisclosureRegime, AECRegimePre2027Annual)
	}

	// Row 3: negative refund preserved, internal spacing kept verbatim.
	if notices[2].AmountCents != -150_000 {
		t.Errorf("row 2 refund amount_cents = %d, want -150000", notices[2].AmountCents)
	}
	if notices[2].DonorName != "Acme   Holdings Pty Ltd" {
		t.Errorf("row 2 verbatim donor = %q, internal spacing must be preserved", notices[2].DonorName)
	}

	// Series split guard prevents merging pre-2027 and post-2027 into one continuous line.
	pre, post := SplitSeriesByAECRegime(notices, func(n AECRealtimeNotice) AECDisclosureRegime {
		return n.DisclosureRegime
	})
	if len(pre) != 1 || len(post) != 2 {
		t.Fatalf("split = (%d pre, %d post), want (1, 2)", len(pre), len(post))
	}
	regimes := []AECDisclosureRegime{notices[0].DisclosureRegime, notices[1].DisclosureRegime}
	if !CrossesAECReformBoundary(regimes) {
		t.Error("CrossesAECReformBoundary = false, want true when series spans both regimes")
	}
	if CrossesAECReformBoundary([]AECDisclosureRegime{AECRegimePre2027Annual, AECRegimePre2027Annual}) {
		t.Error("CrossesAECReformBoundary = true for homogeneous pre-2027 series, want false")
	}
}

func TestAECReformParseRealtimeNoticesRejectsMissingColumns(t *testing.T) {
	_, err := ParseAECRealtimeNoticesCSV(strings.NewReader("Notice ID,Recipient Name\n1,ALP\n"), "https://example.test")
	if err == nil {
		t.Fatal("expected error when required columns are missing")
	}
}
