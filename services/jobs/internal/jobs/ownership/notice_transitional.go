package ownership

import (
	"regexp"
	"strconv"
	"strings"
	"time"
)

// The transitional forms 603, 604 and 605 (#971) are the forms a holder may use
// from 4 December 2026 to 3 June 2027 in place of the full substantial holding
// notice. Their voting power section is the legacy forms' table under the same
// heading, and it still states voting power, so the figures keep the meaning the
// stored columns have. What changed around it is what this reader handles:
//
//   - the company is a "Chapter 6C body name" row, not a "To Company Name/Scheme"
//     line, and the holder is a "Name" row of a table;
//   - a holder can stay substantial with voting power under 5% (through interests
//     the form sends to an annexure), so a figure under 5% is neither implausible
//     nor a cessation here. Such a notice is held, not read: the stored columns
//     cannot say what the holder still has;
//   - other interests and percentages are disclosed in an annexure this reader
//     does not read. Nothing is taken from it and nothing is inferred from its
//     absence.
//
// The reader is refusal-first. A notice is read only when the company, the
// holder, the event date and the voting power are each read from their own row
// with nothing left over. Anything else stays unsupported_format with the reason,
// exactly as every transitional notice was before this reader existed: a value
// that wraps onto a second line, an identifier row that carries words (the rest
// of a wrapped name, on a form with centred labels), a row whose value sits on
// another line than its label in a way that cannot be paired, a title, a "Notice
// of" line or a section 2 that is another form's, an event date row or a
// previous notice row without exactly one date, more voting power figures than
// the form asks for.

// transitionalForm maps the layout guard's verdict to the legacy form the
// transitional one replaces.
func transitionalForm(format string) (Form, bool) {
	switch format {
	case "transitional_603":
		return Form603, true
	case "transitional_604":
		return Form604, true
	case "transitional_605":
		return Form605, true
	}
	return "", false
}

var (
	transitionalSection2Re = regexp.MustCompile(`(?i)^2\s*\.\s+\S`)
	transitionalSection1Re = regexp.MustCompile(`(?i)^1\s*\.\s*details of substantial (?:share)?holder`)
	transitionalBodyRe     = regexp.MustCompile(`(?i)^chapter 6c body name$`)
	transitionalNameRe     = regexp.MustCompile(`(?i)^names?$`)
	// Rows whose value is read past: the identifiers under each name.
	transitionalIDRe = regexp.MustCompile(`(?i)^(?:acn\s*/\s*arsn\s*/\s*apfrn|nfpfrn)(?:\s*\(if applicable\))?$`)
	// Column headings some typed copies of the form draw above each table.
	transitionalHeadingRe = regexp.MustCompile(`(?i)^(?:chapter 6c body|name\s*/\s*identifier)$`)
	// The first words of the event date rows: "The holder became a substantial
	// holder on", "There was a change in interests of the substantial holder on",
	// "The holder ceased to be a substantial holder on".
	transitionalDateZoneRe = regexp.MustCompile(`(?i)^(?:the holders? became|there was a change|the holders? ceased)`)
	transitionalPreviousRe = regexp.MustCompile(`(?i)the previous notice`)
	// What an identifier row may say: numbers, the identifier kinds, "not
	// applicable". Anything else on that row may be the rest of a name.
	transitionalIDValueRe = regexp.MustCompile(`(?i)^(?:[\s0-9/;,.:()&-]|\b(?:acn|abn|arsn|arbn|apfrn|nfpfrn|n\s*/\s*a|na|not applicable|nil|none|and)\b)*$`)
	// The line under each title, and the heading of section 2, by form.
	transitionalNoticeOf = map[Form]*regexp.Regexp{
		Form603: regexp.MustCompile(`(?i)^notice of initial substantial (?:share)?holder$`),
		Form604: regexp.MustCompile(`(?i)^notice of changes? of interests of substantial (?:share)?holder$`),
		Form605: regexp.MustCompile(`(?i)^notice of ceasing to be a substantial (?:share)?holder$`),
	}
	transitionalSection2Of = map[Form]*regexp.Regexp{
		Form603: regexp.MustCompile(`(?i)^2\s*\.\s+details of voting power$`),
		Form604: regexp.MustCompile(`(?i)^2\s*\.\s+previous and present voting power$`),
		Form605: regexp.MustCompile(`(?i)^2\s*\.\s+changes in relevant interests$`),
	}
	transitionalDateRe = regexp.MustCompile(`(?i)\b\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{2,4}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9},?\s+\d{4}\b`)
	// A ticker a holder writes after the company's name: "(ASX:OBM)", "(BRI.ASX)".
	transitionalTickerRe = regexp.MustCompile(`(?i)\s*\(\s*(?:asx\s*:\s*[a-z0-9]{2,5}|[a-z0-9]{2,5}\.asx)\s*\)\s*$`)
)

// transitionalHeld is the refusal every unread transitional notice gets: the
// outcome it had before this reader, with why it was not read.
func transitionalHeld(n Notice, format, why string) (Notice, Outcome, string) {
	return Notice{Form: n.Form, CompanyName: n.CompanyName}, outcomeUnsupportedFormat,
		"identified " + format + "; not read: " + why + "; source reference retained for review"
}

// transitionalHeader is what the form's rows above section 2 say.
type transitionalHeader struct {
	company, holder, eventDate string
}

// readTransitionalHeader reads the rows between the form's title and section 2,
// line by line as the layout draws them. A row is its label cell and the cells
// after it. why is non-empty when a row cannot be read without guessing.
func readTransitionalHeader(layout string, form Form) (h transitionalHeader, why string) {
	lines := strings.Split(strings.NewReplacer("\f", "\n", "\r", "\n").Replace(layout), "\n")
	start := -1
	for i, line := range lines {
		if reformTransitionalTitle.MatchString(line) {
			start = i
			break
		}
	}
	if start < 0 {
		return h, "the form's title is not on a line of its own"
	}
	// Every title in the document must name the one form: a cover page or a page
	// header that names another transitional form means the guard's form and the
	// rows read below can belong to different notices.
	want := "60" + string(form)[2:]
	for _, m := range reformTransitionalTitle.FindAllStringSubmatch(layout, -1) {
		if "60"+m[1] != want {
			return h, "the document carries titles of more than one transitional form"
		}
	}
	var sawNoticeOf bool

	const (
		fieldNone = iota
		fieldCompany
		fieldHolder
		fieldIgnored
	)
	var (
		pending    = fieldNone // a label drawn with no value on its line
		filled     = fieldNone // the row last given a value
		inSection1 bool
		dateZone   []string
		closed     bool
	)
	set := func(field int, value string) string {
		switch field {
		case fieldCompany:
			if h.company != "" {
				return "two Chapter 6C body name rows"
			}
			h.company = value
		case fieldHolder:
			if h.holder != "" {
				return "two Name rows in section 1"
			}
			h.holder = value
		}
		return ""
	}

	for _, raw := range lines[start+1:] {
		line := strings.TrimSpace(wsRe.ReplaceAllString(watermarkRe.ReplaceAllString(raw, " "), " "))
		var cells []string
		for _, c := range strings.Split(line, "|") {
			if c = strings.TrimSpace(c); c != "" {
				cells = append(cells, c)
			}
		}
		if len(cells) == 0 {
			continue
		}
		label, value := cells[0], strings.Join(cells[1:], " ")
		if transitionalSection2Re.MatchString(label) {
			if !transitionalSection2Of[form].MatchString(strings.Join(cells, " ")) {
				return h, "section 2 is not this form's section 2: " + strconv.Quote(clip(line, 60))
			}
			closed = true
			break
		}
		if dateZone != nil {
			// Everything from the first event date row to section 2 is the date
			// rows: their labels wrap and their values sit on lines of their own.
			dateZone = append(dateZone, strings.Join(cells, " "))
			continue
		}
		lower := strings.ToLower(label)
		switch {
		case reformTransitionalTitle.MatchString(line):
			return h, "a second form title above section 2"
		case strings.HasPrefix(lower, "notice of "):
			if !transitionalNoticeOf[form].MatchString(strings.Join(cells, " ")) || sawNoticeOf {
				return h, "the line under the title is not this form's: " + strconv.Quote(clip(line, 60))
			}
			sawNoticeOf = true
			pending, filled = fieldNone, fieldNone
		case strings.HasPrefix(lower, "section 671bb"),
			strings.HasPrefix(lower, "note: use this form"),
			transitionalHeadingRe.MatchString(label):
			pending, filled = fieldNone, fieldNone
		case transitionalSection1Re.MatchString(label):
			inSection1 = true
			pending, filled = fieldNone, fieldNone
		case transitionalDateZoneRe.MatchString(label):
			if !inSection1 {
				return h, "an event date row before section 1"
			}
			dateZone = []string{strings.Join(cells, " ")}
		case transitionalBodyRe.MatchString(label), transitionalNameRe.MatchString(label), transitionalIDRe.MatchString(label):
			field := fieldIgnored
			switch {
			case transitionalBodyRe.MatchString(label):
				if inSection1 {
					return h, "a Chapter 6C body name row inside section 1"
				}
				field = fieldCompany
			case transitionalNameRe.MatchString(label):
				if !inSection1 {
					return h, "a Name row before section 1"
				}
				field = fieldHolder
			}
			if value == "" {
				pending, filled = field, fieldNone
				continue
			}
			if field == fieldIgnored && !transitionalIDValueRe.MatchString(value) {
				// On a form whose labels are centred on their rows, the rest of a
				// wrapped name is drawn beside the identifier's label.
				return h, "an identifier row that carries words: it may be the rest of a name"
			}
			if w := set(field, value); w != "" {
				return h, w
			}
			pending, filled = fieldNone, field
		default:
			// A line with no label of the form. Directly under a label drawn alone
			// it is that label's value. Anywhere else it is a value that wrapped,
			// or one drawn beside the wrong row, and pairing it would be a guess.
			if pending == fieldNone {
				if filled != fieldNone {
					// A name or an identifier that runs over a line. An identifier is
					// held for too: on a form whose labels are centred on their rows,
					// the line can be the rest of the name above it.
					return h, "a value above section 2 that runs over more than one line"
				}
				return h, "a line above section 2 that belongs to no row of the form: " + strconv.Quote(clip(line, 60))
			}
			under := strings.Join(cells, " ")
			if isID := transitionalIDValueRe.MatchString(under); isID != (pending == fieldIgnored) {
				// The line under a label drawn alone must be that label's kind of
				// value: an identifier under an identifier's label, words under a name's.
				return h, "the line under a label drawn alone is not that label's value: " + strconv.Quote(clip(line, 60))
			}
			if w := set(pending, under); w != "" {
				return h, w
			}
			pending, filled = fieldNone, pending
		}
	}
	if !closed {
		return h, "section 2 of the form was not found"
	}
	if h.company == "" {
		return h, "no Chapter 6C body name beside its label"
	}
	if h.holder == "" {
		return h, "no holder name beside its label"
	}
	if dateZone == nil {
		return h, "no event date row"
	}
	if !sawNoticeOf {
		return h, "no \"Notice of ...\" line under the title"
	}
	// The event date is drawn before "The previous notice was dated", and that
	// row's date after it. A 604 and a 605 must have both, one date each, in that
	// order: a form with only one of the two dates does not say which it is.
	zone := strings.Join(dateZone, " ")
	loc := transitionalPreviousRe.FindStringIndex(zone)
	if form == Form603 {
		if loc != nil || strings.Contains(strings.ToLower(zone), "previous") {
			return h, "a previous notice row on an initial notice"
		}
		event, ok := onlyDate(zone)
		if !ok {
			return h, "the event date row does not hold exactly one date"
		}
		h.eventDate = event
		return h, ""
	}
	if loc == nil {
		return h, "no \"The previous notice was dated\" row after the event date"
	}
	event, ok := onlyDate(zone[:loc[0]])
	if !ok {
		return h, "the event date row does not hold exactly one date"
	}
	previous, ok := onlyDate(zone[loc[1]:])
	if !ok {
		return h, "the previous notice row does not hold exactly one date"
	}
	if event < previous {
		return h, "the event date is before the previous notice's date"
	}
	h.eventDate = event
	return h, ""
}

// onlyDate returns the one date s holds. It is not ok when s holds no date, more
// than one, or any other digits: a range ("28/11/2026 - 08/12/2026"), a second
// date in a format transitionalDateRe does not read, a date missing its year.
func onlyDate(s string) (string, bool) {
	matches := transitionalDateRe.FindAllStringIndex(s, -1)
	if len(matches) != 1 {
		return "", false
	}
	m := matches[0]
	date := parseNoticeDate(s[m[0]:m[1]])
	if date == "" || strings.ContainsAny(s[:m[0]]+s[m[1]:], "0123456789") {
		return "", false
	}
	return date, true
}

// clip shortens s to at most n bytes for a refusal's detail.
func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}

// parseTransitionalNotice reads a transitional form 603, 604 or 605. format is
// the layout guard's name for it. See the comment at the top of this file for
// what is read and what is held.
func parseTransitionalNotice(text string, form Form, format string) (Notice, Outcome, string) {
	n := Notice{Form: form, Transitional: true}
	header, why := readTransitionalHeader(text, form)
	n.CompanyName = strings.Trim(strings.TrimSpace(transitionalTickerRe.ReplaceAllString(header.company, "")), ` :;,."'`)
	if why != "" {
		return transitionalHeld(n, format, why)
	}
	if n.CompanyName == "" {
		return transitionalHeld(n, format, "no Chapter 6C body name beside its label")
	}
	n.HolderName = cleanHolderName(header.holder)
	if n.HolderName == "" {
		return transitionalHeld(n, format, "no holder name beside its label")
	}
	if holder, reason := placeholderHolder(n.HolderName); reason != "" {
		return transitionalHeld(n, format, placeholderDetail(holder, reason))
	}
	n.EventDate = header.eventDate

	if form == Form605 {
		// Ceasing to be a substantial holder is the form's own statement. Its
		// figures, when it gives any, are the changes' votes, not a holding.
		n.Ceased = true
		return n, outcomeParsed, ""
	}

	s := normalizeNoticeText(text)
	// Only the voting power section is read: the fallback the legacy reader has
	// for a form with no section (the whole form part) is not taken here.
	// And it must hold exactly the figures the form asks for, one for an initial
	// notice and a previous and present pair for a change: with a second row (a
	// total, another class, an interest the reform added) the largest figure is
	// not known to be the holder's voting power.
	tokens := votingPowerTokens(sectionSpan(s, votingStartRe, votingEndRe, votingSpanLimit))
	if len(tokens) == 0 {
		return transitionalHeld(n, format, "no votes and voting power pair in the voting power section")
	}
	if want := map[Form]int{Form603: 1, Form604: 2}[form]; len(tokens) != want {
		return transitionalHeld(n, format, strconv.Itoa(len(tokens))+" voting power figures in the voting power section where "+strconv.Itoa(want)+" is expected")
	}
	outcome, detail := readVotingPower(&n, s, text)
	if outcome != outcomeParsed {
		// Under 5% is "implausible" on a legacy form. Here it can be a holder who
		// is substantial through other interests, so it is held with the rest.
		return transitionalHeld(n, format, detail)
	}
	if n.Ceased {
		// readVotingPower reads a 604 that ends under 5% as a cessation. On a
		// transitional form that is not what the figure says.
		return transitionalHeld(n, format, "present voting power under 5% on a change notice: the holder may remain substantial through interests this reader does not read")
	}
	return n, outcomeParsed, ""
}

// transitionalEventDays is how long before its announcement a transitional
// notice's event can be. A date further back is the previous notice's date read
// from the wrong row, a typed year or a month-first date.
const transitionalEventDays = 60

// transitionalAnnouncementHold checks a transitional notice the reader read
// against the day ASX announced it, and says why it is held when it is. Dates
// are YYYY-MM-DD.
func transitionalAnnouncementHold(n Notice, announcedOn string) string {
	announcedOn = strings.TrimSpace(announcedOn)
	announced, err := time.Parse(time.DateOnly, announcedOn)
	if err != nil {
		return "its announcement date cannot be read"
	}
	// The transitional forms exist from the commencement. One announced before it
	// stays held, as it was before this reader.
	if !announcedUnderReform(announcedOn) {
		return "announced " + announcedOn + ", before the " + reformCommencement + " commencement of the transitional forms"
	}
	event, err := time.Parse(time.DateOnly, n.EventDate)
	if err != nil {
		return "its event date cannot be read"
	}
	if event.After(announced) {
		return "its event date " + n.EventDate + " is after its announcement on " + announcedOn
	}
	if event.Before(announced.AddDate(0, 0, -transitionalEventDays)) {
		return "its event date " + n.EventDate + " is more than " + strconv.Itoa(transitionalEventDays) + " days before its announcement on " + announcedOn
	}
	return ""
}
