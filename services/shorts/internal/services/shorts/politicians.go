package shorts

// Handlers for the Registers of Members' and Senators' Interests.
//
// EDITORIAL (docs/influence-editorial-standards.md): the registers disclose WHAT
// is held, never quantity or value. Nothing here computes, infers or exposes a
// holding's size, and every response carries the licence attribution the source
// requires so a consumer cannot render the data unattributed.
//
// THE GATE IS FOUR LAYERS, deliberately. The 2026-07 audit found the housing
// licence gate leaking on the one read path that trusted its upstream:
//
//  1. register_item_securities_public_gate CHECK — a fuzzy match can never be
//     'resolved' at all
//  2. mv_register_public_holdings — only identity-resolved people, only cleanly
//     extracted documents
//  3. the store queries re-assert stock_code IS NOT NULL rather than trusting (2)
//  4. registerEnabled() here, a kill switch returning EMPTY rather than an error

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"connectrpc.com/connect"
	shortsv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/shorts/v1alpha1"
	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/switches"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"
)

// registerLicence is served with every response.
const registerLicence = "Parliamentary material; (c) Commonwealth of Australia"

// shortInterestDisclosure is served WITH the short-overlap data, not left to the
// consumer to remember. The percentage describes the company; the registers
// record no quantities, so it can say nothing about anyone's holding.
const shortInterestDisclosure = "Short interest is a market-wide ASIC figure for the company. " +
	"The registers record what is held, never quantity or value, so this says nothing about " +
	"any member's holding, its size, or any gain or loss."

// registerEnabled is the kill switch, for a takedown request or a data dispute. ON by
// default. Turn it off with the Flaggr flag politician-interests, which needs no release
// (docs/feature-flags.md). POLITICIAN_INTERESTS_ENABLED=false on the service does the same
// with no Flaggr in between, and also for a caller that comes past the edge worker.
func registerEnabled(ctx context.Context) bool {
	if switches.Off(ctx, switches.PoliticianInterests) {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(os.Getenv("POLITICIAN_INTERESTS_ENABLED"))) {
	case "false", "0", "off", "no":
		return false
	default:
		return true
	}
}

// ---------------------------------------------------------------------------
// Proto mappers
// ---------------------------------------------------------------------------

func registerHolderProto(holder string) shortsv1alpha1.RegisterHolder {
	switch holder {
	case "self":
		return shortsv1alpha1.RegisterHolder_REGISTER_HOLDER_SELF
	case "spouse_partner":
		return shortsv1alpha1.RegisterHolder_REGISTER_HOLDER_SPOUSE_PARTNER
	case "dependent_children":
		return shortsv1alpha1.RegisterHolder_REGISTER_HOLDER_DEPENDENT_CHILDREN
	default:
		return shortsv1alpha1.RegisterHolder_REGISTER_HOLDER_UNSPECIFIED
	}
}

func registerChangeKindProto(kind string) shortsv1alpha1.RegisterChangeKind {
	switch kind {
	case "added":
		return shortsv1alpha1.RegisterChangeKind_REGISTER_CHANGE_KIND_ADDED
	case "removed":
		return shortsv1alpha1.RegisterChangeKind_REGISTER_CHANGE_KIND_REMOVED
	default:
		return shortsv1alpha1.RegisterChangeKind_REGISTER_CHANGE_KIND_UNSPECIFIED
	}
}

func registerChangeKindString(kind shortsv1alpha1.RegisterChangeKind) string {
	switch kind {
	case shortsv1alpha1.RegisterChangeKind_REGISTER_CHANGE_KIND_ADDED:
		return "added"
	case shortsv1alpha1.RegisterChangeKind_REGISTER_CHANGE_KIND_REMOVED:
		return "removed"
	default:
		return ""
	}
}

// registerTimestamp guards against the zero time becoming a 1-Jan-1 date on the
// wire, which a consumer would render as a real (and very wrong) date.
func registerTimestamp(t time.Time) *timestamppb.Timestamp {
	if t.IsZero() || t.Year() <= 1 {
		return nil
	}
	return timestamppb.New(t)
}

func politicianProto(r *shortsstore.PoliticianRow) *shortsv1alpha1.Politician {
	if r == nil {
		return nil
	}
	return &shortsv1alpha1.Politician{
		Slug:                  r.Slug,
		DisplayName:           r.DisplayName,
		Surname:               r.Surname,
		GivenNames:            r.GivenNames,
		Honorific:             r.Honorific,
		Chamber:               r.Chamber,
		Division:              r.Division,
		StateCode:             r.StateCode,
		Party:                 r.Party,
		PartyAb:               r.PartyAb,
		FirstParliament:       r.FirstParliament,
		LastParliament:        r.LastParliament,
		AphMpid:               r.APHMPID,
		DeclaredListedCount:   r.DeclaredListedCount,
		DeclaredPropertyCount: r.DeclaredPropertyCount,
		// Never the URL on its own: CC BY / CC BY-SA permit publication only
		// with the credit and a link to the terms.
		PhotoUrl:       r.PhotoURL,
		PhotoLicence:   r.PhotoLicence,
		PhotoAuthor:    r.PhotoAuthor,
		PhotoSourceUrl: r.PhotoSourceURL,
	}
}

func declaredInterestProto(r *shortsstore.DeclaredInterestRow) *shortsv1alpha1.DeclaredInterest {
	if r == nil {
		return nil
	}
	return &shortsv1alpha1.DeclaredInterest{
		ItemNo:            r.ItemNo,
		ItemLabel:         r.ItemLabel,
		Holder:            registerHolderProto(r.Holder),
		DeclaredText:      r.DeclaredText,
		SecondaryText:     attributableSecondaryText(r.ItemNo, r.SecondaryText),
		StockCode:         r.StockCode,
		CompanyName:       r.CompanyName,
		Industry:          r.Industry,
		SalCode:           r.SalCode,
		SuburbName:        r.SuburbName,
		PropertyState:     r.PropertyState,
		MatchMethod:       r.MatchMethod,
		DeclaredFrom:      registerTimestamp(r.DeclaredFrom),
		DeclaredFromKnown: r.DeclaredFromKnown,
		DeclaredTo:        registerTimestamp(r.DeclaredTo),
		CurrentlyDeclared: r.CurrentlyDeclared,
		SourceUrl:         r.SourceURL,
		SourceLicence:     firstNonBlank(r.SourceLicence, registerLicence),
		// NOT defaulted. An empty kind means "never classified", which is the
		// truth for items 3 and 5-14: only items 1 and 4 carry a security
		// candidate, so nothing else was ever a match attempt.
		//
		// This used to default to 'listed', and it was the LAST of three layers
		// doing so — the fold and the store query did it too. With the other two
		// fixed the database was clean and the API still served the fiction, so
		// 666 superannuation accounts, trusts and gifts kept rendering
		// "not matched to an ASX listing". A consumer that sees an empty kind
		// must make NO ASX claim; DeclaredEntity keys the wording off an
		// explicit 'listed'.
		EntityKind: r.EntityKind,
	}
}

func partyCountsProto(rows []*shortsstore.PartyCountRow) []*shortsv1alpha1.PartyCount {
	out := make([]*shortsv1alpha1.PartyCount, 0, len(rows))
	for _, r := range rows {
		out = append(out, &shortsv1alpha1.PartyCount{
			PartyAb:         r.PartyAb,
			Party:           r.Party,
			PoliticianCount: r.PoliticianCount,
		})
	}
	return out
}

func stockRollupProto(r *shortsstore.PoliticianStockRollupRow) *shortsv1alpha1.PoliticianStockRollup {
	return &shortsv1alpha1.PoliticianStockRollup{
		StockCode:       r.StockCode,
		CompanyName:     r.CompanyName,
		Industry:        r.Industry,
		PoliticianCount: r.PoliticianCount,
		PartyCounts:     partyCountsProto(r.PartyCounts),
		ShortPercent:    r.ShortPercent,
	}
}

func firstNonBlank(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

// clampLimit normalises a limit BEFORE it reaches the cache key, so the key can
// never diverge from the query that produced the cached value.
func clampLimit(requested, def, max int32) int32 {
	if requested <= 0 {
		return def
	}
	if requested > max {
		return max
	}
	return requested
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

func (s *ShortsServer) GetParliamentOverview(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.GetParliamentOverviewRequest],
) (*connect.Response[shortsv1alpha1.GetParliamentOverviewResponse], error) {
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.GetParliamentOverviewResponse{}), nil
	}

	cached, err := s.cache.GetOrSet(s.cache.ParliamentOverviewKey(), func() (any, error) {
		row, err := s.store.GetRegisterOverview()
		if err != nil {
			return nil, err
		}
		return &shortsv1alpha1.GetParliamentOverviewResponse{
			PoliticianCount:     row.PoliticianCount,
			StatementCount:      row.StatementCount,
			DeclaredRowCount:    row.DeclaredRowCount,
			ResolvedListedCount: row.ResolvedListedCount,
			ResolvedSuburbCount: row.ResolvedSuburbCount,
			FirstParliament:     row.FirstParliament,
			LastParliament:      row.LastParliament,
			AsAt:                registerTimestamp(row.AsAt),
			RefreshedAt:         registerTimestamp(row.RefreshedAt),
			SourceLicence:       registerLicence,
		}, nil
	})
	if err != nil {
		s.logger.Errorf("database error in GetParliamentOverview: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to load parliament overview"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.GetParliamentOverviewResponse)), nil
}

func (s *ShortsServer) ListPoliticians(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.ListPoliticiansRequest],
) (*connect.Response[shortsv1alpha1.ListPoliticiansResponse], error) {
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.ListPoliticiansResponse{}), nil
	}

	m := req.Msg
	chamber := strings.ToLower(strings.TrimSpace(m.Chamber))
	state := strings.ToUpper(strings.TrimSpace(m.StateCode))
	party := strings.ToUpper(strings.TrimSpace(m.PartyAb))
	query := strings.TrimSpace(m.Query)
	limit := clampLimit(m.Limit, 100, 500)
	offset := max32(m.Offset, 0)

	cached, err := s.cache.GetOrSet(
		s.cache.ListPoliticiansKey(chamber, state, party, query, limit, offset),
		func() (any, error) {
			rows, total, err := s.store.ListPoliticians(chamber, state, party, query, limit, offset)
			if err != nil {
				return nil, err
			}
			out := make([]*shortsv1alpha1.Politician, 0, len(rows))
			for _, r := range rows {
				out = append(out, politicianProto(r))
			}
			return &shortsv1alpha1.ListPoliticiansResponse{Politicians: out, Total: total}, nil
		})
	if err != nil {
		s.logger.Errorf("database error in ListPoliticians: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to list politicians"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.ListPoliticiansResponse)), nil
}

func (s *ShortsServer) GetPolitician(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.GetPoliticianRequest],
) (*connect.Response[shortsv1alpha1.GetPoliticianResponse], error) {
	slug := strings.ToLower(strings.TrimSpace(req.Msg.Slug))
	if slug == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("slug is required"))
	}
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.GetPoliticianResponse{}), nil
	}

	cached, err := s.cache.GetOrSet(s.cache.GetPoliticianKey(slug), func() (any, error) {
		row, interests, represented, err := s.store.GetPolitician(slug)
		if err != nil {
			return nil, err
		}
		out := &shortsv1alpha1.GetPoliticianResponse{
			Politician: politicianProto(row),
			// The web tier redirects when this differs from the requested slug.
			// Slugs are minted once server-side and never derived by consumers.
			CanonicalSlug:      row.Slug,
			RepresentedSuburbs: represented,
			// Served ALWAYS, not just when interests is empty: a consumer needs
			// to know the corpus boundary to caption a short list as well as an
			// absent one.
			ExtractedParliaments: row.ExtractedParliaments,
			PartialParliaments:   row.PartialParliaments,
			PendingParliaments:   row.PendingParliaments,
		}
		for _, term := range row.Terms {
			out.Terms = append(out.Terms, politicianTermProto(term))
		}
		for _, i := range interests {
			out.Interests = append(out.Interests, declaredInterestProto(i))
		}
		return out, nil
	})
	if err != nil {
		if isNoRows(err) {
			return nil, connect.NewError(connect.CodeNotFound, fmt.Errorf("politician not found"))
		}
		s.logger.Errorf("database error in GetPolitician: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to load politician"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.GetPoliticianResponse)), nil
}

func (s *ShortsServer) ListStockPoliticians(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.ListStockPoliticiansRequest],
) (*connect.Response[shortsv1alpha1.ListStockPoliticiansResponse], error) {
	code := strings.ToUpper(strings.TrimSpace(req.Msg.StockCode))
	if code == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("stock_code is required"))
	}
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.ListStockPoliticiansResponse{}), nil
	}

	currentOnly := req.Msg.CurrentOnly
	cached, err := s.cache.GetOrSet(
		s.cache.ListStockPoliticiansKey(code, currentOnly),
		func() (any, error) {
			company, people, interests, parties, err := s.store.ListStockPoliticians(code, currentOnly)
			if err != nil {
				return nil, err
			}
			out := &shortsv1alpha1.ListStockPoliticiansResponse{
				StockCode:     code,
				CompanyName:   company,
				PartyCounts:   partyCountsProto(parties),
				SourceLicence: registerLicence,
			}
			seen := map[string]bool{}
			for i := range people {
				out.Interests = append(out.Interests, &shortsv1alpha1.StockPoliticianInterest{
					Politician: politicianProto(people[i]),
					Interest:   declaredInterestProto(interests[i]),
				})
				seen[people[i].Slug] = true
			}
			// Count PEOPLE, not rows: one member declaring a company across three
			// statements is one member.
			out.PoliticianCount = int32(len(seen))
			return out, nil
		})
	if err != nil {
		s.logger.Errorf("database error in ListStockPoliticians: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to list stock politicians"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.ListStockPoliticiansResponse)), nil
}

func (s *ShortsServer) ListPoliticianStocks(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.ListPoliticianStocksRequest],
) (*connect.Response[shortsv1alpha1.ListPoliticianStocksResponse], error) {
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.ListPoliticianStocksResponse{}), nil
	}

	limit := clampLimit(req.Msg.Limit, 50, 200)
	currentOnly := req.Msg.CurrentOnly

	cached, err := s.cache.GetOrSet(
		s.cache.ListPoliticianStocksKey(limit, currentOnly),
		func() (any, error) {
			rows, err := s.store.ListPoliticianStocks(limit, currentOnly)
			if err != nil {
				return nil, err
			}
			out := &shortsv1alpha1.ListPoliticianStocksResponse{SourceLicence: registerLicence}
			for _, r := range rows {
				out.Stocks = append(out.Stocks, stockRollupProto(r))
			}
			return out, nil
		})
	if err != nil {
		s.logger.Errorf("database error in ListPoliticianStocks: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to list politician stocks"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.ListPoliticianStocksResponse)), nil
}

func (s *ShortsServer) ListSuburbPoliticians(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.ListSuburbPoliticiansRequest],
) (*connect.Response[shortsv1alpha1.ListSuburbPoliticiansResponse], error) {
	salCode := strings.TrimSpace(req.Msg.SalCode)
	if salCode == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("sal_code is required"))
	}
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.ListSuburbPoliticiansResponse{}), nil
	}

	cached, err := s.cache.GetOrSet(s.cache.ListSuburbPoliticiansKey(salCode), func() (any, error) {
		suburb, state, people, interests, err := s.store.ListSuburbPoliticians(salCode)
		if err != nil {
			return nil, err
		}
		out := &shortsv1alpha1.ListSuburbPoliticiansResponse{
			SalCode:       salCode,
			SuburbName:    suburb,
			StateCode:     state,
			SourceLicence: registerLicence,
		}
		seen := map[string]bool{}
		for i := range people {
			out.Properties = append(out.Properties, &shortsv1alpha1.SuburbPoliticianProperty{
				Politician: politicianProto(people[i]),
				Interest:   declaredInterestProto(interests[i]),
			})
			seen[people[i].Slug] = true
		}
		out.DeclaringMemberCount = int32(len(seen))
		return out, nil
	})
	if err != nil {
		if isNoRows(err) {
			return nil, connect.NewError(connect.CodeNotFound, fmt.Errorf("suburb not found"))
		}
		s.logger.Errorf("database error in ListSuburbPoliticians: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to list suburb politicians"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.ListSuburbPoliticiansResponse)), nil
}

func (s *ShortsServer) ListStatePoliticianHoldings(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.ListStatePoliticianHoldingsRequest],
) (*connect.Response[shortsv1alpha1.ListStatePoliticianHoldingsResponse], error) {
	state := strings.ToUpper(strings.TrimSpace(req.Msg.StateCode))
	if state == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("state_code is required"))
	}
	// Accepts a slug or a code; validated against the existing state vocabulary
	// so an arbitrary string cannot reach the query.
	if !shortsstore.IsValidStateSlug(strings.ToLower(state)) {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("unknown state %q", req.Msg.StateCode))
	}
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.ListStatePoliticianHoldingsResponse{}), nil
	}

	limit := clampLimit(req.Msg.Limit, 20, 100)
	cached, err := s.cache.GetOrSet(
		s.cache.ListStatePoliticianHoldingsKey(state, limit),
		func() (any, error) {
			rows, people, err := s.store.ListStatePoliticianHoldings(state, limit)
			if err != nil {
				return nil, err
			}
			out := &shortsv1alpha1.ListStatePoliticianHoldingsResponse{
				StateCode:       state,
				PoliticianCount: people,
				SourceLicence:   registerLicence,
			}
			for _, r := range rows {
				out.Stocks = append(out.Stocks, stockRollupProto(r))
			}
			return out, nil
		})
	if err != nil {
		s.logger.Errorf("database error in ListStatePoliticianHoldings: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to list state politician holdings"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.ListStatePoliticianHoldingsResponse)), nil
}

func (s *ShortsServer) ListRegisterChanges(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.ListRegisterChangesRequest],
) (*connect.Response[shortsv1alpha1.ListRegisterChangesResponse], error) {
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.ListRegisterChangesResponse{}), nil
	}

	m := req.Msg
	var since time.Time
	if m.Since != nil {
		// UTC DAY granularity, applied BEFORE both the cache key and the store
		// call. The key has only ever carried the day, so an un-truncated
		// timestamp reaching the store meant two different queries (09:00 and
		// 17:00 on one day) shared a key and were served each other's rows —
		// and this is a public rpc taking arbitrary external timestamps.
		utc := m.Since.AsTime().UTC()
		since = time.Date(utc.Year(), utc.Month(), utc.Day(), 0, 0, 0, 0, time.UTC)
	}
	kind := registerChangeKindString(m.Kind)
	code := strings.ToUpper(strings.TrimSpace(m.StockCode))
	// Every filter is normalised BEFORE the cache key is built, so a key can
	// never describe a different query than the one whose result it holds.
	slug := strings.ToLower(strings.TrimSpace(m.PoliticianSlug))
	itemNo := m.ItemNo
	if itemNo < 1 || itemNo > 14 {
		itemNo = 0 // 0 = all; the register form has 14 items and no others
	}
	party := strings.ToUpper(strings.TrimSpace(m.PartyAb))
	chamber := strings.ToLower(strings.TrimSpace(m.Chamber))
	limit := clampLimit(m.Limit, 100, 500)
	offset := max32(m.Offset, 0)

	cached, err := s.cache.GetOrSet(
		s.cache.ListRegisterChangesKey(since, kind, code, slug, itemNo, party, chamber, limit, offset),
		func() (any, error) {
			rows, total, err := s.store.ListRegisterChanges(since, kind, code, slug, itemNo, party, chamber, limit, offset)
			if err != nil {
				return nil, err
			}
			out := &shortsv1alpha1.ListRegisterChangesResponse{Total: total, SourceLicence: registerLicence}
			// The register's own clock, from the same source every other
			// surface reads it from. A filtered, empty feed still has to state
			// which register it is empty of.
			overview, err := s.store.GetRegisterOverview()
			if err != nil {
				return nil, err
			}
			if overview != nil {
				out.AsAt = registerTimestamp(overview.AsAt)
			}
			for _, r := range rows {
				out.Events = append(out.Events, &shortsv1alpha1.RegisterChangeEvent{
					Politician:   politicianProto(r.Politician),
					Kind:         registerChangeKindProto(r.Kind),
					ItemNo:       r.ItemNo,
					ItemLabel:    r.ItemLabel,
					Holder:       registerHolderProto(r.Holder),
					DeclaredText: r.DeclaredText,
					StockCode:    r.StockCode,
					CompanyName:  r.CompanyName,
					// Not defaulted — see registerInterestProto. The changes feed
					// is where this bit most: 3,174 of its rows are items whose
					// kind was never computed.
					EntityKind: r.EntityKind,
					ChangedOn:  registerTimestamp(r.ChangedOn),
					SourceUrl:  r.SourceURL,
				})
			}
			return out, nil
		})
	if err != nil {
		s.logger.Errorf("database error in ListRegisterChanges: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to list register changes"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.ListRegisterChangesResponse)), nil
}

func (s *ShortsServer) ListShortInterestOverlap(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.ListShortInterestOverlapRequest],
) (*connect.Response[shortsv1alpha1.ListShortInterestOverlapResponse], error) {
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.ListShortInterestOverlapResponse{}), nil
	}

	minPct := req.Msg.MinShortPercent
	if minPct <= 0 {
		minPct = 2.0
	}
	limit := clampLimit(req.Msg.Limit, 50, 200)

	cached, err := s.cache.GetOrSet(
		s.cache.ListShortInterestOverlapKey(minPct, limit),
		func() (any, error) {
			rows, err := s.store.ListShortInterestOverlap(minPct, limit)
			if err != nil {
				return nil, err
			}
			// The caveat is served WITH the data, not left to the consumer to
			// remember: a member's name beside a rising short line is exactly the
			// juxtaposition editorial rule 2 governs.
			out := &shortsv1alpha1.ListShortInterestOverlapResponse{
				DisclosureNote: shortInterestDisclosure,
				SourceLicence:  registerLicence,
			}
			for _, r := range rows {
				out.Overlaps = append(out.Overlaps, &shortsv1alpha1.ShortInterestOverlap{
					StockCode:       r.StockCode,
					CompanyName:     r.CompanyName,
					Industry:        r.Industry,
					ShortPercent:    r.ShortPercent,
					PoliticianCount: r.PoliticianCount,
					PartyCounts:     partyCountsProto(r.PartyCounts),
				})
			}
			return out, nil
		})
	if err != nil {
		s.logger.Errorf("database error in ListShortInterestOverlap: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to list short interest overlap"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.ListShortInterestOverlapResponse)), nil
}

// GetPoliticianAnalytics serves the aggregate shape of the register.
//
// COUNTS OF PEOPLE, NEVER A MAGNITUDE. Every figure below is a distinct count of
// parliamentarians or of companies. The registers record no quantity or value,
// so there is no weighting to apply and none may be invented — a "party exposure
// score" here would be a number about named individuals that the source cannot
// support, which is the exact failure editorial rule 5 exists to prevent.
func (s *ShortsServer) GetPoliticianAnalytics(
	ctx context.Context,
	req *connect.Request[shortsv1alpha1.GetPoliticianAnalyticsRequest],
) (*connect.Response[shortsv1alpha1.GetPoliticianAnalyticsResponse], error) {
	if !registerEnabled(ctx) {
		return connect.NewResponse(&shortsv1alpha1.GetPoliticianAnalyticsResponse{}), nil
	}

	topIndustries := req.Msg.TopIndustries
	if topIndustries <= 0 {
		topIndustries = 14
	}
	currentOnly := req.Msg.CurrentOnly

	cached, err := s.cache.GetOrSet(
		s.cache.GetPoliticianAnalyticsKey(topIndustries, currentOnly),
		func() (any, error) {
			a, err := s.store.GetRegisterAnalytics(topIndustries, currentOnly)
			if err != nil {
				return nil, err
			}
			out := &shortsv1alpha1.GetPoliticianAnalyticsResponse{
				IndustriesOmitted: a.IndustriesOmitted,
				SourceLicence:     registerLicence,
			}
			if !a.AsAt.IsZero() {
				out.AsAt = timestamppb.New(a.AsAt)
			}
			for _, c := range a.Cells {
				out.Cells = append(out.Cells, &shortsv1alpha1.PartyIndustryCell{
					PartyAb: c.PartyAb, Industry: c.Industry,
					People: c.People, Companies: c.Companies,
				})
			}
			for _, i := range a.Industries {
				out.Industries = append(out.Industries, &shortsv1alpha1.IndustryTotal{
					Industry: i.Industry, People: i.People, Companies: i.Companies,
				})
			}
			for _, p := range a.Parties {
				out.Parties = append(out.Parties, &shortsv1alpha1.PartyTotal{
					PartyAb: p.PartyAb, People: p.People,
				})
			}
			for _, st := range a.States {
				out.States = append(out.States, &shortsv1alpha1.StateTotal{
					StateCode: st.StateCode, People: st.People, Companies: st.Companies,
				})
			}
			return out, nil
		})
	if err != nil {
		s.logger.Errorf("database error in GetPoliticianAnalytics: %v", err)
		return nil, connect.NewError(connect.CodeInternal, fmt.Errorf("failed to build register analytics"))
	}
	return connect.NewResponse(cached.(*shortsv1alpha1.GetPoliticianAnalyticsResponse)), nil
}

// isNoRows distinguishes "this politician does not exist" (a 404) from a real
// database failure (a 500).
func isNoRows(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

func max32(a, b int32) int32 {
	if a > b {
		return a
	}
	return b
}
