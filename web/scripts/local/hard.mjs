// The new look when things are harder than a mouse on a quick line: by keyboard alone, with the
// data failing, with it slow, going back, pressing twice, signed out half-way, on a 320px screen
// with large letters, and what every kind of control does when pointed at, pressed and focused.
// Not a test. `up` first, then  node scripts/local/hard.mjs [--part keys,failing,slow,back,twice,out,narrow,answers]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, devices } from "@playwright/test";
import { GATEWAY, SITE } from "./ports.mjs";
import { WEB } from "./services.mjs";

const { values } = parseArgs({ options: { part: { type: "string" } } });
const SCREENS = {
  phone: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
  narrow: { ...devices["Pixel 7"], viewport: { width: 320, height: 640 }, deviceScaleFactor: 1 },
  desktop: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const change = (body) => fetch(`${GATEWAY}/__local/state`, { method: "POST", body: JSON.stringify(body) }).then(async (r) => { if (!r.ok) throw new Error(await r.text()); return r.json(); });
const slug = (words) => words.replace(/[^\w-]+/g, "_").slice(0, 80) || "home";
const out = path.join(WEB, "test-results/hard");
const seen = (locator) => locator.filter({ visible: true }).first();
const quiet = (page, ms = 5_000) => page.waitForLoadState("networkidle", { timeout: ms }).catch(() => undefined);
const short = (error) => String(error?.message ?? error).replace(/\u001b\[\d+m/g, "").split("\n").slice(0, 3).join(" ").slice(0, 260);

const PAGES = [
  "/", "/top", "/shorts", "/stocks", "/shorts/BHP", "/shorts/BHP/short-interest", "/shorts/BHP/financials", "/shorts/BHP/company", "/shorts/BHP/news", "/shorts/PLS/community", "/chart/BHP", "/compare/BHP-vs-RIO",
  "/screener", "/scans/heavily-shorted", "/squeeze-radar", "/battlegrounds", "/short-flow", "/industry-intelligence", "/industry/materials", "/seasonality", "/statistics", "/pulse/divergence", "/cash-runway", "/capital-raisings", "/insider-trading", "/insider-trading/BHP",
  "/ownership", "/ownership/holders", "/ownership/stocks/BHP", "/politicians", "/politicians/alex-sample", "/strategies", "/strategies/canslim", "/strategies/canslim/signals", "/strategies/short-backtest",
  "/housing", "/housing/vic", "/housing/vic/richmond-3121", "/housing/drops", "/housing/rankings/cheapest-suburbs-nsw", "/economy", "/economy/vic", "/news", "/directory", "/themes/rare-earths",
  "/portfolio", "/alerts", "/dashboards", "/templates", "/chat", "/search?q=bhp", "/pricing", "/signin", "/signup",
];

async function open(browser, screen, { as, more = {} } = {}) {
  const context = await browser.newContext({ ...SCREENS[screen], baseURL: SITE, locale: "en-AU", timezoneId: "Australia/Melbourne", ...more });
  await context.addInitScript("globalThis.__name ??= (value) => value");
  await context.route((url) => url.hostname !== "localhost" && !/^(data|blob):/.test(url.protocol), (route) => route.abort());
  const page = await context.newPage(); page.setDefaultTimeout(5_000);
  if (as) await page.goto(`${SITE}/__local/sign-in?as=${as}&to=/robots.txt`);
  const heard = [];
  page.on("pageerror", (e) => heard.push(`script: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR|Content Security/i.test(m.text())) heard.push(`console: ${m.text().slice(0, 200)}`); });
  page.on("request", (r) => { if (r.method() !== "GET" && new URL(r.url()).hostname === "localhost") heard.push(`sent ${r.method()} ${new URL(r.url()).pathname.slice(0, 90)}`); });
  page.on("response", (r) => { if (r.status() >= 400 && new URL(r.url()).hostname === "localhost") heard.push(`${r.status()} ${new URL(r.url()).pathname.slice(0, 90)}`); });
  page.on("dialog", (d) => { heard.push(`browser box: ${d.message().slice(0, 100)}`); void d.accept().catch(() => undefined); });
  return { context, page, heard };
}
const keep = (name, all) => writeFileSync(path.join(out, `${name}.json`), JSON.stringify(all, null, 1));
const shot = (page, dir, name, more = {}) => { mkdirSync(path.join(out, dir), { recursive: true }); return page.screenshot({ path: path.join(out, dir, `${slug(name)}.jpg`), type: "jpeg", quality: 55, ...more }).catch(() => undefined); };

/** Runs in the page: what it says, and what it is still waiting for. */
function telling() {
  const shown = (n) => { const b = n.getBoundingClientRect(); return b.width > 1 && b.height > 1 && getComputedStyle(n).visibility !== "hidden"; };
  const main = document.querySelector("main") ?? document.body;
  const text = main.innerText.replace(/\s+/g, " ");
  return {
    at: location.pathname + location.search, h1: document.querySelector("h1")?.innerText, letters: text.length,
    waiting: [...main.querySelectorAll("[aria-busy=true], .animate-pulse, .is-opening, [role=progressbar], [class*=skeleton], [class*=Skeleton], .animate-spin")].filter(shown).length,
    says: [...text.matchAll(/[^.!?]{0,80}\b(did not load|couldn.t|could not|failed|try again|unavailable|went wrong|no [a-z ]{3,30} (yet|found|match)|nothing [a-z ]{3,30}|not available)\b[^.!?]{0,80}/gi)].map((m) => m[0].trim()).slice(0, 8),
    zeros: [...main.querySelectorAll("*")].filter((n) => !n.children.length && shown(n) && /^(\$?0(\.0+)?%?|0 of 0|NaN.*|undefined|null|-|—)$/.test(n.textContent.trim())).length,
    retry: [...main.querySelectorAll("button, a")].filter((n) => shown(n) && /try again|retry|reload/i.test(n.innerText)).length,
  };
}

const PARTS = {
  /** Tab from the top of each page. Can the ring be seen, does it stay on screen, does each stop have a name? */
  async keys(browser) {
    const all = [];
    const { context, page, heard } = await open(browser, "desktop", { as: "member" });
    for (const address of PAGES) {
      const line = { address, stops: 0, noRing: [], hidden: [], noName: [], small: [] }; all.push(line);
      try {
        await page.goto(address); await quiet(page); await wait(300);
        let last = ""; let same = 0;
        for (let n = 0; n < 70; n++) {
          await page.keyboard.press("Tab"); await wait(170);
          const one = await page.evaluate(() => {
            const el = document.activeElement; if (!el || el === document.body) return undefined;
            const LOOK = ["outlineStyle", "outlineColor", "outlineWidth", "boxShadow", "borderTopColor", "borderBottomColor", "backgroundColor", "textDecorationLine", "color"];
            const chain = [el, el.parentElement, el.parentElement?.parentElement, el.nextElementSibling, ...[...el.children].slice(0, 6)].filter(Boolean);
            const read = () => chain.map((n) => { const s = getComputedStyle(n); const a = getComputedStyle(n, "::after"); return [...LOOK.map((k) => s[k]), a.outlineStyle, a.boxShadow, a.borderTopColor, a.opacity].join("|"); }).join("/");
            const quietly = document.createElement("style"); quietly.textContent = "*{transition:none!important}"; document.head.append(quietly);
            const on = read(); const s = getComputedStyle(el); const ring = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== "none";
            const y = scrollY; el.blur(); const off = read(); el.focus({ preventScroll: true, focusVisible: true }); scrollTo({ top: y, behavior: "instant" }); quietly.remove();
            const b = el.getBoundingClientRect(); const x = Math.min(innerWidth - 1, Math.max(0, b.x + b.width / 2)); const mid = Math.min(innerHeight - 1, Math.max(0, b.y + b.height / 2));
            const top = document.elementFromPoint(x, mid);
            const name = (el.getAttribute("aria-label") || el.innerText || el.labels?.[0]?.innerText || el.title || el.placeholder || el.querySelector("[aria-label],img[alt],title")?.getAttribute?.("aria-label") || el.querySelector("img")?.alt || (el.getAttribute("aria-labelledby") && document.getElementById(el.getAttribute("aria-labelledby"))?.innerText) || "").trim().replace(/\s+/g, " ").slice(0, 50);
            const what = `${el.tagName.toLowerCase()}${typeof el.className === "string" && el.className ? "." + el.className.split(/\s+/).slice(0, 2).join(".") : ""}`;
            return { what, name, changed: on !== off, ring, off: b.bottom < 1 || b.top > innerHeight - 1 || b.right < 1 || b.left > innerWidth - 1 || b.width < 2, under: top && top !== el && !el.contains(top) && !top.contains(el) ? `${top.tagName.toLowerCase()}.${typeof top.className === "string" ? top.className.slice(0, 40) : ""}` : undefined, key: `${what}|${name}|${Math.round(b.x)}|${Math.round(b.y + scrollY)}`, inMain: Boolean(el.closest("main")) };
          });
          if (!one) { if (n > 2) break; continue; }
          if (one.key === last) { if (++same > 3) { line.stuck = `${one.what} "${one.name}"`; break; } } else same = 0; last = one.key;
          line.stops++; if (one.inMain && line.toMain === undefined) line.toMain = n + 1;
          if (!one.changed) line.noRing.push(`${one.what} "${one.name}"`);
          if (one.off || one.under) line.hidden.push(`${one.what} "${one.name}"${one.under ? ` under ${one.under}` : " off the screen"}`);
          if (!one.name) line.noName.push(one.what);
          if ((!one.changed || one.under) && line.noRing.length + line.hidden.length <= 3) await shot(page, "keys", `${address}-${n}`);
        }
        for (const k of ["noRing", "hidden", "noName"]) line[k] = [...new Set(line[k])].slice(0, 14);
        line.heard = [...new Set(heard.splice(0))].slice(0, 4);
      } catch (error) { line.problem = short(error); }
      keep("keys", all);
    }
    await context.close();
    // Menus and boxes by keyboard: open with Enter, close with Escape, and the ring is back where it was.
    const boxes = []; const w = await open(browser, "desktop", { as: "member" });
    const BOXES = [["/", ".sh-nav-group button"], ["/shorts/BHP", "main button[aria-label^='Share'], main button:has-text('Share')"], ["/dashboards", ".sh-dash-bar button"], ["/dashboards", "button:has-text('Add widget')"], ["/portfolio", "button:has-text('Add')"], ["/housing/vic", "button:has-text('Overlays')"], ["/shorts/PLS/community", "button:has-text('Start a thread')"], ["/templates", "main button:has-text('Preview')"], ["/top", "button[aria-label^='Search'], a[aria-label^='Search']"], ["/screener", "main button[aria-haspopup]"]];
    for (const [address, what] of BOXES) {
      const line = { address, what }; boxes.push(line);
      try {
        await w.page.goto(address); await quiet(w.page); const el = seen(w.page.locator(what)); await el.focus();
        await w.page.keyboard.press("Enter"); await wait(700);
        line.focusIn = await w.page.evaluate(() => { const box = [...document.querySelectorAll("dialog[open],[role=dialog],[role=menu],[role=listbox],[data-state=open]")].filter((n) => n.getBoundingClientRect().height > 20 && !n.contains(null)); const a = document.activeElement; return { open: box.length, inside: box.some((n) => n !== a && n.contains(a)), on: `${a.tagName.toLowerCase()} ${(a.ariaLabel ?? a.innerText ?? "").slice(0, 30)}` }; });
        await shot(w.page, "keys", `box-${address}-${what}`);
        for (let n = 0; n < 25; n++) await w.page.keyboard.press("Tab");
        line.after25 = await w.page.evaluate(() => { const a = document.activeElement; return { inBox: Boolean(a.closest("dialog,[role=dialog],[role=menu]")), on: `${a.tagName.toLowerCase()} ${(a.ariaLabel ?? a.innerText ?? "").slice(0, 30)}` }; });
        await w.page.keyboard.press("Escape"); await wait(500);
        line.closed = await w.page.locator("dialog[open],[role=dialog],[role=menu]").filter({ visible: true }).count() === 0;
        line.back = await el.evaluate((n) => n === document.activeElement);
      } catch (error) { line.problem = short(error); }
      keep("keys-boxes", boxes);
    }
    await w.context.close();
  },

  /** The API down. What does each page say, and is anything told as if it were true? Then up again: does it mend itself? */
  async failing(browser) {
    for (const screen of ["phone"]) for (const [how, rules] of [["api-down", [{ where: "api", match: "", status: 503 }]], ["site-api-down", [{ where: "page", match: "/api/", status: 503 }]]]) {
      const all = []; const { context, page, heard } = await open(browser, screen);
      await change({ conditions: [], reset: true }); await page.goto(`${SITE}/__local/sign-in?as=member&to=/robots.txt`);
      await change({ conditions: rules });
      for (const address of PAGES) {
        const line = { address }; all.push(line); heard.length = 0;
        try {
          if (how === "site-api-down") await change({ conditions: [{ where: "page", match: "/api/auth", delayMs: 1 }, ...rules] });
          const answer = await page.goto(address, { timeout: 45_000 }); line.status = answer?.status(); await quiet(page, 8_000); await wait(1_500);
          Object.assign(line, await page.evaluate(telling)); line.heard = [...new Set(heard)].slice(0, 8);
          await shot(page, how, address, { fullPage: true });
        } catch (error) { line.problem = short(error); }
        keep(how, all);
      }
      await change({ conditions: [] }); await context.close();
    }
  },

  /** Everything the API is asked takes three seconds. What is there to see, and what moves when it comes? */
  async slow(browser) {
    const all = []; const { context, page } = await open(browser, "phone", { as: "member" });
    await context.addInitScript(() => { window.__s = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.value > 0.01) window.__s.push({ by: +e.value.toFixed(3), at: Math.round(e.startTime), touch: e.hadRecentInput, what: e.sources?.slice(0, 3).map((s) => { const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return n ? `${n.tagName.toLowerCase()}.${typeof n.className === "string" ? n.className.split(/\s+/).slice(0, 2).join(".") : ""}` : "?"; }) }); }).observe({ type: "layout-shift", buffered: true }); });
    await change({ conditions: [{ where: "api", match: "", delayMs: 3_000 }, { where: "page", match: "/api/", delayMs: 3_000 }] });
    for (const address of PAGES) {
      const line = { address }; all.push(line);
      try {
        const t = Date.now(); await page.goto(address, { waitUntil: "commit", timeout: 60_000 }); line.first = Date.now() - t; await wait(900);
        line.early = await page.evaluate(telling); await shot(page, "slow", `${address}-1`);
        await quiet(page, 20_000); await wait(700); line.done = Date.now() - t; line.late = await page.evaluate(telling); await shot(page, "slow", `${address}-2`);
        line.moved = await page.evaluate(() => window.__s.slice(0, 8)); line.shift = +line.moved.reduce((n, one) => n + (one.touch ? 0 : one.by), 0).toFixed(3);
      } catch (error) { line.problem = short(error); }
      keep("slow", all);
    }
    // A link pressed on a slow line: how long until anything at all answers?
    const links = [];
    for (const [from, to] of [["/", "/top"], ["/top", "main tbody a"], ["/shorts/BHP", "/shorts/BHP/financials"], ["/housing", "/housing/vic"], ["/strategies", "/strategies/canslim"], ["/news", "main a[href^='/news/']"], ["/politicians", "main a[href^='/politicians/']"], ["/industry-intelligence", "main a[href^='/industry/']"]]) {
      const line = { from, to }; links.push(line);
      try {
        await change({ conditions: [] }); await page.goto(from); await quiet(page);
        await change({ conditions: [{ where: "page", match: "", delayMs: 3_000 }, { where: "api", match: "", delayMs: 1_000 }] });
        const el = seen(page.locator(to.startsWith("/") ? `a[href='${to}']` : to)); await el.scrollIntoViewIfNeeded();
        await page.evaluate(() => { window.__t0 = 0; addEventListener("click", () => { window.__t0 = performance.now(); window.__first = undefined; new MutationObserver((all) => { if (window.__first === undefined) { const n = all[0].target; window.__first = { ms: Math.round(performance.now() - window.__t0), what: `${n.tagName?.toLowerCase()}.${typeof n.className === "string" ? n.className.slice(0, 60) : ""}` }; } }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "aria-busy", "data-state", "hidden"] }); }, { capture: true, once: true }); });
        await el.tap(); await wait(450); await shot(page, "slow", `link-${from}-at-450ms`); line.answer = await page.evaluate(() => window.__first).catch(() => "already gone"); await wait(1_200); await shot(page, "slow", `link-${from}-at-1650ms`); line.at = page.url().replace(SITE, "");
      } catch (error) { line.problem = short(error); }
      keep("slow-links", links);
    }
    await change({ conditions: [] }); await context.close();
  },

  /** Choose, scroll, open one, come back: is it as it was left? */
  async back(browser) {
    const all = [];
    const LISTS = ["/", "/top", "/shorts", "/stocks", "/screener", "/scans/heavily-shorted", "/squeeze-radar", "/battlegrounds", "/capital-raisings", "/cash-runway", "/insider-trading", "/ownership", "/ownership/holders", "/ownership/traders", "/politicians", "/strategies", "/strategies/canslim/signals", "/housing/vic", "/housing/drops", "/housing/rankings/cheapest-suburbs-nsw", "/industry-intelligence", "/industry/materials", "/seasonality", "/news", "/directory/b", "/blog", "/glossary", "/templates", "/portfolio", "/alerts"];
    for (const screen of ["phone", "desktop"]) {
      const { context, page } = await open(browser, screen, { as: "member" });
      for (const address of LISTS) {
        const line = { screen, address }; all.push(line);
        try {
          await page.goto(address); await quiet(page); await wait(500);
          // One choice first: a tab, a radio, a select or a search.
          const read = () => page.evaluate(() => { const main = document.querySelector("main") ?? document.body; return { on: [...main.querySelectorAll("[aria-pressed=true],[aria-checked=true],[aria-selected=true],[role=tab][data-state=active]")].map((n) => (n.ariaLabel ?? n.innerText).trim().slice(0, 20)).slice(0, 8).join(","), fields: [...main.querySelectorAll("input:not([type=hidden]),select")].map((n) => n.type === "checkbox" || n.type === "radio" ? n.checked : n.value).slice(0, 12).join(","), rows: main.querySelectorAll("tbody tr, [role=listitem], li").length, y: Math.round(scrollY), high: document.body.scrollHeight, query: location.search }; });
          const field = seen(page.locator("main input[type=search], main input[placeholder*='earch'], main input[placeholder*='ode']"));
          const choice = page.locator("main [role=radio][aria-checked=false], main [role=tab][aria-selected=false], main button[aria-pressed=false]").filter({ visible: true }).nth(1);
          if (await choice.count()) { line.chose = (await choice.innerText().catch(() => "")).slice(0, 30); await choice.click({ timeout: 2_500 }).catch((e) => { line.choiceProblem = short(e); }); await quiet(page, 3_000); await wait(500); }
          const options = seen(page.locator("main select")); if (await options.count()) { await options.selectOption({ index: 1 }).catch(() => undefined); await quiet(page, 3_000); await wait(400); }
          void field;
          await page.evaluate(() => window.scrollTo({ top: Math.min(1400, document.body.scrollHeight * 0.45), behavior: "instant" })); await wait(700);
          const link = await page.evaluate(() => { const main = document.querySelector("main") ?? document.body; for (const a of main.querySelectorAll("a[href^='/']")) { const b = a.getBoundingClientRect(); const x = b.x + b.width / 2; const y = b.y + Math.min(b.height / 2, 20); if (b.width < 10 || b.height < 8 || y < 120 || y > innerHeight - 120 || a.pathname === location.pathname) continue; const top = document.elementFromPoint(x, y); if (top && a.contains(top)) { a.dataset.go = "1"; return a.getAttribute("href"); } } return undefined; });
          if (!link) { line.left = "no link on screen"; continue; }
          line.link = link; line.before = await read(); await shot(page, "back", `${screen}-${address}-before`);
          await page.locator("[data-go='1']").click(); await page.waitForURL((u) => u.pathname !== address.split("?")[0], { timeout: 12_000 }); await quiet(page); await wait(400);
          line.newTop = await page.evaluate(() => Math.round(scrollY));
          await page.goBack(); await quiet(page); await wait(1_200); line.after = await read(); await shot(page, "back", `${screen}-${address}-after`);
          const lost = []; if (Math.abs(line.before.y - line.after.y) > 150) lost.push(`place: ${line.before.y} to ${line.after.y}`); for (const k of ["on", "fields", "rows"]) if (line.before[k] !== line.after[k]) lost.push(`${k}: ${line.before[k]} to ${line.after[k]}`); line.lost = lost;
        } catch (error) { line.problem = short(error); }
        keep("back", all);
      }
      await context.close();
    }
  },

  /** Two presses on a slow line: is it done twice? And with it failing: is that said, and are the words kept? */
  async twice(browser) {
    const all = [];
    const DO = {
      "a community pulse": ["/shorts/PLS/community", async (p, w) => { await seen(p.getByRole("button", { name: /drop a pulse/i })).click(); await p.locator("#community-pulse-body").fill(w); return seen(p.getByRole("button", { name: /post pulse/i })); }],
      "a community thread": ["/shorts/PLS/community", async (p, w) => { await seen(p.getByRole("button", { name: /start a thread/i })).click(); const f = p.locator("form").filter({ has: p.locator("#community-thread-type") }); for (const one of await f.locator("input:not([type=checkbox]):not([type=hidden]), textarea").all()) await one.fill(`${w} and why I think so, at some length`); return seen(f.locator("button[type=submit]")); }],
      "a comment": ["/shorts/PLS/community/local-0", async (p, w) => { await p.locator("#community-comment-body").fill(w); return seen(p.getByRole("button", { name: /post comment/i })); }],
      "an alert": ["/alerts", async (p) => { await p.getByLabel("ASX code").fill("WTC"); return seen(p.getByRole("button", { name: /^(create|save|set)\b.*(alert|monitor)/i })); }],
      "a holding": ["/portfolio", async (p) => { await seen(p.getByRole("button", { name: /add (your first |a )?stock/i })).click(); const d = p.getByRole("dialog"); await d.getByPlaceholder(/search/i).fill("CSL"); await wait(1_200); await seen(d.getByRole("option").or(d.getByRole("button", { name: /CSL/ }))).click(); const n = d.locator("input[type=number], input[inputmode]"); await n.nth(0).fill("7"); await n.nth(1).fill("20"); return seen(d.getByRole("button", { name: /^add|save/i })); }],
      "a favourite": ["/shorts/CSL", async (p) => seen(p.getByRole("button", { name: /favourite/i }))],
      "an email for the digest": ["/pulse/divergence", async (p) => { const b = seen(p.locator("input[type=email]")); await b.fill("sample.person@example.com"); return seen(p.locator("form").filter({ has: p.locator("input[type=email]") }).locator("button[type=submit]")); }],
      "sign in": ["/signin", async (p) => { await p.locator("input[type=email]").first().fill("sample.person@example.com"); await p.locator("input[type=password]").first().fill("not-the-one"); return seen(p.locator("main button[type=submit]")); }],
    };
    for (const how of ["slow", "failing", "signed out", "cut off"]) for (const [what, [address, ready]] of Object.entries(DO)) {
      const line = { how, what }; all.push(line);
      await change({ conditions: [], reset: true });
      const { context, page, heard } = await open(browser, "phone", { as: what === "sign in" ? undefined : "member" });
      try {
        await page.goto(address); await quiet(page); await wait(500); const el = await ready(page, `Sample words, ${how}`); await wait(300); heard.length = 0;
        if (how === "slow") await change({ conditions: [{ where: "page", match: "", delayMs: 1_800 }, { where: "api", match: "", delayMs: 1_800 }] });
        if (how === "failing") await change({ conditions: [{ where: "page", match: "", status: 503 }, { where: "api", match: "", status: 503 }] });
        if (how === "signed out") await context.clearCookies();
        if (how === "cut off") await context.setOffline(true);
        const box = await el.boundingBox(); await el.tap();
        if (how === "slow" && box) { await wait(90); await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); await wait(250); await shot(page, "twice", `${how}-${what}-1-waiting`); line.waiting = await page.evaluate(() => [...document.querySelectorAll("button")].filter((n) => n.disabled || n.getAttribute("aria-busy") === "true").map((n) => n.innerText.trim().slice(0, 30)).filter(Boolean).slice(0, 5)); }
        await wait(how === "slow" ? 6_500 : 3_500);
        line.sent = heard.filter((one) => one.startsWith("sent")); line.heard = [...new Set(heard.filter((one) => !one.startsWith("sent")))].slice(0, 6); line.at = page.url().replace(SITE, "");
        line.words = await page.evaluate(() => [...document.querySelectorAll("[role=alert],[role=status],[aria-live]")].map((n) => n.textContent.trim()).filter(Boolean).join(" / ").slice(0, 400));
        line.kept = await page.evaluate(() => [...document.querySelectorAll("textarea,main input:not([type=hidden]),dialog input,[role=dialog] input")].map((n) => n.value).filter((v) => v && v !== "on").slice(0, 6));
        await shot(page, "twice", `${how}-${what}-2`);
        if (how === "cut off") { await context.setOffline(false); await wait(2_500); line.then = await page.evaluate(() => [...document.querySelectorAll("[role=alert],[role=status],[aria-live]")].map((n) => n.textContent.trim()).filter(Boolean).join(" / ").slice(0, 200)); }
      } catch (error) { line.problem = short(error); await shot(page, "twice", `${how}-${what}-problem`); }
      await context.close(); keep("twice", all);
    }
    await change({ conditions: [], reset: true });
  },

  /** The narrowest phone, and letters at twice the size. */
  async narrow(browser) {
    const all = [];
    for (const [how, screen] of [["320 wide", "narrow"], ["large letters", "phone"]]) {
      const { context, page } = await open(browser, screen, { as: "member" });
      for (const address of PAGES) {
        const line = { how, address }; all.push(line);
        try {
          await page.goto(address); await quiet(page); if (how === "large letters") await page.addStyleTag({ content: "html{font-size:200%!important}" }); await wait(700);
          Object.assign(line, await page.evaluate(() => {
            const W = document.documentElement.clientWidth; const cut = []; const past = []; const over = [];
            for (const el of document.querySelectorAll("header *, main *")) {
              const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue; const s = getComputedStyle(el); const words = el.innerText?.trim().replace(/\s+/g, " ").slice(0, 50);
              const direct = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
              if (direct && (s.overflowX === "hidden" || s.overflowX === "clip") && el.scrollWidth > el.clientWidth + 2 && b.right > 0 && b.left < W) cut.push(words);
              if (direct && el.scrollHeight > el.clientHeight + 6 && /hidden|clip/.test(s.overflowY) && s.webkitLineClamp === "none" && b.height > 8) over.push(words);
              if (b.right > W + 2 && direct) { let up = el.parentElement; let held = false; while (up && up !== document.body) { const o = getComputedStyle(up).overflowX; if (/auto|scroll|hidden|clip/.test(o)) { held = true; break; } up = up.parentElement; } if (!held) past.push(words); }
            }
            return { wider: document.documentElement.scrollWidth - W, cut: [...new Set(cut)].slice(0, 10), over: [...new Set(over)].slice(0, 6), past: [...new Set(past)].slice(0, 8) };
          }));
          await shot(page, slug(how), address);
        } catch (error) { line.problem = short(error); }
        keep("narrow", all);
      }
      await context.close();
    }
  },

  /** The last four fixes: a message over a dialog, a chart half there, and a plan that could not be read. */
  async last(browser) {
    const all = []; const step = async (what, run) => { const line = { what }; all.push(line); try { await run(line); } catch (error) { line.problem = short(error); } keep("last", all); };
    await change({ conditions: [], reset: true }); const { context, page } = await open(browser, "phone", { as: "member" });
    await step("a holding that does not save", async (l) => { await page.goto("/portfolio"); await quiet(page); await seen(page.getByRole("button", { name: /add (your first |a )?stock/i })).click(); const d = page.getByRole("dialog"); await d.getByPlaceholder(/search/i).fill("CSL"); await wait(1_200); await seen(d.getByRole("option").or(d.getByRole("button", { name: /CSL/ }))).click(); const n = d.locator("input[type=number], input[inputmode]"); await n.nth(0).fill("7"); await n.nth(1).fill("20"); await change({ conditions: [{ where: "page", match: "/portfolio", status: 503 }] }); await seen(d.getByRole("button", { name: /^add|save/i })).click(); await wait(1_500); l.onTop = await page.evaluate(() => { const n = [...document.querySelectorAll("[role=status] p")].find((p) => /Failed to add/.test(p.textContent)); const b = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(b.x + 5, b.y + 5)) || getComputedStyle(n.closest("[role=status]")).zIndex; }); await shot(page, "last", "holding-failing"); });
    await change({ conditions: [{ where: "api", match: "", status: 503 }] });
    for (const address of ["/shorts/BHP", "/shorts/BHP/short-interest", "/chart/BHP", "/chat", "/portfolio", "/pricing", "/industry-intelligence"]) await step(address, async (l) => { await page.goto(address); await wait(25_000); l.words = (await page.locator("main").first().innerText()).match(/[^\n]*(did not load|could not check|Unable to load|No chart data|No short|Upgrade|No reading)[^\n]*/g)?.slice(0, 8); await shot(page, "last", address, { fullPage: true }); });
    await change({ conditions: [{ where: "page", match: "/api/market-data", status: 503 }] });
    await step("prices down /shorts/BHP", async (l) => { await page.goto("/shorts/BHP"); await wait(20_000); l.words = (await page.locator("main").first().innerText()).match(/[^\n]*(did not load|No chart data)[^\n]*/g); await shot(page, "last", "prices-down", { fullPage: true }); });
    await change({ conditions: [] }); await step("and up again /chat", async (l) => { await change({ conditions: [{ where: "api", match: "", status: 503 }] }); await page.goto("/chat"); await wait(20_000); l.first = (await page.locator("main").innerText()).slice(0, 200); await change({ conditions: [] }); await seen(page.getByRole("button", { name: /try again/i })).click(); await wait(4_000); l.then = (await page.locator("main").innerText()).slice(0, 200); });
    await context.close();
  },

  /** What the last round found, tried again with its fixes in. */
  async again(browser) {
    const all = []; const step = async (what, run) => { const line = { what }; all.push(line); try { await run(line); } catch (error) { line.problem = short(error); } keep("again", all); };
    const words = (page) => page.evaluate(() => [...document.querySelectorAll("[role=alert],[role=status]")].map((n) => n.textContent.trim()).filter(Boolean).join(" / ").slice(0, 300));
    await change({ conditions: [], reset: true });
    const { context, page, heard } = await open(browser, "phone", { as: "member" });
    await step("a pulse, posted by keyboard", async (l) => { await page.goto("/shorts/PLS/community"); await quiet(page); const b = seen(page.getByRole("button", { name: /drop a pulse/i })); await b.focus(); await page.keyboard.press("Enter"); await wait(400); l.focus = await page.evaluate(() => document.activeElement?.id); await page.keyboard.type("Volume is back."); await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); await wait(3_000); l.there = await page.locator("main").getByText("Volume is back.").count(); l.h1 = await page.locator("h1").first().innerText(); l.heard = heard.splice(0); await shot(page, "again", "pulse"); });
    await step("a thread, posted by keyboard", async (l) => { await page.goto("/shorts/PLS/community"); await quiet(page); const b = seen(page.getByRole("button", { name: /start a thread/i })); await b.focus(); await page.keyboard.press("Enter"); await wait(400); l.focus = await page.evaluate(() => document.activeElement?.id); await page.keyboard.type("What changed in the report"); await page.keyboard.press("Tab"); await page.keyboard.type("Short interest fell for three reports in a row while volume rose."); await seen(page.getByRole("button", { name: "Post thread" })).click(); await wait(3_000); l.there = await page.locator("main").getByText("What changed in the report").count(); l.words = await words(page); l.heard = heard.splice(0); await shot(page, "again", "thread"); });
    await step("a comment, and a vote", async (l) => { await page.goto("/shorts/PLS/community/local-0"); await quiet(page); await page.locator("#community-comment-body").fill("Agreed, with the same source."); await seen(page.getByRole("button", { name: /post comment/i })).click(); await wait(3_000); l.there = await page.locator("main").getByText("Agreed, with the same source.").count(); await seen(page.getByRole("button", { name: /upvote|helpful|vote/i })).click().catch(() => { l.vote = "no button"; }); await seen(page.getByRole("button", { name: /^report/i })).click().catch(() => { l.report = "no button"; }); await wait(1_500); l.heard = heard.splice(0); l.words = await words(page); await shot(page, "again", "comment", { fullPage: true }); });
    await step("the community, slowly", async (l) => { await change({ conditions: [{ where: "page", match: "/api/", delayMs: 3_000 }] }); await page.goto("/shorts/PLS/community"); await wait(1_200); l.early = (await page.locator("main").innerText()).match(/No threads yet|No pulse updates yet|Sign in to post|Loading community activity/g); await shot(page, "again", "community-slow"); await wait(9_000); l.late = (await page.locator("main").innerText()).match(/No threads yet|No pulse updates yet|Sign in to post|Loading community activity|Start a thread/g); });
    await step("the community, failing", async (l) => { await change({ conditions: [{ where: "page", match: "/api/community", status: 503 }] }); await page.goto("/shorts/PLS/community"); await quiet(page); await wait(1_500); l.says = (await page.locator("main").innerText()).match(/No threads yet|No pulse updates yet|Unable to load[^.]*/g); await shot(page, "again", "community-failing"); });
    await step("a holding that does not save", async (l) => { await change({ conditions: [] }); await page.goto("/portfolio"); await quiet(page); await seen(page.getByRole("button", { name: /add (your first |a )?stock/i })).click(); const d = page.getByRole("dialog"); await d.getByPlaceholder(/search/i).fill("CSL"); await wait(1_200); await seen(d.getByRole("option").or(d.getByRole("button", { name: /CSL/ }))).click(); const n = d.locator("input[type=number], input[inputmode]"); await n.nth(0).fill("7"); await n.nth(1).fill("20"); await change({ conditions: [{ where: "page", match: "/portfolio", status: 503 }] }); await seen(d.getByRole("button", { name: /^add|save/i })).click(); await wait(1_500); l.words = await words(page); await shot(page, "again", "holding-failing"); await change({ conditions: [] }); });
    for (const [address, set] of [["/squeeze-radar", async () => seen(page.locator("main select")).selectOption({ index: 1 })], ["/capital-raisings", async () => seen(page.locator("main select")).selectOption({ index: 1 })], ["/cash-runway", async () => seen(page.locator("main input[type=search], main input[type=text]")).fill("r")], ["/short-flow", async () => seen(page.locator("main select")).selectOption({ index: 2 })], ["/politicians", async () => seen(page.locator("main select")).selectOption({ index: 1 })]]) await step(`back to ${address}`, async (l) => {
      await page.goto(address); await quiet(page); await set(); await quiet(page, 3_000); await wait(900);
      const read = () => page.evaluate(() => ({ fields: [...document.querySelectorAll("main select, main input")].map((n) => n.type === "checkbox" ? n.checked : n.value).join(","), rows: document.querySelectorAll("main tbody tr").length, y: Math.round(scrollY) }));
      await page.evaluate(() => { const a = [...document.querySelectorAll("main tbody a[href^='/'], main table a[href^='/']")].find((n) => n.getBoundingClientRect().height > 8); if (a) { a.dataset.go = "1"; a.scrollIntoView({ block: "center", behavior: "instant" }); } }); await wait(400); l.before = await read();
      await page.locator("[data-go='1']").click(); await page.waitForURL((u) => u.pathname !== address, { timeout: 12_000 }); await quiet(page); await page.goBack(); await quiet(page); await wait(1_200); l.after = await read(); l.same = JSON.stringify(l.before) === JSON.stringify(l.after); await shot(page, "again", `back-${address}`);
    });
    await context.close();
    const slim = await open(browser, "narrow", { as: "member" });
    for (const address of ["/top", "/chart/BHP"]) await step(`320 wide ${address}`, async (l) => { await slim.page.goto(address); await quiet(slim.page); l.wider = await slim.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); await shot(slim.page, "again", `narrow-${address}`, { fullPage: true }); });
    await slim.context.close();
    for (const screen of ["phone", "desktop"]) { const one = await open(browser, screen, { as: "member" }); await one.context.addInitScript(() => { window.__s = []; new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput && e.value > 0.004) window.__s.push({ by: +e.value.toFixed(3), at: Math.round(e.startTime), what: e.sources?.slice(0, 4).map((s) => { const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return n ? `${n.tagName.toLowerCase()}.${typeof n.className === "string" ? n.className.slice(0, 50) : ""} ${Math.round(s.previousRect.y)}>${Math.round(s.currentRect.y)} h${Math.round(s.previousRect.height)}>${Math.round(s.currentRect.height)}` : "?"; }) }); }).observe({ type: "layout-shift", buffered: true }); }); for (const address of PAGES) await step(`${screen} moves ${address}`, async (l) => { await one.page.goto(address); await quiet(one.page); await wait(600); l.moved = await one.page.evaluate(() => window.__s); l.shift = +l.moved.reduce((n, m) => n + m.by, 0).toFixed(3); }); await one.context.close(); }
    // The API down for a good while: what is left up when every retry is spent?
    const last = await open(browser, "phone", { as: "member" }); await change({ conditions: [{ where: "api", match: "", status: 503 }] });
    for (const address of ["/shorts/BHP", "/shorts/BHP/short-interest", "/shorts/BHP/news", "/chart/BHP", "/compare/BHP-vs-RIO", "/dashboards", "/housing", "/housing/vic", "/housing/vic/richmond-3121", "/portfolio", "/chat", "/economy/vic", "/templates"]) await step(`45 seconds of no answer ${address}`, async (l) => { await last.page.goto(address); await wait(45_000); Object.assign(l, await last.page.evaluate(telling)); l.waitingFor = await last.page.evaluate(() => [...document.querySelectorAll("main [aria-busy=true], main .animate-pulse, main [role=progressbar], main .animate-spin, main [class*=skeleton]")].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 1 && b.height > 1 && b.top < innerHeight * 1.5; }).map((n) => `${n.tagName.toLowerCase()}.${String(n.className?.baseVal ?? n.className).slice(0, 60)}`).slice(0, 6)); await shot(last.page, "patience", address, { fullPage: true }); });
    await change({ conditions: [] }); await last.context.close();
  },

  /** What each kind of control does when pointed at, pressed and focused. Only what is missing is pictured. */
  async answers(browser) {
    const all = []; const done = new Set();
    for (const theme of ["light", "dark"]) {
      const { context, page } = await open(browser, "desktop", { as: "member", more: { colorScheme: theme } }); const cdp = await context.newCDPSession(page); if (theme === "dark") done.clear();
      for (const address of PAGES) {
        try {
          await page.goto(address); await quiet(page); await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" }); await wait(300); await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
          const kinds = await page.evaluate((known) => {
            const found = []; const had = new Set(known);
            for (const el of document.querySelectorAll("main a[href], main button, main input, main select, main summary, main [role=radio], main [role=tab], header a, header button")) {
              const b = el.getBoundingClientRect(); const s = getComputedStyle(el); if (b.width < 8 || b.height < 8 || s.visibility === "hidden" || el.disabled) continue;
              const own = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 14).join(".") : ""; let up = el.parentElement; while (up && !(typeof up.className === "string" && /\bsh-/.test(up.className))) up = up.parentElement;
              const kind = `${up ? up.className.split(/\s+/).find((c) => c.startsWith("sh-")) : ""} ${el.tagName.toLowerCase()}.${own}`; if (had.has(kind)) continue; had.add(kind);
              el.dataset.kind = String(found.length); found.push({ i: found.length, kind: kind.slice(0, 200), key: kind, text: (el.innerText || el.ariaLabel || el.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 40), size: `${Math.round(b.width)}x${Math.round(b.height)}`, cursor: s.cursor, on: el.matches("[aria-checked=true],[aria-selected=true],[aria-pressed=true],[aria-current]"), inProse: Boolean(el.closest("p, li p")) }); if (found.length > 45) break;
            }
            return found;
          }, [...done]);
          for (const one of kinds) {
            done.add(one.key); delete one.key; const line = { theme, address, ...one }; all.push(line);
            const el = page.locator(`[data-kind="${one.i}"]`).first(); if (!(await el.count())) continue;
            const { root } = await cdp.send("DOM.getDocument"); const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-kind="${one.i}"]` });
            const look = () => el.evaluate((node) => { const read = (n, p) => { const s = getComputedStyle(n, p); return [s.backgroundColor, s.backgroundImage, s.borderTopColor, s.borderBottomColor, s.color, s.boxShadow, s.transform, s.translate, s.scale, s.outlineStyle, s.outlineColor, s.textDecorationLine, s.textDecorationColor, s.opacity, s.filter, s.width].join("|"); }; return [node, ...[...node.querySelectorAll("*")].slice(0, 25)].map((n) => read(n) + read(n, "::after") + read(n, "::before")).join("/") + (node.parentElement ? read(node.parentElement) : "") + (node.nextElementSibling ? read(node.nextElementSibling) : ""); });
            const looks = {};
            for (const [state, forced] of [["rest", []], ["hover", ["hover"]], ["pressed", ["hover", "active"]], ["focus", ["focus", "focus-visible"]]]) { await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: forced }); await wait(25); looks[state] = await look(); }
            await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
            line.hover = looks.rest !== looks.hover; line.pressed = looks.hover !== looks.pressed; line.focus = looks.rest !== looks.focus;
          }
        } catch (error) { all.push({ theme, address, problem: short(error) }); }
        keep("answers", all);
      }
      await context.close();
    }
  },
};

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
await change({ look: "everyone", reset: true, conditions: [] });
for (let same = 0, tries = 0; same < 3; tries++) { if (tries > 60) throw new Error("the look did not change"); same = (await (await fetch(`${SITE}/top`)).text()).includes("sh-header") ? same + 1 : 0; await wait(1_500); }
// The first four change nothing about the copy, so they run side by side. The API goes down last: what
// a page is given then may be kept.
const run = async (name) => {
  if (values.part && !values.part.split(",").includes(name)) return;
  const t = Date.now();
  try { await PARTS[name](browser); } catch (error) { console.log(`${name}: ${short(error)}`); }
  console.log(`${name}: ${Math.round((Date.now() - t) / 1000)} s`);
};
await Promise.all(["keys", "narrow", "answers", "back"].map(run));
for (const name of ["twice", "slow", "failing", "again", "last"]) await run(name);
await change({ conditions: [] }).catch(() => undefined);
await browser.close();
