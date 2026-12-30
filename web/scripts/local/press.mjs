// Presses every kind of control on the pages of the new look, on a phone and a computer, and
// writes down what each press did: what changed, what broke, what covers it, what is cut off.
// Then walks a few whole tasks. Not a test. `up` first, then
//   node scripts/local/press.mjs [--screen phone] [--only /portfolio,/housing] [--part press|walks]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, devices } from "@playwright/test";
import { GATEWAY, SITE } from "./ports.mjs";
import { WEB } from "./services.mjs";

const { values } = parseArgs({ options: { screen: { type: "string", multiple: true }, only: { type: "string" }, part: { type: "string", multiple: true } } });
const SCREENS = {
  phone: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
  desktop: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const change = (body) => fetch(`${GATEWAY}/__local/state`, { method: "POST", body: JSON.stringify(body) }).then(async (r) => { if (!r.ok) throw new Error(await r.text()); });
const slug = (words) => words.replace(/[^\w-]+/g, "_").slice(0, 70) || "home";
const out = path.join(WEB, "test-results/press");
const seen = (locator) => locator.filter({ visible: true }).first();
const quiet = (page, ms = 5_000) => page.waitForLoadState("networkidle", { timeout: ms }).catch(() => undefined);

const PAGES = [
  ["free", ["/dashboards", "/portfolio", "/alerts", "/strategies/my", "/pricing"]],
  ["member", [
    "/dashboards", "/portfolio", "/alerts", "/strategies", "/strategies/my", "/strategies/compare", "/strategies/short-backtest", "/strategies/canslim", "/strategies/canslim/backtest", "/strategies/canslim/rules", "/strategies/canslim/signals", "/strategies/canslim/trades",
    "/housing", "/housing/vic", "/housing/vic/richmond-3121", "/housing/vic/council", "/housing/vic/council/yarra", "/housing/calculators", "/housing/capitals", "/housing/capitals/greater-sydney", "/housing/drops", "/housing/rankings", "/housing/rankings/cheapest-suburbs-nsw", "/price-drops", "/housing/property/1-sample-street-richmond-vic-3121",
    "/calculators/dislocation-matrix", "/calculators/portfolio-stress-test", "/calculators/reverse-dcf", "/calculators/short-squeeze",
    "/compare", "/compare/BHP-vs-RIO", "/screener", "/scans/heavily-shorted", "/seasonality", "/industry-intelligence", "/industry/materials", "/economy", "/economy/vic", "/economy/vic/approvals", "/statistics", "/market/2026-12-21", "/templates",
    "/top", "/shorts", "/shorts/BHP", "/shorts/BHP/short-interest", "/shorts/BHP/financials", "/shorts/BHP/company", "/shorts/PLS/community", "/shorts/PLS/community/local-0", "/chart/BHP",
    "/insider-trading", "/insider-trading/BHP", "/ownership", "/ownership/holders", "/ownership/map", "/ownership/connections", "/ownership/connections/explore", "/ownership/stocks/BHP", "/ownership/traders", "/politicians", "/politicians/alex-sample", "/politicians/compare",
    "/battlegrounds", "/squeeze-radar", "/capital-raisings", "/cash-runway", "/short-flow", "/pulse/divergence", "/news", "/directory", "/themes/rare-earths", "/chat", "/discord/settings", "/search", "/reports/weekly/10-most-shorted-asx-stocks-week-52-2026",
  ]],
  [undefined, ["/signin", "/signup", "/welcome", "/unsubscribe", "/alerts/unsubscribe", "/portfolio", "/alerts", "/chat"]],
];

/** Runs in the page. What to press: two of each kind at most, the header and footer left out. */
function controls(most) {
  const kinds = new Map(); const found = [];
  const root = document.querySelector("main") ?? document.body;
  for (const el of root.querySelectorAll("button, select, summary, input, textarea, [role=tab], [role=radio], [role=switch], [role=combobox], [role=button], [role=slider], a[href^='?'], a[role=tab]")) {
    const b = el.getBoundingClientRect(); const s = getComputedStyle(el);
    if (b.width < 6 || b.height < 6 || s.visibility === "hidden" || el.disabled || el.type === "hidden") continue;
    const text = (el.getAttribute("aria-label") || el.innerText || el.placeholder || el.name || el.type || "").trim().replace(/\s+/g, " ").slice(0, 60);
    if (/sign out|log out|delete (my )?account/i.test(text)) continue;
    const kind = `${el.tagName}${el.type ?? ""}.${typeof el.className === "string" ? el.className.replace(/\bis-\w+/g, "").trim() : ""}<${typeof el.parentElement?.className === "string" ? el.parentElement.className : ""}`;
    const n = kinds.get(kind) ?? 0; if (n >= 2) continue; kinds.set(kind, n + 1);
    el.dataset.press = String(found.length);
    found.push({ i: found.length, tag: el.tagName.toLowerCase(), type: el.type ?? "", role: el.getAttribute("role") ?? "", text, small: b.width < 24 || b.height < 24 ? `${Math.round(b.width)}x${Math.round(b.height)}` : undefined, on: el.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true],:checked,[aria-current]") });
    if (found.length >= most) break;
  }
  return found;
}

/** Runs in the page. What is wrong with what is on screen now. */
function wrong() {
  const say = []; const W = document.documentElement.clientWidth; const H = window.innerHeight;
  if (document.documentElement.scrollWidth > W + 1) say.push(`the page is ${document.documentElement.scrollWidth - W}px wider than the screen`);
  for (const el of document.querySelectorAll("[role=dialog], [role=menu], [role=listbox], [role=tooltip], [data-radix-popper-content-wrapper]")) {
    const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2 || getComputedStyle(el).visibility === "hidden") continue;
    const cut = [b.left < -1 && "left", b.right > W + 1 && "right", b.top < -1 && "top"].filter(Boolean);
    if (cut.length) say.push(`${el.getAttribute("role")} runs off the ${cut.join(" and ")} (${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)})`);
    else if (b.bottom > H + 1 && el.getAttribute("role") === "dialog" && el.scrollHeight <= el.clientHeight + 1) say.push(`dialog ends ${Math.round(b.bottom - H)}px below the screen and does not scroll`);
  }
  for (const node of document.querySelectorAll("main *")) {
    if (node.children.length) continue; const t = node.textContent?.trim() ?? "";
    if (t.length < 60 && /\b(NaN|undefined|null|Infinity|\[object Object\]|Invalid Date)\b/.test(t) && node.getBoundingClientRect().width > 0) say.push(`reads "${t}"`);
  }
  return [...new Set(say)].slice(0, 6);
}

/** Runs in the page before a press: counts what changes. */
function listen() {
  window.__p?.disconnect(); window.__n = 0; window.__words = new Set();
  window.__p = new MutationObserver((all) => { for (const m of all) { if (m.target.closest?.("[data-press-ignore]")) continue; window.__n++; } });
  window.__p.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "aria-pressed", "aria-checked", "aria-selected", "aria-expanded", "data-state", "d", "style", "hidden", "open"] });
}

async function open(browser, screen, as, agree = false) {
  const context = await browser.newContext({ ...SCREENS[screen], baseURL: SITE, locale: "en-AU", timezoneId: "Australia/Melbourne" });
  await context.addInitScript("globalThis.__name ??= (value) => value");
  await context.route((url) => url.hostname !== "localhost" && !/^(data|blob):/.test(url.protocol), (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  if (as) await page.goto(`${SITE}/__local/sign-in?as=${as}&to=/robots.txt`);
  const heard = [];
  page.on("pageerror", (error) => heard.push(`script: ${error.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR|Content Security/i.test(m.text())) heard.push(`console: ${m.text().slice(0, 220)}`); });
  page.on("response", (r) => { const u = new URL(r.url()); if (u.hostname === "localhost" && r.status() >= 400) heard.push(`${r.status()} ${r.request().method()} ${u.pathname}`); });
  page.on("dialog", (d) => { heard.push(`browser box: ${d.message().slice(0, 100)}`); void (agree ? d.accept() : d.dismiss()).catch(() => undefined); });
  page.on("download", (d) => heard.push(`download: ${d.suggestedFilename()}`));
  return { context, page, heard };
}

async function pressAll(browser, screen) {
  const dir = path.join(out, screen); mkdirSync(dir, { recursive: true });
  const all = []; const P = screen === "phone";
  const save = () => writeFileSync(path.join(out, `${screen}.json`), JSON.stringify(all, null, 1));
  for (const [as, addresses] of PAGES) {
    const { context, page, heard } = await open(browser, screen, as);
    page.on("popup", (one) => { heard.push(`new window: ${one.url().slice(0, 120)}`); void one.close().catch(() => undefined); });
    for (const address of addresses) {
      if (values.only && !values.only.split(",").includes(address)) continue;
      const go = async () => { await page.goto(address, { waitUntil: "load" }); await quiet(page); await wait(400); };
      const line = { as: as ?? "visitor", address, presses: [] }; all.push(line);
      let list = [];
      try { heard.length = 0; await go(); line.arrived = [...heard]; line.wrong = await page.evaluate(wrong); line.at = page.url().replace(SITE, ""); list = await page.evaluate(controls, P ? 26 : 32); } catch (error) { line.problem = String(error.message).slice(0, 200); save(); continue; }
      let fresh = true;
      for (const one of list) {
        const said = { ...one }; line.presses.push(said);
        try {
          if (!fresh) { await go(); await page.evaluate(controls, P ? 26 : 32); fresh = true; }
          const el = page.locator(`[data-press="${one.i}"]`).first();
          if (!(await el.isVisible().catch(() => false))) { await page.evaluate(controls, P ? 26 : 32); if (!(await el.isVisible().catch(() => false))) { said.did = "gone"; continue; } }
          await el.scrollIntoViewIfNeeded(); await wait(80);
          said.cover = await el.evaluate((node) => { const b = node.getBoundingClientRect(); const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); if (!top || top === node || node.contains(top) || top.contains(node) || node.labels && [...node.labels].some((l) => l.contains(top))) return undefined; return `${top.tagName.toLowerCase()}.${typeof top.className === "string" ? top.className.slice(0, 60) : ""}`; });
          heard.length = 0; const url = page.url(); const scrolled = await page.evaluate(() => window.scrollY); const before = await el.evaluate((n) => `${n.value ?? ""}|${n.checked ?? ""}`);
          await page.evaluate(listen);
          if (one.tag === "select") { const options = await el.evaluate((n) => [...n.options].filter((o) => !o.disabled).map((o) => o.value)); const now = await el.inputValue(); const next = options.find((v) => v !== now); if (next !== undefined) await el.selectOption(next); }
          else if (one.tag === "textarea" || one.tag === "input" && /^(text|search|email|tel|url|password|)$/.test(one.type)) { await el.fill(one.type === "email" ? "nobody@example" : "zz <b>9"); await wait(500); }
          else if (one.tag === "input" && one.type === "number") { await el.fill("-5"); await page.keyboard.press("Tab"); }
          else if (one.tag === "input" && one.type === "range" || one.role === "slider") { await el.focus(); await page.keyboard.press("End"); }
          else if (P) await el.tap({ timeout: 3_000 }); else await el.click({ timeout: 3_000 });
          await wait(700); await quiet(page, 2_500);
          const after = await el.evaluate((n) => `${n.value ?? ""}|${n.checked ?? ""}`).catch(() => "gone");
          const moved = await page.evaluate(() => window.__n ?? -1).catch(() => -1);
          said.did = page.url() !== url ? `went to ${page.url().replace(SITE, "").slice(0, 140)}` : before !== after ? `value ${before} to ${after}`.slice(0, 80) : moved > 0 ? `${moved} changes` : moved < 0 ? "a new page" : "nothing";
          const jump = Math.round((await page.evaluate(() => window.scrollY).catch(() => scrolled)) - scrolled); if (Math.abs(jump) > 200 && page.url().split("?")[0] === url.split("?")[0]) said.jumped = jump;
          const bad = await page.evaluate(wrong).catch(() => []); const news = bad.filter((w) => !line.wrong.includes(w)); if (news.length) said.wrong = news;
          if (heard.length) said.heard = [...new Set(heard)].slice(0, 6);
          said.words = await page.evaluate(() => [...document.querySelectorAll("[role=alert], [role=status], [aria-live]")].map((n) => n.textContent.trim()).filter(Boolean).join(" / ").slice(0, 160)).catch(() => undefined);
          const file = `${slug(`${line.as}${address}`)}-${String(one.i).padStart(2, "0")}.jpg`;
          await page.screenshot({ path: path.join(dir, file), type: "jpeg", quality: 45 }).then(() => { said.picture = file; }).catch(() => undefined);
          const dialog = await page.locator("[role=dialog], [role=menu], [role=listbox], dialog[open]").filter({ visible: true }).count().catch(() => 0);
          if (dialog) { said.opened = dialog; await page.keyboard.press("Escape"); await wait(350); const left = await page.locator("[role=dialog], [role=menu], dialog[open]").filter({ visible: true }).count().catch(() => 0); if (left) { said.stays = "Escape does not close it"; fresh = false; } }
          // Another path, or another query: the next press starts from the page as it was.
          if (page.url() !== url) fresh = false;
        } catch (error) { said.problem = String(error.message).replace(/\u001b\[\d+m/g, "").split("\n").slice(0, 4).join(" ").slice(0, 300); fresh = false; }
      }
      save();
      console.log(`${screen} ${line.as} ${address}: ${line.presses.length} presses`);
    }
    await context.close();
  }
}

/** Whole tasks, each step pictured, with the figures that can be checked read off the page. */
const button = (page, name) => seen(page.getByRole("button", { name }));
const WALKS = {
  "a holding, added, checked, taken out": ["free", [
    ["open", (page) => page.goto("/portfolio")],
    ["press add", (page) => button(page, /add (your first |a )?stock/i).click()],
    ["add with nothing", (page) => seen(page.getByRole("dialog").getByRole("button", { name: /^add|save/i })).click({ timeout: 2_000 })],
    ["choose BHP", async (page) => { await page.getByRole("dialog").getByPlaceholder(/search/i).fill("BHP"); await wait(900); await seen(page.getByRole("dialog").getByRole("option").or(page.getByRole("dialog").getByRole("button", { name: /BHP/ }))).click(); }],
    ["minus shares", async (page) => { const n = page.getByRole("dialog").locator("input[type=number], input[inputmode]"); await n.nth(0).fill("-10"); await n.nth(1).fill("40"); await seen(page.getByRole("dialog").getByRole("button", { name: /^add|save/i })).click({ timeout: 2_000 }); }],
    ["ten shares at $40", async (page) => { const n = page.getByRole("dialog").locator("input[type=number], input[inputmode]"); await n.nth(0).fill("10"); await n.nth(1).fill("40"); await seen(page.getByRole("dialog").getByRole("button", { name: /^add|save/i })).click(); await wait(2_500); }],
    ["the same again", async (page) => { await button(page, /add (a )?stock/i).click(); await page.getByRole("dialog").getByPlaceholder(/search/i).fill("BHP"); await wait(900); await seen(page.getByRole("dialog").getByRole("option").or(page.getByRole("dialog").getByRole("button", { name: /BHP/ }))).click(); const n = page.getByRole("dialog").locator("input[type=number], input[inputmode]"); await n.nth(0).fill("10"); await n.nth(1).fill("60"); await seen(page.getByRole("dialog").getByRole("button", { name: /^add|save/i })).click(); await wait(2_500); }],
    ["reload", (page) => page.reload()],
    ["take it out", async (page) => { await button(page, /remove|delete/i).click(); await wait(2_000); }],
    ["reload again", (page) => page.reload()],
  ]],
  "the simulator": ["member", [
    ["open", (page) => page.goto("/strategies/short-backtest")],
    ["another rule", async (page) => { await page.getByLabel("Buy when", { exact: true }).selectOption({ index: 1 }); await wait(800); }],
    ["a level nothing reaches", async (page) => { const r = seen(page.locator("main input[type=range]")); await r.focus(); await page.keyboard.press("End"); await wait(800); }],
    ["a code that is not a stock", async (page) => { await page.getByLabel("ASX code").fill("QQQQ"); await button(page, /^run$/i).click(); await wait(2_500); }],
    ["no code", async (page) => { await page.getByLabel("ASX code").fill(""); await button(page, /^run$/i).click(); await wait(1_500); }],
    ["another stock", async (page) => { await page.getByLabel("ASX code").fill("bhp"); await button(page, /^run$/i).click(); await wait(2_500); }],
    ["share the rule", async (page) => { await button(page, /share this rule/i).click(); await wait(600); }],
    ["export", async (page) => { await button(page, /export csv/i).click({ timeout: 2_000 }); await wait(600); }],
    ["reload keeps the rule", (page) => page.reload()],
  ]],
  "an alert, from a stock": ["member", [
    ["open", (page) => page.goto("/shorts/BHP")],
    ["press the bell", async (page) => { await seen(page.locator("main").getByLabel(/^set an alert/i)).click(); await page.waitForURL(/alerts/); }],
    ["a code that is not a stock", async (page) => { await page.getByLabel("ASX code").fill("QQQQ"); await button(page, /^(create|save|set)\b.*(alert|monitor)/i).click(); await wait(2_000); }],
    ["a whole industry", async (page) => { await button(page, /an industry/i).click(); await wait(800); }],
    ["back to one stock, saved", async (page) => { await button(page, /one stock/i).click(); await page.getByLabel("ASX code").fill("BHP"); await button(page, /^(create|save|set)\b.*(alert|monitor)/i).click(); await wait(2_500); }],
    ["the same again", async (page) => { await button(page, /^(create|save|set)\b.*(alert|monitor)/i).click(); await wait(2_500); }],
    ["reload", (page) => page.reload()],
  ]],
  "signing up": [undefined, [
    ["open", (page) => page.goto("/signup")],
    ["send it empty", async (page) => { await button(page, /^sign up$/i).click(); await wait(500); }],
    ["passwords that differ", async (page) => { await page.locator("#email").fill("new.person@example.com"); await page.locator("#password").fill("sample-one"); await page.locator("#confirmPassword").fill("sample-two"); await button(page, /^sign up$/i).click(); await wait(1_500); }],
    ["over to sign in", async (page) => { await seen(page.locator("main").getByRole("link", { name: /^sign in$/i })).click(); await page.waitForURL(/signin/); }],
    ["forgot password", async (page) => { await seen(page.getByRole("button", { name: /forgot/i }).or(page.getByRole("link", { name: /forgot/i }))).click(); await wait(1_000); }],
  ]],
  // A change is saved five seconds after it is made. What of one who leaves before that, or looks at another?
  "one widget renamed, and nothing else": ["member", [
    ["open", (page) => page.goto("/dashboards")],
    ["rename it", async (page) => { await button(page, /^widget options/i).click(); await page.getByRole("menuitem", { name: /configure/i }).click(); await wait(900); const dialog = page.getByRole("dialog"); await dialog.getByRole("textbox").first().fill("Renamed by the walk"); await dialog.getByRole("button", { name: /save/i }).click(); await wait(800); }],
    ["twelve seconds on", async () => { await wait(12_000); }],
    ["come back", async (page) => { await page.goto("/dashboards"); await wait(1_500); }],
  ]],
  "a dashboard left too soon": ["member", [
    ["open", (page) => page.goto("/dashboards")],
    ["add a widget", async (page) => { await button(page, /add (your first )?widget/i).click(); await wait(900); await page.getByRole("dialog").getByRole("button", { name: /^add (?!widget)/i }).first().click(); await wait(900); }],
    ["leave by a link at once", async (page) => { await seen(page.locator("a.sh-header-brand")).click(); await page.waitForURL((url) => url.pathname === "/"); await wait(7_000); }],
    ["come back", async (page) => { await page.goto("/dashboards"); await wait(1_500); }],
  ]],
  "two dashboards": ["member", [
    ["open", (page) => page.goto("/dashboards")],
    ["a second one", async (page) => { await seen(page.locator(".sh-dash-bar button")).click(); await page.getByRole("menuitem", { name: /new dashboard/i }).click(); await page.getByRole("dialog").getByLabel("Name").fill("Second"); await page.keyboard.press("Enter"); await wait(2_500); }],
    ["back to the first, a widget added, saved", async (page) => { await seen(page.locator(".sh-dash-bar button")).click(); await page.getByRole("menuitem").first().click(); await page.keyboard.press("Escape"); await wait(1_000); await button(page, /add (your first )?widget/i).click(); await wait(900); await page.getByRole("dialog").getByRole("button", { name: /^add (?!widget)/i }).first().click(); await wait(600); await button(page, /^done$/i).click(); await wait(3_000); }],
    ["to the second", async (page) => { await seen(page.locator(".sh-dash-bar button")).click(); await page.getByRole("menuitem", { name: /second/i }).first().click(); await page.keyboard.press("Escape"); await wait(1_200); }],
    ["and back to the first", async (page) => { await seen(page.locator(".sh-dash-bar button")).click(); await page.getByRole("menuitem").first().click(); await page.keyboard.press("Escape"); await wait(1_500); }],
    ["reload", async (page) => { await page.reload(); await wait(1_500); }],
  ]],
  "finding a suburb": ["member", [
    ["open", (page) => page.goto("/housing/vic")],
    ["look for one", async (page) => { const box = seen(page.locator("main input[type=search], main input[type=text], main input[role=combobox]")); await box.click(); await page.keyboard.type("rich", { delay: 60 }); await wait(1_500); }],
    ["nothing like it", async (page) => { await page.keyboard.type("zzqq", { delay: 40 }); await wait(1_500); }],
    ["and choose", async (page) => { const box = seen(page.locator("main input[type=search], main input[type=text], main input[role=combobox]")); await box.fill("richmond"); await wait(1_500); await page.keyboard.press("Enter"); await wait(2_500); }],
    ["a state", (page) => page.goto("/housing/vic")],
    ["another measure", async (page) => { await seen(page.locator("main [role=radio][aria-checked=false], main button[aria-pressed=false], main [role=tab][aria-selected=false]")).click(); await wait(1_200); }],
    ["back", (page) => page.goBack()],
  ]],
  "a phone turned on its side": ["member", [
    ["home", async (page) => { await page.setViewportSize({ width: 844, height: 390 }); await page.goto("/"); }],
    ["the menu", async (page) => { await seen(page.locator(".sh-nav-toggle, .sh-nav-group button")).click(); await wait(600); }],
    ["search", async (page) => { await page.keyboard.press("Escape"); await page.keyboard.press("/"); await wait(700); }],
    ["a stock", (page) => page.goto("/shorts/BHP")],
    ["share", async (page) => { await seen(page.getByRole("button", { name: /^share/i })).click(); await wait(900); }],
    ["portfolio", (page) => page.goto("/portfolio")],
    ["add a stock", async (page) => { await button(page, /add (a )?stock/i).click(); await wait(700); }],
  ]],
};

async function walks(browser, screen) {
  const dir = path.join(out, `walks-${screen}`); mkdirSync(dir, { recursive: true });
  const all = [];
  for (const [name, [as, steps]] of Object.entries(WALKS)) {
    if (name.startsWith("a phone") && screen !== "phone") continue;
    await change({ conditions: [], reset: true });
    const { context, page, heard } = await open(browser, screen, as, true);
    for (const [i, [step, run]] of steps.entries()) {
      const line = { walk: name, step }; heard.length = 0;
      try { await run(page); } catch (error) { line.problem = String(error.message).replace(/\u001b\[\d+m/g, "").split("\n").slice(0, 3).join(" ").slice(0, 260); }
      await quiet(page, 4_000); await wait(400);
      line.at = page.url().replace(SITE, ""); line.heard = [...new Set(heard)].slice(0, 6);
      line.wrong = await page.evaluate(wrong).catch(() => []);
      line.words = await page.evaluate(() => [...document.querySelectorAll("[role=alert], [role=status], [aria-live], :invalid")].map((n) => (n.validationMessage ? `${n.id || n.name}: ${n.validationMessage}` : n.textContent.trim())).filter(Boolean).join(" / ").slice(0, 300)).catch(() => undefined);
      line.widgets = await page.locator("[data-widget-id]").count().catch(() => undefined);
      line.names = await page.locator("[data-widget-id]").evaluateAll((all) => all.map((one) => one.innerText.split("\n")[0])).catch(() => undefined);
      line.saves = await page.locator(".sh-dash-bar").first().innerText({ timeout: 500 }).catch(() => undefined);
      line.rows = await page.evaluate(() => [...document.querySelectorAll("main tbody tr")].slice(0, 6).map((r) => r.innerText.replace(/\s+/g, " ").slice(0, 160))).catch(() => undefined);
      line.picture = `${slug(name)}-${String(i + 1).padStart(2, "0")}-${slug(step)}.jpg`;
      await page.screenshot({ path: path.join(dir, line.picture), type: "jpeg", quality: 60 }).catch(() => { line.picture = undefined; });
      all.push(line);
    }
    writeFileSync(path.join(out, `walks-${screen}.json`), JSON.stringify(all, null, 1));
    await context.close();
  }
  console.log(`${screen}: ${all.length} steps, ${all.filter((one) => one.problem).length} that did not go through`);
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
await change({ look: "everyone", reset: true });
for (let same = 0, tries = 0; same < 3; tries++) {
  if (tries > 60) throw new Error("the look did not change");
  same = (await (await fetch(`${SITE}/top`)).text()).includes("sh-header") ? same + 1 : 0;
  await wait(1_500);
}
const parts = values.part ?? ["walks", "press"]; const screens = values.screen ?? ["phone", "desktop"];
if (parts.includes("walks")) for (const screen of screens) await walks(browser, screen);
// Side by side: they share the member, and a press on one may empty a list on the other. Read it so.
if (parts.includes("press")) { await change({ conditions: [], reset: true }); await Promise.all(screens.map((screen) => pressAll(browser, screen).catch((error) => console.log(screen, error.message)))); }
await browser.close();
