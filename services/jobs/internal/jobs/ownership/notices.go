package ownership

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/castlemilk/shorted.com.au/services/jobs/internal/jobs/reportextract"
	"github.com/castlemilk/shorted.com.au/services/jobs/internal/runner"
	"github.com/castlemilk/shorted.com.au/services/pkg/extractiontrust"
)

// The notices pass. The announcements job stores every ASX announcement's
// headline and PDF link in asx_announcements; this pass selects the
// substantial holding notices among them, reads each PDF, and stores what it
// says. It mirrors the dividend notice pass (announcements/dividend_pass.go):
// one attempt per notice, a store error records nothing so the notice is
// retried, a dry run writes nothing.

// pendingNotice is one notice PDF to read. ASX lists a notice under every
// code it concerns: the company the holding is in and, when the holder is a
// listed company itself (CBA, MQG, MIN), the holder's code too.
type pendingNotice struct {
	URL         string
	Headline    string
	AnnouncedOn string
	ListedCodes []string
	// PriorOutcome and PriorVersion are the notice's last attempt, "" and 0 when
	// it has none. They decide whether the announcements API is asked.
	PriorOutcome string
	PriorVersion int
}

// company is what the pass knows about a listed code.
type company struct {
	Code string
	Name string
}

// noticeRow is one parsed notice as stored.
type noticeRow struct {
	URL             string
	StockCode       string
	Form            Form
	HolderName      string
	HolderKey       string
	InstitutionSlug string
	EventDate       string
	AnnouncedOn     string
	PreviousPct     *float64
	PresentPct      *float64
	PreviousVotes   *int64
	PresentVotes    *int64
	Ceased          bool
}

type noticeAttempt struct {
	URL       string
	StockCode string
	Outcome   string
	Detail    string
}

// noticeStore is the pass's database. An interface so the pass is testable
// without Postgres.
type noticeStore interface {
	PendingNotices(ctx context.Context, limit int, since string, parserVersion int) ([]pendingNotice, error)
	ResolvableNotices(ctx context.Context, limit int, since string) ([]pendingNotice, error)
	Companies(ctx context.Context) (map[string]company, error)
	LiveCodes(ctx context.Context) (map[string]bool, error)
	SharesOnIssue(ctx context.Context, code, on string) (float64, error)
	UpsertNotice(ctx context.Context, row noticeRow) error
	RecordAttempt(ctx context.Context, a noticeAttempt, parserVersion int) error
	// SharedHeadlineNotices counts the distinct notices the feed holds under the
	// codes on the day with the headline (folded as the API folds it). The notice
	// itself is one of them; more than one means the API cannot tell them apart.
	SharedHeadlineNotices(ctx context.Context, codes []string, day, headline string) (int, error)
}

// pdfSource downloads an announcement's PDF from its display page.
type pdfSource interface {
	PDF(ctx context.Context, url string) ([]byte, error)
}

// announcementSource looks an announcement up in ASX's announcements API by
// its codes, day (YYYY-MM-DD, Sydney) and headline, and returns its PDF.
// reportextract.ErrASXCodeUnknown, ErrASXNotListed and a plain error are the
// answers the pass distinguishes.
type announcementSource interface {
	AnnouncementPDF(ctx context.Context, codes []string, day, headline string) ([]byte, error)
}

// Outcomes the pass records beyond the parser's. no_holder is both: the parser
// returns it for a placeholder section 1 name (notice.go), and the pass returns it
// for a name it cannot resolve to a holder. unavailable is ASX's own answer
// that it holds no PDF for the announcement: set aside, never retried by the
// nightly pass (only resolve-unavailable reads it again, once, for a live code).
const (
	outcomeFetchError        = "fetch_error"
	outcomeUnavailable       = "unavailable"
	outcomeAmbiguousTarget   = "ambiguous_target"
	outcomeNoHolder          = "no_holder"
	outcomeInconsistentVotes = "inconsistent_votes"
)

// apiPathVersion is the parser version from which an attempt records that the
// announcements API was asked (noticeParserVersion carries it). An attempt
// below it was made before the API path existed, or while the API gave no
// answer (unansweredVersion): the nightly pass asks the API for such a notice
// once it has an answer, and resolve-unavailable reads its unavailable ones.
const apiPathVersion = 3

// unansweredVersion is the parser version an outcome is recorded at when the
// API was wanted and gave no answer: a run's request cap, a refusal, a transport
// failure. A "not listed" answer is an answer and keeps apiPathVersion.
const unansweredVersion = apiPathVersion - 1

// unavailableDetail is the attempt's detail for every unavailable notice.
const unavailableDetail = "ASX cannot display the PDF"

var (
	headlineForRe  = regexp.MustCompile(`\b(?:for|in)\s+([A-Z0-9]{3,6})\s*$`)
	headlineFromRe = regexp.MustCompile(`\bfrom\s+([A-Z0-9]{2,6})\s*$`)
)

// resolveTarget decides which listed company a notice is about. ASX titles a
// notice lodged by a listed holder "... for CAR" (or "... in CAR") under the
// holder's code and "... from MQG" under the company's, and lists it under
// both. A headline naming a company not on record (delisted since, or taken
// over) is withheld: the code it is listed under is then the holder's.
//
// When the notice's own company name settles nothing by the rules above, the
// one listed code that ASIC's short report still carries (live) decides, if its
// name folds to the notice's (foldCompanyName): a delisted code that still has
// the same name in company-metadata cannot take the notice. Two live codes, or
// no live code, stay ambiguous.
//
// A notice listed under one code whose document names another live company is
// about that company (subjectTarget): a listed holder lodged it under its own code.
// The company the document names is the one the notice is filed under, and its
// votes are checked against that company's share count.
func resolveTarget(p pendingNotice, docCompany string, companies map[string]company, live map[string]bool) (string, string) {
	codes := uniqueSorted(p.ListedCodes)
	if m := headlineForRe.FindStringSubmatch(strings.TrimSpace(p.Headline)); m != nil {
		if _, ok := companies[m[1]]; ok {
			return m[1], ""
		}
		if !slices.Contains(codes, m[1]) {
			return "", fmt.Sprintf("headline names %s, not a listed company on record; listed under %s", m[1], strings.Join(codes, ","))
		}
	}
	if len(codes) == 1 {
		target, named := subjectTarget(codes[0], docCompany, companies, live)
		if target != "" {
			return target, ""
		}
		if named {
			// The document names another company, and no live company on record carries that
			// name: a notice a listed holder lodged about a company outside ASIC's report. Filing
			// it under the holder's code would make the holder a substantial holder of itself
			// (NAB stored at 13.58% of NAB, a notice about Spenda, 2026-11-05).
			return "", fmt.Sprintf("listed under %s; the notice names %q, which no live company on record carries", codes[0], docCompany)
		}
		return codes[0], ""
	}
	if docCompany != "" {
		var matched []string
		for _, c := range codes {
			if co, ok := companies[c]; ok && extractiontrust.EntityMatches(docCompany, co.Name) {
				matched = append(matched, c)
			}
		}
		if len(matched) == 1 {
			return matched[0], ""
		}
		var current []string
		for _, c := range codes {
			if live[c] {
				current = append(current, c)
			}
		}
		if len(current) == 1 {
			want := foldCompanyName(docCompany)
			if co, ok := companies[current[0]]; ok && want != "" && want == foldCompanyName(co.Name) {
				return current[0], ""
			}
		}
	}
	if m := headlineFromRe.FindStringSubmatch(strings.TrimSpace(p.Headline)); m != nil {
		var others []string
		for _, c := range codes {
			if c != m[1] {
				others = append(others, c)
			}
		}
		if len(others) == 1 && len(others) < len(codes) {
			return others[0], ""
		}
	}
	return "", fmt.Sprintf("listed under %s; the notice names %q", strings.Join(codes, ","), docCompany)
}

// subjectTarget is the company a one-code listing is about when the document names
// another company. ASX lists a notice a listed holder lodges about another company's
// shares under the holder's code alone (CBA lodging about SiteMinder, 2026-11-05):
// the holder's name then sits in section 1 and the subject in the "To Company
// Name/Scheme" line. The listed code's own name is compared with the document's
// first, so a notice about the listed company itself is untouched. The document's
// company is then looked up by name over every company on record and taken only when
// exactly one live company (ASIC's short report) carries that name (foldCompanyName).
// A listed code whose name is not on record, a document naming no company, no match,
// or several matches leave the listed code as it was: a code whose name the parser
// cannot read must not be retargeted blindly. "" means the listed code stands.
// subjectTarget reads the one-code case. target is the one live company on record whose
// name folds to the document's, when the listed code's own name does not match it; named
// reports that the document names a company other than the listed one (the caller withholds
// when named and no target was found: a notice about a company outside the record).
func subjectTarget(code, docCompany string, companies map[string]company, live map[string]bool) (target string, named bool) {
	co, onRecord := companies[code]
	if docCompany == "" || !onRecord || co.Name == "" || extractiontrust.EntityMatches(docCompany, co.Name) {
		return "", false
	}
	want := foldCompanyName(docCompany)
	if want == "" {
		return "", false
	}
	var found []string
	for c, other := range companies {
		if live[c] && foldCompanyName(other.Name) == want {
			found = append(found, c)
		}
	}
	if len(found) == 1 {
		return found[0], true
	}
	return "", true
}

func uniqueSorted(in []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, s := range in {
		s = strings.ToUpper(strings.TrimSpace(s))
		if s != "" && !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	sort.Strings(out)
	return out
}

// companySuffixes are the corporate words a company's name ends in that carry
// no identity: "ZIP CO LIMITED" and "Zip Co Ltd" are both "zip".
var companySuffixes = map[string]bool{
	"limited": true, "ltd": true, "pty": true, "corporation": true, "corp": true,
	"group": true, "holdings": true, "nl": true, "inc": true, "co": true,
}

var (
	bracketRe = regexp.MustCompile(`\([^)]*\)`)
	wordRe    = regexp.MustCompile(`[^a-z0-9]+`)
)

// foldCompanyName is a company name as two sources write it alike: brackets
// and punctuation gone, lower case, and the trailing corporate suffixes
// dropped. "" when nothing is left.
func foldCompanyName(name string) string {
	s := strings.ToLower(strings.ReplaceAll(bracketRe.ReplaceAllString(name, " "), "'", ""))
	words := strings.Fields(wordRe.ReplaceAllString(s, " "))
	for len(words) > 0 && companySuffixes[words[len(words)-1]] {
		words = words[:len(words)-1]
	}
	return strings.Join(words, " ")
}

// holderIdentity is who a notice's holder is.
type holderIdentity struct {
	Key             string
	InstitutionSlug string
	Name            string
}

// resolveHolder names the holder: a curated institution first (by its
// section 1 name, or, when that cannot be read, by the one institution named
// in section 1 at all), then a listed company whose name it exactly is, then
// the name itself.
func resolveHolder(n Notice, text string, companiesByKey map[string]string) (holderIdentity, bool) {
	name := tidyHolderName(n.HolderName)
	if inst := resolveInstitution(n.HolderName); inst != nil {
		if name == "" {
			name = inst.Name
		}
		return holderIdentity{Key: inst.Slug, InstitutionSlug: inst.Slug, Name: name}, true
	}
	if name == "" {
		if insts := institutionsInText(section1Text(text)); len(insts) == 1 {
			return holderIdentity{Key: insts[0].Slug, InstitutionSlug: insts[0].Slug, Name: insts[0].Name}, true
		}
		if inst := dominantInstitution(text); inst != nil {
			return holderIdentity{Key: inst.Slug, InstitutionSlug: inst.Slug, Name: inst.Name}, true
		}
		return holderIdentity{}, false
	}
	key := holderKey(name)
	if key == "" {
		return holderIdentity{}, false
	}
	if code, ok := companiesByKey[key]; ok {
		return holderIdentity{Key: "asx:" + code, Name: name}, true
	}
	return holderIdentity{Key: key, Name: name}, true
}

// relinkHolder re-decides a stored notice's holder after the registry or the
// name rules change. A name that now names an institution moves to it. A
// holder linked from the notice's text (an image-only section 1, whose name
// resolves to nothing) keeps its institution while that is on the map, and
// goes back to its name only when it leaves. An unmapped holder is re-keyed by
// its tidied name; a listed company's key (asx:CODE) stays.
func relinkHolder(name, key, slug string) (newName, newKey, newSlug string, changed bool) {
	newName, newKey, newSlug = name, key, slug
	if t := tidyHolderName(name); t != "" {
		newName = t
	}
	switch inst := resolveInstitution(name); {
	case inst != nil:
		newKey, newSlug = inst.Slug, inst.Slug
	case slug != "" && institutionBySlug(slug) != nil:
	case slug != "":
		if k := holderKey(name); k != "" {
			newKey, newSlug = k, ""
		}
	case strings.HasPrefix(key, "name:"):
		if k := holderKey(name); k != "" {
			newKey = k
		}
	}
	return newName, newKey, newSlug, newName != name || newKey != key || newSlug != slug
}

// companiesByHolderKey indexes listed companies by holderKey(name), dropping
// any key two companies share, so an exact name match is unambiguous.
func companiesByHolderKey(companies map[string]company) map[string]string {
	out := map[string]string{}
	dup := map[string]bool{}
	for code, c := range companies {
		k := holderKey(c.Name)
		if k == "" {
			continue
		}
		if prev, ok := out[k]; ok && prev != code {
			dup[k] = true
			continue
		}
		out[k] = code
	}
	for k := range dup {
		delete(out, k)
	}
	return out
}

// votesConsistent checks a notice's votes against the shares the company has
// on issue (ASIC's daily short position report): votes / voting power is the
// share count the notice implies. A mis-split cell implies a company a
// hundred times too small or large; a real notice lands within a factor of
// two even across a placement or a buyback.
func votesConsistent(votes *int64, pct *float64, issued float64) (bool, string) {
	if votes == nil || pct == nil || *pct <= 0 || issued <= 0 {
		return true, ""
	}
	implied := float64(*votes) * 100 / *pct
	ratio := implied / issued
	if ratio < 0.5 || ratio > 2 {
		return false, fmt.Sprintf("%d votes at %.4g%% implies %.0f shares; %.0f on issue", *votes, *pct, implied, issued)
	}
	return true, ""
}

// plausibleEventDate keeps a notice's event date only when it falls in the
// year before the notice was released (or the day after, for a timezone).
func plausibleEventDate(event, announced string) string {
	e, err1 := time.Parse("2006-01-02", event)
	a, err2 := time.Parse("2006-01-02", announced)
	if err1 != nil || err2 != nil {
		return ""
	}
	if e.After(a.AddDate(0, 0, 1)) || e.Before(a.AddDate(-1, 0, 0)) {
		return ""
	}
	return event
}

type noticePassResult struct {
	Selected int
	Parsed   int
	Outcomes map[string]int
}

// noticePass carries one run's collaborators. api is nil only in tests that
// exercise the display page alone.
type noticePass struct {
	store     noticeStore
	pdfs      pdfSource
	api       announcementSource
	extractor textExtractor
	workers   int
	delay     time.Duration
	dryRun    bool
	logf      func(string, ...any)
}

// run is the nightly pass: the notices selected by PendingNotices.
func (p *noticePass) run(ctx context.Context, limit int, since string) (noticePassResult, error) {
	pending, err := p.store.PendingNotices(ctx, limit, since, noticeParserVersion)
	if err != nil {
		return noticePassResult{}, fmt.Errorf("select pending notices: %w", err)
	}
	return p.process(ctx, pending, false)
}

// resolve is resolve-unavailable: every fetch_error, and each live code's
// unavailable notice once (ResolvableNotices), read again through the API.
func (p *noticePass) resolve(ctx context.Context, limit int, since string) (noticePassResult, error) {
	pending, err := p.store.ResolvableNotices(ctx, limit, since)
	if err != nil {
		return noticePassResult{}, fmt.Errorf("select resolvable notices: %w", err)
	}
	return p.process(ctx, pending, true)
}

// process reads each notice and records its outcome. resolving asks the API for
// every notice it is given; the nightly pass asks it only for a notice that has
// not been asked yet (apiPathVersion).
func (p *noticePass) process(ctx context.Context, pending []pendingNotice, resolving bool) (noticePassResult, error) {
	res := noticePassResult{Selected: len(pending), Outcomes: map[string]int{}}
	if len(pending) == 0 {
		return res, nil
	}
	companies, err := p.store.Companies(ctx)
	if err != nil {
		return res, fmt.Errorf("load companies: %w", err)
	}
	// Read once per run: a code is current when ASIC's short report carries it.
	live, err := p.store.LiveCodes(ctx)
	if err != nil {
		return res, fmt.Errorf("load live codes: %w", err)
	}
	byKey := companiesByHolderKey(companies)

	var mu sync.Mutex
	tally := func(outcome string) {
		mu.Lock()
		defer mu.Unlock()
		res.Outcomes[outcome]++
		if outcome == string(outcomeParsed) {
			res.Parsed++
		}
	}
	recordAt := func(n pendingNotice, code, outcome, detail string, version int) {
		if p.dryRun {
			tally(outcome)
			if outcome != string(outcomeParsed) {
				p.logf("DRY-RUN notice %s (%s): %s %s", n.URL, n.Headline, outcome, detail)
			}
			return
		}
		if code == "" && len(n.ListedCodes) > 0 {
			code = uniqueSorted(n.ListedCodes)[0]
		}
		if err := p.store.RecordAttempt(ctx, noticeAttempt{URL: n.URL, StockCode: code, Outcome: outcome, Detail: detail}, version); err != nil {
			p.logf("notice %s: recording outcome %s failed: %v", n.URL, outcome, err) // re-selected next run
			tally("store_error")
			return
		}
		tally(outcome)
	}
	record := func(n pendingNotice, code, outcome, detail string) {
		recordAt(n, code, outcome, detail, noticeParserVersion)
	}

	handle := func(n pendingNotice) {
		viaAPI := p.api != nil && (resolving || n.PriorVersion < apiPathVersion)
		data, outcome, detail, unanswered := p.fetch(ctx, n, viaAPI)
		if outcome != "" {
			version := noticeParserVersion
			if unanswered {
				version = unansweredVersion
			}
			recordAt(n, "", outcome, detail, version)
			return
		}
		text, err := p.extractor.extract(ctx, data)
		if err != nil {
			record(n, "", string(outcomeNoText), err.Error())
			return
		}
		notice, parsed, parseDetail := parseSubstantialNotice(text, n.Headline)
		if parsed == outcomeParsed && notice.Transitional {
			if why := transitionalAnnouncementHold(notice, n.AnnouncedOn); why != "" {
				code, _ := resolveTarget(n, notice.CompanyName, companies, live)
				record(n, code, string(outcomeUnsupportedFormat), "identified transitional form; not read: "+why+"; source reference retained for review")
				return
			}
		}
		if held, why := commencementHold(n.AnnouncedOn, text, notice, parsed); held {
			// The commencement belt (reformCommencement, #971): an Australian notice
			// announced under the new regime is never turned into a holding by the
			// legacy reader, even one it read without complaint. It is filed under the
			// company its target names, as every refusal is.
			code, _ := resolveTarget(n, notice.CompanyName, companies, live)
			record(n, code, string(outcomeUnsupportedFormat), why)
			return
		}
		if parsed != outcomeParsed {
			// A refusal is filed under the company its target names, as a parsed notice
			// is. Without this a listed holder's notice about another company (CBA's
			// SiteMinder and GR Engineering notices, 2026-11-05) is recorded under the
			// holder's code whenever the parser refuses it, and that attempt is the one
			// the withheld counts read. A refusal with no company named falls back to
			// the first listed code, as before.
			code, _ := resolveTarget(n, notice.CompanyName, companies, live)
			record(n, code, string(parsed), parseDetail)
			return
		}
		code, why := resolveTarget(n, notice.CompanyName, companies, live)
		if code == "" {
			record(n, "", outcomeAmbiguousTarget, why)
			return
		}
		holder, ok := resolveHolder(notice, text, byKey)
		if !ok {
			record(n, code, outcomeNoHolder, "section 1 names no holder that can be read")
			return
		}
		eventDate := plausibleEventDate(notice.EventDate, n.AnnouncedOn)
		asAt := eventDate
		if asAt == "" {
			asAt = n.AnnouncedOn
		}
		issued, err := p.store.SharesOnIssue(ctx, code, asAt)
		if err != nil {
			p.logf("notice %s: shares on issue failed: %v", n.URL, err)
			tally("store_error") // no attempt recorded, so it is retried next run
			return
		}
		if ok, why := votesConsistent(notice.PresentVotes, notice.PresentPct, issued); !ok {
			record(n, code, outcomeInconsistentVotes, why)
			return
		}
		row := noticeRow{
			URL: n.URL, StockCode: code, Form: notice.Form, HolderName: holder.Name, HolderKey: holder.Key,
			InstitutionSlug: holder.InstitutionSlug, EventDate: eventDate,
			AnnouncedOn: n.AnnouncedOn, PreviousPct: notice.PreviousPct, PresentPct: notice.PresentPct,
			PreviousVotes: notice.PreviousVotes, PresentVotes: notice.PresentVotes, Ceased: notice.Ceased,
		}
		if p.dryRun {
			p.logf("DRY-RUN notice %s %s %s %s: present %s previous %s ceased=%v (%s)", code, row.Form, row.HolderKey,
				row.EventDate, fmtPct(row.PresentPct), fmtPct(row.PreviousPct), row.Ceased, n.URL)
			tally(string(outcomeParsed))
			return
		}
		if err := p.store.UpsertNotice(ctx, row); err != nil {
			p.logf("notice %s: upsert failed: %v", n.URL, err)
			tally("store_error") // no attempt recorded, so it is retried next run
			return
		}
		record(n, code, string(outcomeParsed), "")
	}

	work := make(chan pendingNotice)
	var wg sync.WaitGroup
	workers := runner.Workers(ctx, max(p.workers, 1))
	for range workers {
		wg.Go(func() {
			for n := range work {
				handle(n)
				if p.delay <= 0 {
					continue
				}
				t := time.NewTimer(p.delay)
				select {
				case <-t.C:
				case <-ctx.Done():
					t.Stop()
					return
				}
			}
		})
	}
	go func() {
		defer close(work)
		for _, n := range pending {
			select {
			case work <- n:
			case <-ctx.Done():
				return
			}
		}
	}()
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return res, err
	}
	if n := res.Outcomes["store_error"]; n > 0 {
		return res, fmt.Errorf("database operations failed for %d notices", n)
	}
	return res, nil
}

// fetch returns a notice's PDF, or the outcome and detail to record when it
// has none. The display page is asked first. When viaAPI, a notice whose
// display page failed for any reason but a refusal is then looked up in the
// announcements API. A refusal (401, 403, 429) is a result: it is recorded as
// fetch_error and the API is not asked around it.
//
// unanswered is set when the API was wanted and gave no answer to the notice: the
// run's request cap, a refusal of the API, a transport failure, a list cut before
// the notice's day (ErrASXListCut), a list holding a same-day item it cannot
// download (ErrASXUnreadable), a feed that holds another notice of the same
// headline on the day (the API cannot tell them apart), a notice with no
// well-formed code, or a display refusal that kept the API from being asked at
// all. The outcome is then recorded at unansweredVersion, so the nightly pass
// asks the API again on the notice's next retry. A set-aside is never recorded
// as unanswered.
//
// unavailable is recorded only when ASX's two answers agree in the same run: the
// display page's "cannot display" text, and then either the API not knowing the
// code or the API listing no document for the notice in a list that reaches back
// before its day. The API lists only as many items as it chooses (5 for BHP on
// 2026-11-05), so a miss in a list that does not reach back proves nothing. A
// display page that failed for any other reason stays fetch_error. A notice
// whose attempt predates this run's API answer (a fetch_error at or above
// apiPathVersion, asked before) is not set aside on the display page alone: it is
// recorded as unanswered and asked again. Only a notice the API already set aside
// (PriorOutcome unavailable), or a pass with no API at all, keeps unavailable on
// the display page alone.
func (p *noticePass) fetch(ctx context.Context, n pendingNotice, viaAPI bool) (data []byte, outcome, detail string, unanswered bool) {
	data, displayErr := p.pdfs.PDF(ctx, n.URL)
	if displayErr == nil {
		return data, "", "", false
	}
	displayUnavailable := errors.Is(displayErr, reportextract.ErrASXUnavailable)
	if !viaAPI {
		switch {
		case !displayUnavailable:
			return nil, outcomeFetchError, displayErr.Error(), false
		case p.api == nil || n.PriorOutcome == outcomeUnavailable:
			return nil, outcomeUnavailable, unavailableDetail, false
		default:
			return nil, outcomeFetchError, unavailableDetail + "; announcements API not asked again", true
		}
	}
	if reportextract.IsRefusal(displayErr) {
		return nil, outcomeFetchError, displayErr.Error(), true
	}
	displayDetail := displayErr.Error()
	if displayUnavailable {
		displayDetail = unavailableDetail
	}
	// The API matches a notice by its code, day and headline, and a generic headline
	// is shared by every holder's notice of that day. When the feed holds another
	// notice of the same headline on the day, the API's match could be that
	// notice's document, so no match is asked for: the notice is withheld.
	shared, err := p.store.SharedHeadlineNotices(ctx, n.ListedCodes, n.AnnouncedOn, n.Headline)
	switch {
	case err != nil:
		return nil, outcomeFetchError, displayDetail + "; announcements API not asked: " + err.Error(), true
	case shared > 1:
		return nil, outcomeFetchError, fmt.Sprintf("%s; announcements API not asked: %d notices share the day and headline", displayDetail, shared), true
	}
	data, apiErr := p.api.AnnouncementPDF(ctx, n.ListedCodes, n.AnnouncedOn, n.Headline)
	// "Not listed" and "code unknown" are the API's answers; every other failure,
	// a list that cannot settle the day, and a notice with no well-formed code are
	// no answer.
	answered := errors.Is(apiErr, reportextract.ErrASXNotListed) || errors.Is(apiErr, reportextract.ErrASXCodeUnknown)
	switch {
	case apiErr == nil:
		return data, "", "", false
	case errors.Is(apiErr, reportextract.ErrASXCodeUnknown) && displayUnavailable:
		// ASX's display page says it cannot show the PDF, and the API does not know
		// the code: there is no document to read, and both answers say so. An
		// unknown code with a display page that failed another way is a failure to
		// retry, recorded below as fetch_error.
		return nil, outcomeUnavailable, unavailableDetail, false
	case errors.Is(apiErr, reportextract.ErrASXListCut), errors.Is(apiErr, reportextract.ErrASXUnreadable):
		// The list cannot show the notice's day: the document is neither found nor
		// ruled out, so the notice is never set aside on this answer.
		return nil, outcomeFetchError, displayDetail + "; announcements API: " + apiErr.Error(), true
	case errors.Is(apiErr, reportextract.ErrASXNotListed) && displayUnavailable:
		return nil, outcomeUnavailable, unavailableDetail, false
	case displayUnavailable:
		return nil, outcomeFetchError, unavailableDetail + "; announcements API: " + apiErr.Error(), !answered
	default:
		return nil, outcomeFetchError, displayErr.Error() + "; announcements API: " + apiErr.Error(), !answered
	}
}

func fmtPct(p *float64) string {
	if p == nil {
		return "-"
	}
	return fmt.Sprintf("%.2f%%", *p)
}
