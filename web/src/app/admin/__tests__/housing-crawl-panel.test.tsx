import { render, screen, within } from "@testing-library/react";
import type { HousingCrawlStatus } from "~/app/actions/getHousingCrawl";
import { HousingCrawlPanel } from "../housing-crawl-panel";

function fullStatus(): HousingCrawlStatus {
  return {
    generated_at: "2026-12-05T01:00:00Z",
    complete: true,
    sources: [
      { name: "brandbrain_rigs", status: "available", detail: "Rig status read." },
      { name: "brandbrain_queue", status: "available", detail: "Queue status read." },
      { name: "shorted_db", status: "available", detail: "Catalog and ingest read." },
      { name: "house_price_collector_schedules", status: "available", detail: "Schedules read." },
    ],
    notes: [],
    rigs: [{
      rig_id: "rig-1",
      version: "1.2.3",
      liveness: "online",
      last_heartbeat_at: "2026-12-05T00:59:00Z",
      state: "running",
      collector: { revision: "abc123", modified: false, drift: "clean" },
      env: { chrome: "ready", driver: "ready" },
      drain_enabled: true,
      drain_hold: "circuit",
      drain_next_run_at: "2026-12-05T02:00:00Z",
      last_drain: {
        outcome: "complete",
        exit_code: 0,
        finished_at: "2026-12-05T00:30:00Z",
        dry_run: true,
        counts: { claimed: 1, succeeded: 1, failed: 0, deferred: 0, blocked: 0, listings: 20 },
      },
      in_flight: {
        job: "drain",
        phase: "portal",
        round: 2,
        last_progress_at: "2026-12-05T00:58:00Z",
        counts: { claimed: 2, succeeded: 8, failed: 1, deferred: 3, blocked: 1, listings: 512 },
      },
      portals: [{
        source: "rea",
        state: "open",
        status: "blocked",
        blocked: true,
        consecutive_blocked: 3,
        backoff_seconds: 600,
        open_until: "2026-12-05T01:10:00Z",
        updated_at: "2026-12-05T00:57:00Z",
      }],
      portals_state: "reported",
      ingest: { probe: "accepted", last_ok_at: "2026-12-05T00:56:00Z" },
    }],
    queue: {
      measure: "queue_rows",
      current_catalog: false,
      by_status_source: [
        { status: "pending", source: "rea", count: 12 },
        { status: "failed", source: "domain", count: 3 },
      ],
    },
    coverage: {
      observed_at: "2026-12-05T01:00:00Z",
      ttl_hours: 24,
      catalog_total: 500,
      observed: 480,
      never_observed: 20,
      fresh: 455,
      stale: 25,
      freshest_age_seconds: 60,
      median_age_seconds: 3600,
      oldest_age_seconds: 172800,
      by_state: [
        { state: "NSW", catalog_total: 300, observed: 290, never_observed: 10, fresh: 280, stale: 10 },
        { state: "VIC", catalog_total: 200, observed: 190, never_observed: 10, fresh: 175, stale: 15 },
      ],
    },
    ingest: {
      dispatch_open: 12,
      dispatch_expiring_within_24h: 3,
      dispatch_expired: 2,
      receipts_last_1h: [{ source: "rea", applied_status: "complete", count: 2 }],
      receipts_last_24h: [
        { source: "rea", applied_status: "complete", count: 8 },
        { source: "domain", applied_status: "blocked", count: 1 },
        { source: "domain", applied_status: "partial", count: 4 },
      ],
      quarantine_last_24h: [{ reason: "mass_delist", count: 3 }],
      latest_accepted_receipt_at: "2026-12-05T00:55:00Z",
      finalize_watermark: "2026-12-05T00:40:00Z",
      finalize_updated_at: "2026-12-05T00:45:00Z",
    },
    schedules: [{
      name: "house-price-collector-enqueue-delta",
      state: "ENABLED",
      schedule_human: "Every 6 hours",
      last_attempt_at: "2026-12-05T00:00:00Z",
      last_status: "succeeded",
    }],
  };
}

function renderStatus(data: HousingCrawlStatus) {
  return render(<HousingCrawlPanel result={{ data, error: null }} />);
}

describe("HousingCrawlPanel", () => {
  it("renders true dry-run as a prominent badge", () => {
    renderStatus(fullStatus());

    expect(screen.getByText("DRY RUN")).toBeVisible();
    expect(screen.queryByText("Not dry run")).not.toBeInTheDocument();
  });

  it("renders false dry-run as not dry run, not as a true badge", () => {
    const data = fullStatus();
    data.rigs![0].last_drain!.dry_run = false;
    renderStatus(data);

    expect(screen.getByText("Not dry run")).toBeVisible();
    expect(screen.queryByText("DRY RUN")).not.toBeInTheDocument();
  });

  it("renders omitted dry-run as unknown rather than false", () => {
    const data = fullStatus();
    delete data.rigs![0].last_drain!.dry_run;
    renderStatus(data);

    const accessibleUnknown = screen.getByText("Dry run unknown");
    expect(accessibleUnknown).toHaveClass("sr-only");
    expect(accessibleUnknown.previousElementSibling).toHaveAttribute("aria-hidden", "true");
    expect(accessibleUnknown.previousElementSibling).toHaveTextContent("—");
    expect(screen.queryByText("DRY RUN")).not.toBeInTheDocument();
    expect(screen.queryByText("Not dry run")).not.toBeInTheDocument();
  });

  it("degrades stale catalog coverage without treating a busy queue as coverage", () => {
    const data = fullStatus();
    data.queue!.by_status_source = [{ status: "pending", source: "rea", count: 100 }];
    renderStatus(data);

    expect(screen.getByText("Degraded — stale catalog coverage")).toBeVisible();
    expect(screen.getAllByText(/Queue rows are work records, not catalog coverage/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/queue coverage/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/100%/)).not.toBeInTheDocument();
  });

  it("can be healthy with fresh full coverage and an empty queue", () => {
    const data = fullStatus();
    data.coverage = {
      ...data.coverage!,
      catalog_total: 500,
      observed: 500,
      never_observed: 0,
      fresh: 500,
      stale: 0,
      by_state: [{ state: "NSW", catalog_total: 500, observed: 500, never_observed: 0, fresh: 500, stale: 0 }],
    };
    data.queue = { measure: "queue_rows", current_catalog: false, by_status_source: [] };
    renderStatus(data);

    expect(screen.getByText("Healthy")).toBeVisible();
    expect(screen.getByText("No housing queue rows.")).toBeVisible();
    expect(screen.queryByText(/Degraded/)).not.toBeInTheDocument();
  });

  it("puts degraded, unconfigured and unknown source warnings before affected sections", () => {
    const data = fullStatus();
    data.complete = false;
    data.sources = [
      { name: "brandbrain_rigs", status: "unconfigured", detail: "Fleet credential is not configured." },
      { name: "brandbrain_queue", status: "degraded", detail: "Queue status could not be read." },
      { name: "shorted_db", status: "available", detail: "Catalog and ingest read." },
      { name: "house_price_collector_schedules", status: "unknown", detail: "Scheduler status is unavailable." },
    ];
    data.rigs = null;
    data.queue = null;
    data.schedules = null;
    renderStatus(data);

    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("Housing crawl sources need attention");
    expect(warning).toHaveTextContent("brandbrain rigs: unconfigured");
    expect(warning).toHaveTextContent("brandbrain queue: degraded");
    expect(warning).toHaveTextContent("house price collector schedules: unknown");
    const coverage = screen.getByRole("heading", { name: /Catalog coverage/ });
    expect(warning.compareDocumentPosition(coverage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Rig status Unavailable/ })).toBeVisible();
    expect(screen.getByRole("heading", { name: /Queue activity Unavailable/ })).toBeVisible();
    expect(screen.getByText("Queue unavailable — no successful queue read.")).toBeVisible();
  });

  it("shows rig, catalog, queue, portal, receipt, quarantine and finalizer evidence", () => {
    renderStatus(fullStatus());

    const rig = within(screen.getByRole("table", { name: "Rig status" })).getByRole("row", { name: /rig-1/ });
    expect(rig).toHaveTextContent("drain");
    expect(rig).toHaveTextContent("portal");
    expect(rig).toHaveTextContent("Round 2");
    expect(rig).toHaveTextContent("2026-12-05T00:58:00Z");
    expect(rig).toHaveTextContent("listings 512");
    expect(screen.getByText("Evidence TTL: 24 hours")).toBeVisible();
    expect(screen.getByRole("row", { name: /NSW/ })).toHaveTextContent("300");
    expect(screen.getByRole("row", { name: /VIC/ })).toHaveTextContent("175");
    expect(screen.getByRole("columnheader", { name: "Queue rows" })).toBeVisible();
    expect(screen.getByRole("row", { name: /pending rea 12/ })).toBeVisible();

    const portals = within(screen.getByRole("table", { name: "Portal breakers" }));
    const portal = portals.getByRole("row", { name: /rig-1 rea blocked/ });
    expect(portal).toHaveTextContent("Blocked");
    expect(portal).toHaveTextContent("600");

    const receipts = within(screen.getByRole("table", { name: "Persisted ingest receipts" }));
    expect(receipts.getByRole("row", { name: /1h rea Accepted 2/ })).toBeVisible();
    expect(receipts.getByRole("row", { name: /24h domain Blocked 1/ })).toBeVisible();
    expect(receipts.getByRole("row", { name: /24h domain Partial 4/ })).toBeVisible();
    expect(screen.getByRole("row", { name: /mass_delist 3/ })).toBeVisible();
    expect(screen.getByText("2026-12-05T00:55:00Z")).toBeVisible();
    expect(screen.getByText("2026-12-05T00:40:00Z")).toBeVisible();
    expect(screen.getByText("2026-12-05T00:45:00Z")).toBeVisible();
  });

  it("renders null ages, counts, timestamps, in-flight values and drain enablement as unknown", () => {
    const data = fullStatus();
    delete data.rigs![0].drain_enabled;
    data.rigs![0].last_drain = null;
    data.rigs![0].in_flight = null;
    data.coverage = {
      ...data.coverage!,
      freshest_age_seconds: null,
      median_age_seconds: null,
      oldest_age_seconds: null,
    };
    data.ingest = {
      ...data.ingest!,
      dispatch_open: null,
      dispatch_expiring_within_24h: null,
      dispatch_expired: null,
      latest_accepted_receipt_at: null,
      finalize_watermark: null,
      finalize_updated_at: null,
    };
    renderStatus(data);

    for (const label of [
      "Drain enablement",
      "Last drain",
      "Current operation",
      "Last progress",
      "Live counts",
      "Freshest age",
      "Median age",
      "Oldest age",
      "Open dispatches",
      "Dispatches expiring within 24h",
      "Expired dispatches",
      "Latest accepted receipt",
      "Finalizer watermark",
      "Finalizer updated",
    ]) {
      const accessibleUnknown = screen.getByText(`${label} unknown`);
      expect(accessibleUnknown).toHaveClass("sr-only");
      expect(accessibleUnknown.previousElementSibling).toHaveAttribute("aria-hidden", "true");
      expect(accessibleUnknown.previousElementSibling).toHaveTextContent("—");
    }
    expect(screen.queryByText("false")).not.toBeInTheDocument();
  });

  it("nests section headings below the card title and quarantine below ingest", () => {
    renderStatus(fullStatus());

    expect(screen.getByRole("heading", { level: 3, name: "Housing crawl" })).toBeVisible();
    for (const name of [
      "Rig status",
      "Catalog coverage",
      "Queue activity",
      "Portal breakers",
      "Ingest and finalization",
      "Server schedules",
    ]) {
      expect(screen.getByRole("heading", { level: 4, name })).toBeVisible();
    }
    expect(screen.getByRole("heading", { level: 5, name: "Quarantine — last 24h" })).toBeVisible();
  });

  it("renders action failure as an explicit unavailable card, never healthy empty data", () => {
    render(<HousingCrawlPanel result={{ data: null, error: "Housing crawl status is unavailable." }} />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Housing crawl unavailable");
    expect(alert).toHaveTextContent("Housing crawl status is unavailable.");
    expect(screen.queryByText("Healthy")).not.toBeInTheDocument();
    expect(screen.queryByText("No housing queue rows.")).not.toBeInTheDocument();
  });
});
