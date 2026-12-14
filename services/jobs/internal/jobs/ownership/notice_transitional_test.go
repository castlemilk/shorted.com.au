package ownership

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The transitional fixtures are the opening sections (to the end of the voting
// power section) of real notices ASX released on 4 December 2026, the first day
// of the transitional forms, as this job's own text extraction lays them out.

func transitionalFixture(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", "notices", name+".txt"))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func pctEq(p *float64, want float64) bool { return p != nil && *p == want }

func TestTransitionalFormsRead(t *testing.T) {
	tests := []struct {
		fixture         string
		form            Form
		company, holder string
		event           string
		previous        float64 // 0 when the form states none
		present         float64 // 0 when the form states none
		ceased          bool
	}{
		{fixture: "fau_t603_haltern", form: Form603, company: "First AU Limited",
			holder: "Haltern Pty Limited; Gemtaz Pty Limited", event: "2026-12-02", present: 5.003},
		{fixture: "lac_t604_seisun", form: Form604, company: "LAC GOLD LIMITED",
			holder: "SEISUN CAPITAL PTY LTD, CEDAROSE PTY LTD <CEDAROSE SUPER FUND>, CEDAROSE PTY LTD <SEISUN CAPITAL TRUST>",
			event:  "2026-12-02", previous: 6.70, present: 5.63},
		// The Name label is drawn alone and its value on the next line; the company
		// carries its ticker in brackets.
		{fixture: "bri_t604_harvest_lane_label_alone", form: Form604, company: "Big River Industries Limited",
			holder: "Harvest Lane Asset Management and its associated entities", event: "2026-12-02", previous: 8.25, present: 9.34},
		{fixture: "enr_t605_robinson", form: Form605, company: "Encounter Resources Limited",
			holder: "William Robinson", event: "2026-12-04", ceased: true},
	}
	for _, tc := range tests {
		t.Run(tc.fixture, func(t *testing.T) {
			n, outcome, detail := parseSubstantialNotice(transitionalFixture(t, tc.fixture), "")
			if outcome != outcomeParsed {
				t.Fatalf("outcome %s (%s), want parsed", outcome, detail)
			}
			if !n.Transitional || n.Form != tc.form || n.CompanyName != tc.company || n.HolderName != tc.holder ||
				n.EventDate != tc.event || n.Ceased != tc.ceased {
				t.Errorf("read %+v", n)
			}
			if tc.present == 0 && n.PresentPct != nil || tc.present != 0 && !pctEq(n.PresentPct, tc.present) {
				t.Errorf("present voting power %v, want %v", n.PresentPct, tc.present)
			}
			if tc.previous == 0 && n.PreviousPct != nil || tc.previous != 0 && !pctEq(n.PreviousPct, tc.previous) {
				t.Errorf("previous voting power %v, want %v", n.PreviousPct, tc.previous)
			}
			if tc.form != Form605 && n.PresentVotes == nil {
				t.Error("no votes read beside the voting power")
			}
		})
	}
}

// A transitional notice the reader cannot read without guessing keeps the
// outcome it had before the reader existed, with the reason.
func TestTransitionalFormsHeld(t *testing.T) {
	lac := transitionalFixture(t, "lac_t604_seisun")
	fau := transitionalFixture(t, "fau_t603_haltern")
	replace := func(text, old, new string) string {
		t.Helper()
		if !strings.Contains(text, old) {
			t.Fatalf("fixture no longer carries %q", old)
		}
		return strings.Replace(text, old, new, 1)
	}
	tests := []struct {
		name, text, detail, company string
	}{
		// Real notices.
		{name: "a holder name over two lines", text: transitionalFixture(t, "jav_t604_first_au_wrapped_name"),
			detail: "runs over more than one line", company: "Javelin Minerals Limited"},
		{name: "labels centred on rows whose values wrap", text: transitionalFixture(t, "skg_t605_abacus_centred_labels"),
			detail: "belongs to no row of the form"},
		{name: "a text layer with the labels and none of the values", text: transitionalFixture(t, "drr_t605_aware_values_missing"),
			detail: "no Chapter 6C body name beside its label"},
		{name: "a holder and an identifier that both point to an annexure", text: transitionalFixture(t, "obm_t604_see_annexure"),
			detail: "an identifier row that carries words", company: "ORA BANDA MINING LTD"},
		// A joint filing whose identifier row names the holders again. It cannot be
		// told from the rest of a wrapped name on a form with centred labels.
		{name: "an identifier row that carries names", text: transitionalFixture(t, "wlc_t603_nanos_orca"),
			detail: "an identifier row that carries words", company: "WhiteRock Lithium Corp"},
		// Real notices with one value changed.
		{name: "a change notice that ends under 5% is not a cessation",
			text:   replace(lac, "5.63 % due to dilution", "4.80 %"),
			detail: "the holder may remain substantial", company: "LAC GOLD LIMITED"},
		{name: "a change notice whose previous figure is under 5%",
			text:   replace(lac, "6.70 %", "4.70 %"),
			detail: "previous voting power is under 5%", company: "LAC GOLD LIMITED"},
		{name: "an initial notice under 5%",
			text:   replace(fau, "5.003% (see Annexure B)", "3.10%"),
			detail: "initial notice under 5%", company: "First AU Limited"},
		{name: "no figures in the voting power section",
			text:   replace(fau, "9,415,000 | 9,415,000 | 5.003% (see Annexure B)", "See Annexure B"),
			detail: "no votes and voting power pair in the voting power section", company: "First AU Limited"},
		{name: "no event date",
			text:   replace(fau, "02 / 12 / 2026", ""),
			detail: "the event date row does not hold exactly one date", company: "First AU Limited"},
		{name: "two dates before the previous notice's row",
			text:   replace(lac, "substantial holder on | 2/12/2026", "substantial holder on | 2/12/2026 8/12/2025"),
			detail: "the event date row does not hold exactly one date", company: "LAC GOLD LIMITED"},
		{name: "an event date that is a range",
			text:   replace(lac, "substantial holder on | 2/12/2026", "substantial holder on | 30/11/2026 - 2/12/2026"),
			detail: "the event date row does not hold exactly one date", company: "LAC GOLD LIMITED"},
		{name: "a second date in a format the reader does not read",
			text:   replace(lac, "substantial holder on | 2/12/2026", "substantial holder on | 2/12/2026 and December 7, 2026"),
			detail: "the event date row does not hold exactly one date", company: "LAC GOLD LIMITED"},
		{name: "a holder that is a pointer to an annexure",
			text:   replace(fau, "Haltern Pty Limited; Gemtaz Pty Limited", "SEE ANNEXURE A"),
			detail: "placeholder", company: "First AU Limited"},
		// The review's cases: each stored a wrong reading before its rule.
		{name: "another transitional form's title above the form",
			text:   "Transitional Form 605\nSection 671BB, Corporations Act 2001\n" + lac,
			detail: "titles of more than one transitional form", company: ""},
		{name: "another form's title on a cover page",
			text:   "Enclosed:\nTransitional Form 603\nSection 671BB\n\f" + lac,
			detail: "titles of more than one transitional form", company: ""},
		{name: "a 603 title over a change notice's rows",
			text:   replace(lac, "Transitional Form 604", "Transitional Form 603"),
			detail: "the line under the title is not this form's", company: ""},
		{name: "a total votes row in the voting power section",
			text: replace(fau, "Ordinary Fully Paid | 9,415,000 | 9,415,000 | 5.003% (see Annexure B)",
				"Ordinary Fully Paid | 9,415,000 | 9,415,000 | 5.003%\nTotal votes in the Chapter 6C body | 188,186,000 | 188,186,000 | 100%"),
			detail: "2 voting power figures in the voting power section where 1 is expected", company: "First AU Limited"},
		{name: "a second row on a change notice",
			text: replace(lac, "5.63 % due to dilution",
				"5.63 %\nIncluding derivatives | 20,000,000 | 9.31% | 30,000,000 | 11.73%"),
			detail: "4 voting power figures in the voting power section where 2 is expected", company: "LAC GOLD LIMITED"},
		{name: "the rest of a wrapped name beside the identifier's label",
			text: replace(replace(fau, "Name | Haltern Pty Limited; Gemtaz Pty Limited", "Name | Abacus Funds Management Limited as responsible entity for"),
				"ACN/ARSN/APFRN (if applicable) | 079 696 814 ; 003 604 279", "ACN/ARSN/APFRN | Abacus Storage Property Trust ARSN 111 629 559"),
			detail: "an identifier row that carries words", company: "First AU Limited"},
		{name: "the rest of a wrapped company name beside the identifier's label",
			text: replace(replace(fau, "Chapter 6C body name | First AU Limited", "Chapter 6C body name | Storage King Operations Limited and Storage King"),
				"ACN/ARSN/APFRN | 000 332 918", "ACN/ARSN/APFRN | Property Trust ARSN 111 629 559"),
			detail: "an identifier row that carries words", company: "Storage King Operations Limited and Storage King"},
		{name: "a Name label drawn alone above an identifier",
			text:   replace(fau, "Name | Haltern Pty Limited; Gemtaz Pty Limited", "Name\nACN 117 062 138"),
			detail: "the line under a label drawn alone is not that label's value", company: "First AU Limited"},
		{name: "the previous notice's label wrapped around its date",
			text: replace(replace(lac, "substantial holder on | 2/12/2026", "substantial holder on"),
				"The previous notice was", "The previous | 8/11/2026\nnotice was"),
			detail: "no \"The previous notice was dated\" row", company: "LAC GOLD LIMITED"},
		{name: "a change notice with no previous notice date",
			text:   replace(lac, "8/12/2025", ""),
			detail: "the previous notice row does not hold exactly one date", company: "LAC GOLD LIMITED"},
		{name: "an event before the previous notice",
			text:   replace(lac, "8/12/2025", "8/12/2026"),
			detail: "the event date is before the previous notice's date", company: "LAC GOLD LIMITED"},
		{name: "two Name rows",
			text:   replace(fau, "ACN/ARSN/APFRN (if applicable) | 079 696 814 ; 003 604 279", "Name | Someone Else Pty Ltd"),
			detail: "two Name rows", company: "First AU Limited"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			n, outcome, detail := parseSubstantialNotice(tc.text, "")
			if outcome != outcomeUnsupportedFormat {
				t.Fatalf("outcome %s (%s), want unsupported_format; read %+v", outcome, detail, n)
			}
			if !strings.Contains(detail, "identified transitional_60") || !strings.Contains(detail, tc.detail) {
				t.Errorf("detail %q does not carry %q", detail, tc.detail)
			}
			if n.HolderName != "" || n.PresentPct != nil || n.PreviousPct != nil || n.Ceased || n.EventDate != "" {
				t.Errorf("a held notice carries a reading: %+v", n)
			}
			if n.CompanyName != tc.company {
				t.Errorf("company %q, want %q (the attempt is filed under it)", n.CompanyName, tc.company)
			}
		})
	}
}

// Through the pass: what is stored and recorded for transitional forms and for
// legacy notices announced on or after the commencement.
func TestReformPassReadsTransitionalFormsAndNoticesInTransit(t *testing.T) {
	legacy603 := transitionalFixture(t, "zip_603_art_spaced_commas") // event 14/10/2026
	tests := []struct {
		name, text, headline, announced, code string
		outcome, detail                       string
		check                                 func(*testing.T, noticeRow)
	}{
		{name: "transitional 603", text: transitionalFixture(t, "fau_t603_haltern"), headline: "Becoming a substantial holder",
			announced: "2026-12-04", code: "FAU", outcome: "parsed",
			check: func(t *testing.T, r noticeRow) {
				if r.Form != Form603 || r.StockCode != "FAU" || !pctEq(r.PresentPct, 5.003) || r.Ceased || r.EventDate != "2026-12-02" {
					t.Errorf("row %+v", r)
				}
			}},
		{name: "transitional 604", text: transitionalFixture(t, "bri_t604_harvest_lane_label_alone"), headline: "Change in substantial holding",
			announced: "2026-12-04", code: "BRI", outcome: "parsed",
			check: func(t *testing.T, r noticeRow) {
				if r.Form != Form604 || !pctEq(r.PreviousPct, 8.25) || !pctEq(r.PresentPct, 9.34) || r.Ceased {
					t.Errorf("row %+v", r)
				}
			}},
		{name: "transitional 605 under ASX's new headline", text: transitionalFixture(t, "enr_t605_robinson"), headline: "Substantial Holding Notice",
			announced: "2026-12-04", code: "ENR", outcome: "parsed",
			check: func(t *testing.T, r noticeRow) {
				if r.Form != Form605 || !r.Ceased || r.PresentPct != nil || r.EventDate != "2026-12-04" {
					t.Errorf("row %+v", r)
				}
			}},
		{name: "transitional form months into the period",
			text:     strings.Replace(transitionalFixture(t, "bri_t604_harvest_lane_label_alone"), "02/12/2026", "18/05/2027", 1),
			headline: "Change in substantial holding", announced: "2027-05-20", code: "BRI", outcome: "parsed"},
		{name: "transitional form whose event is after its announcement",
			text:     strings.Replace(transitionalFixture(t, "enr_t605_robinson"), "holder on | 4 December 2026", "holder on | 9 December 2026", 1),
			headline: "Ceasing to be a substantial holder", announced: "2026-12-05", code: "ENR",
			outcome: "unsupported_format", detail: "is after its announcement"},
		{name: "transitional form whose event is months before its announcement", text: transitionalFixture(t, "bri_t604_harvest_lane_label_alone"),
			headline: "Change in substantial holding", announced: "2027-05-20", code: "BRI",
			outcome: "unsupported_format", detail: "more than 60 days before its announcement"},
		{name: "transitional form announced before the commencement", text: transitionalFixture(t, "bri_t604_harvest_lane_label_alone"),
			headline: "Change in substantial holding", announced: "2026-12-03", code: "BRI",
			outcome: "unsupported_format", detail: "before the 2026-12-04 commencement"},
		{name: "transitional form the reader holds", text: transitionalFixture(t, "jav_t604_first_au_wrapped_name"),
			headline: "Change in substantial holding", announced: "2026-12-04", code: "JAV",
			outcome: "unsupported_format", detail: "identified transitional_604; not read"},
		// Legacy notices in transit at the commencement.
		{name: "legacy 604 about 2 December, announced on the 4th", text: transitionalFixture(t, "cwy_604_state_street_in_transit"),
			headline: "Change in substantial holding", announced: "2026-12-04", code: "CWY", outcome: "parsed",
			check: func(t *testing.T, r noticeRow) {
				if r.Form != Form604 || !pctEq(r.PreviousPct, 13.09) || !pctEq(r.PresentPct, 11.82) || r.EventDate != "2026-12-02" {
					t.Errorf("row %+v", r)
				}
			}},
		{name: "legacy 603 whose boilerplate says OTC derivatives", text: transitionalFixture(t, "car_603_cba_otc_derivatives"),
			headline: "Becoming a substantial holder", announced: "2026-12-04", code: "CAR", outcome: "parsed",
			check: func(t *testing.T, r noticeRow) {
				if r.Form != Form603 || r.EventDate != "2026-12-02" || r.PresentPct == nil {
					t.Errorf("row %+v", r)
				}
			}},
		{name: "legacy form on the last day an event of 3 December is in transit", text: strings.Replace(legacy603, "14/10/2026", "03/12/2026", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-17", code: "ZIP", outcome: "parsed"},
		{name: "legacy form a day after that", text: strings.Replace(legacy603, "14/10/2026", "03/12/2026", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-18", code: "ZIP", outcome: "unsupported_format", detail: "#971"},
		{name: "legacy form about an event weeks before", text: legacy603,
			headline: "Becoming a substantial holder", announced: "2026-12-04", code: "ZIP", outcome: "unsupported_format"},
		{name: "legacy form whose event date is a range past the commencement",
			text:     strings.Replace(legacy603, "14/10/2026", "28/11/2026 - 08/12/2026", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-09", code: "ZIP", outcome: "unsupported_format"},
		{name: "legacy form with a month-first date",
			text:     strings.Replace(legacy603, "14/10/2026", "12/07/2026", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-09", code: "ZIP", outcome: "unsupported_format"},
		{name: "legacy change notice that ends under 5%",
			text:     strings.Replace(transitionalFixture(t, "cwy_604_state_street_in_transit"), "11.82%", "4.10%", 1),
			headline: "Change in substantial holding", announced: "2026-12-04", code: "CWY",
			outcome: "unsupported_format", detail: "legacy reader's outcome (parsed) is withheld"},
		{name: "legacy form about an event on the commencement day", text: transitionalFixture(t, "m24_604_legacy_form_event_on_commencement"),
			headline: "Change in substantial holding", announced: "2026-12-04", code: "M24",
			outcome: "unsupported_format", detail: "legacy reader's outcome (parsed) is withheld"},
		{name: "legacy form that states no event date", text: strings.Replace(legacy603, "14/10/2026", "", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-04", code: "ZIP", outcome: "unsupported_format"},
		{name: "legacy layout with the new section's wording", text: strings.Replace(strings.Replace(legacy603, "14/10/2026", "03/12/2026", 1), "Section 671B", "Section 671BB", 1),
			headline: "Becoming a substantial holder", announced: "2026-12-04", code: "ZIP", outcome: "unsupported_format"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			store := &fakeStore{attempts: map[string]noticeAttempt{}, pending: []pendingNotice{
				{URL: "u", Headline: tc.headline, AnnouncedOn: tc.announced, ListedCodes: []string{tc.code}},
			}}
			pass := &noticePass{store: store, pdfs: fakePDFs{"u": tc.text}, extractor: passthrough{}, workers: 1, logf: t.Logf}
			res, err := pass.run(context.Background(), 10, "2025-01-01")
			if err != nil {
				t.Fatal(err)
			}
			if res.Outcomes[tc.outcome] != 1 || len(res.Outcomes) != 1 {
				t.Fatalf("outcomes %+v, want one %s (attempt %+v)", res.Outcomes, tc.outcome, store.attempts["u"])
			}
			stored := tc.outcome == "parsed"
			if stored != (len(store.rows) == 1) {
				t.Fatalf("stored rows %+v, want stored=%v", store.rows, stored)
			}
			if stored && tc.check != nil {
				tc.check(t, store.rows[0])
			}
			a := store.attempts["u"]
			if a.Outcome != tc.outcome || a.StockCode != tc.code {
				t.Errorf("attempt %+v, want %s under %s", a, tc.outcome, tc.code)
			}
			if tc.detail != "" && !strings.Contains(a.Detail, tc.detail) {
				t.Errorf("detail %q does not carry %q", a.Detail, tc.detail)
			}
			if store.versions["u"] != noticeParserVersion {
				t.Errorf("recorded at version %d, want %d", store.versions["u"], noticeParserVersion)
			}
		})
	}
}

func TestLegacyNoticeInTransitNeedsItsOwnTitle(t *testing.T) {
	// A document with no form title takes its form from ASX's headline. That is
	// not enough to call it a legacy notice after the commencement.
	text := syntheticSHNTotalVotesRow
	text = strings.Replace(text, "4 December 2026", "2 December 2026", 1)
	text = strings.Replace(text, "Derivative-based percentage", "Other percentage", 1)
	text = strings.Replace(text, "(SHN) ", "", 1)
	n, outcome, _ := parseSubstantialNotice(text, "Becoming a substantial holder")
	if outcome != outcomeParsed || n.EventDate != "2026-12-02" {
		t.Fatalf("fixture no longer parses as a legacy 603 by headline: %s %+v", outcome, n)
	}
	if held, _ := commencementHold("2026-12-04", text, n, outcome); !held {
		t.Error("a notice with no form title of its own was released as a legacy notice in transit")
	}
}
