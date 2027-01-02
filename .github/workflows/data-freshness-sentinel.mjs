#!/usr/bin/env node
/**
 * Unified cross-dataset freshness sentinel.
 *
 * Reads GET /api/admin/data-freshness from the production Shorts API (authenticated
 * via INTERNAL_SERVICE_SECRET), prints a concise TSV report of dataset ages vs SLAs
 * and any data-integrity anomalies, and exits non-zero when any required dataset is
 * critical/missing or any anomaly is active.
 */

const DEFAULT_API_URL = "https://api.shorted.com.au";

/**
 * Evaluate a DataFreshnessReport payload.
 * Returns { ok, lines, failures } so unit tests can verify every threshold cleanly.
 */
export function evaluateReport(report) {
  if (!report || typeof report !== "object" || !Array.isArray(report.datasets)) {
    return {
      ok: false,
      lines: ["FAIL\tpayload\tinvalid or empty freshness report"],
      failures: ["invalid or empty freshness report"],
    };
  }

  const lines = [];
  const failures = [];
  const anomalies = Array.isArray(report.anomalies) ? report.anomalies : [];

  for (const ds of report.datasets) {
    const age = ds.age_days === null || ds.age_days === undefined ? "—" : `${ds.age_days}d`;
    const latest = ds.latest_date || "—";
    const detail = `rows=${ds.row_count} latest=${latest} age=${age} sla=${ds.sla_days}d`;
    if (ds.status === "critical" || ds.status === "missing") {
      lines.push(`FAIL\t${ds.dataset}\t${ds.status}: ${detail}`);
      failures.push(`${ds.dataset} (${ds.status}: ${detail})`);
    } else if (ds.status === "stale") {
      lines.push(`WARN\t${ds.dataset}\t${ds.optional && ds.row_count === 0 ? "awaiting-data" : "stale"}: ${detail}`);
    } else {
      lines.push(`OK\t${ds.dataset}\t${detail}`);
    }
  }

  for (const a of anomalies) {
    if (a.count > 0) {
      const sample = a.sample ? ` sample=${a.sample}` : "";
      lines.push(`FAIL\tanomaly:${a.anomaly}\tcount=${a.count}${sample}`);
      failures.push(`anomaly ${a.anomaly} (count=${a.count}${sample})`);
    }
  }

  return {
    ok: failures.length === 0,
    lines,
    failures,
  };
}

async function main() {
  const apiBase = (process.env.SHORTS_API_URL || DEFAULT_API_URL).replace(/\/+$/, "");
  const secret = (process.env.INTERNAL_SERVICE_SECRET || "").trim();
  if (!secret) {
    console.log("FAIL\tconfig\tINTERNAL_SERVICE_SECRET is not set");
    process.exit(1);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  let resp;
  try {
    resp = await fetch(`${apiBase}/api/admin/data-freshness`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secret}`,
        "x-internal-secret": secret,
        "User-Agent": "Mozilla/5.0 (compatible; ShortedFreshnessSentinel)",
      },
      signal: controller.signal,
    });
  } catch (err) {
    console.log(`FAIL\tendpoint\trequest failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  } finally {
    clearTimeout(timeout);
  }

  if (!resp.ok) {
    console.log(`FAIL\tendpoint\tHTTP ${resp.status} from ${apiBase}/api/admin/data-freshness`);
    process.exit(1);
  }

  const report = await resp.json();
  const result = evaluateReport(report);
  for (const line of result.lines) {
    console.log(line);
  }
  if (!result.ok) {
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
