package main

import (
	"log"
	"math/rand"
	"time"
)

// crawlCircuitBreaker throttles PER-SOURCE (rea/domain) sweeps when a portal
// starts serving block pages (Akamai `errors.edgesuite.net`, Kasada stubs). It
// exists because the in-sweep breaker in sweepSuburbSource keys off a per-
// listingsCrawler counter, and -mode agent builds a FRESH listingsCrawler per
// suburb job — so that counter resets every suburb and never accumulates. This
// breaker lives at the agent-loop level, so its state persists across suburbs.
//
// Each source has its own circuit. Consecutive blocked sweeps OPEN it for an
// EXPONENTIALLY-growing, jittered cooldown, during which that source is SKIPPED
// (we stop hammering its block page, which is what escalates the residential IP
// flag onto the OTHER portal too) while the healthy source keeps crawling. After
// the cooldown a single probe is allowed (half-open): a clean sweep closes the
// circuit and resets the backoff; another block widens it (doubles, capped).
//
// Key fix for the observed failure: when Domain is blocked but REA still returns
// listings, the job is "succeeded", so the OLD job-level `consecBlocked` counter
// (which only counts fully-failed, zero-event jobs) never trips and Domain is hit
// on every suburb. This breaker trips on the SOURCE's own block streak instead.
// circuitState classifies a source's breaker at a point in time.
type circuitState string

const (
	circuitClosed   circuitState = "closed"
	circuitOpen     circuitState = "open"
	circuitHalfOpen circuitState = "half_open"
)

type crawlCircuitBreaker struct {
	trip        int           // consecutive blocks that OPEN a source's circuit
	base        time.Duration // first cooldown when a circuit opens
	max         time.Duration // cap on the (doubling) cooldown
	closeProbes int           // clean consecutive probes required to fully close from half-open (>=1)
	circuits    map[string]*sourceCircuit
	// path is the state file record() saves to after every change, so a source's streak and
	// backoff survive the child process that ends the round (see crawl_circuit_state.go). Empty
	// keeps the breaker in memory only, as the dry run and the tests use it.
	path string
	// events, when set, receives a portal event for each source whose circuit opens, closes or re-opens,
	// and for both sources at child start (announceAll). Nil writes nothing.
	events *crawlEvents
}

// sourceCircuit is one source's breaker state (persisted across suburbs).
type sourceCircuit struct {
	consec         int           // consecutive blocked sweeps for this source
	openUntil      time.Time     // circuit OPEN (skip this source) until here
	backoff        time.Duration // current cooldown; doubles each re-open, capped at max
	updated        time.Time     // the last record() for this source; with openUntil, decides expiry
	announced      bool          // the state the last portal event reported was open, so a close is reported
	halfOpen       bool          // true once tripped until recovery probe(s) confirm the portal is clean
	probeSuccesses int           // consecutive clean sweeps recorded while half-open
}

// newCircuitBreaker builds a breaker. trip<1 ⇒ 1; a non-positive base ⇒ 5m; a
// max below base ⇒ base (so the cooldown is at least one base with no growth).
func newCircuitBreaker(trip int, base, max time.Duration) *crawlCircuitBreaker {
	if trip < 1 {
		trip = 1
	}
	if base <= 0 {
		base = 5 * time.Minute
	}
	if max < base {
		max = base
	}
	return &crawlCircuitBreaker{
		trip:        trip,
		base:        base,
		max:         max,
		closeProbes: 1,
		circuits:    map[string]*sourceCircuit{},
	}
}

// withCloseProbes configures how many consecutive clean sweeps a half-open
// circuit requires before resetting its widened backoff (default 1).
func (cb *crawlCircuitBreaker) withCloseProbes(n int) *crawlCircuitBreaker {
	if n < 1 {
		n = 1
	}
	cb.closeProbes = n
	return cb
}

// state reports whether source is closed, open, or half-open at now.
func (cb *crawlCircuitBreaker) state(source string, now time.Time) circuitState {
	sc := cb.circuit(source)
	if now.Before(sc.openUntil) {
		return circuitOpen
	}
	if sc.halfOpen || !sc.openUntil.IsZero() {
		return circuitHalfOpen
	}
	return circuitClosed
}

func (cb *crawlCircuitBreaker) circuit(source string) *sourceCircuit {
	sc := cb.circuits[source]
	if sc == nil {
		sc = &sourceCircuit{}
		cb.circuits[source] = sc
	}
	return sc
}

// skip reports whether source's circuit is OPEN at now — i.e. the caller should
// SKIP the sweep rather than hammer a blocked portal — and the cooldown left.
func (cb *crawlCircuitBreaker) skip(source string, now time.Time) (bool, time.Duration) {
	sc := cb.circuit(source)
	if now.Before(sc.openUntil) {
		return true, sc.openUntil.Sub(now)
	}
	return false, 0
}

// record updates a source's circuit after a sweep. blocked reports whether the
// sweep hit a block/poison page. A clean sweep closes the circuit and resets the
// backoff. The trip-th consecutive block OPENS (or, if already open past its
// cooldown, RE-opens) the circuit for a jittered cooldown that doubles each time
// up to max. Returns whether it (re)opened and the cooldown applied.
func (cb *crawlCircuitBreaker) record(source string, blocked bool, now time.Time) (opened bool, cooldown time.Duration) {
	sc := cb.circuit(source)
	wasHalfOpen := cb.state(source, now) == circuitHalfOpen
	sc.updated = now
	defer cb.save()
	if !blocked {
		if wasHalfOpen {
			sc.probeSuccesses++
			if cb.closeProbes > 1 && sc.probeSuccesses < cb.closeProbes {
				sc.consec = 0
				sc.openUntil = time.Time{}
				sc.halfOpen = true
				return false, 0
			}
		}
		closing := sc.announced || wasHalfOpen
		sc.consec = 0
		sc.backoff = 0
		sc.openUntil = time.Time{}
		sc.halfOpen = false
		sc.probeSuccesses = 0
		if closing {
			cb.announce(source, false)
		}
		return false, 0
	}
	sc.probeSuccesses = 0
	sc.consec++
	// A failed recovery probe in half-open ALWAYS immediately re-opens and widens
	// backoff, even if trip > 1 (or consec was lowered after a reopenProbe).
	if !wasHalfOpen && sc.consec < cb.trip {
		return false, 0
	}
	if sc.backoff <= 0 {
		sc.backoff = cb.base
	} else {
		sc.backoff *= 2
		if sc.backoff > cb.max {
			sc.backoff = cb.max
		}
	}
	cooldown = jitterDur(sc.backoff)
	sc.openUntil = now.Add(cooldown)
	sc.halfOpen = true
	cb.announce(source, true)
	return true, cooldown
}

// announce writes one source's circuit state as a portal event and remembers the state it reported.
func (cb *crawlCircuitBreaker) announce(source string, open bool) {
	sc := cb.circuit(source)
	sc.announced = open
	cb.events.portal(source, open, sc.openUntil, sc.consec, sc.backoff)
}

// announceAll reports each listed source's persisted state at child start, so a freshly started agent
// learns the circuit before its first sweep. A source is open while its cooldown runs, as in skip.
func (cb *crawlCircuitBreaker) announceAll(sources []string, now time.Time) {
	for _, s := range sources {
		cb.announce(s, now.Before(cb.circuit(s).openUntil))
	}
}

// warmBlockedByCircuit reports whether every source is circuit-open at now, so the round would
// claim nothing. It logs the decision. The warm check is skipped on it.
func warmBlockedByCircuit(cb *crawlCircuitBreaker, sources []string, now time.Time) bool {
	open, rem := cb.allOpen(sources, now)
	if open {
		log.Printf("[agent] every source circuit-open (earliest cooldown %s) — skipping the warm check and the REA fetch; this round claims nothing", rem.Round(time.Second))
	}
	return open
}

// reopenProbe lets one probe through a source whose cooldown has ended early. Used after a warm
// check passes: the Chrome session just earned its clearance, so the persisted cooldown no longer
// describes it. The streak, half-open flag and backoff stay, so one more block immediately
// re-opens and doubles the cooldown as before.
func (cb *crawlCircuitBreaker) reopenProbe(source string) {
	sc := cb.circuit(source)
	if sc.openUntil.IsZero() {
		return
	}
	sc.openUntil = time.Time{}
	sc.halfOpen = true
	sc.probeSuccesses = 0
	cb.save()
	if sc.announced {
		cb.announce(source, false)
	}
}

// allOpen reports whether EVERY listed source is currently in an open circuit —
// i.e. the whole session is blocked, so the crawl should PAUSE (or stop) rather
// than spin claiming jobs it will only skip. Returns the SHORTEST remaining
// cooldown so the caller can sleep until the FIRST source half-opens.
func (cb *crawlCircuitBreaker) allOpen(sources []string, now time.Time) (bool, time.Duration) {
	if len(sources) == 0 {
		return false, 0
	}
	var minRem time.Duration
	for i, s := range sources {
		open, rem := cb.skip(s, now)
		if !open {
			return false, 0
		}
		if i == 0 || rem < minRem {
			minRem = rem
		}
	}
	return true, minRem
}

// jitterDur returns d ±20% (math/rand is fine for pacing — same as jitterSleep).
// Non-positive d ⇒ 0.
func jitterDur(d time.Duration) time.Duration {
	if d <= 0 {
		return 0
	}
	delta := int64(d) / 5 // 20%
	if delta <= 0 {
		return d
	}
	return d + time.Duration(rand.Int63n(2*delta+1)) - time.Duration(delta)
}
