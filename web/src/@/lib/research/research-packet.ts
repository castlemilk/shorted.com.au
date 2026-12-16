import { createHash } from "node:crypto";
import { summarizeSeries } from "@paprika/chart-kit/metrics";
import { siteConfig } from "~/@/config/site";
import {
  chartPeriodPhrase,
  formatAnchorDay,
  type ChartAnchor,
} from "~/@/components/charts/chart-anchor";
import type { ChartIndicatorId } from "~/@/components/charts/chart-indicators";
import type {
  ChartPeriod,
  ChartViewId,
} from "~/@/components/charts/chart-views";
import {
  CHART_SOURCE,
  chartImageUrl,
  chartShareUrl,
  chartSubject,
} from "~/@/lib/embed/snippet";
import {
  sanitizeChartNote,
  type ChartShareAnnotation,
} from "~/@/lib/embed/chart-annotation";
import type { SeriesPoint } from "~/@/lib/og/chart-image";

export type ResearchPacketFormat = "json" | "csv" | "markdown";
export type ResearchPacketStatus = "complete" | "partial" | "empty";

export interface ResearchPacketRow {
  /** Trading or ASIC report date (YYYY-MM-DD). */
  date: string;
  /** Short interest as percentage of issued shares, or null when unavailable. */
  shortInterestPct: number | null;
  /** End-of-day ASX closing price in AUD, or null when unavailable. */
  closeAud: number | null;
  /** Whether this date matches the author's highlighted annotation date. */
  isMarkedDate: boolean;
}

export interface ResearchSeriesSummary {
  observedPoints: number;
  missingPoints: number;
  coverage: number;
  latest: number | null;
  min: number | null;
  max: number | null;
  delta: number | null;
  deltaPct: number | null;
  firstDate: string | null;
  lastDate: string | null;
}

export interface ResearchPacketManifest {
  packetVersion: "1.0";
  /** Deterministic content-addressed ID for query + cutoffs + observed rows. */
  packetId: string;
  contentHash: string;
  entity: {
    stockCode: string;
    exchange: "ASX";
    companyName: string | null;
  };
  snapshot: {
    mode: "pinned" | "live";
    view: ChartViewId;
    period: ChartPeriod;
    asOfDay: string | null;
    shortsCutoffDay: string | null;
    pricesCutoffDay: string | null;
    indicators: ChartIndicatorId[];
  };
  timestamps: {
    /** Actual observed trading dates in the included rows. */
    observationFrom: string | null;
    observationTo: string | null;
    /** Newest ASIC short position report date present (ASIC T+4 lag). */
    shortsAvailableThrough: string | null;
    /** Newest ASX EOD close date present. */
    pricesAvailableThrough: string | null;
    /** UTC ISO-8601 timestamp when this packet was generated. */
    capturedAt: string;
  };
  completeness: {
    status: ResearchPacketStatus;
    complete: boolean;
    expectedSeries: ("short_interest_pct" | "close_aud")[];
    rowCount: number;
    shortPointCount: number;
    pricePointCount: number;
    warnings: string[];
  };
  summary: {
    shortInterestPct: ResearchSeriesSummary;
    closeAud: ResearchSeriesSummary;
  };
  annotation: {
    note: string | null;
    markDate: string | null;
  };
  schema: {
    missingValueConvention: "null in JSON; empty cell in CSV (never coerced to 0)";
    columns: readonly {
      name: string;
      unit: string;
      description: string;
    }[];
  };
  sources: {
    publicOnly: true;
    attribution: string;
    primarySources: string;
    asicLicence: string;
    shareUrl: string;
    chartImageUrl: string;
    stockPageUrl: string;
  };
  rows: ResearchPacketRow[];
}

export interface BuildResearchPacketInput {
  code: string;
  companyName: string | null;
  view: ChartViewId;
  period: ChartPeriod;
  anchor: ChartAnchor | null;
  annotation?: ChartShareAnnotation | null;
  shorts: readonly SeriesPoint[];
  prices: readonly SeriesPoint[];
  capturedAt?: Date;
}

const SCHEMA_COLUMNS = [
  {
    name: "date",
    unit: "YYYY-MM-DD",
    description: "ASX trading or ASIC short-position reporting calendar date",
  },
  {
    name: "short_interest_pct",
    unit: "% of issued shares",
    description: "ASIC aggregate short position percentage (T+4 trading-day lag)",
  },
  {
    name: "close_aud",
    unit: "AUD",
    description: "End-of-day ASX closing share price",
  },
  {
    name: "is_marked_date",
    unit: "boolean",
    description: "True when the row matches the author's optional annotation date",
  },
] as const;

const FORMULA_LEAD_RE = /^[\t\r=+\-@]/;

/**
 * Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) on
 * user-authored or external text fields and apply RFC-4180 CSV quoting.
 */
export function sanitizeCsvCell(raw: string): string {
  const stripped = raw.replace(/\r?\n/g, " ");
  const safe = FORMULA_LEAD_RE.test(stripped) ? `'${stripped}` : stripped;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/** Parse format query parameter safely (defaults to "json"). */
export function parseResearchPacketFormat(
  raw: string | null | undefined,
): ResearchPacketFormat {
  const value = raw?.trim().toLowerCase();
  if (value === "csv") return "csv";
  if (value === "markdown" || value === "md") return "markdown";
  return "json";
}

function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function summarizeAlignedColumn(
  rows: readonly ResearchPacketRow[],
  pick: (row: ResearchPacketRow) => number | null,
): ResearchSeriesSummary {
  const values = rows.map(pick);
  const stats = summarizeSeries(values);
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  for (const row of rows) {
    if (pick(row) === null) continue;
    if (firstDate === null) firstDate = row.date;
    lastDate = row.date;
  }
  return {
    observedPoints: stats.observedCount,
    missingPoints: stats.missingCount,
    coverage: Number(stats.coverageRatio.toFixed(4)),
    latest: stats.latest !== null ? Number(stats.latest.toFixed(4)) : null,
    min: stats.min !== null ? Number(stats.min.toFixed(4)) : null,
    max: stats.max !== null ? Number(stats.max.toFixed(4)) : null,
    delta: stats.deltaAbs !== null ? Number(stats.deltaAbs.toFixed(4)) : null,
    deltaPct:
      stats.deltaPct !== null ? Number(stats.deltaPct.toFixed(4)) : null,
    firstDate,
    lastDate,
  };
}

/**
 * Build a deterministic, truthful, reproducible research packet from the exact
 * public short-interest and price series rendered on `/chart/[code]`.
 */
export function buildResearchPacket(
  input: BuildResearchPacketInput,
): ResearchPacketManifest {
  const code = input.code.trim().toUpperCase();
  const capturedAt = (input.capturedAt ?? new Date()).toISOString();
  const note = sanitizeChartNote(input.annotation?.note);
  const markDate = input.annotation?.mark ?? null;
  const indicators = [...(input.annotation?.indicators ?? [])];

  const byDate = new Map<
    string,
    { shortInterestPct: number | null; closeAud: number | null }
  >();

  for (const pt of input.shorts) {
    if (!Number.isFinite(pt.t) || !Number.isFinite(pt.v)) continue;
    const date = toIsoDate(pt.t);
    const existing = byDate.get(date) ?? {
      shortInterestPct: null,
      closeAud: null,
    };
    existing.shortInterestPct = Number(pt.v.toFixed(4));
    byDate.set(date, existing);
  }

  for (const pt of input.prices) {
    if (!Number.isFinite(pt.t) || !Number.isFinite(pt.v) || pt.v <= 0) continue;
    const date = toIsoDate(pt.t);
    const existing = byDate.get(date) ?? {
      shortInterestPct: null,
      closeAud: null,
    };
    existing.closeAud = Number(pt.v.toFixed(4));
    byDate.set(date, existing);
  }

  const dates = Array.from(byDate.keys()).sort();
  const rows: ResearchPacketRow[] = dates.map((date) => {
    const entry = byDate.get(date)!;
    return {
      date,
      shortInterestPct: entry.shortInterestPct,
      closeAud: entry.closeAud,
      isMarkedDate: markDate !== null && date === markDate,
    };
  });

  const shortSummary = summarizeAlignedColumn(
    rows,
    (r) => r.shortInterestPct,
  );
  const priceSummary = summarizeAlignedColumn(rows, (r) => r.closeAud);

  const expectedSeries: ("short_interest_pct" | "close_aud")[] =
    input.view === "short"
      ? ["short_interest_pct"]
      : input.view === "price"
        ? ["close_aud"]
        : ["short_interest_pct", "close_aud"];

  const warnings: string[] = [];
  if (
    expectedSeries.includes("short_interest_pct") &&
    shortSummary.observedPoints === 0
  ) {
    warnings.push("No ASIC short-position observations available in this window.");
  }
  if (
    expectedSeries.includes("close_aud") &&
    priceSummary.observedPoints === 0
  ) {
    warnings.push("No ASX end-of-day price observations available in this window.");
  }
  if (markDate && rows.length > 0 && !rows.some((r) => r.date === markDate)) {
    warnings.push(
      `Highlighted date ${markDate} has no trading or short-report row in this window.`,
    );
  }

  let status: ResearchPacketStatus;
  if (rows.length === 0) {
    status = "empty";
  } else if (
    (expectedSeries.includes("short_interest_pct") &&
      shortSummary.observedPoints === 0) ||
    (expectedSeries.includes("close_aud") && priceSummary.observedPoints === 0)
  ) {
    status = "partial";
  } else {
    status = "complete";
  }

  // Deterministic content hash excludes volatile capturedAt so re-downloading
  // an identical settled snapshot produces the exact same packetId.
  const canonicalPayload = JSON.stringify({
    v: "1.0",
    code,
    view: input.view,
    period: input.period,
    anchor: input.anchor,
    indicators,
    note,
    markDate,
    rows,
  });
  const contentHash = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");
  const packetId = `pkt_v1_${contentHash.slice(0, 16)}`;

  const annotationPayload =
    Boolean(note) || Boolean(markDate) || indicators.length > 0
      ? {
          ...(note ? { note } : {}),
          ...(markDate ? { mark: markDate } : {}),
          ...(indicators.length > 0 ? { indicators } : {}),
        }
      : null;

  return {
    packetVersion: "1.0",
    packetId,
    contentHash,
    entity: {
      stockCode: code,
      exchange: "ASX",
      companyName: input.companyName,
    },
    snapshot: {
      mode: input.anchor ? "pinned" : "live",
      view: input.view,
      period: input.period,
      asOfDay: input.anchor?.day ?? null,
      shortsCutoffDay: input.anchor?.shorts ?? null,
      pricesCutoffDay: input.anchor?.prices ?? null,
      indicators,
    },
    timestamps: {
      observationFrom: dates[0] ?? null,
      observationTo: dates[dates.length - 1] ?? null,
      shortsAvailableThrough: shortSummary.lastDate,
      pricesAvailableThrough: priceSummary.lastDate,
      capturedAt,
    },
    completeness: {
      status,
      complete: status === "complete",
      expectedSeries,
      rowCount: rows.length,
      shortPointCount: shortSummary.observedPoints,
      pricePointCount: priceSummary.observedPoints,
      warnings,
    },
    summary: {
      shortInterestPct: shortSummary,
      closeAud: priceSummary,
    },
    annotation: {
      note,
      markDate,
    },
    schema: {
      missingValueConvention:
        "null in JSON; empty cell in CSV (never coerced to 0)",
      columns: SCHEMA_COLUMNS,
    },
    sources: {
      publicOnly: true,
      attribution: siteConfig.name,
      primarySources: CHART_SOURCE[input.view],
      asicLicence:
        "ASIC Short Position Reports (Commonwealth of Australia, CC BY 3.0 AU, T+4 trading-day lag)",
      shareUrl: chartShareUrl(
        code,
        input.view,
        input.period,
        input.anchor,
        annotationPayload,
      ),
      chartImageUrl: chartImageUrl(code, input.view, input.period, input.anchor),
      stockPageUrl: `${siteConfig.url}/shorts/${encodeURIComponent(code)}`,
    },
    rows,
  };
}

/** Deterministic download filename for a research packet. */
export function researchPacketFileName(
  manifest: ResearchPacketManifest,
  format: ResearchPacketFormat,
): string {
  const ext = format === "markdown" ? "md" : format;
  const dateSuffix = manifest.snapshot.asOfDay
    ? `-${manifest.snapshot.asOfDay}`
    : "-live";
  return `shorted-${manifest.entity.stockCode}-${manifest.snapshot.view}-${manifest.snapshot.period}${dateSuffix}.${ext}`;
}

/**
 * Serialize a research packet as a spreadsheet-safe CSV with provenance header
 * comments. Missing values remain empty cells (never 0) and text fields are
 * formula-injection neutralized.
 */
export function formatResearchPacketCsv(
  manifest: ResearchPacketManifest,
): string {
  const headerLines = [
    `# packet_id: ${manifest.packetId}`,
    `# content_sha256: ${manifest.contentHash}`,
    `# stock: ASX:${manifest.entity.stockCode}${manifest.entity.companyName ? ` (${sanitizeCsvCell(manifest.entity.companyName)})` : ""}`,
    `# mode: ${manifest.snapshot.mode}${manifest.snapshot.asOfDay ? ` (as_of=${manifest.snapshot.asOfDay})` : ""}`,
    `# view: ${manifest.snapshot.view} | period: ${manifest.snapshot.period}`,
    `# completeness: ${manifest.completeness.status} (rows=${manifest.completeness.rowCount})`,
    `# observation_window: ${manifest.timestamps.observationFrom ?? "unavailable"} to ${manifest.timestamps.observationTo ?? "unavailable"}`,
    `# shorts_available_through: ${manifest.timestamps.shortsAvailableThrough ?? "unavailable"}`,
    `# prices_available_through: ${manifest.timestamps.pricesAvailableThrough ?? "unavailable"}`,
    `# captured_at_utc: ${manifest.timestamps.capturedAt}`,
    `# missing_values: empty cell means unavailable (never zero)`,
    `# source: ${manifest.sources.attribution} (${manifest.sources.primarySources})`,
    `# share_url: ${manifest.sources.shareUrl}`,
  ];
  if (manifest.annotation.note) {
    headerLines.push(`# note: ${sanitizeCsvCell(manifest.annotation.note)}`);
  }

  const lines = [
    ...headerLines,
    "date,short_interest_pct,close_aud,is_marked_date",
    ...manifest.rows.map((row) =>
      [
        row.date,
        row.shortInterestPct !== null ? String(row.shortInterestPct) : "",
        row.closeAud !== null ? String(row.closeAud) : "",
        row.isMarkedDate ? "true" : "false",
      ].join(","),
    ),
  ];
  return `${lines.join("\n")}\n`;
}

function fmtMetric(
  value: number | null,
  format: (v: number) => string,
): string {
  return value === null ? "Unavailable" : format(value);
}

/**
 * Render an analyst- and journalist-ready Markdown brief with provenance,
 * truthful missing-data handling, optional author note, and canonical citation.
 */
export function formatResearchPacketMarkdown(
  manifest: ResearchPacketManifest,
): string {
  const { entity, snapshot, timestamps, completeness, summary, annotation, sources } =
    manifest;
  const anchor: ChartAnchor | null = snapshot.asOfDay
    ? {
        day: snapshot.asOfDay,
        shorts: snapshot.shortsCutoffDay ?? snapshot.asOfDay,
        prices: snapshot.pricesCutoffDay ?? snapshot.asOfDay,
      }
    : null;
  const heading = `${entity.companyName ? `${entity.companyName} (ASX:${entity.stockCode})` : `ASX:${entity.stockCode}`} - ${chartSubject(snapshot.view)} (${chartPeriodPhrase(snapshot.period, anchor)})`;

  const lines: string[] = [
    `# ${heading}`,
    "",
    `> **Snapshot mode:** ${
      snapshot.mode === "pinned" && snapshot.asOfDay
        ? `Pinned snapshot as of ${formatAnchorDay(snapshot.asOfDay)}`
        : "Live view (updates as new ASIC and ASX data lands)"
    }  `,
    `> **Packet ID:** \`${manifest.packetId}\` · **Status:** \`${completeness.status}\` · **Public data only:** yes`,
    "",
  ];

  if (Boolean(annotation.note) || Boolean(annotation.markDate)) {
    lines.push("## Shared Note", "");
    if (annotation.note) {
      lines.push(`> ${annotation.note}`);
    }
    if (annotation.markDate) {
      lines.push(`- Highlighted date: **${formatAnchorDay(annotation.markDate)}** (\`${annotation.markDate}\`)`);
    }
    lines.push("");
  }

  lines.push(
    "## Series Summary",
    "",
    "| Metric | Latest | Period Change | Range (Min / Max) | Observed Points |",
    "| --- | --- | --- | --- | --- |",
    `| Short Interest (% of issued shares) | ${fmtMetric(summary.shortInterestPct.latest, (v) => `${v.toFixed(2)}%`)} | ${fmtMetric(summary.shortInterestPct.delta, (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)} pp`)} | ${fmtMetric(summary.shortInterestPct.min, (v) => `${v.toFixed(2)}%`)} / ${fmtMetric(summary.shortInterestPct.max, (v) => `${v.toFixed(2)}%`)} | ${summary.shortInterestPct.observedPoints} |`,
    `| Closing Price (AUD) | ${fmtMetric(summary.closeAud.latest, (v) => `A$${v.toFixed(2)}`)} | ${fmtMetric(summary.closeAud.deltaPct, (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`)} | ${fmtMetric(summary.closeAud.min, (v) => `A$${v.toFixed(2)}`)} / ${fmtMetric(summary.closeAud.max, (v) => `A$${v.toFixed(2)}`)} | ${summary.closeAud.observedPoints} |`,
    "",
    "## Provenance & Timestamps",
    "",
    `- **Observation window:** ${timestamps.observationFrom ?? "Unavailable"} to ${timestamps.observationTo ?? "Unavailable"} (${completeness.rowCount} rows)`,
    `- **ASIC short positions available through:** ${timestamps.shortsAvailableThrough ?? "Unavailable"}`,
    `- **ASX closing prices available through:** ${timestamps.pricesAvailableThrough ?? "Unavailable"}`,
    `- **Packet captured (UTC):** ${timestamps.capturedAt}`,
    `- **Content SHA-256:** \`${manifest.contentHash}\``,
    `- **Primary sources:** ${sources.primarySources}`,
    `- **ASIC licence:** ${sources.asicLicence}`,
  );

  if (snapshot.indicators.length > 0) {
    lines.push(`- **Active indicators:** ${snapshot.indicators.join(", ")}`);
  }

  if (completeness.warnings.length > 0) {
    lines.push("", "## Completeness Notices", "");
    for (const warning of completeness.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  lines.push(
    "",
    "## Chart & Interactive Links",
    "",
    `[![ASX:${entity.stockCode} ${chartSubject(snapshot.view)}](${sources.chartImageUrl})](${sources.shareUrl})`,
    "",
    `- Interactive chart: ${sources.shareUrl}`,
    `- Full company page: ${sources.stockPageUrl}`,
    "",
  );

  return lines.join("\n");
}
