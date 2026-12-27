// Whole journeys on bad data and bad connections, as a person walks them: does a press show at
// once that it was taken, does a failure say so, does trying again work, is the page as they left
// it when they go back. Writes journeys.json and a picture of each step that matters.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, KEY, measure, open, OUT, pause, session, settle, watch } from "./kit.mjs";
const AT = { good: 3101, fail: 3102, slow: 3103, empty: 3104, long: 3105, partial: 3106 };
const site = (mode) => `http://localhost:${AT[mode]}`;
const mode = (server, now) => fetch(`http://localhost:${AT[server] + 6100}/__mode/${now}`).then((r) => r.text());
const PAGES = readFileSync(new URL("./pages.txt", import.meta.url), "utf8").trim().split("\n");
const dir = join(OUT, "journeys"); mkdirSync(dir, { recursive: true });
const rows = []; const note = (journey, more) => { rows.push({ journey, ...more }); writeFileSync(join(OUT, "journeys.json"), JSON.stringify(rows, null, 1)); };
const shot = (page, name) => page.screenshot({ path: join(dir, `${name}.jpg`), type: "jpeg", quality: 60 }).catch(() => {});
await Promise.all(Object.keys(AT).map(async (m) => { for (let i = 0; i < 240; i++) { if (await fetch(`${site(m)}/about`).then((r) => r.text(), () => "").then((t) => t.includes("sh-root"))) return; await pause(1000); } throw new Error(`${m} did not start`); }));
const browser = await chromium.launch();
const only = (process.env.PART ?? "").split(" ").filter(Boolean);
async function part(name, run) {
  if (only.length && !only.includes(name)) return;
  const t = Date.now();
  try { await run(); } catch (e) { note(name, { broke: String(e.message).split("\n")[0].slice(0, 300) }); }
  console.log(name, Math.round((Date.now() - t) / 1000), "s");
}
async function visit(size, server, path, who, theme = size === "desktop" ? "dark" : "light") {
  const context = await open(browser, { size, theme, session: who }); const page = await context.newPage(); page.seen = watch(page);
  await page.goto(site(server) + path, { waitUntil: "load", timeout: 90000 }); await page.waitForLoadState("networkidle", { timeout: 12000 }).catch(() => {});
  return page;
}
const done = (page) => page.context().close().catch(() => {});
const pool = async (list, width, run) => { const queue = [...list]; await Promise.all(Array.from({ length: width }, async () => { for (let next; (next = queue.shift()); ) await run(next).catch((e) => note("pool", { on: JSON.stringify(next).slice(0, 80), broke: String(e.message).split("\n")[0].slice(0, 200) })); })); };
const words = (page) => page.evaluate(() => document.querySelector("main")?.innerText.replace(/\s+/g, " ").slice(0, 400) ?? "");

// 1. Every page on failed, empty, partial and long data, in a real browser.
await part("pages", () => pool(["fail", "empty", "partial", "long"].flatMap((m) => PAGES.map((path) => [m, path])), 6, async ([m, path]) => {
  const page = await visit(m === "empty" ? "desktop" : "small", m, path); await settle(page);
  const s = await measure(page); mkdirSync(join(dir, m), { recursive: true });
  note("page", { mode: m, path, h1: s.h1, wide: s.wide, past: s.past, cut: s.cut, uplift: s.uplift, height: s.height, says: (await words(page)).slice(0, 260), errors: [...new Set(page.seen.errors)].slice(0, 3), busy: await page.locator("main [aria-busy=true]").count() });
  await page.screenshot({ path: join(dir, m, `${KEY(path)}.jpg`), type: "jpeg", quality: 50, fullPage: true, clip: { x: 0, y: 0, width: page.viewportSize().width, height: Math.min(s.height, 2600) } }).catch(() => {});
  await done(page);
}));

// 2. A slow connection: the press shows at once that it was taken, and the page comes.
await part("slow", () => pool(["phone", "desktop"].flatMap((size) => [
  ["/", "a[href='/shorts/PLS'].sh-slist-row"], ["/", "[role=radio]:has-text('1Y'), button:has-text('1Y')"], ["/", ".sh-slist button[aria-label='Refresh the list']"],
  ["/top", "main a[href^='/shorts/WTC']"], ["/top", "button:has-text('1Y'), [role=radio]:has-text('1Y')"], ["/top", "[role=tab]:has-text('falls')"],
  ["/shorts/BHP", "a[href='/shorts/BHP/news']"], ["/shorts/BHP", ".sh-scp button:has-text('2Y'), .sh-scp [role=radio]:has-text('2Y')"], ["/shorts", "[role=tab]:has-text('movers')"],
  ["/housing", "main a[href='/housing/rankings']"], ["/reports", "main a[href^='/reports/']"], ["/blog", "main a[href^='/blog/']"], ["/industry", "main a[href^='/industry/']"], ["/strategies", "main a[href^='/strategies/']"], ["/battlegrounds", "[role=tab]:has-text('Scoreboard')"],
  ["/ownership", "main a[href^='/ownership/']"], ["/calculators", "[role=tab]:has-text('DCF')"], ["/screener", "main button:has-text('Squeeze candidates')"],
].map(([path, press]) => [size, path, press])), 6, async ([size, path, press]) => {
  const page = await visit(size, "slow", path); await settle(page);
  const e = page.locator(press).filter({ visible: true }).first(); const row = { size, path, press };
  if (!(await e.count())) { note("slow", { ...row, missing: true }); return done(page); }
  await e.scrollIntoViewIfNeeded(); await pause(200); const from = page.url();
  await page.evaluate(() => { window.__t = performance.now(); window.__first = null; window.__signs = []; new MutationObserver((l) => { window.__first ??= Math.round(performance.now() - window.__t); for (const m of l.slice(0, 3)) if (window.__signs.length < 6) window.__signs.push(`${m.type} ${m.attributeName ?? ""} ${m.target.className?.baseVal ?? m.target.className ?? ""}`.slice(0, 60)); }).observe(document.documentElement, { subtree: true, childList: true, attributes: true }); });
  await (size === "phone" ? e.tap() : e.click()); await pause(600);
  Object.assign(row, await page.evaluate(() => ({ first: window.__first, signs: window.__signs, line: !!document.querySelector(".sh-going"), busy: document.querySelectorAll("[aria-busy=true]").length })).catch(() => ({ gone: true })));
  await shot(page, `slow-${size}-${KEY(path)}-${KEY(press)}`);
  const t = Date.now(); await page.waitForFunction((was) => (location.href !== was || !document.querySelector("main [aria-busy=true]")) && !document.querySelector(".sh-going"), from, { timeout: 40000 }).catch(() => { row.never = true; });
  row.took = Date.now() - t + 600; row.to = page.url().replace(site("slow"), ""); row.errors = page.seen.errors.slice(0, 2); note("slow", row); await done(page);
}));

// 3. The service breaks while the page is open, then mends. One server, so one at a time.
await part("break", async () => {
  for (const [name, size, path, press, who] of [
    ["home period", "phone", "/", "button:has-text('6M'), [role=radio]:has-text('6M')"], ["home more", "phone", "/", ".sh-slist-more"], ["home refresh", "desktop", "/", ".sh-slist button[aria-label='Refresh the list']"],
    ["top period", "phone", "/top", "button:has-text('6M'), [role=radio]:has-text('6M')"], ["shorts period", "phone", "/shorts", "button:has-text('6M'), [role=radio]:has-text('6M')"],
    ["chart period", "phone", "/shorts/PLS", ".sh-scp button:has-text('2Y'), .sh-scp [role=radio]:has-text('2Y')"], ["news tab", "phone", "/shorts/WTC", "a[href='/shorts/WTC/news']"], ["a page", "phone", "/top", "main a[href^='/shorts/GYG']"],
    ["divergences", "desktop", "/battlegrounds", "[role=tab]:has-text('Battlegrounds')"], ["scoreboard", "desktop", "/battlegrounds", "[role=tab]:has-text('Scoreboard')"], ["screener", "desktop", "/screener", "main button:has-text('Squeeze candidates')"],
    ["favourite", "phone", "/shorts/PLS", "button[aria-label*='avourite']", session], ["holder", "desktop", "/ownership/holders", "main ul[aria-label=Holders] button >> nth=2"], ["fund", "desktop", "/ownership/changes", "[role=tab]:has-text('notices'), a:has-text('Substantial notices')"],
  ]) {
    const row = { name, size, path }; await mode("good", "");
    let page; try {
    page = await visit(size, "good", path, who); await settle(page);
    const e = page.locator(press).filter({ visible: true }).first();
    if (!(await e.count())) { note("break", { ...row, missing: true }); await done(page); continue; }
    await e.scrollIntoViewIfNeeded(); await mode("good", "fail");
    const tag = await e.evaluate((x) => x.tagName); if (tag === "SELECT") await e.selectOption({ index: 1 }).catch(() => {}); else await (size === "phone" ? e.tap() : e.click());
    await pause(1500); await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => { row.stuck = true; }); await pause(9000);
    row.alerts = (await page.locator("[role=alert]:visible, [role=status]:visible").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").slice(0, 140)).filter(Boolean).slice(0, 6);
    row.busy = await page.locator("[aria-busy=true]:visible").count(); row.at = page.url().replace(site("good"), ""); row.h1 = await page.locator("h1").first().innerText().catch(() => ""); await shot(page, `break-${KEY(name)}`);
    await mode("good", "");
    const again = page.getByRole("button", { name: /try again/i }).filter({ visible: true }).first();
    if (await again.count()) { await again.click(); await pause(700); row.retrying = (await again.innerText().catch(() => "gone")).slice(0, 30); await pause(6000); row.mended = !(await page.getByRole("button", { name: /try again/i }).filter({ visible: true }).count()); row.after = await page.locator("h1").first().innerText().catch(() => ""); await shot(page, `mend-${KEY(name)}`); }
    else { const e2 = page.locator(press).filter({ visible: true }).first(); if (await e2.count()) { await e2.click({ timeout: 3000 }).catch(() => {}); await pause(5000); row.alertsAfter = (await page.locator("[role=alert]:visible").allInnerTexts()).map((s) => s.slice(0, 100)); await shot(page, `mend-${KEY(name)}`); } }
    row.errors = [...new Set(page.seen.errors)].slice(0, 3); note("break", row); await done(page);
    } catch (error) { note("break", { ...row, broke: String(error.message).split("\n")[0].slice(0, 200) }); if (page) await done(page); }
  }
  await mode("good", "");
});

// 4. Pages that never loaded: Try again after the service is back.
await part("retry", async () => {
  for (const [from, link] of [["/top", "main a[href^='/shorts/WTC']"], ["/shorts/BHP", "a[href='/shorts/BHP/strategy']"], ["/reports", "main a[href^='/reports/monthly/']"], ["/insider-trading", "main a[href^='/insider-trading/'] >> nth=0"], ["/market", "main a[href^='/market/20'] >> nth=1"], ["/politicians", "main a[href^='/politicians/'] >> nth=6"], ["/news", "main a[href^='/news/'] >> nth=0"]]) {
    const path = from; await mode("fail", ""); const page = await visit("phone", "fail", from); await settle(page); const row = { path, link }; const e = page.locator(link).filter({ visible: true }).first();
    if (!(await e.count())) { note("retry", { ...row, missing: true }); await done(page); continue; }
    await e.scrollIntoViewIfNeeded(); await mode("fail", "fail"); await e.click(); await page.locator("h1:has-text('did not load')").waitFor({ timeout: 40000 }).catch(() => {}); row.at = page.url().replace(site("fail"), ""); row.first = await page.locator("h1").first().innerText().catch(() => ""); row.header = await page.locator("header").count();
    await shot(page, `retry-${KEY(path)}-1`); await mode("fail", "");
    const b = page.getByRole("button", { name: /try again/i }).first();
    if (await b.count()) { await b.tap(); await pause(150); row.pressed = await b.innerText().catch(() => "gone"); await pause(9000); row.then = await page.locator("h1").first().innerText().catch(() => ""); row.still = await page.getByRole("button", { name: /try again/i }).count(); } else row.none = true;
    await shot(page, `retry-${KEY(path)}-2`); note("retry", row); await done(page);
  }
  await mode("fail", "fail");
});

// 5. Back, forward and reload: is it as they left it?
await part("back", () => pool([
  ["phone", "/top", ["button:has-text('1Y'), [role=radio]:has-text('1Y')"], "main a[href^='/shorts/LOT']"], ["phone", "/", [".sh-slist-more", ".sh-slist-more"], "a.sh-slist-row >> nth=14"], ["phone", "/shorts", ["button:has-text('Load'), button:has-text('Show more')"], "main table a[href^='/shorts/'] >> nth=14"],
  ["desktop", "/", [], "a.sh-slist-row >> nth=6"], ["desktop", "/screener", ["main button:has-text('Squeeze candidates')"], "main table a >> nth=2"], ["phone", "/screener", ["main button:has-text('Squeeze candidates')"], "main table a >> nth=2"], ["desktop", "/ownership/holders", ["main ul button[aria-pressed=false] >> nth=2"], "main a[href^='/ownership/'] >> nth=3"],
  ["phone", "/stocks", [], "main a[href^='/shorts/'] >> nth=9"], ["phone", "/calculators", ["[role=tab]:has-text('DCF')"], "main a >> nth=3"], ["phone", "/battlegrounds", ["[role=tab]:has-text('Battlegrounds')"], "main table a >> nth=1"], ["phone", "/housing/vic", [], "main a[href^='/housing/vic/'] >> nth=1"],
  ["desktop", "/insider-trading", [], "main a[href^='/insider-trading/'] >> nth=0"], ["phone", "/shorts/BHP", ["a[href='/shorts/BHP/company']"], "main a[href^='/industry'], main a[href^='/ownership']"],
], 5, async ([size, path, before, leave]) => {
  const page = await visit(size, "good", path); await settle(page); const row = { size, path };
  for (const press of before) { const e = page.locator(press).filter({ visible: true }).first(); if (!(await e.count())) { row.missing = press; continue; } if ((await e.evaluate((x) => x.tagName)) === "SELECT") await e.selectOption({ index: 1 }); else await e.click(); await pause(1500); }
  const look = () => page.evaluate(() => ({ y: Math.round(scrollY), rows: document.querySelectorAll("main tbody tr, main li").length, on: [...document.querySelectorAll("main [aria-selected=true],main [aria-checked=true],main [aria-pressed=true]")].map((e) => e.textContent.trim().slice(0, 16)).slice(0, 6), url: location.pathname + location.search }));
  const e = page.locator(leave).filter({ visible: true }).first(); if (!(await e.count())) { note("back", { ...row, noLeave: leave }); return done(page); }
  await e.scrollIntoViewIfNeeded(); await pause(300); row.left = await look(); await e.click(); await page.waitForURL((u) => u.pathname !== path, { timeout: 9000 }).catch(() => { row.stayed = true; }); await pause(1500); row.went = page.url().replace(site("good"), "");
  await page.evaluate(() => history.back()); await pause(2500); row.back = await look(); await shot(page, `back-${size}-${KEY(path)}`); await page.evaluate(() => history.forward()); await pause(1500); row.forward = page.url().replace(site("good"), "");
  await page.evaluate(() => history.back()); await pause(1000); await page.reload(); await pause(2500); row.reload = await look(); row.errors = [...new Set(page.seen.errors)].slice(0, 3); note("back", row); await done(page);
}));

// 6. The keyboard alone: every stop has a name, can be seen, and is on the screen.
await part("keys", () => pool(["/", "/shorts/BHP", "/top", "/screener", "/ownership/holders", "/housing/vic", "/calculators", "/pricing", "/docs/discord", "/signin"], 5, async (path) => {
  const page = await visit("desktop", "good", path, undefined, "light"); await settle(page); const row = { path, bad: [], stops: 0 }; let last = "";
  for (let i = 0; i < 70; i++) {
    await page.keyboard.press("Tab"); await pause(40);
    const f = await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e), b = e.getBoundingClientRect(); const ring = (x) => { const c = getComputedStyle(x); return (c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0) || /rgb/.test(c.boxShadow); }; const mid = document.elementFromPoint(Math.min(innerWidth - 2, Math.max(1, b.x + b.width / 2)), Math.min(innerHeight - 2, Math.max(1, b.y + Math.min(b.height / 2, 20))));
      return { name: (e.getAttribute("aria-label") || e.labels?.[0]?.textContent || e.textContent || e.title || e.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 40), tag: e.tagName.toLowerCase() + "." + String(e.className?.baseVal ?? e.className).split(" ")[0], ring: ring(e) || (e.parentElement && ring(e.parentElement)) || (e.querySelector("*") && ring(e.querySelector("*"))), on: b.bottom > 0 && b.top < innerHeight && b.width > 0, under: mid && !e.contains(mid) && !mid.contains(e) ? String(mid.className?.baseVal ?? mid.className).slice(0, 30) : "" }; });
    if (!f) continue; row.stops++; const id = f.tag + f.name; if (id === last) row.bad.push(`${f.tag} "${f.name}": the same stop twice`); last = id;
    if (!f.name) row.bad.push(`${f.tag}: no name`); if (!f.ring) row.bad.push(`${f.tag} "${f.name}": no ring`); if (!f.on) row.bad.push(`${f.tag} "${f.name}": off the screen`); if (f.under) row.bad.push(`${f.tag} "${f.name}": under ${f.under}`);
  }
  row.bad = [...new Set(row.bad)].slice(0, 14); note("keys", row); await done(page);
}));
await part("dialogs", async () => {
  for (const [size, name, path, press, who] of [["desktop", "search", "/", "[aria-label=Search]"], ["phone", "search", "/", "[aria-label=Search]"], ["phone", "menu", "/", "header button[aria-label*='enu']"], ["desktop", "products", "/", "header button:has-text('Products')"], ["phone", "share", "/shorts/BHP", "button[aria-label*='hare']"], ["desktop", "account", "/", "header button[aria-label*='ccount'], header button:has(img)", session]]) {
    const page = await visit(size, "good", path, who); const e = page.locator(press).filter({ visible: true }).first(); const row = { size, name }; if (!(await e.count())) { note("dialog", { ...row, missing: true }); await done(page); continue; }
    await e.focus(); await page.keyboard.press("Enter"); await pause(700); row.opened = await page.locator("[role=dialog]:visible, dialog[open], [role=menu]:visible, [aria-expanded=true]:visible").count(); await shot(page, `dialog-${size}-${name}`);
    const out = new Set(); for (let i = 0; i < 40; i++) { await page.keyboard.press("Tab"); const where = await page.evaluate(() => { const d = document.querySelector("[role=dialog],dialog[open]"); return d ? (d.contains(document.activeElement) ? "in" : document.activeElement?.tagName) : "none"; }); out.add(where); } row.focus = [...out];
    await page.keyboard.press("Escape"); await pause(500); row.closed = !(await page.locator("[role=dialog]:visible, dialog[open]").count()); row.returned = await page.evaluate(() => (document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent || document.activeElement?.tagName || "").trim().slice(0, 40)); row.scrolls = await page.evaluate(async () => { scrollTo(0, 400); await new Promise((r) => setTimeout(r, 200)); return scrollY > 0; });
    note("dialog", row); await done(page);
  }
});

// 7. Touch: the chart answers a finger, and a wide table moves inside its own box.
await part("touch", async () => {
  for (const path of ["/shorts/BHP", "/", "/housing", "/economy", "/compare/BHP-vs-RIO"]) {
    const page = await visit("phone", "good", path); await settle(page); const row = { path };
    const chart = page.locator("main .sh-sc-svg, main [role=application], main figure svg, main canvas").filter({ visible: true }); const n = await chart.count(); row.charts = n;
    for (let i = 0; i < n && i < 12; i++) { const b = await chart.nth(i).boundingBox(); if (!b || b.width < 200 || b.height < 100) continue; await chart.nth(i).scrollIntoViewIfNeeded(); const c = await chart.nth(i).boundingBox(); await page.evaluate(() => { window.__m = 0; new MutationObserver((l) => { window.__m += l.length; }).observe(document.querySelector("main"), { subtree: true, childList: true, attributes: true, characterData: true }); }); await page.touchscreen.tap(c.x + c.width * 0.4, c.y + c.height * 0.5); await pause(400); row.answers = await page.evaluate(() => window.__m); await shot(page, `touch-${KEY(path)}`); break; }
    note("touch", row); await done(page);
  }
});
// 8. A visitor on a member's page, and a member whose service is down.
await part("members", () => pool([...["/portfolio", "/alerts", "/dashboards", "/developer", "/strategies/my", "/discord/settings"].flatMap((p) => [["good", p, undefined], ["fail", p, session], ["empty", p, session]])], 4, async ([m, path, who]) => {
  const page = await visit("phone", m, path, who); await pause(6000); await settle(page); const s = await measure(page);
  note("member", { mode: m, path, member: !!who, at: page.url().replace(site(m), ""), h1: s.h1, wide: s.wide, says: (await words(page)).slice(0, 320), busy: await page.locator("[aria-busy=true]:visible").count(), errors: [...new Set(page.seen.errors)].slice(0, 3) }); await shot(page, `member-${m}-${who ? "in" : "out"}-${KEY(path)}`); await done(page);
}));
// 9. A page that React threw away and drew again (#418): what it was given, against what it drew.
await part("hydrate", () => pool(["good", "long"].flatMap((m) => ["", "/company", "/financials", "/strategy", "/news", "/short-interest", "/community"].flatMap((p) => ["BHP", "PLS", "WTC"].map((c) => [m, `/shorts/${c}${p}`]))).concat([["good", "/top"], ["good", "/housing"], ["good", "/reports"]]).flatMap((v) => [v, v]), 6, async ([m, path]) => {
  const context = await open(browser, { size: "small", theme: "light" }); const page = await context.newPage(); page.seen = watch(page);
  await page.addInitScript(() => {
    const Real = window.Error; const tree = (n) => { const o = []; const walk = (e, d) => { for (const c of e.childNodes) { if (c.nodeType === 1) { if (/^(SCRIPT|STYLE|LINK|TEMPLATE|NEXT-ROUTE-ANNOUNCER)$/.test(c.tagName)) continue; o.push(`${d}${c.tagName}.${(c.getAttribute("class") ?? "").slice(0, 40)}`); walk(c, d + 1); } else if (c.nodeType === 3 && c.data.trim()) o.push(`${d}"${c.data.trim().slice(0, 40)}"`); } }; walk(n, 0); return o; };
    window.__tree = () => tree(document.body);
    window.Error = new Proxy(Real, { apply(t, self, a) { if (/418/.test(String(a[0])) && !window.__given) { window.__given = tree(document.body); window.__state = document.readyState; } return Reflect.apply(t, self, a); } });
  });
  await page.goto(site(m) + path, { waitUntil: "load", timeout: 90000 }); await page.waitForLoadState("networkidle", { timeout: 12000 }).catch(() => {}); await pause(500);
  const row = { mode: m, path, errors: [...new Set(page.seen.errors)].slice(0, 2).map((e) => e.slice(0, 200)) };
  const got = await page.evaluate(() => ({ given: window.__given, state: window.__state, now: window.__tree() }));
  if (got.given) { let i = 0; while (i < got.given.length && got.given[i] === got.now[i]) i++; Object.assign(row, { state: got.state, sizes: [got.given.length, got.now.length], given: got.given.slice(Math.max(0, i - 4), i + 8), drew: got.now.slice(Math.max(0, i - 4), i + 8) }); }
  note("hydrate", row); await done(page);
}));
await browser.close();
