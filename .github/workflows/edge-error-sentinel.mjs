// Cloudflare edge error-rate sentinel.
//
// Runs from the `Edge Error Sentinel` workflow. Reads the zone's Cloudflare
// GraphQL analytics and alerts when the share of genuine 5xx responses rises.
//
// Exit code 0 = healthy, 1 = breach (or the analytics API could not be read).
// Violations print as TAB-separated CHECK/SOURCE/DETAIL rows, the same shape
// housing-freshness.yml and shorts-data-freshness.mjs use, so the issue body
// reads identically.
//
// ---------------------------------------------------------------------------
// WHY THE FILTERS ARE THE WHOLE POINT (2026-08-23)
// ---------------------------------------------------------------------------
// A naive "5xx rate on this zone" alarm is worthless here, because most of the
// zone's 5xx responses are not requests that failed — they are not requests at
// all. Measured over 24h on 2026-08-23:
//
//   * shorted.com.au   39,962 × 5xx, of which 39,926 (99.9%) were Cloudflare
//     EARLY HINTS PROBES (user-agent "nginx-ssl early hints" / "bastion early
//     hints"). Cloudflare fires these itself to harvest `Link: rel=preload`
//     headers; Next.js on Vercel emits none, so 96% of them timed out. Genuine
//     browser 5xx in the same window: 36, i.e. 0.02%.
//
//   * api.shorted.com.au  ~21% of requests logged as 504. Every one was a GET,
//     but those Connect-RPC paths are POST-only. They are the worker's own
//     Cache API operations surfacing in zone analytics: buildCacheKey()
//     synthesizes a GET Request as the cache key (the Cache API accepts GET
//     keys only), so `cache.match()` / `cache.put()` appear as GET/PUT rows
//     with originResponseStatus=0. The real origin is a *.run.app host OUTSIDE
//     this zone, so a genuine worker->origin fetch cannot appear here at all.
//     Filtering to POST leaves the real client traffic: 61 × 5xx of 14,292
//     requests, i.e. 0.43%.
//
// So: the frontend check EXCLUDES probe user-agents, and the API check counts
// POST only. Without those two filters this alarm would sit at 20-25% forever
// and teach everyone to ignore it — the same failure mode as the housing crawl
// freshness alarm that fired on its own designed steady state.
//
// Early Hints is now off (terraform/modules/cloudflare-edge/main.tf), which is
// why there is a third check: if probe volume returns, someone re-enabled it
// and the frontend is burning ~34k failed origin requests a day again.

export const GRAPHQL_ENDPOINT = "https://api.cloudflare.com/client/v4/graphql";
export const ZONE_ID = "41b338d2d75853d7bedb9a93f1e824f1";

export const FRONTEND_HOSTS = ["shorted.com.au", "www.shorted.com.au"];
export const API_HOST = "api.shorted.com.au";

// Cloudflare's own Early Hints probe user-agents. Matched case-insensitively on
// the substring "early hints" so a third internal variant is excluded too.
export const PROBE_UA_MARKER = "early hints";

// --- Thresholds ------------------------------------------------------------
// Every number below is measured, not guessed. Re-measure before changing one.

// Genuine (non-probe) frontend 5xx. Measured 0.02% over 176,480 requests, so
// 1% is ~50x headroom — high enough never to fire on background noise, low
// enough that a real regression on a page route is caught within a day.
export const FRONTEND_5XX_PCT = 1.0;

// API 5xx on POST traffic only. Measured 0.43% over 14,292 POSTs (61 × 500),
// so 2% is ~5x headroom. Tighter than the frontend because this surface has a
// real, non-zero baseline that we do NOT want to drift upward unnoticed.
export const API_5XX_PCT = 2.0;

// Paths whose requests are long-lived streams rather than calls. A timeout here
// is the platform ending a connection, not the origin failing a request.
export const STREAM_PATHS = ["/mcp"];
export function isStreamPath(path) {
  return typeof path === "string" && STREAM_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
}

// Regression guard: Early Hints is off, so probe volume should be ~0. A small
// floor absorbs any straggling cached probe rather than paging on a single row.
export const EARLY_HINTS_MAX = 500;

// The probe check deliberately uses a SHORTER window than the error rates.
// It is a binary "is the zone setting on or off" signal, not a rate: probes
// fire continuously while Early Hints is enabled, so a few hours is ample to
// detect it. Using the full 24h window would instead mean that for a whole day
// after any fix the sentinel keeps reporting the pre-fix probes and files an
// issue that is already resolved — a guaranteed day-one false alarm, which is
// the fastest way to teach everyone to ignore a red sentinel.
export const PROBE_WINDOW_HOURS = 6;

// Denominator floors. Without these a quiet window (3 requests, 1 error) reads
// as a 33% error rate and pages at 3am over nothing.
export const MIN_FRONTEND_REQUESTS = 500;
export const MIN_API_REQUESTS = 200;

export const WINDOW_HOURS = 24;

// How many failing path/status rows to fetch, and how many to print.
export const PATH_ROWS = 100;
export const PATH_REPORT_ROWS = 10;

// ---------------------------------------------------------------------------

// Next.js image optimizer route. Its failures name only the route, not the
// picture that failed, so the run looks the source image up separately.
export const IMAGE_PATH = "/_next/image";
export const IMAGE_ROWS = 50;

/** ISO-8601 seconds, which is what the Cloudflare `Time` scalar accepts. */
export function isoSeconds(date) {
  return `${date.toISOString().slice(0, 19)}Z`;
}

// Frontend rows count end-user requests only. A Worker's Cache API lookup that
// misses is logged as a 504 with requestSource "edgeWorkerCacheAPI" and no
// user-agent; the Worker just sees `undefined` and carries on. The public map
// document Worker (services/edge-worker/public-documents.js) checks its named
// cache on every /housing/<state> request, so from 9 Dec its misses were
// counted as failures: 2,752 of the 2,829 frontend 5xx in the 13 Dec run.
// "eyeball" is the filter Cloudflare's own dashboard applies. The probe check
// below stays unfiltered on purpose, because Early Hints probes are not
// eyeball traffic either.
export const FRONTEND_REQUEST_SOURCE = "eyeball";

export function buildQuery() {
  const base = "datetime_geq:$since,datetime_leq:$until";
  const feHosts = JSON.stringify(FRONTEND_HOSTS);
  const fe = `${base},requestSource:"${FRONTEND_REQUEST_SOURCE}",clientRequestHTTPHost_in:${feHosts}`;
  return (
    "query($zid:String!,$since:Time!,$until:Time!,$probeSince:Time!){viewer{zones(filter:{zoneTag:$zid}){" +
    // Frontend 5xx, broken down by user-agent so probes can be subtracted.
    `frontend5xx:httpRequestsAdaptiveGroups(limit:200,filter:{${fe},edgeResponseStatus_geq:500,edgeResponseStatus_leq:599},orderBy:[count_DESC])` +
    "{count dimensions{userAgent}}" +
    // Where the frontend 5xx land, so an alert names the failing pages
    // instead of only a rate. Reporting only: the alarm still uses the
    // user-agent rows above, which is where probes are subtracted.
    `frontend5xxPaths:httpRequestsAdaptiveGroups(limit:${PATH_ROWS},filter:{${fe},edgeResponseStatus_geq:500,edgeResponseStatus_leq:599},orderBy:[count_DESC])` +
    "{count dimensions{clientRequestPath edgeResponseStatus}}" +
    // Frontend denominator.
    `frontendAll:httpRequestsAdaptiveGroups(limit:1,filter:{${fe}})` +
    "{count}" +
    // API, POST only, by status — numerator and denominator in one shot.
    `apiPost:httpRequestsAdaptiveGroups(limit:100,filter:{${base},clientRequestHTTPHost:"${API_HOST}",clientRequestHTTPMethodName:"POST"},orderBy:[count_DESC])` +
    "{count dimensions{edgeResponseStatus clientRequestPath}}" +
    // Early Hints probe volume across the whole zone (regression guard), over
    // the SHORT window — see PROBE_WINDOW_HOURS.
    "probes:httpRequestsAdaptiveGroups(limit:50,filter:{datetime_geq:$probeSince,datetime_leq:$until},orderBy:[count_DESC])" +
    "{count dimensions{userAgent}}" +
    "}}}"
  );
}

/**
 * The failing /_next/image requests by query string (which carries the source
 * image as ?url=) and by the status the origin itself sent. Kept out of
 * buildQuery() on purpose: it is reporting only, so a field Cloudflare rejects
 * here must never stop the alarm itself from running.
 */
export function buildImageQuery() {
  const feHosts = JSON.stringify(FRONTEND_HOSTS);
  const fe =
    `datetime_geq:$since,datetime_leq:$until,requestSource:"${FRONTEND_REQUEST_SOURCE}",` +
    `clientRequestHTTPHost_in:${feHosts},clientRequestPath:"${IMAGE_PATH}"`;
  return (
    "query($zid:String!,$since:Time!,$until:Time!){viewer{zones(filter:{zoneTag:$zid}){" +
    `image5xx:httpRequestsAdaptiveGroups(limit:${IMAGE_ROWS},filter:{${fe},edgeResponseStatus_geq:500,edgeResponseStatus_leq:599},orderBy:[count_DESC])` +
    "{count dimensions{clientRequestQuery edgeResponseStatus originResponseStatus}}" +
    "}}}"
  );
}

async function graphql({ fetchImpl, token, query, variables }) {
  const res = await fetchImpl(GRAPHQL_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) {
    throw new Error(`Cloudflare GraphQL HTTP ${res.status}`);
  }
  const payload = await res.json();
  if (payload.errors?.length) {
    // Surfacing the message verbatim matters: the usual failure is a token
    // missing `com.cloudflare.api.account.zone.analytics.read`, and that reads
    // nothing like a data problem.
    throw new Error(`Cloudflare GraphQL: ${payload.errors[0].message}`);
  }
  const zone = payload?.data?.viewer?.zones?.[0];
  if (!zone) throw new Error("Cloudflare GraphQL returned no zone data");
  return zone;
}

export async function fetchImageFailures({
  fetchImpl = fetch,
  token,
  zoneId = ZONE_ID,
  now = new Date(),
  windowHours = WINDOW_HOURS,
} = {}) {
  const until = new Date(now.getTime());
  const since = new Date(now.getTime() - windowHours * 3600 * 1000);
  const zone = await graphql({
    fetchImpl,
    token,
    query: buildImageQuery(),
    variables: { zid: zoneId, since: isoSeconds(since), until: isoSeconds(until) },
  });
  return zone.image5xx || [];
}

/**
 * Turn the image rows into one line per source picture: the decoded ?url=,
 * the status Cloudflare returned and the one the origin sent (0 means the
 * origin never answered, so Cloudflare made the error itself).
 */
export function imageFailureSources(rows) {
  const bySource = new Map();
  for (const r of rows || []) {
    const query = r.dimensions?.clientRequestQuery || "";
    let source = "(no url)";
    try {
      source = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query).get("url") || source;
    } catch {
      // A malformed query keeps the placeholder.
    }
    const edge = Number(r.dimensions?.edgeResponseStatus);
    const origin = Number(r.dimensions?.originResponseStatus ?? 0);
    const key = `${source}\t${edge}\t${origin}`;
    const prev = bySource.get(key);
    if (prev) prev.count += r.count;
    else bySource.set(key, { source, edgeStatus: edge, originStatus: origin, count: r.count });
  }
  return [...bySource.values()].sort((a, b) => b.count - a.count);
}

export async function fetchSnapshot({
  fetchImpl = fetch,
  token,
  zoneId = ZONE_ID,
  now = new Date(),
  windowHours = WINDOW_HOURS,
} = {}) {
  if (!token) throw new Error("CLOUDFLARE_ANALYTICS_TOKEN is not set");

  const until = new Date(now.getTime());
  const since = new Date(now.getTime() - windowHours * 3600 * 1000);
  const probeSince = new Date(now.getTime() - PROBE_WINDOW_HOURS * 3600 * 1000);

  return graphql({
    fetchImpl,
    token,
    query: buildQuery(),
    variables: {
      zid: zoneId,
      since: isoSeconds(since),
      until: isoSeconds(until),
      probeSince: isoSeconds(probeSince),
    },
  });
}

function isProbeUA(ua) {
  return (ua || "").toLowerCase().includes(PROBE_UA_MARKER);
}

/** Reduce the raw zone response into the handful of numbers we alert on. */
export function summarize(zone) {
  const fe5xxRows = zone.frontend5xx || [];
  const frontend5xxTotal = fe5xxRows.reduce((n, r) => n + r.count, 0);
  const frontend5xxProbes = fe5xxRows
    .filter((r) => isProbeUA(r.dimensions?.userAgent))
    .reduce((n, r) => n + r.count, 0);

  // /mcp is a HELD-OPEN STREAM, not a request/response call, so it does not
  // belong in a request error rate — in either the numerator or the
  // denominator. Measured 2026-09-10: all 53 API POST 5xx in 24h were 504s on
  // /mcp, each running 299.98s, i.e. Cloud Run's 300s request timeout ending a
  // stream (Cloudflare relabels it 524). Latencies were instant or exactly
  // 300s with nothing between — the signature of a stream lifetime, not a
  // failing service. Left in, they fired this check every few days against a
  // ~200-request daily denominator where 2% is about four requests. This is
  // the same lesson as the GET rows above: count requests, not connections.
  const apiRows = (zone.apiPost || []).filter((r) => !isStreamPath(r.dimensions?.clientRequestPath));
  const apiTotal = apiRows.reduce((n, r) => n + r.count, 0);
  const apiPost5xx = apiRows
    .filter((r) => {
      const s = Number(r.dimensions?.edgeResponseStatus);
      return s >= 500 && s <= 599;
    })
    .reduce((n, r) => n + r.count, 0);
  // Still counted, and still reported — silence about it would be its own bug.
  const mcpStreamTimeouts = (zone.apiPost || [])
    .filter((r) => {
      const s = Number(r.dimensions?.edgeResponseStatus);
      return isStreamPath(r.dimensions?.clientRequestPath) && s >= 500 && s <= 599;
    })
    .reduce((n, r) => n + r.count, 0);

  const probeRequests = (zone.probes || [])
    .filter((r) => isProbeUA(r.dimensions?.userAgent))
    .reduce((n, r) => n + r.count, 0);

  return {
    ...failingPages(zone),
    frontendRequests: zone.frontendAll?.[0]?.count ?? 0,
    frontend5xxTotal,
    frontend5xxProbes,
    // The number that actually means "users saw an error".
    frontend5xxReal: frontend5xxTotal - frontend5xxProbes,
    apiPostRequests: apiTotal,
    apiPost5xx,
    mcpStreamTimeouts,
    probeRequests,
  };
}

/**
 * Group the frontend 5xx by page and by site section (the first path
 * segment, so /shorts/BHP and /shorts/CBA both count toward /shorts), and
 * list the user-agents behind the genuine ones. Probe rows are included in
 * the path rows: Cloudflare cannot subtract them per path.
 */
export function failingPages(zone) {
  const pathRows = zone.frontend5xxPaths || [];
  const sections = new Map();
  for (const r of pathRows) {
    const path = r.dimensions?.clientRequestPath || "(unknown)";
    const section = path.startsWith("/") ? "/" + (path.split("/")[1] || "") : path;
    sections.set(section, (sections.get(section) || 0) + r.count);
  }
  const userAgents = (zone.frontend5xx || [])
    .filter((r) => !isProbeUA(r.dimensions?.userAgent))
    .map((r) => ({ userAgent: r.dimensions?.userAgent || "(none)", count: r.count }));
  return {
    failingPaths: pathRows.map((r) => ({
      path: r.dimensions?.clientRequestPath || "(unknown)",
      status: Number(r.dimensions?.edgeResponseStatus),
      count: r.count,
    })),
    failingSections: [...sections]
      .map(([section, count]) => ({ section, count }))
      .sort((a, b) => b.count - a.count),
    failingUserAgents: userAgents,
  };
}

const pct = (n, d) => (d > 0 ? (100 * n) / d : 0);
const fmt = (v) => `${v.toFixed(2)}%`;

/** @returns {Array<{check:string,source:string,detail:string}>} violations */
export function evaluate(summary, thresholds = {}) {
  const {
    frontendPct = FRONTEND_5XX_PCT,
    apiPct = API_5XX_PCT,
    earlyHintsMax = EARLY_HINTS_MAX,
    minFrontend = MIN_FRONTEND_REQUESTS,
    minApi = MIN_API_REQUESTS,
  } = thresholds;

  const violations = [];

  if (summary.frontendRequests >= minFrontend) {
    const rate = pct(summary.frontend5xxReal, summary.frontendRequests);
    if (rate > frontendPct) {
      violations.push({
        check: "FRONTEND_5XX",
        source: FRONTEND_HOSTS.join(","),
        detail:
          `${fmt(rate)} of ${summary.frontendRequests} requests returned 5xx ` +
          `(${summary.frontend5xxReal} genuine, probes excluded) — threshold ${fmt(frontendPct)}`,
      });
    }
  }

  if (summary.apiPostRequests >= minApi) {
    const rate = pct(summary.apiPost5xx, summary.apiPostRequests);
    if (rate > apiPct) {
      violations.push({
        check: "API_5XX",
        source: API_HOST,
        detail:
          `${fmt(rate)} of ${summary.apiPostRequests} POST requests returned 5xx ` +
          `(${summary.apiPost5xx}) — threshold ${fmt(apiPct)}. NOTE: GET rows on ` +
          `this host are Cache API operations, not requests; do not count them.`,
      });
    }
  }

  if (summary.probeRequests > earlyHintsMax) {
    violations.push({
      check: "EARLY_HINTS_REENABLED",
      source: "cloudflare zone setting",
      detail:
        `${summary.probeRequests} Early Hints probe requests in the last ${PROBE_WINDOW_HOURS}h ` +
        `(threshold ${earlyHintsMax}). ` +
        `Early Hints should be OFF — 96% of these probes time out against Vercel and ` +
        `generate ~34k failed origin requests/day. Check early_hints in ` +
        `terraform/modules/cloudflare-edge/main.tf.`,
    });
  }

  return violations;
}

export async function run({
  fetchImpl = fetch,
  token = process.env.CLOUDFLARE_ANALYTICS_TOKEN,
  zoneId = process.env.CLOUDFLARE_ZONE_ID || ZONE_ID,
  now = new Date(),
  out = console,
} = {}) {
  let zone;
  try {
    zone = await fetchSnapshot({ fetchImpl, token, zoneId, now });
  } catch (err) {
    // A sentinel that cannot read its own data source must fail loudly rather
    // than report "healthy".
    out.log(["QUERY_FAILED", "cloudflare-graphql", err.message].join("\t"));
    return 1;
  }

  const summary = summarize(zone);
  const violations = evaluate(summary);

  out.log(
    `frontend: ${summary.frontendRequests} requests, ` +
      `${summary.frontend5xxReal} genuine 5xx (${fmt(pct(summary.frontend5xxReal, summary.frontendRequests))}), ` +
      `${summary.frontend5xxProbes} probe 5xx excluded`,
  );
  out.log(
    `api POST: ${summary.apiPostRequests} requests, ` +
      `${summary.apiPost5xx} 5xx (${fmt(pct(summary.apiPost5xx, summary.apiPostRequests))})` +
      `, ${summary.mcpStreamTimeouts} /mcp stream timeouts excluded`,
  );
  out.log(`early-hints probes (last ${PROBE_WINDOW_HOURS}h): ${summary.probeRequests}`);

  for (const v of violations) {
    out.log([v.check, v.source, v.detail].join("\t"));
  }

  if (summary.frontend5xxTotal > 0) {
    const top = (rows) => rows.slice(0, PATH_REPORT_ROWS);
    const shown = summary.failingPaths.reduce((n, r) => n + r.count, 0);
    out.log(`frontend 5xx by section (top ${PATH_ROWS} paths, ${shown} of ${summary.frontend5xxTotal} 5xx, probes included):`);
    for (const r of top(summary.failingSections)) {
      out.log(`  ${r.section}\t${r.count} (${fmt(pct(r.count, summary.frontend5xxTotal))})`);
    }
    out.log("frontend 5xx by page:");
    for (const r of top(summary.failingPaths)) out.log(`  ${r.status}\t${r.path}\t${r.count}`);
    out.log("genuine frontend 5xx by user-agent:");
    for (const r of top(summary.failingUserAgents)) out.log(`  ${r.count}\t${r.userAgent}`);
  }

  // Name the pictures behind image optimizer failures. Reporting only: if this
  // lookup fails, the run says so and the exit code stays the alarm's.
  if (summary.failingPaths.some((r) => r.path === IMAGE_PATH)) {
    try {
      const rows = await fetchImageFailures({ fetchImpl, token, zoneId, now });
      const sources = imageFailureSources(rows);
      out.log(`${IMAGE_PATH} 5xx by source image (edge status / origin status, 0 = origin never answered):`);
      for (const r of sources.slice(0, PATH_REPORT_ROWS)) {
        out.log(`  ${r.count}\t${r.edgeStatus}/${r.originStatus}\t${r.source}`);
      }
    } catch (err) {
      out.log(`${IMAGE_PATH} source images unavailable: ${err.message}`);
    }
  }
  return violations.length > 0 ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = await run();
}
