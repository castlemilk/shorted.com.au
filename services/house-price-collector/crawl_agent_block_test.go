package main

import (
	"context"
	"testing"
	"time"
)

// TestBlockTracker_SameSuburbRetryDoesNotDegrade is the regression for the
// observed full-pass killer: a failed job re-pends immediately and claim hands
// the SAME suburb straight back, so the old naive counter read one pathological
// target as two consecutive blocks and stopped a healthy run. Hinchinbrook/rea
// blocked twice 41s apart and ended a drain that had just crawled 6 suburbs
// cleanly, leaving 300 healthy pending jobs untouched.
func TestBlockTracker_SameSuburbRetryDoesNotDegrade(t *testing.T) {
	b := newBlockTracker(2)

	degraded, same := b.record("Hinchinbrook", true)
	if degraded {
		t.Fatalf("a single blocked suburb must not degrade the session")
	}
	if same {
		t.Fatalf("first block of a suburb is not a same-suburb retry")
	}

	degraded, same = b.record("Hinchinbrook", true)
	if degraded {
		t.Fatalf("the SAME suburb blocking again is a bad target, not a cold session — must not degrade")
	}
	if !same {
		t.Fatalf("expected the re-served suburb to be reported as a same-suburb retry")
	}

	// However many times the queue re-serves it, it must never take the run down.
	for i := range 5 {
		if degraded, _ = b.record("Hinchinbrook", true); degraded {
			t.Fatalf("repeat %d of the same bad target degraded the session", i)
		}
	}
}

// TestBlockTracker_DistinctSuburbsDegrade keeps the behaviour the breaker exists
// for: genuinely cold sessions block across different suburbs (observed live as
// New Farm then Toowong once the session throttled).
func TestBlockTracker_DistinctSuburbsDegrade(t *testing.T) {
	b := newBlockTracker(2)

	if degraded, _ := b.record("New Farm", true); degraded {
		t.Fatalf("one blocked suburb is not yet a degraded session")
	}
	degraded, same := b.record("Toowong", true)
	if !degraded {
		t.Fatalf("two DISTINCT suburbs blocking back to back must degrade the session")
	}
	if same {
		t.Fatalf("a different suburb is not a same-suburb retry")
	}
}

// TestBlockTracker_SuccessResets proves a good sweep clears the run of blocks —
// scattered bad targets across a long full-catalog pass must not accumulate into
// a false "session degraded".
func TestBlockTracker_SuccessResets(t *testing.T) {
	b := newBlockTracker(2)

	b.record("Hinchinbrook", true)
	if degraded, _ := b.record("Glebe", false); degraded {
		t.Fatalf("a successful sweep must never degrade the session")
	}
	// Fresh block after a success starts the count over, so this lone failure
	// must not trip the breaker.
	if degraded, _ := b.record("Lane Cove North", true); degraded {
		t.Fatalf("success must reset the consecutive-block count")
	}

	// And the same-suburb guard must survive the reset rather than latching.
	if _, same := b.record("Lane Cove North", true); !same {
		t.Fatalf("expected same-suburb retry to be tracked after a reset")
	}
}

// TestBlockTracker_TripIsConfigurable covers CRAWL_AGENT_BLOCK_TRIP being raised
// for a long pass where isolated bad targets are expected.
func TestBlockTracker_TripIsConfigurable(t *testing.T) {
	b := newBlockTracker(3)

	if degraded, _ := b.record("A", true); degraded {
		t.Fatalf("1 block must not trip a threshold of 3")
	}
	if degraded, _ := b.record("B", true); degraded {
		t.Fatalf("2 blocks must not trip a threshold of 3")
	}
	if degraded, _ := b.record("C", true); !degraded {
		t.Fatalf("3 distinct blocked suburbs must trip a threshold of 3")
	}

	// A nonsensical threshold must not disable the breaker entirely.
	if degraded, _ := newBlockTracker(0).record("A", true); !degraded {
		t.Fatalf("a sub-1 threshold must clamp to 1, not disable the breaker")
	}
}

func TestRoundIO_SinglePortalBlocksDoNotHaltHealthySiblingPortal(t *testing.T) {
	now := time.Unix(1_700_000_000, 0).UTC()
	cb := newCircuitBreaker(2, 5*time.Minute, 60*time.Minute)
	queue := []*agentCrawlJob{
		{ID: "d1", Suburb: "Bondi", Source: "domain", Tier: "listings"},
		{ID: "d2", Suburb: "Newtown", Source: "domain", Tier: "listings"},
		{ID: "d3", Suburb: "Manly", Source: "domain", Tier: "listings"}, // deferred once domain circuit opens
		{ID: "r1", Suburb: "Bondi", Source: "rea", Tier: "listings"},    // healthy sibling portal must still run!
		{ID: "r2", Suburb: "Newtown", Source: "rea", Tier: "listings"},
	}
	idx := 0
	pauses := 0
	var submitted []string

	r := roundIO{
		maxJobs: 4, // 4 attempted jobs (d1, d2, r1, r2); deferred d3 must NOT consume a work slot
		claim: func(context.Context) (*agentCrawlJob, error) {
			if idx >= len(queue) {
				return nil, nil
			}
			j := queue[idx]
			idx++
			return j, nil
		},
		allOpen: func() (bool, time.Duration) {
			return cb.allOpen([]string{"rea", "domain"}, now)
		},
		runJob: func(_ context.Context, j *agentCrawlJob) (crawlJobSummary, string, string, bool, time.Duration) {
			if open, rem := cb.skip(j.Source, now); open {
				return crawlJobSummary{Suburbs: 1}, "deferred", "circuit open", false, rem
			}
			if j.Source == "domain" {
				cb.record("domain", true, now)
				return crawlJobSummary{Suburbs: 1, BlockedSweeps: 1, NeedsRewarm: true}, "failed", "blocked", false, 0
			}
			cb.record("rea", false, now)
			return crawlJobSummary{Suburbs: 1, Listings: 50, Events: 10}, "succeeded", "", true, 0
		},
		submit: func(_ context.Context, jobID, status string, _ *crawlJobSummary, _ string, _ time.Duration) error {
			submitted = append(submitted, jobID+":"+status)
			return nil
		},
		pause: func(context.Context, <-chan struct{}) {
			pauses++
		},
		blocks: newBlockTracker(2),
	}

	res := r.run(context.Background())
	if res.anyRewarm {
		t.Fatalf("single-portal domain blocks must not abort round while rea is healthy (res=%+v)", res)
	}
	if res.succeeded != 2 || res.failed != 2 || res.deferred != 1 {
		t.Fatalf("counts = succeeded:%d failed:%d deferred:%d, want 2/2/1 (submitted=%v)", res.succeeded, res.failed, res.deferred, submitted)
	}
	// Pause ran before d2, d3, r2 (NOT before r1 because d3 was deferred without touching the browser).
	if pauses != 3 {
		t.Fatalf("pauses = %d, want 3 (deferred job must skip browser inter-suburb pause)", pauses)
	}
}
