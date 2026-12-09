// Package lobbyistregister reads the Australian Government Register of Lobbyists.
package lobbyistregister

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
)

const ClientsURL = "https://api.lobbyists.ag.gov.au/search/clients"

type ClientRow struct {
	ClientName, ClientABN, RegistrantName, RegistrantABN string
}

type entity struct {
	DisplayName    string
	ABN            string
	IsDeregistered bool
}

type clientEntry struct {
	entity
	Organisation entity
}

type page struct {
	PageNumber   int
	Count        int
	TotalRecords int
	PagingCookie *string
	ResultSet    []clientEntry
}

var nonDigits = regexp.MustCompile("[^0-9]")

func normalizedABN(s string) string {
	digits := nonDigits.ReplaceAllString(s, "")
	if len(digits) == 11 {
		return digits
	}
	return ""
}

// Clients reads the same pages as the public client directory. The register's
// hasMoreRecords flag is false even on its first page. Its UI uses the total,
// page number and count instead. Discard incomplete snapshots on any error.
func Clients(ctx context.Context) ([]ClientRow, error) {
	ctx, cancel := context.WithTimeout(ctx, 8*time.Minute)
	defer cancel()
	client := &http.Client{Timeout: 40 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return clients(ctx, client, ClientsURL, 100)
}

func clients(ctx context.Context, client *http.Client, endpoint string, size int) ([]ClientRow, error) {
	var rows []ClientRow
	var cookie *string
	total := 0
	for n := 1; ; n++ {
		p, err := fetchPage(ctx, client, endpoint, size, n, cookie)
		if err != nil {
			return nil, fmt.Errorf("read public register page %d: %w", n, err)
		}
		if n == 1 {
			total = p.TotalRecords
		}
		if total <= 0 || total > 100000 || total != p.TotalRecords || p.PageNumber != n || p.Count != size || len(p.ResultSet) != min(size, total-(n-1)*size) {
			return nil, fmt.Errorf("incomplete public register on page %d (total %d)", n, p.TotalRecords)
		}
		for _, r := range p.ResultSet {
			if r.IsDeregistered || r.Organisation.IsDeregistered {
				continue
			}
			name, firm := strings.TrimSpace(r.DisplayName), strings.TrimSpace(r.Organisation.DisplayName)
			if name == "" || firm == "" {
				return nil, fmt.Errorf("missing client or organisation name on page %d", n)
			}
			rows = append(rows, ClientRow{ClientName: name, ClientABN: normalizedABN(r.ABN), RegistrantName: firm, RegistrantABN: normalizedABN(r.Organisation.ABN)})
		}
		if n*size >= total {
			return rows, nil
		}
		cookie = p.PagingCookie
	}
}

func fetchPage(ctx context.Context, client *http.Client, endpoint string, size, number int, cookie *string) (page, error) {
	body, err := json.Marshal(map[string]any{"entity": "client", "query": "", "pageNumber": number, "pagingCookie": cookie, "count": size, "sortCriteria": map[string]any{"fieldName": "name", "sortOrder": 0}, "isDeregistered": false})
	if err != nil {
		return page{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return page{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "shorted-influence/1.0 (+https://shorted.com.au)")
	res, err := client.Do(req)
	if err != nil {
		return page{}, err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return page{}, fmt.Errorf("HTTP %d", res.StatusCode)
	}
	const maxPageBytes = 2 << 20
	data, err := io.ReadAll(io.LimitReader(res.Body, maxPageBytes+1))
	if err != nil {
		return page{}, err
	}
	if len(data) > maxPageBytes {
		return page{}, fmt.Errorf("page exceeds %d bytes", maxPageBytes)
	}
	var p page
	err = json.Unmarshal(data, &p)
	return p, err
}
