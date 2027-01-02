package shorts

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/log"
	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

const (
	dataFreshnessAdminPath    = "/api/admin/data-freshness"
	dataFreshnessAdminTimeout = 15 * time.Second
)

// DataFreshnessDataset is one evaluated dataset row in GET /api/admin/data-freshness.
type DataFreshnessDataset struct {
	Dataset    string `json:"dataset"`
	Category   string `json:"category"`
	RowCount   int64  `json:"row_count"`
	LatestDate string `json:"latest_date"` // YYYY-MM-DD or "" when absent
	AgeDays    *int   `json:"age_days"`    // null when LatestDate is empty/unparseable
	SLADays    int    `json:"sla_days"`
	Optional   bool   `json:"optional"`
	Status     string `json:"status"` // ok | stale | critical | missing
}

// DataFreshnessAnomaly is one active data-integrity anomaly (count > 0).
type DataFreshnessAnomaly struct {
	Anomaly string `json:"anomaly"`
	Count   int64  `json:"count"`
	Sample  string `json:"sample"`
}

// DataFreshnessSummary summarizes counts across all evaluated datasets.
type DataFreshnessSummary struct {
	Total     int `json:"total"`
	OK        int `json:"ok"`
	Stale     int `json:"stale"`
	Critical  int `json:"critical"`
	Missing   int `json:"missing"`
	Anomalies int `json:"anomalies"`
}

// DataFreshnessReport is the JSON payload returned by GET /api/admin/data-freshness.
type DataFreshnessReport struct {
	GeneratedAt string                 `json:"generated_at"`
	Status      string                 `json:"status"` // healthy | degraded | critical
	Summary     DataFreshnessSummary   `json:"summary"`
	Datasets    []DataFreshnessDataset `json:"datasets"`
	Anomalies   []DataFreshnessAnomaly `json:"anomalies"`
}

// buildDataFreshnessReport evaluates raw Postgres freshness rows against SLAs
// as of now (UTC). Missing data stays distinct from zero (AgeDays is nil).
func buildDataFreshnessReport(snap *shortsstore.DataFreshnessSnapshot, now time.Time) DataFreshnessReport {
	nowUTC := now.UTC()
	today := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day(), 0, 0, 0, 0, time.UTC)

	report := DataFreshnessReport{
		GeneratedAt: nowUTC.Format(time.RFC3339),
		Status:      "healthy",
		Datasets:    make([]DataFreshnessDataset, 0, len(snap.Datasets)),
		Anomalies:   make([]DataFreshnessAnomaly, 0, len(snap.Anomalies)),
	}

	hasCritical := false
	hasDegraded := false

	for _, row := range snap.Datasets {
		item := DataFreshnessDataset{
			Dataset:    row.Dataset,
			Category:   row.Category,
			RowCount:   row.RowCount,
			LatestDate: row.LatestDate,
			SLADays:    row.SLADays,
			Optional:   row.Optional,
		}

		if row.LatestDate == "" || row.RowCount == 0 {
			if row.Optional {
				item.Status = "stale"
				report.Summary.Stale++
				hasDegraded = true
			} else {
				item.Status = "missing"
				report.Summary.Missing++
				hasCritical = true
			}
		} else if parsed, err := time.Parse("2006-01-02", row.LatestDate); err != nil {
			item.Status = "critical"
			report.Summary.Critical++
			hasCritical = true
		} else {
			age := max(int(today.Sub(parsed).Hours()/24), 0)
			item.AgeDays = &age
			switch {
			case row.SLADays > 0 && age > row.SLADays*2 && !row.Optional:
				item.Status = "critical"
				report.Summary.Critical++
				hasCritical = true
			case row.SLADays > 0 && age > row.SLADays:
				item.Status = "stale"
				report.Summary.Stale++
				hasDegraded = true
			default:
				item.Status = "ok"
				report.Summary.OK++
			}
		}

		report.Summary.Total++
		report.Datasets = append(report.Datasets, item)
	}

	for _, a := range snap.Anomalies {
		if a.Count <= 0 {
			continue
		}
		report.Anomalies = append(report.Anomalies, DataFreshnessAnomaly{
			Anomaly: a.Anomaly,
			Count:   a.Count,
			Sample:  a.Sample,
		})
		report.Summary.Anomalies++
		hasCritical = true
	}

	switch {
	case hasCritical:
		report.Status = "critical"
	case hasDegraded:
		report.Status = "degraded"
	default:
		report.Status = "healthy"
	}

	return report
}

// newDataFreshnessAdminHandler serves GET /api/admin/data-freshness behind adminAuthMiddleware.
func newDataFreshnessAdminHandler(logger *log.Logger, store shortsstore.DataFreshnessAdminStore, now func() time.Time) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", http.MethodGet)
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if store == nil {
			http.Error(w, "data freshness store unavailable", http.StatusServiceUnavailable)
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), dataFreshnessAdminTimeout)
		defer cancel()

		snap, err := store.ReadDataFreshnessSnapshot(ctx)
		if err != nil {
			if logger != nil {
				logger.Errorf("Failed to read data freshness snapshot: %v", err)
			}
			http.Error(w, "failed to read data freshness", http.StatusInternalServerError)
			return
		}

		report := buildDataFreshnessReport(snap, now())
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(report); err != nil && logger != nil {
			logger.Errorf("Failed to encode data freshness response: %v", err)
		}
	}
}

// registerDataFreshnessAdminRoute mounts one fixed, secret-gated read.
func registerDataFreshnessAdminRoute(mux *http.ServeMux, logger *log.Logger, store shortsstore.DataFreshnessAdminStore, now func() time.Time) {
	mux.HandleFunc(dataFreshnessAdminPath, adminAuthMiddleware(newDataFreshnessAdminHandler(logger, store, now)))
}
