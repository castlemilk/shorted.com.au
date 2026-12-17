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

// CommonwealthGrantItem represents one GrantConnect (CC-BY 4.0) Commonwealth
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
