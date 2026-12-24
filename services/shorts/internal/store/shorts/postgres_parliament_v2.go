package shorts

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

const (
	defaultCommonwealthGrantsLimit = 25
	maxCommonwealthGrantsLimit     = 100
	defaultPoliticianGiftsLimit    = 50
	maxPoliticianGiftsLimit        = 200

	// registerTextNotNoiseSQL excludes stray scanned-PDF OCR artifacts (such as
	// "I NIL", "NIL", or single-digit/bar bleed like "1" or "|") from public
	// register read surfaces without deleting underlying extracted rows.
	registerTextNotNoiseSQL = `btrim(declared_text) <> '' AND btrim(declared_text) !~* '^[I|l1\s.,;:/-]*NIL[I|l1\s.,;:/-]*$' AND btrim(declared_text) !~ '^[0-9|lI.,;:/\s*-]{1,2}$'`
)

// PoliticianAppointmentItem represents one official APH Parliamentary Handbook
// ministry, shadow ministry, or committee appointment stored verbatim as atoms
// (migration 000168, CC BY-NC-ND 4.0 facts-only).
type PoliticianAppointmentItem struct {
	AppointmentKind string  `json:"appointmentKind"`
	Title           string  `json:"title"`
	Role            string  `json:"role"`
	StartDate       *string `json:"startDate"`
	EndDate         *string `json:"endDate"`
	IsCurrent       bool    `json:"isCurrent"`
	Source          string  `json:"source"`
	SourceURL       string  `json:"sourceUrl,omitempty"`
}

// CommonwealthGrantItem represents one GrantConnect (CC BY 3.0 AU) Commonwealth
// grant award matched to an ASX-listed stock strictly by exact_abn or
// verified_manual confidence (migration 000169, editorial standards §2).
type CommonwealthGrantItem struct {
	GrantAwardID    string   `json:"grantAwardId"`
	Agency          string   `json:"agency"`
	ProgramTitle    string   `json:"programTitle"`
	GranteeName     string   `json:"granteeName"`
	GranteeABN      *string  `json:"granteeAbn"`
	StockCode       string   `json:"stockCode"`
	MatchConfidence string   `json:"matchConfidence"`
	ValueAUD        *float64 `json:"valueAud"`
	ApprovalDate    *string  `json:"approvalDate"`
	StartDate       *string  `json:"startDate"`
	EndDate         *string  `json:"endDate"`
	StateCode       *string  `json:"stateCode"`
	Source          string   `json:"source"`
	SourceURL       string   `json:"sourceUrl,omitempty"`
}

// ListPoliticianAppointmentsBySlug returns verbatim APH Parliamentary Handbook
// appointments for the politician identified by slug (resolving merged/aliased
// slugs via ResolveCanonicalPoliticianSlug).
func (s *postgresStore) ListPoliticianAppointmentsBySlug(
	ctx context.Context,
	slug string,
) (string, []PoliticianAppointmentItem, error) {
	if s.db == nil {
		return "", nil, errors.New("parliament store has no database pool")
	}
	trimmed := strings.TrimSpace(slug)
	if trimmed == "" {
		return "", []PoliticianAppointmentItem{}, nil
	}

	queryCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	canonical, _, err := s.ResolveCanonicalPoliticianSlug(queryCtx, trimmed)
	if err != nil {
		return "", nil, fmt.Errorf("resolve canonical politician slug: %w", err)
	}
	if canonical == "" {
		canonical = trimmed
	}

	rows, err := s.db.Query(queryCtx, `
		SELECT
			a.appointment_kind,
			a.title,
			a.role,
			a.start_date,
			a.end_date,
			a.is_current,
			a.source,
			a.source_url
		FROM public.politician_appointments a
		JOIN public.politicians p ON p.id = a.politician_id
		WHERE p.slug = $1
		ORDER BY a.is_current DESC, a.start_date DESC NULLS LAST, a.appointment_kind ASC, a.title ASC
		LIMIT 200`,
		canonical,
	)
	if err != nil {
		if isUndefinedTableError(err) {
			return canonical, []PoliticianAppointmentItem{}, nil
		}
		return "", nil, fmt.Errorf("list politician appointments: %w", err)
	}
	defer rows.Close()

	items := make([]PoliticianAppointmentItem, 0)
	for rows.Next() {
		var (
			item      PoliticianAppointmentItem
			startDate *time.Time
			endDate   *time.Time
		)
		if err := rows.Scan(
			&item.AppointmentKind,
			&item.Title,
			&item.Role,
			&startDate,
			&endDate,
			&item.IsCurrent,
			&item.Source,
			&item.SourceURL,
		); err != nil {
			return "", nil, fmt.Errorf("scan politician appointment: %w", err)
		}
		if startDate != nil {
			s := startDate.UTC().Format("2006-01-02")
			item.StartDate = &s
		}
		if endDate != nil {
			s := endDate.UTC().Format("2006-01-02")
			item.EndDate = &s
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return "", nil, fmt.Errorf("iterate politician appointments: %w", err)
	}
	return canonical, items, nil
}

// ListCommonwealthGrantsByStock returns GrantConnect Commonwealth grant awards
// matched to stockCode strictly by exact_abn or verified_manual confidence.
func (s *postgresStore) ListCommonwealthGrantsByStock(
	ctx context.Context,
	stockCode string,
	limit int,
) ([]CommonwealthGrantItem, error) {
	if s.db == nil {
		return nil, errors.New("grants store has no database pool")
	}
	code := strings.ToUpper(strings.TrimSpace(stockCode))
	if code == "" {
		return []CommonwealthGrantItem{}, nil
	}
	if limit <= 0 {
		limit = defaultCommonwealthGrantsLimit
	}
	if limit > maxCommonwealthGrantsLimit {
		limit = maxCommonwealthGrantsLimit
	}

	queryCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	rows, err := s.db.Query(queryCtx, `
		SELECT
			grant_award_id,
			agency,
			program_title,
			grantee_name,
			grantee_abn,
			stock_code,
			match_confidence,
			value_aud::double precision,
			approval_date,
			start_date,
			end_date,
			state_code,
			source,
			source_url
		FROM public.commonwealth_grants
		WHERE stock_code = $1
		  AND match_confidence IN ('exact_abn', 'verified_manual')
		ORDER BY approval_date DESC NULLS LAST, value_aud DESC NULLS LAST, grant_award_id ASC
		LIMIT $2`,
		code,
		limit,
	)
	if err != nil {
		if isUndefinedTableError(err) {
			return []CommonwealthGrantItem{}, nil
		}
		return nil, fmt.Errorf("list commonwealth grants: %w", err)
	}
	defer rows.Close()

	items := make([]CommonwealthGrantItem, 0)
	for rows.Next() {
		var (
			item         CommonwealthGrantItem
			valueAud     *float64
			approvalDate *time.Time
			startDate    *time.Time
			endDate      *time.Time
		)
		if err := rows.Scan(
			&item.GrantAwardID,
			&item.Agency,
			&item.ProgramTitle,
			&item.GranteeName,
			&item.GranteeABN,
			&item.StockCode,
			&item.MatchConfidence,
			&valueAud,
			&approvalDate,
			&startDate,
			&endDate,
			&item.StateCode,
			&item.Source,
			&item.SourceURL,
		); err != nil {
			return nil, fmt.Errorf("scan commonwealth grant: %w", err)
		}
		if valueAud != nil && !math.IsNaN(*valueAud) && !math.IsInf(*valueAud, 0) {
			v := *valueAud
			item.ValueAUD = &v
		}
		if approvalDate != nil {
			s := approvalDate.UTC().Format("2006-01-02")
			item.ApprovalDate = &s
		}
		if startDate != nil {
			s := startDate.UTC().Format("2006-01-02")
			item.StartDate = &s
		}
		if endDate != nil {
			s := endDate.UTC().Format("2006-01-02")
			item.EndDate = &s
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate commonwealth grants: %w", err)
	}
	return items, nil
}

// PoliticianGiftFilter narrows GET /api/v1/politician-gifts.
type PoliticianGiftFilter struct {
	ItemNo      int32  // 0 = both 11 & 12, 11 = Gifts, 12 = Sponsored travel or hospitality
	Chamber     string // "" | "house" | "senate"
	PartyAb     string
	Holder      string // "" | "self" | "spouse_partner" | "dependent_children" | "unspecified"
	Slug        string
	Theme       string // "" | "lounges" | "sport" | "travel" | "arts" | "clubs"
	Query       string
	CurrentOnly bool
	Limit       int
	Offset      int
}

// PoliticianGiftEntry is one declared Item 11 (Gift) or Item 12 (Sponsored
// travel or hospitality) row from mv_register_public_holdings.
// Records WHAT was declared only — never monetary value or quantity.
type PoliticianGiftEntry struct {
	Slug              string  `json:"slug"`
	DisplayName       string  `json:"displayName"`
	PartyAb           string  `json:"partyAb"`
	Chamber           string  `json:"chamber"`
	Division          string  `json:"division"`
	MemberState       string  `json:"memberState"`
	ItemNo            int32   `json:"itemNo"`
	ItemLabel         string  `json:"itemLabel"`
	Holder            string  `json:"holder"`
	DeclaredText      string  `json:"declaredText"`
	SecondaryText     string  `json:"secondaryText,omitempty"`
	StockCode         string  `json:"stockCode,omitempty"`
	CompanyName       string  `json:"companyName,omitempty"`
	DeclaredFrom      *string `json:"declaredFrom"`
	DeclaredFromKnown bool    `json:"declaredFromKnown"`
	DeclaredTo        *string `json:"declaredTo"`
	CurrentlyDeclared bool    `json:"currentlyDeclared"`
	SourceURL         string  `json:"sourceUrl,omitempty"`
}

// PoliticianGiftHolderCount counts declared entries by holder attribute.
type PoliticianGiftHolderCount struct {
	Holder string `json:"holder"`
	Count  int32  `json:"count"`
}

// PoliticianGiftPartyCount counts declared entries and distinct members per party.
type PoliticianGiftPartyCount struct {
	PartyAb     string `json:"partyAb"`
	EntryCount  int32  `json:"entryCount"`
	MemberCount int32  `json:"memberCount"`
}

// PoliticianGiftMemberCount counts declared Item 11/12 entries for one member.
type PoliticianGiftMemberCount struct {
	Slug        string `json:"slug"`
	DisplayName string `json:"displayName"`
	PartyAb     string `json:"partyAb"`
	Chamber     string `json:"chamber"`
	Division    string `json:"division"`
	MemberState string `json:"memberState"`
	GiftsCount  int32  `json:"giftsCount"`
	TravelCount int32  `json:"travelCount"`
	TotalCount  int32  `json:"totalCount"`
}

// PoliticianGiftThemeCount counts entries matching a descriptive keyword theme.
type PoliticianGiftThemeCount struct {
	Key         string `json:"key"`
	Label       string `json:"label"`
	EntryCount  int32  `json:"entryCount"`
	MemberCount int32  `json:"memberCount"`
}

// PoliticianGiftSummary holds corpus-level counts for Items 11 & 12.
type PoliticianGiftSummary struct {
	TotalEntries    int32   `json:"totalEntries"`
	GiftsCount      int32   `json:"giftsCount"`
	TravelCount     int32   `json:"travelCount"`
	DistinctMembers int32   `json:"distinctMembers"`
	DatedCount      int32   `json:"datedCount"`
	UndatedCount    int32   `json:"undatedCount"`
	AsAt            *string `json:"asAt"`
}

// PoliticianGiftsResponse bundles the filtered gift/travel feed and rollups.
type PoliticianGiftsResponse struct {
	Summary    PoliticianGiftSummary       `json:"summary"`
	Total      int32                       `json:"total"`
	Entries    []PoliticianGiftEntry       `json:"entries"`
	ByHolder   []PoliticianGiftHolderCount `json:"byHolder"`
	ByParty    []PoliticianGiftPartyCount  `json:"byParty"`
	TopMembers []PoliticianGiftMemberCount `json:"topMembers"`
	TopThemes  []PoliticianGiftThemeCount  `json:"topThemes"`
}

// giftThemeSQL maps a descriptive keyword theme key to a pure regex predicate
// over declared_text + secondary_text. Kept purely descriptive — never
// evaluative — so readers can browse common categories of declared hospitality.
func giftThemeSQL(theme string) string {
	switch theme {
	case "lounges":
		return `(declared_text || ' ' || COALESCE(secondary_text, '')) ~* '(qantas|virgin|chairman|beyond|lounge|flight upgrade|airlines?|emirates|singapore airlines|etihad|jetstar|rex)'`
	case "sport":
		return `(declared_text || ' ' || COALESCE(secondary_text, '')) ~* '(afl|nrl|cricket|tennis|australian open|grand final|rugby|racing|cup|test match|state of origin|football|soccer|golf|formula 1|f1|grand prix|stadium|box|tickets?)'`
	case "travel":
		return `(declared_text || ' ' || COALESCE(secondary_text, '')) ~* '(delegation|study tour|accommodation|airfare|flights?|travel|visit to|conference|summit|embassy|government of|parliamentary delegation|overseas)'`
	case "arts":
		return `(declared_text || ' ' || COALESCE(secondary_text, '')) ~* '(opera|concert|theatre|theater|ballet|symphony|dinner|gala|lunch|hospitality|festival|art gallery|museum|performance|taylor swift|show)'`
	case "clubs":
		return `(declared_text || ' ' || COALESCE(secondary_text, '')) ~* '(foxtel|subscription|club|membership|honorary|patron|media|news corp|sky news|newspaper|streaming|kayo)'`
	default:
		return ""
	}
}

func giftItemLabel(itemNo int32) string {
	if itemNo == 12 {
		return "Sponsored travel"
	}
	return "Gift"
}

// ListPoliticianGifts reads Items 11 (Gifts) and 12 (Sponsored travel or
// hospitality) directly from mv_register_public_holdings along with corpus
// rollups (holder split, party counts, top declaring members, descriptive
// themes). Counts and dates only — never monetary amounts.
func (s *postgresStore) ListPoliticianGifts(
	ctx context.Context,
	filter PoliticianGiftFilter,
) (*PoliticianGiftsResponse, error) {
	if s.db == nil {
		return nil, errors.New("parliament store has no database pool")
	}
	limit := filter.Limit
	if limit <= 0 {
		limit = defaultPoliticianGiftsLimit
	}
	if limit > maxPoliticianGiftsLimit {
		limit = maxPoliticianGiftsLimit
	}
	offset := max(filter.Offset, 0)

	queryCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	slug := strings.ToLower(strings.TrimSpace(filter.Slug))
	if slug != "" {
		canonical, _, err := s.ResolveCanonicalPoliticianSlug(queryCtx, slug)
		if err == nil && canonical != "" {
			slug = canonical
		}
	}

	scopeCond := "item_no IN (11, 12) AND " + registerTextNotNoiseSQL
	if filter.CurrentOnly {
		scopeCond += " AND currently_declared"
	}

	// Build filtered WHERE clause for the entry feed and filtered total.
	conds := []string{"item_no IN (11, 12)", registerTextNotNoiseSQL}
	args := []any{}
	add := func(cond string, val any) {
		args = append(args, val)
		conds = append(conds, fmt.Sprintf(cond, len(args)))
	}
	if filter.CurrentOnly {
		conds = append(conds, "currently_declared")
	}
	if filter.ItemNo == 11 || filter.ItemNo == 12 {
		add("item_no = $%d", filter.ItemNo)
	}
	if chamber := strings.ToLower(strings.TrimSpace(filter.Chamber)); chamber == "house" || chamber == "senate" {
		add("lower(COALESCE(chamber, '')) = $%d", chamber)
	}
	if party := strings.ToUpper(strings.TrimSpace(filter.PartyAb)); party != "" {
		add("upper(COALESCE(party_ab, '')) = $%d", party)
	}
	if holder := strings.ToLower(strings.TrimSpace(filter.Holder)); holder != "" {
		add("holder = $%d", holder)
	}
	if slug != "" {
		add("slug = $%d", slug)
	}
	if themeCond := giftThemeSQL(strings.ToLower(strings.TrimSpace(filter.Theme))); themeCond != "" {
		conds = append(conds, themeCond)
	}
	if q := strings.TrimSpace(filter.Query); q != "" {
		args = append(args, "%"+q+"%")
		idx := len(args)
		conds = append(conds, fmt.Sprintf(
			`(declared_text ILIKE $%d OR secondary_text ILIKE $%d OR display_name ILIKE $%d OR COALESCE(division, '') ILIKE $%d OR COALESCE(company_name, '') ILIKE $%d)`,
			idx, idx, idx, idx, idx,
		))
	}
	whereClause := "WHERE " + strings.Join(conds, " AND ")

	out := &PoliticianGiftsResponse{
		Entries:    make([]PoliticianGiftEntry, 0),
		ByHolder:   make([]PoliticianGiftHolderCount, 0),
		ByParty:    make([]PoliticianGiftPartyCount, 0),
		TopMembers: make([]PoliticianGiftMemberCount, 0),
		TopThemes:  make([]PoliticianGiftThemeCount, 0),
	}

	// 1. Filtered total.
	if err := s.db.QueryRow(queryCtx, `SELECT count(*)::INTEGER FROM mv_register_public_holdings `+whereClause, args...).Scan(&out.Total); err != nil {
		if isUndefinedTableError(err) {
			return out, nil
		}
		return nil, fmt.Errorf("count politician gifts: %w", err)
	}

	// 2. Paginated entries.
	entryArgs := append(append([]any{}, args...), limit, offset)
	limitPlaceholder := len(args) + 1
	offsetPlaceholder := len(args) + 2
	entrySQL := fmt.Sprintf(`
		SELECT
			slug,
			display_name,
			COALESCE(party_ab, ''),
			COALESCE(chamber, ''),
			COALESCE(division, ''),
			COALESCE(member_state, ''),
			item_no,
			holder,
			declared_text,
			COALESCE(secondary_text, ''),
			COALESCE(stock_code, ''),
			COALESCE(company_name, ''),
			declared_from,
			declared_from_known,
			declared_to,
			currently_declared,
			COALESCE(source_url, '')
		FROM mv_register_public_holdings
		%s
		ORDER BY declared_from_known DESC, declared_from DESC NULLS LAST, display_name ASC, item_no ASC, declared_text ASC
		LIMIT $%d OFFSET $%d`,
		whereClause, limitPlaceholder, offsetPlaceholder,
	)
	rows, err := s.db.Query(queryCtx, entrySQL, entryArgs...)
	if err != nil {
		return nil, fmt.Errorf("list politician gifts: %w", err)
	}
	for rows.Next() {
		var (
			e            PoliticianGiftEntry
			declaredFrom *time.Time
			declaredTo   *time.Time
		)
		if err := rows.Scan(
			&e.Slug,
			&e.DisplayName,
			&e.PartyAb,
			&e.Chamber,
			&e.Division,
			&e.MemberState,
			&e.ItemNo,
			&e.Holder,
			&e.DeclaredText,
			&e.SecondaryText,
			&e.StockCode,
			&e.CompanyName,
			&declaredFrom,
			&e.DeclaredFromKnown,
			&declaredTo,
			&e.CurrentlyDeclared,
			&e.SourceURL,
		); err != nil {
			rows.Close()
			return nil, fmt.Errorf("scan politician gift: %w", err)
		}
		e.ItemLabel = giftItemLabel(e.ItemNo)
		if declaredFrom != nil && e.DeclaredFromKnown {
			s := declaredFrom.UTC().Format("2006-01-02")
			e.DeclaredFrom = &s
		}
		if declaredTo != nil {
			s := declaredTo.UTC().Format("2006-01-02")
			e.DeclaredTo = &s
		}
		out.Entries = append(out.Entries, e)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, fmt.Errorf("iterate politician gifts: %w", err)
	}
	rows.Close()

	// 3. Corpus summary (scoped to currentOnly so KPI strip matches scope).
	var asAt *time.Time
	if err := s.db.QueryRow(queryCtx, `
		SELECT
			count(*)::INTEGER,
			count(*) FILTER (WHERE item_no = 11)::INTEGER,
			count(*) FILTER (WHERE item_no = 12)::INTEGER,
			count(DISTINCT politician_id)::INTEGER,
			count(*) FILTER (WHERE declared_from_known)::INTEGER,
			count(*) FILTER (WHERE NOT declared_from_known)::INTEGER,
			max(declared_from) FILTER (WHERE declared_from_known)
		FROM mv_register_public_holdings
		WHERE `+scopeCond,
	).Scan(
		&out.Summary.TotalEntries,
		&out.Summary.GiftsCount,
		&out.Summary.TravelCount,
		&out.Summary.DistinctMembers,
		&out.Summary.DatedCount,
		&out.Summary.UndatedCount,
		&asAt,
	); err != nil {
		return nil, fmt.Errorf("summarise politician gifts: %w", err)
	}
	if asAt != nil {
		s := asAt.UTC().Format("2006-01-02")
		out.Summary.AsAt = &s
	}

	// 4. Holder breakdown.
	holderRows, err := s.db.Query(queryCtx, `
		SELECT holder, count(*)::INTEGER
		FROM mv_register_public_holdings
		WHERE `+scopeCond+`
		GROUP BY holder
		ORDER BY count(*) DESC, holder ASC`,
	)
	if err != nil {
		return nil, fmt.Errorf("group politician gifts by holder: %w", err)
	}
	for holderRows.Next() {
		var h PoliticianGiftHolderCount
		if err := holderRows.Scan(&h.Holder, &h.Count); err != nil {
			holderRows.Close()
			return nil, fmt.Errorf("scan gift holder count: %w", err)
		}
		out.ByHolder = append(out.ByHolder, h)
	}
	holderRows.Close()

	// 5. Party breakdown.
	partyRows, err := s.db.Query(queryCtx, `
		SELECT COALESCE(NULLIF(party_ab, ''), ''), count(*)::INTEGER, count(DISTINCT politician_id)::INTEGER
		FROM mv_register_public_holdings
		WHERE `+scopeCond+`
		GROUP BY COALESCE(NULLIF(party_ab, ''), '')
		ORDER BY count(*) DESC, 1 ASC
		LIMIT 12`,
	)
	if err != nil {
		return nil, fmt.Errorf("group politician gifts by party: %w", err)
	}
	for partyRows.Next() {
		var p PoliticianGiftPartyCount
		if err := partyRows.Scan(&p.PartyAb, &p.EntryCount, &p.MemberCount); err != nil {
			partyRows.Close()
			return nil, fmt.Errorf("scan gift party count: %w", err)
		}
		out.ByParty = append(out.ByParty, p)
	}
	partyRows.Close()

	// 6. Top declaring members (count ordering only).
	memberRows, err := s.db.Query(queryCtx, `
		SELECT
			slug,
			display_name,
			COALESCE(party_ab, ''),
			COALESCE(chamber, ''),
			COALESCE(division, ''),
			COALESCE(member_state, ''),
			count(*) FILTER (WHERE item_no = 11)::INTEGER AS gifts_count,
			count(*) FILTER (WHERE item_no = 12)::INTEGER AS travel_count,
			count(*)::INTEGER AS total_count
		FROM mv_register_public_holdings
		WHERE `+scopeCond+`
		GROUP BY politician_id, slug, display_name, party_ab, chamber, division, member_state
		ORDER BY total_count DESC, display_name ASC
		LIMIT 12`,
	)
	if err != nil {
		return nil, fmt.Errorf("rank politician gifts by member: %w", err)
	}
	for memberRows.Next() {
		var m PoliticianGiftMemberCount
		if err := memberRows.Scan(
			&m.Slug,
			&m.DisplayName,
			&m.PartyAb,
			&m.Chamber,
			&m.Division,
			&m.MemberState,
			&m.GiftsCount,
			&m.TravelCount,
			&m.TotalCount,
		); err != nil {
			memberRows.Close()
			return nil, fmt.Errorf("scan gift member count: %w", err)
		}
		out.TopMembers = append(out.TopMembers, m)
	}
	memberRows.Close()

	// 7. Descriptive keyword themes in one single table pass.
	themeDefs := []struct {
		Key   string
		Label string
	}{
		{Key: "lounges", Label: "Airline lounges & upgrades"},
		{Key: "sport", Label: "Sport & stadium hospitality"},
		{Key: "travel", Label: "Travel & delegations"},
		{Key: "arts", Label: "Arts, dining & events"},
		{Key: "clubs", Label: "Media, clubs & subscriptions"},
	}
	var (
		cLounges, mLounges int32
		cSport, mSport     int32
		cTravel, mTravel   int32
		cArts, mArts       int32
		cClubs, mClubs     int32
	)
	if err := s.db.QueryRow(queryCtx, fmt.Sprintf(`
		SELECT
			count(*) FILTER (WHERE %s)::INTEGER,
			count(DISTINCT politician_id) FILTER (WHERE %s)::INTEGER,
			count(*) FILTER (WHERE %s)::INTEGER,
			count(DISTINCT politician_id) FILTER (WHERE %s)::INTEGER,
			count(*) FILTER (WHERE %s)::INTEGER,
			count(DISTINCT politician_id) FILTER (WHERE %s)::INTEGER,
			count(*) FILTER (WHERE %s)::INTEGER,
			count(DISTINCT politician_id) FILTER (WHERE %s)::INTEGER,
			count(*) FILTER (WHERE %s)::INTEGER,
			count(DISTINCT politician_id) FILTER (WHERE %s)::INTEGER
		FROM mv_register_public_holdings
		WHERE %s`,
		giftThemeSQL("lounges"), giftThemeSQL("lounges"),
		giftThemeSQL("sport"), giftThemeSQL("sport"),
		giftThemeSQL("travel"), giftThemeSQL("travel"),
		giftThemeSQL("arts"), giftThemeSQL("arts"),
		giftThemeSQL("clubs"), giftThemeSQL("clubs"),
		scopeCond,
	)).Scan(
		&cLounges, &mLounges,
		&cSport, &mSport,
		&cTravel, &mTravel,
		&cArts, &mArts,
		&cClubs, &mClubs,
	); err != nil {
		return nil, fmt.Errorf("count politician gift themes: %w", err)
	}
	themeCounts := [][2]int32{
		{cLounges, mLounges},
		{cSport, mSport},
		{cTravel, mTravel},
		{cArts, mArts},
		{cClubs, mClubs},
	}
	for i, def := range themeDefs {
		if themeCounts[i][0] > 0 {
			out.TopThemes = append(out.TopThemes, PoliticianGiftThemeCount{
				Key:         def.Key,
				Label:       def.Label,
				EntryCount:  themeCounts[i][0],
				MemberCount: themeCounts[i][1],
			})
		}
	}

	return out, nil
}
