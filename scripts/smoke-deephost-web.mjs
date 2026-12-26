#!/usr/bin/env node
/**
 * Dual-origin smoke test for shorted-web on DeepHost + Vercel hot standby.
 *
 * Designed specifically to catch mixed-origin CSS/JS chunk 404s, broken HTML,
 * commit drift, broken OG JPEG rendering (sharp), broken /_next/image, and a
 * build that cannot read its Flaggr flags, before enabling or ramping the
 * Flaggr `shorted-web-deephost-primary` flag.
 *
 * Usage:
 *   node scripts/smoke-deephost-web.mjs
 *   DEEPHOST_ORIGIN=https://... VERCEL_ORIGIN=https://... CANARY_EDGE_ORIGIN=https://shorted.com.au node scripts/smoke-deephost-web.mjs
 */

import { createHmac } from "node:crypto";

const STATIC_ASSET_RE = /\/_next\/static\/(?:css|chunks)\/[a-zA-Z0-9._/%-]+\.(?:css|js)/g;
const EMPTY_SHELL_RE = /data-isr-shell="empty"|Ownership data is not available yet/i;
const FLAGGR_TARGET_TTL_SEC = 86_400;

function toBase64Url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Mints a `shorted_flaggr_target` cookie value byte-for-byte compatible with
 * `services/edge-worker/auth-session.js` (`signFlaggrTargetCookie`).
 */
export function mintSignedFlaggrTargetCookie(email, userId, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret) return "";
  const normEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const normUserId = typeof userId === "string" ? userId.trim() : "";
  if (!normEmail && !normUserId) return "";
  const payload = JSON.stringify({ e: normEmail, u: normUserId, exp: nowSec + FLAGGR_TARGET_TTL_SEC });
  const data = `v1.${toBase64Url(Buffer.from(payload, "utf8"))}`;
  const sig = createHmac("sha256", secret).update(data).digest();
  return `${data}.${toBase64Url(sig)}`;
}

export function extractStaticAssets(html) {
  const matches = String(html || "").match(STATIC_ASSET_RE) || [];
  return [...new Set(matches)];
}

/**
 * What the DeepHost build says about Flaggr: "answered", "no answer", "not set up", or "not
 * reported". A flag that is off is not a fault, so none is looked at. "no answer" is asked again,
 * because the site itself waits 15 s after a failed read.
 */
async function readFlaggrState(origin, { fetchImpl, sleepImpl, attempts }) {
  let state = "not reported";
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1) await sleepImpl(10_000);
    const res = await fetchImpl(`${origin}/api/flags`, { headers: { "Cache-Control": "no-cache" } });
    const body = res.ok ? await res.json().catch(() => ({})) : {};
    state = typeof body.flaggr === "string" ? body.flaggr : "not reported";
    if (state !== "no answer") break;
  }
  return state;
}

export async function runDeepHostSmoke({
  deephostOrigin = "https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com",
  vercelOrigin = "https://shorted-com-au.vercel.app",
  canaryEdgeOrigin = "",
  canaryHeader = "",
  canaryEmail = "",
  canaryUserId = "",
  flaggrApiKey = "",
  checkFlaggr = false,
  flaggrAttempts = 10,
  shellAttempts = 10,
  edgeBypassSecret = "",
  expectAnonymousOrigin = "vercel",
  routes = ["/", "/shorts/BHP", "/housing", "/ownership", "/news", "/blog"],
  checkCommitParity = false,
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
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
    canaryCheckOk: null,
    canaryAssetsChecked: 0,
    flaggr: null,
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

  // 1b. Can this build read Flaggr? Without it the redesign, the politicians pages and the stock
  // verdict are all off, and only the server log says why.
  if (checkFlaggr) {
    summary.flaggr = await readFlaggrState(dh, { fetchImpl, sleepImpl, attempts: flaggrAttempts });
    if (summary.flaggr !== "answered") {
      failures.push(
        `DeepHost cannot read its feature flags (Flaggr: ${summary.flaggr}). Check that Flaggr is up, and FLAGGR_API_KEY and FLAGGR_SERVICE_ID in Cuttlefish`,
      );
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
    let html = await res.text();
    // A page can be empty for a moment, when a read of its data fails. A visit starts a new one,
    // which is the page a visitor must get soon after.
    for (let attempt = 1; attempt < shellAttempts && EMPTY_SHELL_RE.test(html); attempt += 1) {
      await sleepImpl(3000);
      html = await (await fetchImpl(`${dh}${route}`, { redirect: "manual" })).text();
    }
    if (!html.includes("</html>")) {
      failures.push(`DeepHost GET ${route} returned truncated HTML`);
      continue;
    }
    if (EMPTY_SHELL_RE.test(html)) {
      failures.push(`DeepHost GET ${route} rendered an empty ISR shell`);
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
  const signedCanaryCookie = edge && canaryEmail && flaggrApiKey
    ? mintSignedFlaggrTargetCookie(canaryEmail, canaryUserId, flaggrApiKey)
    : "";
  // For the public address only: Cloudflare may challenge a caller that is not a browser.
  // Its rule wants this name and the secret together (terraform/modules/cloudflare-edge/main.tf).
  const edgeHeaders = edgeBypassSecret
    ? { "User-Agent": "Mozilla/5.0 Shorted-E2E/1.0", "X-Shorted-Testing-Bypass": edgeBypassSecret }
    : {};
  const canaryReqHeaders = { ...edgeHeaders };
  if (canaryHeader) canaryReqHeaders["X-Shorted-Canary-Target"] = canaryHeader;
  if (signedCanaryCookie) canaryReqHeaders.Cookie = `shorted_flaggr_target=${signedCanaryCookie}`;

  if (vc && edge) {
    const vcHomeRes = await fetchImpl(`${vc}/`, { redirect: "manual" });
    if (vcHomeRes.ok) {
      const vcAssets = extractStaticAssets(await vcHomeRes.text()).slice(0, 12);
      for (const asset of vcAssets) {
        summary.crossOriginAssetsChecked += 1;
        const res = await fetchImpl(`${edge}${asset}`, { headers: canaryReqHeaders });
        const body = await res.arrayBuffer();
        if (res.status !== 200 || body.byteLength === 0) {
          failures.push(`Cross-origin asset ${asset} via ${edge} returned ${res.status} (${body.byteLength}B)`);
        }
      }
    }
    // Also verify DeepHost-hashed chunks resolve through the public edge (anonymous path -> symmetric fallback)
    for (const asset of [...dhAssetSet].slice(0, 8)) {
      summary.crossOriginAssetsChecked += 1;
      const res = await fetchImpl(`${edge}${asset}`, { headers: edgeHeaders });
      const body = await res.arrayBuffer();
      if (res.status !== 200 || body.byteLength === 0) {
        failures.push(`Reverse cross-origin asset ${asset} via ${edge} returned ${res.status} (${body.byteLength}B)`);
      }
    }
  }

  // 4b. Optional HMAC canary targeting verification (e.g. ben.ebsworth@gmail.com-only canary)
  if (signedCanaryCookie) {
    let canaryOk = true;
    // Probe /api/version (uncached) so anonymous/forged requests always hit web-origin-router rather than edge KV.
    const anonRes = await fetchImpl(`${edge}/api/version`, { redirect: "manual", headers: edgeHeaders });
    const anonOrigin = anonRes.headers.get("x-shorted-web-origin") || "";
    if (expectAnonymousOrigin && anonOrigin !== expectAnonymousOrigin) {
      canaryOk = false;
      failures.push(`Canary anonymous GET ${edge}/api/version expected origin=${expectAnonymousOrigin}, got ${anonOrigin}`);
    }
    anonRes.body?.cancel?.().catch(() => {});

    const spoofRes = await fetchImpl(`${edge}/api/version`, {
      redirect: "manual",
      headers: { ...edgeHeaders, Cookie: "shorted_flaggr_target=v1.ZmFrZQ.invalid_sig" },
    });
    const spoofOrigin = spoofRes.headers.get("x-shorted-web-origin") || "";
    if (expectAnonymousOrigin && spoofOrigin !== expectAnonymousOrigin) {
      canaryOk = false;
      failures.push(`Canary forged cookie GET ${edge}/api/version expected origin=${expectAnonymousOrigin}, got ${spoofOrigin}`);
    }
    spoofRes.body?.cancel?.().catch(() => {});

    const canaryAssets = new Set();
    for (const canaryPath of ["/api/version", "/", "/ownership"]) {
      const visit = () => fetchImpl(`${edge}${canaryPath}`, {
        redirect: "manual",
        headers: { ...edgeHeaders, Cookie: `shorted_flaggr_target=${signedCanaryCookie}` },
      });
      let cRes = await visit();
      let cBody = await cRes.text();
      // DeepHost runs more than one copy of the site, and this may be the first visit to another.
      for (let attempt = 1; attempt < shellAttempts && EMPTY_SHELL_RE.test(cBody); attempt += 1) {
        await sleepImpl(3000);
        cRes = await visit();
        cBody = await cRes.text();
      }
      const cOrigin = cRes.headers.get("x-shorted-web-origin") || "";
      if (canaryPath === "/api/version" && cRes.status === 200 && cOrigin === "vercel") {
        // Plain "vercel" is the flag's own answer; a DeepHost that failed says "vercel-fallback".
        canaryOk = null;
        break;
      }
      for (const asset of extractStaticAssets(cBody)) canaryAssets.add(asset);
      if (cRes.status !== 200 || (cOrigin !== "deephost" && cOrigin !== "deephost-edge-hit")) {
        canaryOk = false;
        failures.push(`Canary signed GET ${edge}${canaryPath} expected DeepHost 200, got status=${cRes.status} origin=${cOrigin}`);
      } else if (canaryPath !== "/api/version" && EMPTY_SHELL_RE.test(cBody)) {
        canaryOk = false;
        failures.push(`Canary signed GET ${edge}${canaryPath} rendered an empty ISR shell`);
      }
    }
    // The style and script files of those pages, asked for as the same person. On 2026-12-24 the
    // pages came from one build and their files were looked for in the other, so the site had no
    // styling while every page answered 200.
    for (const asset of canaryAssets) {
      summary.canaryAssetsChecked += 1;
      const res = await fetchImpl(`${edge}${asset}`, {
        headers: { ...edgeHeaders, Cookie: `shorted_flaggr_target=${signedCanaryCookie}` },
      });
      const body = await res.arrayBuffer();
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (res.status !== 200 || body.byteLength === 0 || !ct.includes(asset.endsWith(".css") ? "text/css" : "javascript")) {
        canaryOk = false;
        failures.push(`Canary asset ${asset} via ${edge}: status=${res.status} bytes=${body.byteLength} ct=${ct}`);
      }
    }
    summary.canaryCheckOk = canaryOk;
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
    canaryEmail: process.env.CANARY_EMAIL || "",
    canaryUserId: process.env.CANARY_USER_ID || "",
    flaggrApiKey: process.env.FLAGGR_API_KEY || "",
    checkFlaggr: process.env.CHECK_FLAGGR === "true",
    edgeBypassSecret: process.env.CLOUDFLARE_TESTING_BYPASS_SECRET || "",
    expectAnonymousOrigin: process.env.EXPECT_ANONYMOUS_ORIGIN ?? "vercel",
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
