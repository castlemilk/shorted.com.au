#!/usr/bin/env node
/**
 * Dual-origin smoke test for shorted-web on DeepHost + Vercel hot standby.
 *
 * Designed specifically to catch mixed-origin CSS/JS chunk 404s, broken HTML,
 * commit drift, broken OG JPEG rendering (sharp), and broken /_next/image
 * before enabling or ramping the Flaggr `shorted-web-deephost-primary` flag.
 *
 * Usage:
 *   node scripts/smoke-deephost-web.mjs
 *   DEEPHOST_ORIGIN=https://... VERCEL_ORIGIN=https://... CANARY_EDGE_ORIGIN=https://shorted.com.au node scripts/smoke-deephost-web.mjs
 */

const STATIC_ASSET_RE = /\/_next\/static\/(?:css|chunks)\/[a-zA-Z0-9._/%-]+\.(?:css|js)/g;

export function extractStaticAssets(html) {
  const matches = String(html || "").match(STATIC_ASSET_RE) || [];
  return [...new Set(matches)];
}

export async function runDeepHostSmoke({
  deephostOrigin = "https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com",
  vercelOrigin = "https://shorted-com-au.vercel.app",
  canaryEdgeOrigin = "",
  canaryHeader = "",
  routes = ["/", "/shorts/BHP", "/housing", "/ownership", "/news", "/blog"],
  checkCommitParity = false,
  fetchImpl = fetch,
}) {
  const dh = deephostOrigin.replace(/\/+$/, "");
  const vc = vercelOrigin ? vercelOrigin.replace(/\/+$/, "") : "";
  const edge = canaryEdgeOrigin ? canaryEdgeOrigin.replace(/\/+$/, "") : "";
  const failures = [];
  const summary = {
    deephostCommit: "",
    vercelCommit: "",
    routesChecked: 0,
    deephostAssetsChecked: 0,
    crossOriginAssetsChecked: 0,
    ogImageOk: false,
    nextImageOk: false,
  };

  // 1. /api/version on DeepHost (+ optional parity check with Vercel)
  const dhVerRes = await fetchImpl(`${dh}/api/version`);
  if (!dhVerRes.ok) {
    failures.push(`DeepHost /api/version returned ${dhVerRes.status}`);
  } else {
    const dhVer = await dhVerRes.json().catch(() => ({}));
    summary.deephostCommit = String(dhVer.gitCommit || "");
    if (!summary.deephostCommit) failures.push("DeepHost /api/version missing gitCommit");
  }

  if (vc) {
    const vcVerRes = await fetchImpl(`${vc}/api/version`);
    if (vcVerRes.ok) {
      const vcVer = await vcVerRes.json().catch(() => ({}));
      summary.vercelCommit = String(vcVer.gitCommit || "");
      if (checkCommitParity && summary.deephostCommit && summary.vercelCommit && summary.deephostCommit !== summary.vercelCommit) {
        failures.push(`Commit drift: DeepHost=${summary.deephostCommit} vs Vercel=${summary.vercelCommit}`);
      }
    }
  }

  // 2. HTML routes on DeepHost + collect every referenced /_next/static/* asset
  const dhAssetSet = new Set();
  for (const route of routes) {
    summary.routesChecked += 1;
    const res = await fetchImpl(`${dh}${route}`, { redirect: "manual" });
    if (res.status !== 200) {
      failures.push(`DeepHost GET ${route} returned ${res.status}`);
      continue;
    }
    const html = await res.text();
    if (!html.includes("</html>")) {
      failures.push(`DeepHost GET ${route} returned truncated HTML`);
      continue;
    }
    const assets = extractStaticAssets(html);
    if (assets.length === 0) {
      failures.push(`DeepHost GET ${route} referenced 0 /_next/static assets`);
    }
    for (const asset of assets) dhAssetSet.add(asset);
  }

  // 3. Verify EVERY CSS/JS chunk referenced by DeepHost HTML returns 200 with valid MIME
  for (const asset of dhAssetSet) {
    summary.deephostAssetsChecked += 1;
    const res = await fetchImpl(`${dh}${asset}`);
    const body = await res.arrayBuffer();
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const expectedMime = asset.endsWith(".css") ? "text/css" : "javascript";
    if (res.status !== 200 || body.byteLength === 0 || !ct.includes(expectedMime)) {
      failures.push(`DeepHost static asset ${asset}: status=${res.status} bytes=${body.byteLength} ct=${ct}`);
    }
  }

  // 4. Cross-origin chunk compatibility check (catches mixed Vercel HTML + DeepHost static 404s!)
  if (vc && edge) {
    const vcHomeRes = await fetchImpl(`${vc}/`, { redirect: "manual" });
    if (vcHomeRes.ok) {
      const vcAssets = extractStaticAssets(await vcHomeRes.text()).slice(0, 12);
      const headers = canaryHeader ? { "X-Shorted-Canary-Target": canaryHeader } : {};
      for (const asset of vcAssets) {
        summary.crossOriginAssetsChecked += 1;
        const res = await fetchImpl(`${edge}${asset}`, { headers });
        const body = await res.arrayBuffer();
        if (res.status !== 200 || body.byteLength === 0) {
          failures.push(`Cross-origin asset ${asset} via ${edge} returned ${res.status} (${body.byteLength}B)`);
        }
      }
    }
  }

  // 5. Sharp-backed OG JPEG and /_next/image optimization
  const ogRes = await fetchImpl(`${dh}/shorts/BHP/opengraph-image`);
  const ogBuf = await ogRes.arrayBuffer();
  const ogCt = (ogRes.headers.get("content-type") || "").toLowerCase();
  if (ogRes.status === 200 && ogBuf.byteLength > 5_000 && ogCt.includes("image/jpeg")) {
    summary.ogImageOk = true;
  } else {
    failures.push(`DeepHost OG image failed: status=${ogRes.status} bytes=${ogBuf.byteLength} ct=${ogCt}`);
  }

  const imgRes = await fetchImpl(`${dh}/_next/image?url=%2Ficon-512.png&w=64&q=75`, {
    headers: { Accept: "image/webp,image/*,*/*" },
  });
  const imgBuf = await imgRes.arrayBuffer();
  const imgCt = (imgRes.headers.get("content-type") || "").toLowerCase();
  if (imgRes.status === 200 && imgBuf.byteLength > 100 && imgCt.startsWith("image/")) {
    summary.nextImageOk = true;
  } else {
    failures.push(`DeepHost /_next/image failed: status=${imgRes.status} bytes=${imgBuf.byteLength} ct=${imgCt}`);
  }

  return { ok: failures.length === 0, summary, failures };
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  runDeepHostSmoke({
    deephostOrigin: process.env.DEEPHOST_ORIGIN || "https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com",
    vercelOrigin: process.env.VERCEL_ORIGIN ?? "https://shorted-com-au.vercel.app",
    canaryEdgeOrigin: process.env.CANARY_EDGE_ORIGIN || "",
    canaryHeader: process.env.CANARY_HEADER || "",
    checkCommitParity: process.env.CHECK_COMMIT_PARITY === "true",
  })
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      if (!result.ok) process.exit(1);
    })
    .catch((err) => {
      console.error(`❌ Smoke test crashed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
