// Photographs every page of the redesign in real browsers and writes down what is wrong with
// each: a horizontal overflow, a script error, a failed request, a broken picture.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac } from "node:crypto";
import http from "node:http";
const here = dirname(fileURLToPath(import.meta.url));
const need = createRequire(join(here, "../../web/package.json"));
const { chromium, firefox, webkit } = need("playwright");
const { encode } = await import(join(here, "../../web/node_modules/next-auth/jwt.js"));

const OUT = process.argv[2], SITE = "http://localhost:3020";
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const rows = [], notes = []; let mode = "";
const file = (path) => (path === "/" ? "home" : path.slice(1).replace(/[^\w-]+/g, "_").slice(0, 60));

async function open(browser, { size, theme, session, video }) {
  const context = await browser.newContext({
    viewport: SIZES[size], colorScheme: theme, deviceScaleFactor: 1, bypassCSP: false,
    ...(size === "phone" && { isMobile: true, hasTouch: true }),
  });
  // Chromium drops a cookie sent as an extra header; on localhost it takes a secure one.
  // WebKit keeps no secure cookie on plain localhost, and does send one given as a header.
  // So a member's WebKit goes through a door on this machine that adds it (below).
  if (session && browser.browserType().name() !== "webkit") await context.addCookies([{ name: cookieName, value: session.slice(cookieName.length + 1), url: "https://localhost", httpOnly: true, secure: true, sameSite: "Lax" }, { name: "shorted_discord_settings", value: discord(), url: SITE }]);
  await context.addInitScript((t) => { try { localStorage.setItem("theme", t); } catch {} }, theme);
  // Only this machine. No analytics, no sign-in service, nothing leaves the container.
  await context.route((url) => url.hostname !== "localhost", (route) => route.abort());
  return context;
}

function watch(page) {
  const seen = { errors: [], failed: [] };
  page.on("pageerror", (e) => seen.errors.push(String(e.message).slice(0, 220)));
  page.on("console", (m) => { if (m.type() === "error" && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) seen.errors.push(m.text().slice(0, 220)); });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(SITE)) seen.failed.push(`${r.status()} ${r.url().slice(SITE.length, SITE.length + 90)}`); });
  return seen;
}

/** Scroll through, so lazy pictures and charts below the fold are there. */
async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
  await page.evaluate(async () => {
    const step = innerHeight * 0.8;
    for (let y = 0; y < document.documentElement.scrollHeight && y < 30000; y += step) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 250));
  });
}

const measure = (page) => page.evaluate((screen) => {
  const innerWidth = screen;
  const wide = document.documentElement.scrollWidth - innerWidth;
  const label = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(" ").slice(0, 2).join(".")}`;
  const past = wide > 0 ? [...document.querySelectorAll("body *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1; }).slice(0, 6).map(label) : [];
  // Text cut by its own box without an ellipsis, and text painted on text's own colour.
  const cut = [...document.querySelectorAll("h1,h2,h3,p,button,a,td,th,dt,dd,label")].filter((e) => {
    const s = getComputedStyle(e);
    return e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && s.overflowX === "hidden" && s.textOverflow !== "ellipsis" && !e.closest(".sh-visually-hidden,.sr-only") && s.clip === "auto";
  }).slice(0, 5).map((e) => `${label(e)} "${e.textContent.trim().slice(0, 40)}"`);
  const small = innerWidth < 500 ? [...document.querySelectorAll("main button, main a.sh-btn, main select, main input")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.height < 24 || b.width < 24) && !e.closest(".sh-visually-hidden,.sr-only"); }).slice(0, 5).map((e) => `${label(e)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`) : [];
  const broken = [...document.images].filter((i) => i.complete && i.src.startsWith(location.origin) && !i.naturalWidth && i.getClientRects().length).map((i) => i.src.slice(location.origin.length)).slice(0, 5);
  return { uplift: !!document.querySelector(".sh-root"), h1: document.querySelector("h1")?.textContent.trim().slice(0, 70) ?? "", height: document.documentElement.scrollHeight, wide, past, cut, small, broken };
}, page.viewportSize().width);

async function pictures(browser, look) {
  const { size, theme, pages, name, session } = look;
  const dir = join(OUT, name); mkdirSync(dir, { recursive: true });
  const context = await open(browser, look);
  const queue = [...pages];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let path; (path = queue.shift()); ) {
      const page = await context.newPage(); const seen = watch(page);
      const row = { look: name, path };
      try {
        const answer = await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 });
        await settle(page);
        Object.assign(row, { status: answer?.status(), at: page.url().slice(SITE.length) }, await measure(page));
        await page.screenshot({ path: join(dir, `${file(path)}.jpg`), type: "jpeg", quality: 62, ...(row.height < 16000 ? { fullPage: true } : { fullPage: true, clip: { x: 0, y: 0, width: SIZES[size].width, height: 16000 } }) });
      } catch (e) { row.broke = String(e.message).slice(0, 200); }
      row.errors = [...new Set(seen.errors)].slice(0, 6); row.failed = [...new Set(seen.failed)].slice(0, 6);
      rows.push(row); await page.close();
    }
  }));
  await context.close();
  writeFileSync(join(OUT, "pages.json"), JSON.stringify(rows, null, 1));
  console.log(`${name}: ${pages.length} pages`);
}

/** One named step on a live page; a step that fails is a finding, not the end of the run. */
async function steps(browser, look, list) {
  mode = look.name;
  const at = look.session && browser.browserType().name() === "webkit" ? "http://localhost:3021" : SITE;
  const dir = join(OUT, "acts"); mkdirSync(dir, { recursive: true });
  const context = await open(browser, look);
  for (const [name, path, act, full] of list) {
    const page = await context.newPage(); const seen = watch(page); const id = `${look.name}-${name}`;
    let found; try {
      await page.goto(at + path, { waitUntil: "load", timeout: 60000 });
      await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
      found = await act(page);
      await page.screenshot({ path: join(dir, `${id}.jpg`), type: "jpeg", quality: 78, fullPage: !!full });
    } catch (e) { found = "FAILED " + String(e.message).slice(0, 260); await page.screenshot({ path: join(dir, `${id}-failed.jpg`), type: "jpeg", quality: 60 }).catch(() => {}); }
    notes.push({ id, path, found: found ?? "ok", errors: [...new Set(seen.errors)].slice(0, 4) });
    console.log(id, JSON.stringify(found ?? "ok"));
    await page.close();
  }
  await context.close();
  writeFileSync(join(OUT, `acts.json`), JSON.stringify(notes, null, 1));
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const chartHover = async (page) => {
  const chart = page.locator('[role="application"]').first();
  await chart.scrollIntoViewIfNeeded(); const b = await chart.boundingBox();
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.3); await pause(300);
};
const press = (page, name) => page.getByRole("button", { name, exact: true }).first().click();


// The link the bot would hand out, signed with this run's own throwaway secret.
function discord(kind = "user") {
  const key = createHmac("sha256", process.env.NEXTAUTH_SECRET).update("shorted:discord-settings:v1").digest();
  const body = Buffer.from(JSON.stringify({ s: kind, i: "200000000000000001", b: "200000000000000001", e: Math.floor(Date.now() / 1000) + 1500 })).toString("base64url");
  return `v1.${body}.${createHmac("sha256", key).update(`v1.${body}`).digest("base64url")}`;
}
const cookieName = "__Secure-next-auth.session-token";
const member = async (id, name) => `${cookieName}=${await encode({ secret: process.env.NEXTAUTH_SECRET, salt: cookieName, maxAge: 7200, token: { id, sub: id, name, email: `${id}@example.test`, emailVerified: true, isAdmin: false } })}`;
const session = await member("sample-member", "Sam Sample"), free = await member("sample-free", "Fran Free");
const ask = (scope) => "/oauth/authorize?" + new URLSearchParams({ response_type: "code", client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_challenge: "x".repeat(43), code_challenge_method: "S256", resource: "https://api.shorted.com.au/mcp", scope, state: "s" });
const READS = "shorts:read housing:read economy:read politics:read";
const MEMBER = ["/portfolio", "/chat", "/pricing", "/developer", "/alerts", "/dashboards", "/welcome", "/discord/settings", "/shorts/BHP/community", "/subscribe/success?tier=premium&interval=year", ask(READS), "/housing/vic", "/housing/vic/council", "/housing/vic/council/wyndham"];
const map = (selector) => async (p) => {
  await p.locator(selector).scrollIntoViewIfNeeded(); await p.locator(`${selector} svg path`).nth(50).waitFor({ state: "attached", timeout: 30000 }); await pause(1500);
  return p.evaluate((s) => { const fills = {}; for (const e of document.querySelectorAll(`${s} svg path`)) { const f = getComputedStyle(e).fill; fills[f] = (fills[f] ?? 0) + 1; } return { paths: document.querySelectorAll(`${s} svg path`).length, fills: Object.entries(fills).sort((a, b) => b[1] - a[1]).slice(0, 8) }; }, selector);
};
const openChat = async (p) => { const at = p.getByText("BHP short interest and what directors did").first(); if (!(await at.isVisible().catch(() => false))) await p.getByRole("button", { name: /history|conversations|chats/i }).first().click(); await at.click(); await p.getByText("The cash rate and inflation").waitFor({ timeout: 15000 }); await pause(1500); };
const acts = [
  ["council-index-map", "/housing/vic/council", map("[data-testid=council-index-map-frame]")], ["council-index-map-full", "/housing/vic/council", map("[data-testid=council-index-map-frame]"), true],
  ["council-map", "/housing/vic/council/wyndham", map(".sh-pl-map")], ["council-map-full", "/housing/vic/council/wyndham", map(".sh-pl-map"), true],
  ["portfolio-add", "/portfolio", async (p) => { await p.getByRole("button", { name: "Add stock" }).first().click(); await pause(900); }],
  ["chat-old", "/chat", openChat],
  ["chat-old-top", "/chat", async (p) => { await openChat(p); await p.getByText("How heavily is BHP shorted").last().scrollIntoViewIfNeeded(); await pause(800); }],
  ["chat-old-middle", "/chat", async (p) => { await openChat(p); await p.getByText("BHP sits below its peers").scrollIntoViewIfNeeded(); await pause(800); }],
  ["chat-streaming", "/chat", async (p) => { await p.getByLabel("Message Shorted AI").fill("How heavily is BHP shorted?"); await p.keyboard.press("Enter"); await p.getByText("reported short position").waitFor({ timeout: 15000 }); }],
  ["chat-answered", "/chat", async (p) => { await p.getByLabel("Message Shorted AI").fill("How heavily is BHP shorted?"); await p.keyboard.press("Enter"); await p.getByText("low for a company").waitFor({ timeout: 25000 }); await pause(2500); }],
  ["chat-typing", "/chat", async (p) => { await p.getByLabel("Message Shorted AI").fill("Which lithium stocks are most shorted, and how has that moved since June? Please leave out anything under one per cent, and tell me which reported dates you used."); await pause(300); }],
  ["connect-write", ask(READS + " alerts:write"), async () => {}, true],
  ["connect-cancel", ask(READS), async (p) => { await p.route("https://claude.ai/**", (r) => r.abort()); await p.getByRole("button", { name: /cancel|deny|not now/i }).first().click(); await pause(1500); }],
  ["discord-change", "/discord/settings", async (p) => { const b = p.getByRole("button", { name: /save/i }).first(); await p.getByText("Combined", { exact: true }).first().click(); await pause(300); await b.click({ timeout: 5000 }); await pause(1500); return b.textContent(); }, true],
  ["developer-key", "/developer", async (p) => { await p.getByRole("button", { name: /generate|create/i }).first().click(); await pause(1500); }, true],
];
const small = [["council-index-map-key", "/housing/vic/council", async (p) => { await p.locator("[data-testid=council-index-map-frame]").scrollIntoViewIfNeeded(); await pause(3500); await p.evaluate(() => scrollBy(0, 260)); await pause(500); }], ["discord-bar", "/discord/settings", async () => pause(800)]];
const unpaid = [["pricing", "/pricing", async () => {}, true], ["pricing-canceled", "/pricing?canceled=true", async () => {}], ["chat-locked", "/chat", async (p) => { await pause(1500); const i = p.getByLabel("Message Shorted AI"); if (await i.count()) { await i.fill("How heavily is BHP shorted?"); await p.keyboard.press("Enter"); await pause(2500); } }], ["portfolio-empty", "/portfolio", async () => pause(1500), true], ["bought-waiting", "/subscribe/success?tier=premium", async () => pause(800), true]];
// Search, as a member uses it: what happens between the press and the page.
const tell = (p, t0) => p.evaluate((t) => ({ ms: Math.round(performance.now() - t), at: location.pathname + location.search, list: !!document.querySelector("[role=listbox]:not([hidden])")?.getClientRects().length, busy: !!document.querySelector("[aria-busy=true], [data-pending=true]"), h: document.querySelector("h2#stock-header-name")?.textContent ?? "" }), t0);
const pick = (how, open) => async (p) => {
  // The page a choice opens takes three seconds, as a first visit to it can.
  await p.route((u) => u.searchParams.has("_rsc") || /\/shorts\/[A-Z]/.test(u.pathname), async (r) => { await pause(3000); await r.continue().catch(() => {}); });
  await open(p);
  await p.keyboard.type("b", { delay: 40 }); await pause(1500);
  const options = p.locator("[role=option]:visible"); const n = await options.count();
  const hit = n ? await options.nth(1).evaluate((e) => { const b = e.getBoundingClientRect(); const t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { y: Math.round(b.y), itself: e.contains(t), top: t?.className?.baseVal ?? t?.className }; }) : null;
  await p.screenshot({ path: join(OUT, "acts", `${mode}-${how}-open.jpg`), type: "jpeg", quality: 78 });
  const seen = []; p.on("request", (r) => { if (/shorts\/|search\?/.test(r.url())) seen.push(r.url().slice(SITE.length, SITE.length + 80)); });
  const t0 = await p.evaluate(() => performance.now());
  if (how === "tap") await options.nth(1).tap(); else if (how === "click") await options.nth(1).click(); else { await p.keyboard.press("ArrowDown"); await p.keyboard.press("ArrowDown"); await p.keyboard.press("Enter"); }
  const log = [];
  for (const wait of [250, 1000, 2500, 5000]) { await pause(wait); log.push(await tell(p, t0).catch((e) => String(e.message).slice(0, 80))); if (wait === 250) await p.screenshot({ path: join(OUT, "acts", `${mode}-${how}-after.jpg`), type: "jpeg", quality: 78 }); }
  return { n, hit, log, seen: seen.slice(0, 6) };
};
const hero = async (p) => { const i = p.locator("main .sh-find-open").first(); if (await p.evaluate(() => "ontouchstart" in window)) await i.tap(); else await i.click(); await pause(300); };
const head = async (p) => { const i = p.locator(".sh-header .sh-find-open").first(); if (await p.evaluate(() => "ontouchstart" in window)) await i.tap(); else await i.click(); await pause(300); };
const slash = async (p) => { await p.keyboard.press("/"); await pause(300); };
const shown = (p) => p.evaluate(() => ({ open: !!document.querySelector("dialog.sh-find")?.open, focus: document.activeElement?.getAttribute("aria-label"), rows: [...document.querySelectorAll("dialog [role=option]")].map((e) => e.textContent.trim().slice(0, 40)) }));
const typed = (open, text) => async (p) => { await open(p); if (text) await p.keyboard.type(text, { delay: 30 }); await pause(1500); return shown(p); };
const stay = async () => pause(1200);
const star = async (p) => { await pause(1000); const s = p.locator(".sh-star"); const was = await s.getAttribute("aria-pressed"); await s.click(); await pause(300); const now = await s.getAttribute("aria-pressed"); await pause(1500); return { was, now, saved: await s.getAttribute("aria-pressed"), note: await p.locator(".sh-stockacts-note").textContent() }; };
const starShot = async (p) => { await pause(1000); await p.locator(".sh-star").click(); await pause(350); };
const starThenSearch = async (p) => { await pause(1500); await head(p); await pause(900); return shown(p); };
const shareIt = async (p) => { await p.getByRole("button", { name: "Share GMD" }).click(); await pause(1800); return p.evaluate(() => document.querySelector("[role=dialog]")?.textContent.slice(0, 80)); };
const gap = async (p) => { await pause(1200); return p.evaluate(() => { const f = document.querySelector(".sh-stockhead > :last-child").getBoundingClientRect(), t = document.querySelector(".sh-stocktabs").getBoundingClientRect(); const c = [...document.querySelectorAll("button")].find((b) => /AI chat/.test(b.getAttribute("aria-label") ?? "")); return { gap: Math.round(t.top - f.bottom), chat: c ? getComputedStyle(c).display : "none here", acts: [...document.querySelectorAll(".sh-stockacts .sh-btn")].map((e) => Math.round(e.getBoundingClientRect().width)) }; }); };
const tabDock = async (p) => { await pause(1200); await p.evaluate(() => scrollTo(0, 900)); await p.getByRole("link", { name: "Financials", exact: true }).first().click(); await pause(4000); return p.evaluate(() => ({ at: location.pathname, tabs: Math.round(document.querySelector(".sh-stocktabs").getBoundingClientRect().top) })); };
const door = http.createServer((q, a) => {
  const headers = { ...q.headers, cookie: [q.headers.cookie, session].filter(Boolean).join("; ") };
  const on = http.request({ host: "localhost", port: 3020, path: q.url, method: q.method, headers }, (r) => { a.writeHead(r.statusCode, r.headers); r.pipe(a); });
  on.on("error", () => a.destroy()); q.pipe(on);
}).listen(3021);
mkdirSync(join(OUT, "acts"), { recursive: true });
for (const [engine, kind] of [["chromium", chromium], ["webkit", webkit]]) {
  const b = await kind.launch();
  await steps(b, { name: `${engine}-phone`, size: "phone", theme: "light", session }, [
    ["hero-tap", "/", pick("tap", hero)], ["hero-keys", "/", pick("keys", hero)], ["header-tap", "/top", pick("tap", head)],
    ["start", "/top", typed(head, "")], ["none", "/top", typed(head, "zzzq")], ["stock", "/shorts/GMD", gap], ["top", "/top", stay], ["star", "/shorts/GMD", star], ["star-search", "/shorts/BHP", starThenSearch], ["tabs", "/shorts/GMD", tabDock],
  ]);
  await steps(b, { name: `${engine}-phone-dark`, size: "phone", theme: "dark", session }, [["search", "/", typed(hero, "min")], ["stock", "/shorts/BHP", gap], ["top", "/top", stay]]);
  await steps(b, { name: `${engine}-phone-guest`, size: "phone", theme: "light" }, [["home", "/", stay], ["search", "/", typed(hero, "bhp")]]);
  await steps(b, { name: `${engine}-desktop`, size: "desktop", theme: "light", session }, [
    ["hero-click", "/", pick("click", hero)], ["hero-keys", "/", pick("keys", hero)], ["header-click", "/top", pick("click", head)], ["header-keys", "/top", pick("keys", slash)],
    ["start", "/top", typed(slash, "")], ["stock", "/shorts/GMD", gap], ["unstar", "/shorts/GMD", star], ["restar", "/shorts/GMD", starShot], ["share", "/shorts/GMD", shareIt], ["top", "/top", stay],
  ]);
  await steps(b, { name: `${engine}-desktop-dark`, size: "desktop", theme: "dark", session }, [["search", "/top", typed(head, "min")], ["stock", "/shorts/BHP", gap], ["top", "/top", stay]]);
  await b.close();
}
door.close(); door.closeAllConnections();
