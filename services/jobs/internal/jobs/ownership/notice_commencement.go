package ownership

import (
	"fmt"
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
// The layout guard (unsupportedNoticeFormat) holds the layouts it recognises.
// This is the belt for the ones it does not: every Australian notice announced
// on or after this date is held as unsupported_format, whatever its layout, until
// a reader for the new regime exists. Removing the belt is that reader's change.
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

// commencementHold decides whether the belt holds a notice the legacy reader has
// just judged (legacy is its outcome), and the detail to record when it does.
//
// Held: every document with a text layer announced on or after the commencement
// that is not an NZ disclosure, whatever the legacy reader made of it. That
// includes a legacy "parsed" (the fail-wrong cases above), every legacy refusal,
// and not_a_notice: a new-format notice under ASX's new headline in a layout the
// guard does not recognise carries no legacy form title, so the legacy reader
// calls it "not a notice", and it must not leave the withheld count that way.
//
// Not held, because the outcome already withholds it and says more:
//   - unsupported_format from the layout guard (its detail names the layout);
//   - no_text (a scan): nothing in it can be read, so it cannot be told from an
//     NZ disclosure. It stays no_text and writes no holding. The model reader
//     that reads scans has its own bound at the same date (notice_direct.py).
//
// A held notice is not read again: unsupported_format is in no staleRereads
// entry, so pendingNoticesSQL never re-selects it, resolve-unavailable does not
// select it, and the model reader selects only no_text, no_voting_power and
// no_holder. The reader for the new regime reopens the backlog on purpose, by
// bumping noticeParserVersion and listing unsupported_format under the new
// version in staleRereads. The belt does not bump the version: a bump here would
// re-download refusals to learn the same verdict.
func commencementHold(announcedOn, text string, legacy Outcome) (bool, string) {
	if legacy == outcomeUnsupportedFormat || legacy == outcomeNoText {
		return false, ""
	}
	if !announcedUnderReform(announcedOn) || isNZDisclosure(text) {
		return false, ""
	}
	return true, fmt.Sprintf("announced %s, on or after the %s commencement of the new substantial holding notice regime; "+
		"no reader for it yet (#971); held whatever its layout; the legacy reader's outcome (%s) is withheld",
		strings.TrimSpace(announcedOn), reformCommencement, legacy)
}
