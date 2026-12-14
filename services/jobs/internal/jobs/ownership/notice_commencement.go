package ownership

import (
	"fmt"
	"regexp"
	"strings"
	"time"
)

// reformCommencement is the first ASX announcement date on which an Australian
// substantial holding notice is lodged under the new regime: 4 December 2026
// (issue #971). From that date a notice is a new-format SHN or, until 3 June
// 2027, a transitional form 603/604/605, and the legacy voting-power reader can
// read either WRONG while exiting 0: an SHN whose "(4)" footnote marker is not in
// the text layer has its "Total votes ... 100%" row read as a 100% holder, and a
// transitional 604 whose voting power falls under 5% is read as a cessation
// though the holder can remain substantial through derivatives.
//
// The layout guard (unsupportedNoticeFormat) names the layouts it recognises.
// The transitional forms among them have a reader (notice_transitional.go); the
// full SHN does not and is held. This is the belt for everything else: an
// Australian notice announced on or after this date is held as
// unsupported_format unless it is a transitional form that reader read or a
// legacy notice still in transit (legacyNoticeInTransit). Removing the belt is
// the SHN reader's change.
//
// The date is compared with asx_announcements.announcement_date, which is the
// date ASX prints on its own announcements page (dd/mm/yyyy, Sydney time), stored
// as a DATE with no conversion (announcements.parseASXDate). It is a Sydney
// calendar date, as the commencement is, so the comparison is between two dates
// and involves no clock, no UTC day and no time zone.
const reformCommencement = "2026-12-04"

// announcedUnderReform reports whether a notice's announcement date is on or
// after the commencement. A date that cannot be read is treated as on or after:
// a notice of unknown date is never assumed to be a legacy one.
func announcedUnderReform(announcedOn string) bool {
	announced, err := time.Parse(time.DateOnly, strings.TrimSpace(announcedOn))
	if err != nil {
		return true
	}
	commencement, err := time.Parse(time.DateOnly, reformCommencement)
	if err != nil {
		return true
	}
	return !announced.Before(commencement)
}

// isNZDisclosure reports whether the document is a New Zealand Financial
// Markets Conduct Act disclosure, read exactly as the parser reads it
// (formFromText). The Australian reform does not touch that form.
func isNZDisclosure(text string) bool {
	return formFromText(normalizeNoticeText(text)) == FormNZ
}

// legacyTransitDays is how long before its announcement a notice in transit's
// event can be: two weeks, many times the two business days the law gives. With
// the event before the commencement, it also ends the rule by itself: no notice
// announced after 17 December 2026 can be in transit.
const legacyTransitDays = 14

// reformWordingRe is wording only a notice under the new regime carries: the
// transitional forms' title, the new section, the new names for the company and
// its identifiers, and the derivative-based and economic interests the reform
// adds. A document with any of it is not a legacy notice, whatever its title
// says. "Derivative" alone is not such wording: the banks' legacy notices say
// "OTC derivatives" in their standard description of a relevant interest.
var reformWordingRe = regexp.MustCompile(`(?i)transitional\s+form|671\s*BB|chapter\s+6\s*c\s+body|\bNFPFRN\b|\bAPFRN\b|derivative[\s-]+based|economic\s+interest|\(\s*SHN\s*\)`)

// legacyNoticeInTransit reports whether a notice announced on or after the
// commencement is a legacy notice still in transit: given on a legacy form about
// an event before the commencement, and released by ASX after it (a holder has
// two business days, and ASX releases after-hours lodgements the next morning;
// 34 of the 47 notices announced on 4 December 2026 were these). The legacy
// reader reads such a notice as it always has. All of these must hold:
//
//   - the legacy reader parsed it;
//   - the form is named by the document's own title, not by ASX's headline;
//   - it states an event date, alone in its row, before the commencement and
//     no more than legacyTransitDays before the announcement;
//   - it is not a change notice that ends under 5%;
//   - nothing in its text is wording of the new regime (reformWordingRe).
//
// A legacy form about an event on or after the commencement is not released: the
// holder used a form the law no longer provides for that event, and what its
// figures mean under the new definitions is not this reader's to decide.
func legacyNoticeInTransit(announcedOn string, n Notice, text string, legacy Outcome) bool {
	if legacy != outcomeParsed || n.Transitional || n.Form == FormNZ {
		return false
	}
	announced, err := time.Parse(time.DateOnly, strings.TrimSpace(announcedOn))
	if err != nil {
		return false
	}
	if formFromText(normalizeNoticeText(text)) != n.Form {
		return false
	}
	event, err := time.Parse(time.DateOnly, n.EventDate)
	if err != nil {
		return false
	}
	commencement, err := time.Parse(time.DateOnly, reformCommencement)
	if err != nil || !event.Before(commencement) {
		return false
	}
	// In transit is recent. An older date is a late notice, a typed year or a
	// month-first date, and none of those is read as in transit.
	if event.Before(announced.AddDate(0, 0, -legacyTransitDays)) {
		return false
	}
	// The form's event date row must hold that one date and nothing else. The
	// legacy reader takes the first date it finds there, so "28/11/2026 -
	// 08/12/2026" reads as 28 November though the changes run past the commencement.
	if cell := eventDateCell(normalizeNoticeText(text)); cell == "" {
		return false
	} else if only, ok := onlyDate(cell); !ok || only != n.EventDate {
		return false
	}
	// A change notice that ends under 5% is read as a cessation. So close to the
	// commencement that is left to a notice of ceasing: it is the reading the belt
	// exists to stop (see reformCommencement).
	if n.Form == Form604 && n.Ceased {
		return false
	}
	return !reformWordingRe.MatchString(text)
}

// eventDateCell is the text the legacy reader read the event date from: the
// first eventDateRes capture that holds a date, as parseSubstantialNotice takes it.
func eventDateCell(s string) string {
	for _, re := range eventDateRes {
		if m := re.FindStringSubmatch(s); m != nil && parseNoticeDate(m[1]) != "" {
			return m[1]
		}
	}
	return ""
}

// commencementHold decides whether the belt holds a notice the legacy reader has
// just judged (n and legacy are its reading and outcome), and the detail to
// record when it does.
//
// Not held:
//   - a transitional form 603/604/605 its own reader read (n.Transitional): that
//     reader exists for the new regime, and refuses what it cannot read itself;
//   - a legacy notice still in transit (legacyNoticeInTransit);
//   - an NZ disclosure, which the Australian reform does not touch;
//   - unsupported_format from the layout guard or the transitional reader (the
//     detail names the layout and the reason);
//   - no_text (a scan): nothing in it can be read, so it cannot be told from an
//     NZ disclosure. It stays no_text and writes no holding. The model reader
//     that reads scans has its own bound at the same date (notice_direct.py).
//
// Held: every other document with a text layer announced on or after the
// commencement, whatever the legacy reader made of it. That includes a legacy
// "parsed" that is not a notice in transit (the fail-wrong cases above), every
// legacy refusal, and not_a_notice: a new-format notice under ASX's new headline
// in a layout the guard does not recognise carries no legacy form title, so the
// legacy reader calls it "not a notice", and it must not leave the withheld count
// that way.
//
// A held notice is not read again at the parser version that held it:
// unsupported_format is re-read only when a later version lists it in
// staleRereads, as version 5 (the transitional reader and the notices in
// transit) did for the notices held before it. resolve-unavailable does not
// select it, and the model reader selects only no_text, no_voting_power and
// no_holder.
func commencementHold(announcedOn, text string, n Notice, legacy Outcome) (bool, string) {
	if legacy == outcomeUnsupportedFormat || legacy == outcomeNoText {
		return false, ""
	}
	if !announcedUnderReform(announcedOn) || isNZDisclosure(text) {
		return false, ""
	}
	if n.Transitional && legacy == outcomeParsed {
		return false, ""
	}
	if legacyNoticeInTransit(announcedOn, n, text, legacy) {
		return false, ""
	}
	return true, fmt.Sprintf("announced %s, on or after the %s commencement of the new substantial holding notice regime; "+
		"not a transitional form this reader reads, and not a legacy notice about an earlier event (#971); "+
		"the legacy reader's outcome (%s) is withheld",
		strings.TrimSpace(announcedOn), reformCommencement, legacy)
}
