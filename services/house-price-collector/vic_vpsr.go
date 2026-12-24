package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"

	"github.com/castlemilk/shorted.com.au/services/pkg/stealthhttp"
)

// DataVic publishes the annual workbook as a machine-readable CKAN resource.
const (
	vicCatalogueURL = "https://discover.data.vic.gov.au/api/3/action/package_show?id=victorian-property-sales-report-median-house-by-suburb-time-series"
	vicSource       = "vg_vic"
	vicLicence      = "CC-BY-4.0"
	xlsxAccept      = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream,*/*"
)

var (
	vicYearRe         = regexp.MustCompile(`^(?:19|20)\d{2}$`)
	vicNumRe          = regexp.MustCompile(`[0-9][0-9,]*`)
	vicWorkbookNameRe = regexp.MustCompile(`(?i)^houses-by-suburb-((?:19|20)\d{2})-((?:19|20)\d{2})\.xlsx$`)
)

func selectVICWorkbook(catalogue []byte) (string, error) {
	u, _, err := selectVICWorkbookMeta(catalogue)
	return u, err
}

// selectVICWorkbookMeta returns the latest official annual workbook URL and its
// year-end observation period (YYYY-12-31 UTC) from the DataVic CKAN catalogue.
func selectVICWorkbookMeta(catalogue []byte) (string, time.Time, error) {
	var response struct {
		Success bool
		Result  struct {
			Licence   string `json:"license_id"`
			Resources []struct{ URL string }
		}
	}
	if err := json.Unmarshal(catalogue, &response); err != nil {
		return "", time.Time{}, fmt.Errorf("decode DataVic catalogue: %w", err)
	}
	if !response.Success || response.Result.Licence != "cc-by" {
		return "", time.Time{}, fmt.Errorf("DataVic catalogue did not identify an available CC BY dataset")
	}
	var bestURL string
	bestEnd, bestStart := "", ""
	for _, resource := range response.Result.Resources {
		u, err := url.Parse(resource.URL)
		if err != nil || u.Scheme != "https" || u.Host != "www.land.vic.gov.au" || u.User != nil {
			continue
		}
		years := vicWorkbookNameRe.FindStringSubmatch(path.Base(u.Path))
		if years == nil || years[1] > years[2] {
			continue
		}
		if years[2] > bestEnd || (years[2] == bestEnd && years[1] > bestStart) {
			bestURL, bestEnd, bestStart = resource.URL, years[2], years[1]
		}
	}
	if bestURL == "" {
		return "", time.Time{}, fmt.Errorf("DataVic catalogue has no official annual house workbook")
	}
	endYear, err := strconv.Atoi(bestEnd)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("parse VIC workbook end year %q: %w", bestEnd, err)
	}
	return bestURL, time.Date(endYear, 12, 31, 0, 0, 0, 0, time.UTC), nil
}

func newVICHTTPClient() *http.Client {
	return &http.Client{
		Timeout:       45 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
	}
}

// isVICCurrent checks the public DataVic CKAN catalogue (JSON, no workbook download)
// and reports whether the persisted cursor is already at or beyond the latest
// published annual workbook period. When VIC_VPSR_FILE is set, it always returns
// false so the operator-supplied file is ingested.
func isVICCurrent(ctx context.Context, persistedPeriod *time.Time) (bool, string) {
	if strings.TrimSpace(os.Getenv("VIC_VPSR_FILE")) != "" {
		return false, ""
	}
	return checkVICCurrentWithClient(ctx, newVICHTTPClient(), persistedPeriod)
}

func checkVICCurrentWithClient(ctx context.Context, client *http.Client, persistedPeriod *time.Time) (bool, string) {
	if persistedPeriod == nil {
		return false, ""
	}
	catalogue, err := readVICResource(ctx, client, vicCatalogueURL, "application/json", 2<<20)
	if err != nil {
		return false, ""
	}
	_, publishedPeriod, err := selectVICWorkbookMeta(catalogue)
	if err != nil {
		return false, ""
	}
	if !persistedPeriod.Before(publishedPeriod) {
		return true, fmt.Sprintf("up to date at %s (DataVic latest %s)",
			persistedPeriod.UTC().Format("2006-01-02"),
			publishedPeriod.UTC().Format("2006-01-02"))
	}
	return false, ""
}

type vicFetchFunc func(ctx context.Context, resource, accept string) ([]byte, error)

// vicWorkbookRetryDelays are the backoff waits before attempts 2 and 3.
// land.vic.gov.au occasionally 403s or rate-limits; two spaced retries recover
// transient blocks without turning an outage into a hammer.
var vicWorkbookRetryDelays = []time.Duration{5 * time.Second, 15 * time.Second}

func ingestVICSuburbMedians(ctx context.Context) ([]Observation, error) {
	if localPath := strings.TrimSpace(os.Getenv("VIC_VPSR_FILE")); localPath != "" {
		data, err := os.ReadFile(localPath)
		if err != nil {
			return nil, fmt.Errorf("read VIC_VPSR_FILE %q: %w", localPath, err)
		}
		return parseVICSuburbMedians(data)
	}
	// land.vic.gov.au challenges Go's default TLS/HTTP fingerprint with 403.
	// stealthhttp's native engine sends browser-realistic TLS + headers and is
	// the same posture used by VIC LGPRF and NSW PSI (verified 200 from Omega-HA).
	client, err := stealthhttp.New(stealthhttp.WithTimeout(60 * time.Second))
	if err != nil {
		return nil, fmt.Errorf("DataVic native client init: %w", err)
	}
	return readVICSuburbMedians(ctx, func(ctx context.Context, resource, accept string) ([]byte, error) {
		data, _, err := client.FetchBytes(ctx, resource, accept)
		return data, err
	})
}

func readVICSuburbMedians(ctx context.Context, fetch vicFetchFunc) ([]Observation, error) {
	catalogue, err := fetch(ctx, vicCatalogueURL, "application/json")
	if err != nil {
		return nil, fmt.Errorf("DataVic catalogue: %w", err)
	}
	if len(catalogue) > 2<<20 {
		return nil, fmt.Errorf("DataVic catalogue exceeds %d bytes", 2<<20)
	}
	workbook, publishedPeriod, err := selectVICWorkbookMeta(catalogue)
	if err != nil {
		return nil, err
	}
	data, err := fetchVICWorkbookWithRetry(ctx, fetch, workbook)
	if err != nil {
		return nil, fmt.Errorf("DataVic annual workbook: %w", err)
	}
	obs, err := parseVICSuburbMedians(data)
	if err != nil {
		return nil, fmt.Errorf("DataVic annual workbook: %w", err)
	}
	latest := latestPeriod(obs)
	if latest == nil || latest.Before(publishedPeriod) {
		return nil, fmt.Errorf("DataVic annual workbook: latest period %s is before published %s",
			fmtPeriod(latest), publishedPeriod.Format("2006-01-02"))
	}
	return obs, nil
}

func fetchVICWorkbookWithRetry(ctx context.Context, fetch vicFetchFunc, workbookURL string) ([]byte, error) {
	delays := append([]time.Duration{0}, vicWorkbookRetryDelays...)
	var lastErr error
	for attempt, delay := range delays {
		if delay > 0 {
			log.Printf("[vg_vic] workbook fetch failed (%v); waiting %s before attempt %d/%d",
				lastErr, delay, attempt+1, len(delays))
			timer := time.NewTimer(delay)
			select {
			case <-ctx.Done():
				timer.Stop()
				return nil, ctx.Err()
			case <-timer.C:
			}
		}
		data, err := fetch(ctx, workbookURL, xlsxAccept)
		if err == nil {
			err = validateVICWorkbookBytes(data)
		}
		if err == nil {
			return data, nil
		}
		lastErr = err
	}
	return nil, lastErr
}

// validateVICWorkbookBytes refuses HTML challenge pages served with HTTP 200
// before they reach excelize, and caps the body at 32 MiB.
func validateVICWorkbookBytes(data []byte) error {
	const maxVICWorkbookBytes = 32 << 20
	if int64(len(data)) > maxVICWorkbookBytes {
		return fmt.Errorf("response exceeds %d bytes", maxVICWorkbookBytes)
	}
	if len(data) < 4 || data[0] != 'P' || data[1] != 'K' || data[2] != 3 || data[3] != 4 {
		return fmt.Errorf("response is not an xlsx zip archive (%d bytes)", len(data))
	}
	return nil
}

func readVICResource(ctx context.Context, client *http.Client, resource, accept string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, resource, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", accept)
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("response exceeds %d bytes", limit)
	}
	return data, nil
}

// parseVICSuburbMedians decodes the wide suburb×year sheet into annual median
// observations. Footnote markers (^, *) mark low-count medians as preliminary;
// "-" / blank cells are skipped.
func parseVICSuburbMedians(xlsxBytes []byte) ([]Observation, error) {
	f, err := excelize.OpenReader(bytes.NewReader(xlsxBytes))
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()

	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, fmt.Errorf("VIC xlsx: no sheets")
	}
	rows, err := f.GetRows(sheets[0])
	if err != nil {
		return nil, err
	}

	// Locate the header row (carries "Locality"/"Suburb") and map column→year.
	headerRow, localityCol := -1, -1
	yearCol := map[int]int{}
	for i, row := range rows {
		for j, cellVal := range row {
			if t := strings.TrimSpace(cellVal); strings.EqualFold(t, "Locality") || strings.EqualFold(t, "Suburb") {
				headerRow, localityCol = i, j
			}
		}
		if headerRow == i {
			for j, cellVal := range row {
				if vicYearRe.MatchString(strings.TrimSpace(cellVal)) {
					y, _ := strconv.Atoi(strings.TrimSpace(cellVal))
					yearCol[j] = y
				}
			}
			break
		}
	}
	if headerRow < 0 || localityCol < 0 || len(yearCol) == 0 {
		return nil, fmt.Errorf("VIC xlsx: header/year columns not found")
	}

	var obs []Observation
	for _, row := range rows[headerRow+1:] {
		if localityCol >= len(row) {
			continue
		}
		suburb := strings.TrimSpace(row[localityCol])
		if suburb == "" || vicYearRe.MatchString(suburb) {
			continue
		}
		regionCode := "SUBURB:VIC-" + strings.ToUpper(suburb)
		for col, year := range yearCol {
			if col >= len(row) {
				continue
			}
			raw := strings.TrimSpace(row[col])
			num := vicNumRe.FindString(raw)
			if num == "" {
				continue
			}
			val, err := strconv.ParseFloat(strings.ReplaceAll(num, ",", ""), 64)
			if err != nil || val <= 0 {
				continue
			}
			obs = append(obs, Observation{
				RegionCode: regionCode, RegionType: "suburb", RegionName: suburb, StateCode: "VIC",
				Measure: "median_price", DwellingType: "house",
				Period: time.Date(year, 12, 31, 0, 0, 0, 0, time.UTC), PeriodFreq: "A",
				Value: val, Unit: "AUD", IsPreliminary: strings.ContainsAny(raw, "^*"),
				Source: vicSource, SourceLicence: vicLicence,
			})
		}
	}
	return obs, nil
}
