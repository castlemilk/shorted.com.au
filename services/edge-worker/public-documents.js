// These ISR pages render the same public data for every visitor. Only their
// client islands read the listed query parameters, from the browser location.
const housing = /^\/housing\/(act|nsw|nt|qld|sa|tas|vic|wa)$/;
const housingFilters = new Set(["sal", "overlays", "metric", "level", "boundaries"]);
const ownershipFilters = new Set(["sel", "sector"]);
const nextVary = new Set(["accept-encoding", "rsc", "next-router-prefetch", "next-router-state-tree", "next-router-segment-prefetch"]);
const maxDocumentBytes = 2 * 1024 * 1024;

// An unfamiliar client header may select an origin representation. Let the
// origin handle it, including sessions, conditional reads and Next navigation.
const documentHeaders = new Set([
  "accept", "accept-encoding", "accept-language", "connection", "host", "priority", "referer", "user-agent",
  "upgrade-insecure-requests", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site", "sec-fetch-user",
  "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform",
  "cdn-loop", "cf-connecting-ip", "cf-ipcountry", "cf-ray", "cf-visitor", "x-forwarded-proto", "x-forwarded-for",
]);

function eligible(request, url, filters) {
  if (request.method !== "GET" || url.origin !== "https://shorted.com.au") return false;
  const headers = request.headers;
  if (!headers.get("accept")?.split(",").some(type => type.trim().toLowerCase() === "text/html")) return false;
  if (headers.has("sec-fetch-dest") && headers.get("sec-fetch-dest") !== "document") return false;
  for (const name of headers.keys()) if (!documentHeaders.has(name)) return false;
  for (const name of url.searchParams.keys()) if (!filters.has(name)) return false;
  return true;
}

function publishedTTL(response, isHousing) {
  const h = response.headers;
  if (response.status !== 200 || h.has("set-cookie") || h.has("cf-mitigated") || h.has("content-range") ||
      !/^text\/html(?:;|$)/i.test(h.get("content-type") ?? "") || h.get("x-vercel-cache") !== "HIT") return 0;
  if (!/(?:^|,)\s*public\s*(?:,|$)/i.test(h.get("cache-control") ?? "")) return 0;
  let freshness = isHousing ? 86400 : 3600;
  for (const name of ["cache-control", "cdn-cache-control", "cloudflare-cdn-cache-control", "vercel-cdn-cache-control"]) {
    const directives = h.get(name) ?? "";
    if (/(?:no-store|private|no-cache)/i.test(directives)) return 0;
    for (const directive of directives.split(",")) {
      const [key, raw] = directive.trim().toLowerCase().split("=");
      if (key !== "s-maxage" && !(name !== "cache-control" && key === "max-age")) continue;
      if (!/^\d+$/.test(raw ?? "")) return 0;
      freshness = Math.min(freshness, Number(raw));
    }
  }
  if ((h.get("vary") ?? "").split(",").some(name => name.trim() && !nextVary.has(name.trim().toLowerCase()))) return 0;
  if (/nonce-/i.test(h.get("content-security-policy") ?? "")) return 0;
  const age = Number(h.get("age") ?? 0);
  return Number.isSafeInteger(age) && age >= 0 ? Math.max(0, Math.min(3600, freshness - age)) : 0;
}

async function publishedBody(response, marker) {
  if (!response.body) return null;
  if (Number(response.headers.get("content-length")) > maxDocumentBytes) {
    await response.body.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxDocumentBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  const html = new TextDecoder().decode(body);
  if (!html.includes('data-public-document="' + marker + '"') || !html.includes("</html>") ||
      /data-isr-shell="empty"|__CF\$cv\$?params|\/cdn-cgi\/challenge-platform|\snonce=["']/i.test(html)) return null;
  return body;
}

function view(response, outcome) {
  const result = new Response(response.body, response);
  result.headers.set("cache-control", "private, no-store");
  result.headers.set("x-shorted-document-cache", outcome);
  return result;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const isHousing = housing.test(url.pathname);
    if (!isHousing && url.pathname !== "/ownership/connections") return fetch(request);
    function record(outcome) {
      try {
        env.DOCUMENT_CACHE?.writeDataPoint({ indexes: [url.pathname], blobs: [outcome] });
      } catch {
        // A telemetry failure must not fail the navigation.
      }
    }
    if (!eligible(request, url, isHousing ? housingFilters : ownershipFilters)) {
      record("bypass");
      return fetch(request);
    }
    let cache;
    // A named cache keeps edge-only entries separate from ordinary CDN reads.
    // The zone bypasses HTML. Override that rule only on this named Cache API
    // key, never on the actual origin fetch or the visitor's response.
    const key = new Request(url.origin + url.pathname, { cf: { cacheEverything: true } });
    try {
      cache = await caches.open("shorted-public-documents-v1");
      const existing = await cache.match(key);
      if (existing?.status === 204) {
        record("unpublished");
        return fetch(request);
      }
      if (existing) {
        record("hit");
        return view(existing, "HIT");
      }
    } catch {
      record("unavailable");
      return fetch(request);
    }
    // Only a canonical anonymous request may populate this shared cache.
    const canonical = new Request(key.url, {
      headers: { accept: "text/html", "user-agent": "Shorted-Public-Documents/1.0" },
      redirect: "manual",
    });
    try {
      const response = await fetch(canonical);
      const ttl = publishedTTL(response, isHousing);
      if (ttl) {
        const body = await publishedBody(response, isHousing ? "housing-state-v1" : "ownership-connections-v1");
        if (body) {
          const headers = new Headers(response.headers);
          for (const name of ["age", "date", "cf-ray", "cf-cache-status", "x-vercel-id", "x-vercel-cache",
            "content-encoding", "content-length", "transfer-encoding", "etag", "cdn-cache-control",
            "vercel-cdn-cache-control", "cloudflare-cdn-cache-control"]) headers.delete(name);
          headers.set("cache-control", "public, max-age=" + ttl);
          const stored = new Response(body, { headers });
          ctx.waitUntil(cache.put(key, stored.clone()).catch(() => record("write-error")));
          record("miss");
          return view(stored, "MISS");
        }
      } else {
        await response.body?.cancel();
      }
    } catch {
      // An origin or stream error during the cache fill must not break the page.
    }
    // During outages and while an older ISR deployment is serving, retry the
    // candidate at most once per minute in a warm colo. No origin body is saved.
    ctx.waitUntil(cache.put(key, new Response(null, {
      status: 204, headers: { "cache-control": "public, max-age=60" },
    })).catch(() => record("write-error")));
    record("unpublished");
    return fetch(request);
  },
};
