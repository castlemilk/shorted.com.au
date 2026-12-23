package influence

import (
	"context"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
)

type appointmentsRoundTripFunc func(*http.Request) (*http.Response, error)

func (f appointmentsRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func jsonResponse(status int, body string) *http.Response {
	return &http.Response{
		StatusCode: status,
		Header:     http.Header{"Content-Type": []string{"application/json"}},
		Body:       io.NopCloser(strings.NewReader(body)),
	}
}

func TestAphAppointmentsFetchAndConvertOData(t *testing.T) {
	var seenUAs []string

	httpClient := &http.Client{
		Transport: appointmentsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			seenUAs = append(seenUAs, r.Header.Get("User-Agent"))
			switch r.URL.Path {
			case "/api/ministryrecords":
				if r.URL.Query().Get("page") == "2" {
					return jsonResponse(http.StatusOK, `{
						"value": [
							{
								"PHID": "PH-200",
								"Portfolio": "Shadow Minister for Energy & Climate Change",
								"Position": "Shadow Minister",
								"Category": "Shadow Ministry",
								"DateStart": "2022-06-05",
								"DateEnd": "2025-05-03"
							}
						]
					}`), nil
				}
				return jsonResponse(http.StatusOK, `{
					"value": [
						{
							"PHID": "PH-100",
							"Title": "Treasurer",
							"Role": "Minister",
							"Category": "Cabinet",
							"DateStart": "2022-05-23T00:00:00Z",
							"DateEnd": "1900-01-01"
						},
						{
							"PHID": "PH-100",
							"Portfolio": "  Minister for Climate Change and Energy  ",
							"Role": "Assistant Minister",
							"DateStart": "2019-05-29",
							"DateEnd": "2022-05-23"
						},
						{
							"PHID": "",
							"Title": "Missing PHID Should Be Skipped"
						}
					],
					"@odata.nextLink": "/api/ministryrecords?page=2"
				}`), nil
			case "/api/committeerecords":
				// Bare array form is also accepted by APH OData endpoints.
				return jsonResponse(http.StatusOK, `[
					{
						"PHID": "PH-100",
						"CommitteeName": "House of Representatives Standing Committee on Economics",
						"Capacity": "Chair",
						"DateStart": "2022-07-26",
						"DateEnd": ""
					},
					{
						"PHID": "PH-999",
						"CommitteeName": "Joint Committee of Public Accounts and Audit",
						"Role": "Deputy Chair",
						"DateStart": "2022-07-26",
						"DateEnd": "2024-02-01"
					}
				]`), nil
			default:
				return jsonResponse(http.StatusNotFound, `{"error":"not found"}`), nil
			}
		}),
	}

	client := &handbookAppointmentsClient{
		httpClient:   httpClient,
		ministryURL:  "https://handbookapi.aph.gov.au/api/ministryrecords",
		committeeURL: "https://handbookapi.aph.gov.au/api/committeerecords",
		userAgent:    appointmentsUserAgent,
	}

	records, ministryCount, committeeCount, err := client.fetchAll(context.Background())
	if err != nil {
		t.Fatalf("fetchAll: %v", err)
	}
	if ministryCount != 4 || committeeCount != 2 {
		t.Fatalf("raw counts = (%d, %d), want (4, 2)", ministryCount, committeeCount)
	}
	if len(records) != 5 {
		t.Fatalf("valid records = %d, want 5: %+v", len(records), records)
	}

	for _, ua := range seenUAs {
		if !strings.Contains(ua, "shorted") {
			t.Errorf("request User-Agent %q must honestly identify Shorted", ua)
		}
	}

	phidMap := map[string][]string{
		"PH-100": {"11111111-1111-1111-1111-111111111111"},
		"PH-200": {"22222222-2222-2222-2222-222222222222"},
	}
	rows, unmatched := mapAppointmentsToPoliticians(phidMap, records)
	if unmatched != 1 {
		t.Fatalf("unmatched = %d, want 1 (PH-999)", unmatched)
	}
	if len(rows) != 4 {
		t.Fatalf("resolved rows = %d, want 4: %+v", len(rows), rows)
	}

	byKindTitle := map[string]PoliticianAppointmentRow{}
	for _, r := range rows {
		byKindTitle[r.AppointmentKind+"|"+r.Title] = r
		if r.Source != appointmentsSource {
			t.Errorf("source = %q, want %q", r.Source, appointmentsSource)
		}
		if r.SourceLicence != appointmentsSourceLicence {
			t.Errorf("source_licence = %q, want %q", r.SourceLicence, appointmentsSourceLicence)
		}
	}

	// 1. Ongoing ministry with APH's literal 1900-01-01 end sentinel -> nil EndDate, IsCurrent=true.
	treasurer, ok := byKindTitle["ministry|Treasurer"]
	if !ok {
		t.Fatalf("missing ministry|Treasurer in %+v", byKindTitle)
	}
	if treasurer.StartDate == nil || treasurer.StartDate.Format("2006-01-02") != "2022-05-23" {
		t.Errorf("Treasurer start_date = %v, want 2022-05-23", treasurer.StartDate)
	}
	if treasurer.EndDate != nil {
		t.Errorf("Treasurer end_date = %v, want nil (1900-01-01 ongoing sentinel)", treasurer.EndDate)
	}
	if !treasurer.IsCurrent {
		t.Error("Treasurer IsCurrent = false, want true")
	}

	// 2. Verbatim title preservation (outer whitespace trimmed only, exact casing/punctuation kept).
	climate, ok := byKindTitle["ministry|Minister for Climate Change and Energy"]
	if !ok {
		t.Fatalf("missing verbatim ministry title in %+v", byKindTitle)
	}
	if climate.IsCurrent || climate.EndDate == nil || climate.EndDate.Format("2006-01-02") != "2022-05-23" {
		t.Errorf("historical ministry end/current = (%v, %v), want (2022-05-23, false)", climate.EndDate, climate.IsCurrent)
	}

	// 3. Shadow ministry classification & verbatim preservation ("&" kept verbatim).
	shadow, ok := byKindTitle["shadow_ministry|Shadow Minister for Energy & Climate Change"]
	if !ok {
		t.Fatalf("missing shadow_ministry row in %+v", byKindTitle)
	}
	if shadow.Role != "Shadow Minister" {
		t.Errorf("shadow role = %q, want Shadow Minister", shadow.Role)
	}
	if shadow.IsCurrent {
		t.Error("ended shadow ministry should have IsCurrent=false")
	}

	// 4. Committee appointment.
	committee, ok := byKindTitle["committee|House of Representatives Standing Committee on Economics"]
	if !ok {
		t.Fatalf("missing committee row in %+v", byKindTitle)
	}
	if committee.Role != "Chair" || !committee.IsCurrent || committee.EndDate != nil {
		t.Errorf("committee row = %+v, want Chair/current/nil end_date", committee)
	}
}

func TestAphAppointmentsFailsCleanlyOn403And5xx(t *testing.T) {
	for _, code := range []int{http.StatusForbidden, http.StatusServiceUnavailable, http.StatusInternalServerError} {
		t.Run(http.StatusText(code), func(t *testing.T) {
			attempts := 0
			httpClient := &http.Client{
				Transport: appointmentsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
					attempts++
					return jsonResponse(code, `{"error":"blocked"}`), nil
				}),
			}

			client := &handbookAppointmentsClient{
				httpClient:   httpClient,
				ministryURL:  "https://handbookapi.aph.gov.au/api/ministryrecords",
				committeeURL: "https://handbookapi.aph.gov.au/api/committeerecords",
				userAgent:    appointmentsUserAgent,
			}
			_, _, _, err := client.fetchAll(context.Background())
			if err == nil {
				t.Fatalf("expected error on HTTP %d", code)
			}
			if !errors.Is(err, errAppointmentsSourceUnavailable) {
				t.Errorf("error = %v, want wrapped errAppointmentsSourceUnavailable", err)
			}
			if attempts != 1 {
				t.Errorf("attempts = %d, want 1 (must fail cleanly without evasion retries)", attempts)
			}
		})
	}
}

func TestAphAppointmentsModeWiringIsOperatorOnly(t *testing.T) {
	src := aecJobSource(t)
	cases := modeSwitchCases(t, src)
	body, ok := cases["register-appointments"]
	if !ok {
		t.Fatal(`-mode register-appointments is not wired in job.go`)
	}
	if !strings.Contains(body, "runRegisterAppointmentsMode") {
		t.Errorf("register-appointments case does not invoke runRegisterAppointmentsMode: %q", body)
	}
	if strings.Count(src, "register-appointments") < 3 {
		t.Error("register-appointments is missing from -mode flag usage or unknown-mode error")
	}
	modeSrc, err := os.ReadFile("aph_mode.go")
	if err != nil {
		t.Fatalf("read aph_mode.go: %v", err)
	}
	if !strings.Contains(string(modeSrc), "runRegisterAppointments(ctx, pool, registerDryRun())") {
		t.Error("register-appointments must honour REGISTER_DRY_RUN")
	}
}

func TestAphAppointmentsIdempotentNaturalKeyAndDeduplication(t *testing.T) {
	start := parseAppointmentDate("2022-05-23")
	end := parseAppointmentDate("2025-05-03")

	phidMap := map[string][]string{
		"PH-100": {"11111111-1111-1111-1111-111111111111"},
	}

	records := []APHAppointmentRecord{
		{
			PHID:            "PH-100",
			AppointmentKind: AppointmentKindMinistry,
			Title:           "Minister for Health and Aged Care",
			Role:            "Minister",
			StartDate:       start,
			EndDate:         nil,
			IsCurrent:       true,
		},
		// Same natural key appearing later in the snapshot with a closed end_date.
		{
			PHID:            "PH-100",
			AppointmentKind: AppointmentKindMinistry,
			Title:           "Minister for Health and Aged Care",
			Role:            "Minister",
			StartDate:       start,
			EndDate:         end,
			IsCurrent:       false,
		},
		// Nil start_date coalesces to 0001-01-01 in NaturalKey.
		{
			PHID:            "PH-100",
			AppointmentKind: AppointmentKindCommittee,
			Title:           "Joint Standing Committee on Trade and Investment Growth",
			Role:            "Member",
			StartDate:       nil,
			EndDate:         nil,
			IsCurrent:       true,
		},
	}

	rows, unmatched := mapAppointmentsToPoliticians(phidMap, records)
	if unmatched != 0 {
		t.Fatalf("unmatched = %d, want 0", unmatched)
	}
	if len(rows) != 2 {
		t.Fatalf("deduplicated rows = %d, want 2", len(rows))
	}

	var foundMinistry, foundCommittee bool
	for _, r := range rows {
		switch r.AppointmentKind {
		case AppointmentKindMinistry:
			foundMinistry = true
			if r.EndDate == nil || r.EndDate.Format("2006-01-02") != "2025-05-03" || r.IsCurrent {
				t.Errorf("expected closed duplicate to win merge, got %+v", r)
			}
			if !strings.HasSuffix(r.NaturalKey(), "\x002022-05-23") {
				t.Errorf("unexpected natural key %q", r.NaturalKey())
			}
		case AppointmentKindCommittee:
			foundCommittee = true
			if !strings.HasSuffix(r.NaturalKey(), "\x000001-01-01") {
				t.Errorf("nil start_date natural key %q must coalesce to 0001-01-01", r.NaturalKey())
			}
		}
	}
	if !foundMinistry || !foundCommittee {
		t.Fatalf("expected both ministry and committee rows, got %+v", rows)
	}
}

func TestAphAppointmentsDateParsing(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"2022-05-23", "2022-05-23"},
		{"2022-05-23T00:00:00Z", "2022-05-23"},
		{"2022-05-23T10:30:00+10:00", "2022-05-23"},
		{"23/05/2022", "2022-05-23"},
		{"23 May 2022", "2022-05-23"},
		{"1900-01-01", ""},
		{"1900-01-01T00:00:00Z", ""},
		{"0001-01-01", ""},
		{"0001-01-01T00:00:00Z", ""},
		{"", ""},
		{"not-a-date", ""},
	}
	for _, tc := range cases {
		got := parseAppointmentDate(tc.in)
		if tc.want == "" {
			if got != nil {
				t.Errorf("parseAppointmentDate(%q) = %v, want nil", tc.in, got)
			}
			continue
		}
		if got == nil || got.Format("2006-01-02") != tc.want {
			t.Errorf("parseAppointmentDate(%q) = %v, want %s", tc.in, got, tc.want)
		}
	}
}

func TestAphAppointmentsLiveWadsworthODataSchema(t *testing.T) {
	httpClient := &http.Client{
		Transport: appointmentsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
			switch r.URL.Path {
			case "/api/ministryrecords":
				return jsonResponse(http.StatusOK, `{
					"value": [
						{
							"MID": 75,
							"PHID": "R36",
							"Role": "Prime Minister",
							"Prep": "",
							"Entity": "",
							"Ministry": "Albanese Ministry (2nd)",
							"RDateStart": "2022-05-23",
							"RDateEnd": ""
						},
						{
							"MID": 75,
							"PHID": "13050",
							"Role": "Minister",
							"Prep": "for",
							"Entity": "International Development",
							"Ministry": "Albanese Ministry (2nd)",
							"RDateStart": "2025-05-13",
							"RDateEnd": ""
						}
					]
				}`), nil
			case "/api/shadowministryrecords":
				return jsonResponse(http.StatusOK, `{
					"value": [
						{
							"SMID": 47,
							"PHID": "F4P",
							"Role": "Leader",
							"Prep": "of the",
							"Entity": "Opposition",
							"Ministry": "Opposition Shadow Ministry",
							"RDateStart": "2022-05-30",
							"RDateEnd": "2025-05-03"
						}
					]
				}`), nil
			case "/api/committees":
				return jsonResponse(http.StatusOK, `{
					"value": [
						{
							"CID": "CH1",
							"CommitteeName": "Historic 1901 Committee",
							"Current": false,
							"ParliamentList": [1, 2]
						},
						{
							"CID": "CH106",
							"CommitteeName": "Climate Change, Energy, Environment and Water",
							"Current": true,
							"ParliamentList": [47, 48]
						}
					]
				}`), nil
			case "/api/committeemembers/CH106":
				return jsonResponse(http.StatusOK, `{
					"value": [
						{
							"CID": "CH106",
							"PHID": "13050",
							"MemberTypes": "Chair",
							"ServiceStartDate": "2022-07-28T00:00:00+10:00",
							"ServiceEndDate": "0001-01-01T00:00:00Z"
						}
					]
				}`), nil
			default:
				return jsonResponse(http.StatusNotFound, `{"error":"not found"}`), nil
			}
		}),
	}

	client := &handbookAppointmentsClient{
		httpClient:          httpClient,
		ministryURL:         "https://handbookapi.aph.gov.au/api/ministryrecords",
		shadowMinistryURL:   "https://handbookapi.aph.gov.au/api/shadowministryrecords",
		committeesURL:       "https://handbookapi.aph.gov.au/api/committees",
		committeeMembersURL: "https://handbookapi.aph.gov.au/api/committeemembers",
		userAgent:           appointmentsUserAgent,
	}

	records, ministryCount, committeeCount, err := client.fetchAll(context.Background())
	if err != nil {
		t.Fatalf("fetchAll: %v", err)
	}
	if ministryCount != 3 || committeeCount != 1 {
		t.Fatalf("counts = (%d, %d), want (3, 1)", ministryCount, committeeCount)
	}
	if len(records) != 4 {
		t.Fatalf("len(records) = %d, want 4: %+v", len(records), records)
	}

	byKey := map[string]APHAppointmentRecord{}
	for _, r := range records {
		byKey[r.AppointmentKind+"|"+r.PHID+"|"+r.Title] = r
	}
	if pm, ok := byKey["ministry|R36|Prime Minister"]; !ok || !pm.IsCurrent || pm.StartDate == nil || pm.StartDate.Format("2006-01-02") != "2022-05-23" {
		t.Errorf("unexpected PM record: %+v", pm)
	}
	if intl, ok := byKey["ministry|13050|International Development"]; !ok || intl.Role != "Minister" || !intl.IsCurrent {
		t.Errorf("unexpected ministry Entity record: %+v", intl)
	}
	if sh, ok := byKey["shadow_ministry|F4P|Opposition"]; !ok || sh.IsCurrent || sh.EndDate == nil || sh.EndDate.Format("2006-01-02") != "2025-05-03" {
		t.Errorf("unexpected shadow ministry record: %+v", sh)
	}
	if cm, ok := byKey["committee|13050|Climate Change, Energy, Environment and Water"]; !ok || cm.Role != "Chair" || !cm.IsCurrent || cm.EndDate != nil {
		t.Errorf("unexpected committee member record: %+v", cm)
	}
}
