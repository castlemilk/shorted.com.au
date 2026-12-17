package influence

// APH Parliamentary Handbook ministry, shadow ministry, and committee
// appointments — `shorted influence -mode register-appointments`.
//
// Joins directly on `politicians.aph_phid` (populated by `-mode register-handbook`
// and `-mode register-senators`) against the official APH Handbook OData feeds:
//   - https://handbookapi.aph.gov.au/api/ministryrecords
//   - https://handbookapi.aph.gov.au/api/committeerecords
//
// LICENCE & EDITORIAL POSTURE (docs/feature/politicians/data-sources.md):
//   - aph.gov.au is CC BY-NC-ND 4.0. Only structured facts are extracted; every
//     portfolio/committee title and role is stored VERBATIM as the atom APH
//     publishes (outer whitespace trimmed only; never rewritten into prose).
//   - Every HTTP request sends an honest, contactable Shorted User-Agent.
//   - A 403 or 5xx is a signal, never an obstacle to route around: the client
//     fails cleanly without header spoofing or block evasion.
//   - Editorial Rule 5: zero magnitude, value, or financial columns.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	handbookMinistryRecordsURL  = "https://handbookapi.aph.gov.au/api/ministryrecords"
	handbookCommitteeRecordsURL = "https://handbookapi.aph.gov.au/api/committeerecords"

	appointmentsSource        = "aph-parliamentary-handbook"
	appointmentsSourceLicence = "cc-by-nc-nd-4.0-facts-only"
	appointmentsUserAgent     = "shorted-register/1.0 (+https://shorted.com.au; parliamentary handbook)"
	appointmentsBatchSize     = 1000
	appointmentsMaxPages      = 50
)

const (
	AppointmentKindMinistry       = "ministry"
	AppointmentKindShadowMinistry = "shadow_ministry"
	AppointmentKindCommittee      = "committee"
)

// errAppointmentsSourceUnavailable is returned when APH Handbook OData responds
// with HTTP 403, 429, or 5xx. Callers must treat this as an availability signal
// and never retry with evasive headers.
var errAppointmentsSourceUnavailable = errors.New("aph handbook appointments source unavailable")

// APHMinistryRecord models one row from handbookapi.aph.gov.au/api/ministryrecords.
// Multiple tag aliases handle minor field-name differences across OData versions
// without ever mutating the underlying verbatim strings.
type APHMinistryRecord struct {
	PHID            string `json:"PHID"`
	Title           string `json:"Title"`
	Portfolio       string `json:"Portfolio"`
	PortfolioName   string `json:"PortfolioName"`
	MinistryName    string `json:"MinistryName"`
	Office          string `json:"Office"`
	Role            string `json:"Role"`
	Position        string `json:"Position"`
	Capacity        string `json:"Capacity"`
	Category        string `json:"Category"`
	MinistryType    string `json:"MinistryType"`
	AppointmentType string `json:"AppointmentType"`
	Shadow          *bool  `json:"Shadow"`
	IsShadow        *bool  `json:"IsShadow"`
	DateStart       string `json:"DateStart"`
	StartDate       string `json:"StartDate"`
	DateEnd         string `json:"DateEnd"`
	EndDate         string `json:"EndDate"`
	IsCurrent       *bool  `json:"IsCurrent"`
}

// APHCommitteeRecord models one row from handbookapi.aph.gov.au/api/committeerecords.
type APHCommitteeRecord struct {
	PHID          string `json:"PHID"`
	CommitteeName string `json:"CommitteeName"`
	Title         string `json:"Title"`
	Name          string `json:"Name"`
	Role          string `json:"Role"`
	Capacity      string `json:"Capacity"`
	Position      string `json:"Position"`
	DateStart     string `json:"DateStart"`
	StartDate     string `json:"StartDate"`
	DateEnd       string `json:"DateEnd"`
	EndDate       string `json:"EndDate"`
	IsCurrent     *bool  `json:"IsCurrent"`
}

// APHAppointmentRecord is the normalized, verbatim-atom record extracted from
// either the ministry or committee OData endpoint before PHID resolution.
type APHAppointmentRecord struct {
	PHID            string
	AppointmentKind string
	Title           string
	Role            string
	StartDate       *time.Time
	EndDate         *time.Time
	IsCurrent       bool
	SourceURL       string
}

// PoliticianAppointmentRow is one resolved row ready for idempotent upsert into
// public.politician_appointments.
type PoliticianAppointmentRow struct {
	PoliticianID    string
	APHPHID         string
	AppointmentKind string
	Title           string
	Role            string
	StartDate       *time.Time
	EndDate         *time.Time
	IsCurrent       bool
	Source          string
	SourceLicence   string
	SourceURL       string
}

// NaturalKey returns the deterministic conflict key matching
// idx_politician_appointments_natural_key:
// (politician_id, appointment_kind, title, role, COALESCE(start_date, '0001-01-01')).
func (r PoliticianAppointmentRow) NaturalKey() string {
	startKey := "0001-01-01"
	if r.StartDate != nil {
		startKey = r.StartDate.UTC().Format("2006-01-02")
	}
	return r.PoliticianID + "\x00" + r.AppointmentKind + "\x00" + r.Title + "\x00" + r.Role + "\x00" + startKey
}

type handbookAppointmentsClient struct {
	httpClient   *http.Client
	ministryURL  string
	committeeURL string
	userAgent    string
}

func newHandbookAppointmentsClient() *handbookAppointmentsClient {
	return &handbookAppointmentsClient{
		httpClient:   &http.Client{Timeout: 180 * time.Second},
		ministryURL:  handbookMinistryRecordsURL,
		committeeURL: handbookCommitteeRecordsURL,
		userAgent:    appointmentsUserAgent,
	}
}

// fetchODataPages fetches either an OData {"value": [...], "@odata.nextLink": ...}
// payload or a bare JSON array from endpoint, identifying Shorted via User-Agent
// and failing cleanly on 403/429/5xx without evasion.
func fetchODataPages[T any](ctx context.Context, client *http.Client, endpoint, userAgent string) ([]T, error) {
	if client == nil {
		client = &http.Client{Timeout: 180 * time.Second}
	}
	var all []T
	nextURL := endpoint
	seen := map[string]bool{}

	for page := 0; nextURL != "" && page < appointmentsMaxPages; page++ {
		if seen[nextURL] {
			break
		}
		seen[nextURL] = true

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, nextURL, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", userAgent)
		req.Header.Set("Accept", "application/json")

		resp, err := client.Do(req)
		if err != nil {
			return nil, fmt.Errorf("aph handbook fetch %s: %w", nextURL, err)
		}
		body, readErr := readAllLimited(resp)
		_ = resp.Body.Close()

		if resp.StatusCode == http.StatusForbidden ||
			resp.StatusCode == http.StatusTooManyRequests ||
			resp.StatusCode >= 500 {
			return nil, fmt.Errorf("%w: %s returned HTTP %d", errAppointmentsSourceUnavailable, nextURL, resp.StatusCode)
		}
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("aph handbook %s returned HTTP %d", nextURL, resp.StatusCode)
		}
		if readErr != nil {
			return nil, fmt.Errorf("aph handbook read %s: %w", nextURL, readErr)
		}

		items, link, err := decodeODataPage[T](body)
		if err != nil {
			return nil, fmt.Errorf("aph handbook decode %s: %w", nextURL, err)
		}
		all = append(all, items...)

		if link == "" {
			break
		}
		resolved, err := resolveNextLink(nextURL, link)
		if err != nil {
			return nil, fmt.Errorf("aph handbook nextLink %q: %w", link, err)
		}
		nextURL = resolved
	}
	return all, nil
}

func decodeODataPage[T any](body []byte) ([]T, string, error) {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return nil, "", fmt.Errorf("empty response body")
	}
	if strings.HasPrefix(trimmed, "[") {
		var bare []T
		if err := json.Unmarshal(body, &bare); err != nil {
			return nil, "", err
		}
		return bare, "", nil
	}
	var envelope struct {
		Value    []T    `json:"value"`
		NextLink string `json:"@odata.nextLink"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		return nil, "", err
	}
	if envelope.Value == nil {
		return nil, "", fmt.Errorf("expected OData object with value array or JSON array")
	}
	return envelope.Value, strings.TrimSpace(envelope.NextLink), nil
}

func resolveNextLink(baseRaw, nextRaw string) (string, error) {
	base, err := url.Parse(baseRaw)
	if err != nil {
		return "", err
	}
	next, err := url.Parse(nextRaw)
	if err != nil {
		return "", err
	}
	return base.ResolveReference(next).String(), nil
}

func (c *handbookAppointmentsClient) fetchAll(ctx context.Context) ([]APHAppointmentRecord, int, int, error) {
	ministryRaw, err := fetchODataPages[APHMinistryRecord](ctx, c.httpClient, c.ministryURL, c.userAgent)
	if err != nil {
		return nil, 0, 0, fmt.Errorf("fetch ministryrecords: %w", err)
	}
	committeeRaw, err := fetchODataPages[APHCommitteeRecord](ctx, c.httpClient, c.committeeURL, c.userAgent)
	if err != nil {
		return nil, len(ministryRaw), 0, fmt.Errorf("fetch committeerecords: %w", err)
	}

	out := make([]APHAppointmentRecord, 0, len(ministryRaw)+len(committeeRaw))
	for _, m := range ministryRaw {
		if rec, ok := convertMinistryRecord(m, c.ministryURL); ok {
			out = append(out, rec)
		}
	}
	for _, cm := range committeeRaw {
		if rec, ok := convertCommitteeRecord(cm, c.committeeURL); ok {
			out = append(out, rec)
		}
	}
	return out, len(ministryRaw), len(committeeRaw), nil
}

// firstNonBlank trims outer whitespace ONLY so internal formatting, casing, and
// punctuation from APH remain verbatim atoms (CC BY-NC-ND 4.0 ND posture).
func firstNonBlank(vals ...string) string {
	for _, v := range vals {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}

// parseAppointmentDate parses APH Handbook OData dates ("2022-05-23",
// "2022-05-23T00:00:00Z", "2022-05-23T00:00:00+10:00", "23/05/2022") and
// returns nil for blank values or APH's literal ongoing sentinel "1900-01-01".
func parseAppointmentDate(raw string) *time.Time {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil
	}
	// Strip time suffix on ISO-8601 timestamps before checking the ongoing sentinel.
	if len(s) >= 10 && s[4] == '-' && s[7] == '-' {
		prefix := s[:10]
		if prefix == handbookOngoingDate {
			return nil
		}
		if t, err := time.Parse("2006-01-02", prefix); err == nil {
			u := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
			return &u
		}
	}
	for _, layout := range []string{"2/01/2006", "02/01/2006", "2/1/2006", "2 Jan 2006", "02 Jan 2006"} {
		if t, err := time.ParseInLocation(layout, s, time.UTC); err == nil {
			if t.Format("2006-01-02") == handbookOngoingDate {
				return nil
			}
			u := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
			return &u
		}
	}
	return nil
}

func classifyMinistryKind(m APHMinistryRecord, title, role string) string {
	if m.IsShadow != nil && *m.IsShadow {
		return AppointmentKindShadowMinistry
	}
	if m.Shadow != nil && *m.Shadow {
		return AppointmentKindShadowMinistry
	}
	for _, probe := range []string{m.Category, m.MinistryType, m.AppointmentType, role, title} {
		if strings.Contains(strings.ToLower(probe), "shadow") {
			return AppointmentKindShadowMinistry
		}
	}
	return AppointmentKindMinistry
}

func resolveAppointmentCurrent(endDate *time.Time, explicitCurrent *bool) bool {
	if endDate != nil {
		return false
	}
	if explicitCurrent != nil {
		return *explicitCurrent
	}
	return true
}

func appointmentSourceURL(baseURL, phid string) string {
	if baseURL == "" || phid == "" {
		return baseURL
	}
	return baseURL + "?$filter=PHID%20eq%20'" + url.QueryEscape(phid) + "'"
}

func convertMinistryRecord(m APHMinistryRecord, baseURL string) (APHAppointmentRecord, bool) {
	phid := strings.TrimSpace(m.PHID)
	title := firstNonBlank(m.Title, m.Portfolio, m.PortfolioName, m.Office, m.MinistryName)
	if phid == "" || title == "" {
		return APHAppointmentRecord{}, false
	}
	role := firstNonBlank(m.Role, m.Position, m.Capacity)
	startDate := parseAppointmentDate(firstNonBlank(m.DateStart, m.StartDate))
	endDate := parseAppointmentDate(firstNonBlank(m.DateEnd, m.EndDate))

	return APHAppointmentRecord{
		PHID:            phid,
		AppointmentKind: classifyMinistryKind(m, title, role),
		Title:           title,
		Role:            role,
		StartDate:       startDate,
		EndDate:         endDate,
		IsCurrent:       resolveAppointmentCurrent(endDate, m.IsCurrent),
		SourceURL:       appointmentSourceURL(baseURL, phid),
	}, true
}

func convertCommitteeRecord(c APHCommitteeRecord, baseURL string) (APHAppointmentRecord, bool) {
	phid := strings.TrimSpace(c.PHID)
	title := firstNonBlank(c.CommitteeName, c.Title, c.Name)
	if phid == "" || title == "" {
		return APHAppointmentRecord{}, false
	}
	role := firstNonBlank(c.Role, c.Capacity, c.Position)
	startDate := parseAppointmentDate(firstNonBlank(c.DateStart, c.StartDate))
	endDate := parseAppointmentDate(firstNonBlank(c.DateEnd, c.EndDate))

	return APHAppointmentRecord{
		PHID:            phid,
		AppointmentKind: AppointmentKindCommittee,
		Title:           title,
		Role:            role,
		StartDate:       startDate,
		EndDate:         endDate,
		IsCurrent:       resolveAppointmentCurrent(endDate, c.IsCurrent),
		SourceURL:       appointmentSourceURL(baseURL, phid),
	}, true
}

// mapAppointmentsToPoliticians resolves APH Handbook appointment records onto
// active politicians by exact PHID and deduplicates rows by the database's
// natural conflict key so a single batch never collides with itself.
func mapAppointmentsToPoliticians(
	phidToPoliticians map[string][]string,
	records []APHAppointmentRecord,
) ([]PoliticianAppointmentRow, int) {
	byKey := make(map[string]PoliticianAppointmentRow, len(records))
	order := make([]string, 0, len(records))
	unmatched := 0

	for _, rec := range records {
		politicianIDs := phidToPoliticians[rec.PHID]
		if len(politicianIDs) == 0 {
			unmatched++
			continue
		}
		for _, pid := range politicianIDs {
			row := PoliticianAppointmentRow{
				PoliticianID:    pid,
				APHPHID:         rec.PHID,
				AppointmentKind: rec.AppointmentKind,
				Title:           rec.Title,
				Role:            rec.Role,
				StartDate:       rec.StartDate,
				EndDate:         rec.EndDate,
				IsCurrent:       rec.IsCurrent,
				Source:          appointmentsSource,
				SourceLicence:   appointmentsSourceLicence,
				SourceURL:       rec.SourceURL,
			}
			key := row.NaturalKey()
			if existing, exists := byKey[key]; exists {
				byKey[key] = mergeDuplicateAppointment(existing, row)
				continue
			}
			byKey[key] = row
			order = append(order, key)
		}
	}

	sort.Strings(order)
	out := make([]PoliticianAppointmentRow, 0, len(order))
	for _, k := range order {
		out = append(out, byKey[k])
	}
	return out, unmatched
}

// mergeDuplicateAppointment deterministically reconciles duplicate records
// sharing the exact natural key within one feed snapshot (preferring a closed
// end_date if a newer record supersedes an earlier open one, or the later end
// date if both carry end dates).
func mergeDuplicateAppointment(a, b PoliticianAppointmentRow) PoliticianAppointmentRow {
	if a.EndDate == nil && b.EndDate != nil {
		return b
	}
	if a.EndDate != nil && b.EndDate != nil && b.EndDate.After(*a.EndDate) {
		return b
	}
	return a
}

func loadPoliticianPHIDMap(ctx context.Context, pool *pgxpool.Pool) (map[string][]string, error) {
	rows, err := pool.Query(ctx, `
		SELECT id::text, btrim(aph_phid)
		FROM politicians
		WHERE btrim(aph_phid) <> ''
		  AND merged_into_id IS NULL
		ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string][]string{}
	for rows.Next() {
		var id, phid string
		if err := rows.Scan(&id, &phid); err != nil {
			return nil, err
		}
		out[phid] = append(out[phid], id)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func upsertPoliticianAppointments(ctx context.Context, pool *pgxpool.Pool, rows []PoliticianAppointmentRow) (int, error) {
	if len(rows) == 0 {
		return 0, nil
	}

	const q = `
		INSERT INTO politician_appointments
			(politician_id, aph_phid, appointment_kind, title, role,
			 start_date, end_date, is_current, source, source_licence, source_url, fetched_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
		ON CONFLICT (politician_id, appointment_kind, title, role, COALESCE(start_date, DATE '0001-01-01'))
		DO UPDATE SET
			aph_phid       = EXCLUDED.aph_phid,
			end_date       = EXCLUDED.end_date,
			is_current     = EXCLUDED.is_current,
			source         = EXCLUDED.source,
			source_licence = EXCLUDED.source_licence,
			source_url     = EXCLUDED.source_url,
			fetched_at     = now()
		WHERE (politician_appointments.aph_phid,
		       politician_appointments.end_date,
		       politician_appointments.is_current,
		       politician_appointments.source,
		       politician_appointments.source_licence,
		       politician_appointments.source_url)
		      IS DISTINCT FROM
		      (EXCLUDED.aph_phid,
		       EXCLUDED.end_date,
		       EXCLUDED.is_current,
		       EXCLUDED.source,
		       EXCLUDED.source_licence,
		       EXCLUDED.source_url)`

	written := 0
	for start := 0; start < len(rows); start += appointmentsBatchSize {
		if err := ctx.Err(); err != nil {
			return written, err
		}
		end := min(start+appointmentsBatchSize, len(rows))
		chunk := rows[start:end]

		batch := &pgx.Batch{}
		for _, r := range chunk {
			batch.Queue(q,
				r.PoliticianID,
				r.APHPHID,
				r.AppointmentKind,
				r.Title,
				r.Role,
				r.StartDate,
				r.EndDate,
				r.IsCurrent,
				r.Source,
				r.SourceLicence,
				r.SourceURL,
			)
		}
		n, err := sendTaxBatch(ctx, pool, batch, len(chunk))
		written += n
		if err != nil {
			return written, fmt.Errorf("upsert politician_appointments batch at %d: %w", start, err)
		}
	}
	return written, nil
}

// runRegisterAppointments fetches ministry and committee records from the APH
// Parliamentary Handbook OData API, joins them on politicians.aph_phid, and
// idempotently upserts public.politician_appointments.
func runRegisterAppointments(ctx context.Context, pool *pgxpool.Pool, dryRun bool) (int, error) {
	phidMap, err := loadPoliticianPHIDMap(ctx, pool)
	if err != nil {
		return 0, fmt.Errorf("load politician PHIDs: %w", err)
	}
	client := newHandbookAppointmentsClient()
	records, ministryCount, committeeCount, err := client.fetchAll(ctx)
	if err != nil {
		return 0, err
	}
	rows, unmatched := mapAppointmentsToPoliticians(phidMap, records)
	log.Printf("[register-appointments] fetched %d ministry + %d committee records (%d valid); matched %d rows across %d keyed PHIDs (%d unmatched PHID records)",
		ministryCount, committeeCount, len(records), len(rows), len(phidMap), unmatched)

	if dryRun {
		log.Printf("[register-appointments] DRY RUN — %d appointment rows would be upserted (set REGISTER_DRY_RUN=false to persist)", len(rows))
		return len(rows), nil
	}
	return upsertPoliticianAppointments(ctx, pool, rows)
}
