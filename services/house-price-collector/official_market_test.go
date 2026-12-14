package main

import (
	"context"
	"errors"
	"slices"
	"testing"
)

func TestOfficialMarketSourceSet(t *testing.T) {
	var names []string
	for _, job := range marketOfficialJobs() {
		names = append(names, job.name)
		if job.replace != nil {
			t.Fatalf("market source %q has a replacement plan", job.name)
		}
	}
	want := []string{
		"abs_res_dwell_st", "abs_res_dwell", "abs_rppi", "abs_lend_housing",
		"abs_derived_index", "rba", "rba_f6_rates", "rba_cash_rate",
		"rba_housing_credit", "rba_balance_sheet", "abs_wpi", "abs_cpi_rents",
		"abs_price_to_income", "vg_sa",
	}
	if !slices.Equal(names, want) {
		t.Fatalf("market sources = %v, want %v", names, want)
	}
	if got := freshnessPoliciesForOfficialJobs(marketOfficialJobs(), vgFreshnessPolicies); !slices.Equal(got, []vgFreshnessPolicy{{source: "vg_sa", maxAgeDays: 270}}) {
		t.Fatalf("market VG freshness policies = %v; want only SA with its existing age limit", got)
	}
	all := scheduledOfficialJobs()
	if len(all) != len(want)+1 || all[len(want)].name != vicSource {
		t.Fatalf("monthly schedule must keep the separate Victorian source")
	}
}

func TestOfficialMarketExitAndRefresh(t *testing.T) {
	t.Setenv("HOUSING_OFFICIAL_MAX_FAILURES", "15")
	jobs := []officialJob{{name: "abs_res_dwell"}, {name: "rba_cash_rate"}, {name: "vg_sa"}}
	for _, tc := range []struct {
		name       string
		failed     string
		refreshErr error
		wantExit   int
	}{
		{name: "all successful"},
		{name: "partial source failure", failed: "rba_cash_rate", wantExit: 1},
		{name: "refresh failed", refreshErr: errors.New("refresh unavailable"), wantExit: 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var operations []string
			code := runOfficialMarket(context.Background(), jobs, func(_ context.Context, job officialJob) bool {
				operations = append(operations, job.name)
				return job.name != tc.failed
			}, func(context.Context) error {
				operations = append(operations, "refresh")
				return tc.refreshErr
			})
			wantOperations := []string{"abs_res_dwell", "rba_cash_rate", "vg_sa", "refresh"}
			if code != tc.wantExit || !slices.Equal(operations, wantOperations) {
				t.Errorf("exit=%d operations=%v; want %d/%v", code, operations, tc.wantExit, wantOperations)
			}
		})
	}
}
