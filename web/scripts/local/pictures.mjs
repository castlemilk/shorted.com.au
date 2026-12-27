// A picture of every page, and a press of every control on it, in a real browser. Not a test: it
// says what it saw, for a person to look at. `up` first, then
//   node scripts/local/pictures.mjs --view new-member-phone [--press] [--only /top,/shorts/BHP]
// Pictures and one JSON file for each view go to test-results/pictures.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, devices } from "@playwright/test";
import { pages } from "./pages.mjs";
import { GATEWAY, SITE } from "./ports.mjs";
import { WEB } from "./services.mjs";

const { values } = parseArgs({ options: { view: { type: "string", multiple: true }, press: { type: "boolean" }, only: { type: "string" }, at: { type: "string", default: "5" } } });
const SCREENS = {
  phone: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
  desktop: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
};
const LOOKS = { new: "everyone", today: "off" };
const out = path.join(WEB, "test-results/pictures");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const slug = (address) => address.replace(/[^\w-]+/g, "_").replace(/^_|_$/g, "") || "home";
/** Pressing these leaves the page or the sign-in for good: the walks in e2e-local do them. */
const LEAVE = /sign out|log out|sign in|sign up|continue with/i;

/** What a person would notice, read off the page. */
const read = () => {
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); };
  const wide = document.documentElement.clientWidth;
  const text = document.body.innerText;
  const say = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(/\s+/).slice(0, 2).join(".")} "${(e.textContent ?? "").trim().slice(0, 50)}"`;
  const held = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
  const all = [...document.querySelectorAll("body *")];
  return {
    title: document.title, h1: [...document.querySelectorAll("h1")].filter(seen).map((e) => e.textContent.trim().slice(0, 90)),
    letters: text.length, height: document.documentElement.scrollHeight,
    side: Math.max(0, document.documentElement.scrollWidth - wide),
    past: all.filter((e) => seen(e) && e.getBoundingClientRect().right > wide + 1 && !held(e)).slice(0, 4).map(say),
    cut: all.filter((e) => seen(e) && !e.children.length && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).overflowX !== "visible" && !/INPUT|TEXTAREA|SELECT/.test(e.tagName)).slice(0, 6).map(say),
    waiting: all.filter((e) => seen(e) && (e.getAttribute("aria-busy") === "true" || /animate-pulse|skeleton|spinner|animate-spin/i.test(String(e.className?.baseVal ?? e.className)))).slice(0, 4).map(say),
    says: [...new Set(text.match(/[^\n]*(did not load|didn.t load|could not|couldn.t|unavailable|something went wrong|no data|no results|not found|failed|try again|loading|error)[^\n]*/gi) ?? [])].slice(0, 8).map((line) => line.trim().slice(0, 140)),
    odd: [...new Set(text.match(/[^\n]*(\bNaN\b|\bundefined\b|\[object Object\]|Invalid Date|\bInfinity\b|\bnull\b)[^\n]*/g) ?? [])].slice(0, 4).map((line) => line.trim().slice(0, 140)),
    pictures: [...document.images].filter((i) => i.complete && !i.naturalWidth && seen(i)).slice(0, 4).map((i) => i.currentSrc.slice(0, 120)),
    links: [...new Set([...document.querySelectorAll("a[href]")].map((a) => String(a.href?.baseVal ?? a.href)).filter((href) => href.startsWith(location.origin)).map((href) => href.slice(location.origin.length)))],
  };
};

/** Marks the controls worth a press: each kind once or twice, not every row of a list. */
const mark = (frame) => {
  const kinds = new Map();
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); };
  let n = 0;
  return [...document.querySelectorAll("button, summary, select, [role=tab], [role=switch], [role=button], [role=combobox], input[type=checkbox], input[type=radio]")].filter((e) => {
    if (!seen(e) || e.disabled || e.getAttribute("aria-disabled") === "true") return false;
    if (!frame && e.closest("header.sh-header, body > header, footer, nav[aria-label='Main']")) return false;
    const kind = `${e.tagName}${e.getAttribute("role")}${e.className?.baseVal ?? e.className}${e.closest("tr,li")?.tagName ?? ""}`;
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    return kinds.get(kind) <= (e.closest("tr") ? 1 : 6);
  }).slice(0, 36).map((e) => {
    e.setAttribute("data-press", String(++n));
    return { n, tag: e.tagName, name: (e.getAttribute("aria-label") || e.labels?.[0]?.textContent || e.textContent || e.title || "").trim().replace(/\s+/g, " ").slice(0, 60), on: e.matches("[aria-selected=true],[aria-pressed=true],[aria-current],:checked") };
  });
};
const listen = () => {
  globalThis.__seen?.disconnect();
  globalThis.__changes = 0;
  globalThis.__seen = new MutationObserver((list) => { globalThis.__changes += list.length; });
  globalThis.__seen.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
};
const state = () => ({ changes: globalThis.__changes, dialog: Boolean(document.querySelector("dialog[open],[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[popover]:popover-open")), address: location.pathname + location.search });

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined);
}

async function press(page, address, faults, dir) {
  const report = [];
  let controls = await page.evaluate(mark, address === "/");
  for (let i = 0; i < controls.length; i++) {
    const control = controls[i];
    if (LEAVE.test(control.name)) continue;
    const at = page.locator(`[data-press="${control.n}"]`).first();
    if (!(await at.isVisible().catch(() => false))) { report.push({ ...control, gone: true }); continue; }
    const before = faults.length;
    let asked = 0;
    const count = () => { asked++; };
    page.on("request", count);
    await page.evaluate(listen);
    const from = await page.evaluate(state);
    let problem;
    try {
      if (control.tag === "SELECT") {
        const options = await at.locator("option:not([disabled])").evaluateAll((list) => list.map((o) => o.value));
        const now = await at.inputValue();
        await at.selectOption(options.find((value) => value !== now) ?? now, { timeout: 2_000 });
      } else await at.click({ timeout: 2_500 });
    } catch (error) { problem = String(error.message).replace(/\u001b\[\d+m/g, "").split("\n").filter((line) => /intercepts|Timeout|outside|not stable/.test(line)).slice(0, 2).join(" ").trim().slice(0, 220); }
    await wait(450);
    const to = await page.evaluate(state).catch(() => ({ changes: 1, address: "gone" }));
    page.off("request", count);
    const line = { ...control, problem, dead: !problem && !control.on && !to.changes && !asked && to.address === from.address, went: to.address === from.address ? undefined : to.address, dialog: to.dialog && !from.dialog, faults: faults.slice(before) };
    report.push(line);
    if (line.dialog) {
      const file = `${slug(address)}--${control.n}.jpg`;
      await page.screenshot({ path: path.join(dir, file), type: "jpeg", quality: 70 }).then(() => { line.picture = file; }).catch(() => undefined);
      line.side = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
      await page.keyboard.press("Escape"); await wait(250);
      if ((await page.evaluate(state)).dialog) { await page.keyboard.press("Escape"); await wait(250); line.stays = (await page.evaluate(state)).dialog; }
    }
    if (line.stays || to.address.split("?")[0] !== address.split("?")[0]) {
      await page.goto(SITE + address, { waitUntil: "load" }).catch(() => undefined); await settle(page);
      controls = [...controls.slice(0, i + 1), ...(await page.evaluate(mark, address === "/")).slice(i + 1)];
    }
  }
  return report;
}

async function view(browser, name) {
  const [look, who, screen] = name.split("-");
  await fetch(`${GATEWAY}/__local/state`, { method: "POST", body: JSON.stringify({ look: LOOKS[look], reset: true }) }).then(async (r) => { if (!r.ok) throw new Error(await r.text()); });
  // The site asks Flaggr now and then, not at each visit.
  const cookie = who === "visitor" ? "" : ((await fetch(`${SITE}/__local/sign-in?as=${who}&to=/robots.txt`, { redirect: "manual" })).headers.getSetCookie().find((one) => one.includes("session-token")) ?? "").split(";")[0];
  for (let same = 0, tries = 0; same < 3; tries++) {
    if (tries > 60) throw new Error(`${name}: the look did not change`);
    const html = await (await fetch(`${SITE}/top`, { headers: { cookie } })).text();
    same = html.includes("sh-header") === (look === "new") ? same + 1 : 0;
    await wait(2_000);
  }
  const dir = path.join(out, name);
  mkdirSync(dir, { recursive: true });
  const { pages: found } = await pages(async (address) => (await fetch(SITE + address)).text());
  const only = values.only?.split(",");
  const queue = found.filter(({ address }) => !only || only.includes(address));
  const results = [];
  const started = Date.now();
  await Promise.all(Array.from({ length: Number(values.at) }, async () => {
    const context = await browser.newContext({ ...SCREENS[screen], baseURL: SITE, locale: "en-AU", timezoneId: "Australia/Melbourne", reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
    await context.route((url) => !["localhost"].includes(url.hostname) && !/^(data|blob):/.test(url.protocol), (route) => route.abort());
    if (who !== "visitor") { const page = await context.newPage(); await page.goto(`${SITE}/__local/sign-in?as=${who}&to=/robots.txt`); await page.close(); }
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { address, route } = next;
      const page = await context.newPage();
      const faults = [];
      page.on("pageerror", (error) => faults.push(`script: ${error.message.slice(0, 260)}`));
      page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource|ERR_FAILED/.test(message.text())) faults.push(`console: ${message.text().slice(0, 260)}`); });
      page.on("response", (response) => { if (response.status() >= 400 && response.url().includes("localhost")) faults.push(`${response.status()} ${response.url().replace(SITE, "").replace(GATEWAY, "API ").slice(0, 160)}`); });
      page.on("dialog", (dialog) => void dialog.accept());
      const line = { address, route };
      try {
        const began = Date.now();
        const answer = await page.goto(address, { waitUntil: "load", timeout: 30_000 });
        line.status = answer?.status(); line.loadMs = Date.now() - began;
        await settle(page);
        const high = await page.evaluate(() => document.documentElement.scrollHeight);
        for (let y = 0; y < Math.min(high, 9_000); y += 700) { await page.evaluate((to) => scrollTo(0, to), y); await wait(60); }
        await page.evaluate(() => scrollTo(0, 0)); await wait(350);
        Object.assign(line, await page.evaluate(read), { landed: new URL(page.url()).pathname + new URL(page.url()).search });
        line.picture = `${slug(address)}.jpg`;
        await page.screenshot({ path: path.join(dir, line.picture), type: "jpeg", quality: 58, animations: "disabled", fullPage: true, clip: { x: 0, y: 0, width: SCREENS[screen].viewport.width, height: Math.min(line.height, values.press ? 9_000 : 1_800) } });
        line.faults = [...faults];
        if (values.press) line.pressed = await press(page, address, faults, dir);
      } catch (error) { line.failed = String(error.message).slice(0, 300); }
      results.push(line);
      await page.close();
    }
    await context.close();
  }));
  writeFileSync(path.join(out, `${name}.json`), JSON.stringify(results.sort((a, b) => a.address.localeCompare(b.address)), null, 1));
  console.log(`${name}: ${results.length} pages in ${Math.round((Date.now() - started) / 1000)} s, ${results.filter((r) => r.failed).length} not photographed`);
}

const browser = await chromium.launch();
for (const name of values.view ?? []) await view(browser, name);
await browser.close();
