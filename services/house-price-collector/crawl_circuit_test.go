package main

import (
	"testing"
	"time"
)

func TestCircuitBreaker_OpensAfterTripConsecutiveBlocks(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(2, 5*time.Minute, 60*time.Minute)

	// First block: below trip (2) — must NOT open, must NOT skip.
	if opened, _ := cb.record("domain", true, base); opened {
		t.Fatal("1st block should not open the circuit (trip=2)")
	}
	if open, _ := cb.skip("domain", base); open {
		t.Fatal("circuit should still be closed after 1 block")
	}
	// Second consecutive block: trips.
	opened, cd := cb.record("domain", true, base)
	if !opened {
		t.Fatal("2nd consecutive block should open the circuit")
	}
	if cd < 4*time.Minute || cd > 6*time.Minute { // 5m ±20%
		t.Fatalf("first cooldown should be ~base (5m ±20%%), got %s", cd)
	}
	if open, rem := cb.skip("domain", base); !open || rem <= 0 {
		t.Fatalf("circuit should be OPEN with positive remaining, got open=%v rem=%s", open, rem)
	}
}

func TestCircuitBreaker_ExponentialBackoffDoublesAndCaps(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(1, 1*time.Minute, 4*time.Minute) // trip=1 opens on every block; cap 4m

	now := base
	// Each block re-opens with double the previous backoff (1,2,4,4 — capped).
	wantMins := []float64{1, 2, 4, 4}
	for i, want := range wantMins {
		opened, cd := cb.record("domain", true, now)
		if !opened {
			t.Fatalf("block %d should open (trip=1)", i)
		}
		lo := time.Duration(want*0.8*60) * time.Second
		hi := time.Duration(want*1.2*60) * time.Second
		if cd < lo || cd > hi {
			t.Fatalf("re-open %d: want ~%.0fm (±20%%), got %s", i, want, cd)
		}
		now = now.Add(cd + time.Second) // advance past the cooldown for the next probe
	}
}

func TestCircuitBreaker_CleanSweepClosesAndResets(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(1, 5*time.Minute, 60*time.Minute)

	// Open it, widen it once.
	cb.record("domain", true, base)
	_, cd1 := cb.record("domain", true, base.Add(10*time.Minute))
	// Doubled 5m→10m; with ±20% jitter that's [8m,12m], always clear of the
	// base range's 6m max — so >7m proves it doubled without being jitter-flaky.
	if cd1 <= 7*time.Minute {
		t.Fatalf("expected backoff to have doubled to ~10m (±20%%), got %s", cd1)
	}
	// A clean sweep closes it and resets the backoff to base.
	cb.record("domain", false, base.Add(30*time.Minute))
	if open, _ := cb.skip("domain", base.Add(30*time.Minute)); open {
		t.Fatal("clean sweep should close the circuit")
	}
	_, cd2 := cb.record("domain", true, base.Add(31*time.Minute))
	if cd2 > 6*time.Minute { // back to base (~5m), not the widened value
		t.Fatalf("backoff should reset to base after a clean sweep, got %s", cd2)
	}
}

func TestCircuitBreaker_PerSourceIndependence(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(2, 5*time.Minute, 60*time.Minute)

	// Domain blocks repeatedly (Akamai), REA stays healthy — the observed case.
	cb.record("domain", true, base)
	cb.record("domain", true, base) // opens domain
	cb.record("rea", false, base)   // rea clean

	if open, _ := cb.skip("domain", base); !open {
		t.Fatal("domain circuit should be open")
	}
	if open, _ := cb.skip("rea", base); open {
		t.Fatal("rea circuit must stay closed — healthy source keeps crawling")
	}
	if allOpen, _ := cb.allOpen([]string{"rea", "domain"}, base); allOpen {
		t.Fatal("allOpen must be false while rea is healthy (crawl continues on rea)")
	}
}

func TestCircuitBreaker_AllOpenWhenEverySourceBlocked(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(1, 5*time.Minute, 60*time.Minute)
	cb.record("rea", true, base)
	cb.record("domain", true, base)
	allOpen, rem := cb.allOpen([]string{"rea", "domain"}, base)
	if !allOpen || rem <= 0 {
		t.Fatalf("both sources blocked ⇒ allOpen with positive remaining, got open=%v rem=%s", allOpen, rem)
	}
}

func TestCircuitBreaker_HalfOpenProbeAfterCooldown(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(1, 5*time.Minute, 60*time.Minute)
	_, cd := cb.record("domain", true, base)
	// Before cooldown: skip.
	if open, _ := cb.skip("domain", base.Add(cd-time.Minute)); !open {
		t.Fatal("should skip while within cooldown")
	}
	// After cooldown: half-open (a probe is allowed).
	if open, _ := cb.skip("domain", base.Add(cd+time.Second)); open {
		t.Fatal("after the cooldown the source should be probeable (half-open)")
	}
	if st := cb.state("domain", base.Add(cd+time.Second)); st != circuitHalfOpen {
		t.Fatalf("state after cooldown = %q, want %q", st, circuitHalfOpen)
	}
}

func TestCircuitBreaker_AllOpenReturnsShortestCooldown(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(1, 5*time.Minute, 60*time.Minute)

	// Widen domain twice (5m -> 10m -> 20m), open rea once (5m).
	cb.record("domain", true, base)
	cb.record("domain", true, base.Add(10*time.Minute))
	_, domCD := cb.record("domain", true, base.Add(30*time.Minute)) // ~20m (±20%: 16-24m)
	_, reaCD := cb.record("rea", true, base.Add(30*time.Minute))    // ~5m (±20%: 4-6m)

	now := base.Add(30 * time.Minute)
	allOpen, rem := cb.allOpen([]string{"domain", "rea"}, now)
	if !allOpen {
		t.Fatal("expected both sources open")
	}
	if rem != reaCD {
		t.Fatalf("allOpen returned %s, want shortest remaining cooldown %s (domain has %s)", rem, reaCD, domCD)
	}
}

func TestCircuitBreaker_HalfOpenFailedProbeImmediatelyReopensEvenWithTripGT1(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(3, 5*time.Minute, 60*time.Minute)

	// Open after 3 blocks.
	cb.record("domain", true, base)
	cb.record("domain", true, base)
	opened, cd := cb.record("domain", true, base)
	if !opened {
		t.Fatal("3rd block should open circuit")
	}

	// Simulate warm check ending cooldown early (reopenProbe) + reset consec lower than trip.
	cb.reopenProbe("domain")
	cb.circuit("domain").consec = 0
	if st := cb.state("domain", base.Add(time.Minute)); st != circuitHalfOpen {
		t.Fatalf("state after reopenProbe = %q, want %q", st, circuitHalfOpen)
	}

	// A SINGLE failed probe in half-open MUST re-open immediately and double backoff.
	reopened, cd2 := cb.record("domain", true, base.Add(time.Minute))
	if !reopened {
		t.Fatal("failed half-open probe must re-open immediately even when trip=3")
	}
	if cd2 <= 7*time.Minute { // doubled 5m -> 10m ±20% = [8m, 12m]
		t.Fatalf("expected widened backoff after failed half-open probe, got %s (first was %s)", cd2, cd)
	}
}

func TestCircuitBreaker_CloseProbesGradualRecovery(t *testing.T) {
	base := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(1, 5*time.Minute, 60*time.Minute).withCloseProbes(2)

	// Open and widen once (5m -> 10m).
	cb.record("domain", true, base)
	_, cd1 := cb.record("domain", true, base.Add(10*time.Minute))
	probeTime := base.Add(10*time.Minute + cd1 + time.Second)

	// First clean probe: allows traffic, stays half-open until 2nd clean probe confirms.
	cb.record("domain", false, probeTime)
	if st := cb.state("domain", probeTime); st != circuitHalfOpen {
		t.Fatalf("state after 1/2 clean probes = %q, want %q", st, circuitHalfOpen)
	}
	if open, _ := cb.skip("domain", probeTime); open {
		t.Fatal("source must remain probeable between confirmation probes")
	}

	// Second clean probe: fully closes and resets backoff.
	cb.record("domain", false, probeTime.Add(time.Minute))
	if st := cb.state("domain", probeTime.Add(time.Minute)); st != circuitClosed {
		t.Fatalf("state after 2/2 clean probes = %q, want %q", st, circuitClosed)
	}
	_, cdReset := cb.record("domain", true, probeTime.Add(2*time.Minute))
	if cdReset > 6*time.Minute {
		t.Fatalf("expected backoff reset to base (~5m) after confirmed close, got %s", cdReset)
	}
}
