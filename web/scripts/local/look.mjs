// Looks at every page of the redesign as a visitor first sees it, in light and dark, on a phone and
// a computer, and measures what a picture alone does not say: how far down the first figure is, how
// many words come before it, words too faint to read, things that look pressed-able and are not.
// Not a test. `up` first, then  node scripts/local/look.mjs [--part home|search|pages]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, devices } from "@playwright/test";
import { pages } from "./pages.mjs";
import { GATEWAY, SITE } from "./ports.mjs";
import { WEB } from "./services.mjs";

const { values } = parseArgs({ options: { part: { type: "string", multiple: true }, only: { type: "string" } } });
const parts = values.part ?? ["home", "alerts", "search", "pages"];
const out = path.join(WEB, "test-results/hard/look"); mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const short = (e) => String(e?.message ?? e).replace(/\u001b\[\d+m/g, "").split("\n").slice(0, 2).join(" ").slice(0, 240);
const slug = (words) => words.replace(/[^\w-]+/g, "_").replace(/^_|_$/g, "").slice(0, 80) || "home";
const say = (what, value) => console.log(`LOOK ${what} ${JSON.stringify(value)}`);
const SCREENS = { phone: [390, 844], desktop: [1440, 900] };

await fetch(`${GATEWAY}/__local/state`, { method: "POST", body: JSON.stringify({ look: "everyone", reset: true, conditions: [] }) });
for (let same = 0; same < 3; await wait(1_500)) same = (await (await fetch(`${SITE}/top`)).text()).includes("sh-header") ? same + 1 : 0;
const browser = await chromium.launch();

async function open(screen, theme, { as, motion = "no-preference" } = {}) {
  const [width, height] = SCREENS[screen];
  const context = await browser.newContext({ ...(screen === "phone" ? devices["Pixel 7"] : devices["Desktop Chrome"]), viewport: { width, height }, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: motion, baseURL: SITE, locale: "en-AU", timezoneId: "Australia/Melbourne" });
  await context.route((url) => url.hostname !== "localhost" && !/^(data|blob):/.test(url.protocol), (route) => route.abort());
  await context.addInitScript((theme) => { globalThis.__name ??= (v) => v; try { localStorage.setItem("theme", theme); } catch { /* no storage */ } }, theme);
  const page = await context.newPage(); page.setDefaultTimeout(8_000);
  if (as) await page.goto(`${SITE}/__local/sign-in?as=${as}&to=/robots.txt`);
  return { context, page };
}
const quiet = (page, ms = 5_000) => page.waitForLoadState("networkidle", { timeout: ms }).catch(() => undefined);
const shot = (page, name, more = {}) => page.screenshot({ path: path.join(out, `${name}.jpg`), type: "jpeg", quality: 60, animations: "allow", ...more }).catch((e) => say("no picture", [name, short(e)]));

/** Runs in the page. */
function read() {
  const H = innerHeight; const main = document.querySelector("main") ?? document.body;
  const shown = (n) => { const b = n.getBoundingClientRect(); const s = getComputedStyle(n); return b.width > 1 && b.height > 1 && s.visibility !== "hidden" && +s.opacity > 0.05 && !n.closest("[aria-hidden=true], .sh-visually-hidden, .sr-only, dialog:not([open])"); };
  const rgb = (v) => { const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); c.canvas.width = c.canvas.height = 1; c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
  const kept = {}; const colour = (v) => (kept[v] ??= rgb(v));
  const over = (a, b) => { const t = a[3] / 255; return [0, 1, 2].map((i) => a[i] * t + b[i] * (1 - t)).concat(255); };
  const light = (c) => { const [r, g, b] = c.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const behind = (n) => { const stack = []; for (let m = n; m; m = m.parentElement) { const s = getComputedStyle(m); if (s.backgroundImage !== "none" && !/^(none|linear-gradient\(rgba\(0, 0, 0, 0\))/.test(s.backgroundImage)) return null; const c = colour(s.backgroundColor); if (c[3]) stack.push(c); if (c[3] === 255) break; } return stack.reverse().reduce((under, c) => over(c, under), [255, 255, 255, 255]); };
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT); const faint = new Map(); let words = 0; let firstWords = null; let figure = null; const seen = new Map(); const lines = [];
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const text = t.textContent.trim(); const n = t.parentElement; if (!text || !n || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.tagName) || !shown(n)) continue;
    const r = document.createRange(); r.selectNodeContents(t); const b = r.getBoundingClientRect(); if (!b.width) continue;
    const top = Math.round(b.top + scrollY);
    if (top < H && top > 0 && b.left >= 0 && b.right <= innerWidth + 1) { words += text.split(/\s+/).length; lines.push([top, Math.round(b.left), text]); }
    if (figure === null && /\d+([.,]\d+)?\s?%|\$\s?\d|^[+−-]?\d+[.,]\d+$/.test(text) && top > 90) { figure = { top, text: text.slice(0, 40) }; firstWords = words; }
    const long = text.length > 34 ? text.replace(/\d+/g, "#") : null; if (long) seen.set(long, (seen.get(long) ?? 0) + 1);
    const s = getComputedStyle(n); const back = behind(n); if (!back) continue;
    let alpha = 1; for (let m = n; m; m = m.parentElement) alpha *= +getComputedStyle(m).opacity; const ink = colour(s.color); const front = over([ink[0], ink[1], ink[2], ink[3] * alpha], back); const [x, y] = [light(front), light(back)].sort((p, q) => q - p); const ratio = (x + 0.05) / (y + 0.05);
    const big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && +s.fontWeight >= 700); if (ratio < (big ? 3 : 4.5)) { const key = `${String(n.className?.baseVal ?? n.className).split(" ")[0] || n.tagName} ${ratio.toFixed(1)}`; if (!faint.has(key)) faint.set(key, text.slice(0, 30)); }
  }
  const box = (n) => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top + scrollY), Math.round(b.width), Math.round(b.height)]; };
  const pressable = "a, button, input, select, textarea, summary, label, [role=button], [role=radio], [role=tab], [role=option], [role=switch], [role=application], [tabindex='0']";
  // Shaped like a button: a pill or a small box with an edge or a fill of its own.
  const looksPressable = (n) => { const s = getComputedStyle(n); const b = n.getBoundingClientRect(); if (b.height < 24 || b.height > 56 || b.width < 30 || b.width > 260 || parseFloat(s.borderRadius) < 6) return false; const c = colour(s.backgroundColor); return c[3] > 30 || (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderBottomWidth) > 0 && colour(s.borderTopColor)[3] > 30); };
  const dead = new Set(); for (const n of main.querySelectorAll("span, div, li, b, strong, p")) if (n.textContent.trim() && n.textContent.trim().length < 40 && !n.closest(pressable) && !n.querySelector(pressable) && shown(n) && looksPressable(n)) dead.add(`${String(n.className).split(" ").slice(0, 2).join(".")}: ${n.textContent.trim().slice(0, 30)}`);
  const plain = new Set(); for (const n of main.querySelectorAll("button, [role=button], summary")) if (shown(n) && n.textContent.trim()) { const s = getComputedStyle(n); if (!looksPressable(n) && !n.querySelector("svg, i, img") && !/underline/.test(s.textDecorationLine) && colour(s.color).join() === colour(getComputedStyle(n.parentElement).color).join()) plain.add(`${String(n.className).split(" ")[0]}: ${n.textContent.trim().slice(0, 30)}`); }
  // A button dressed as a field: pressing it opens something else.
  const fake = [...document.querySelectorAll("button, a, [role=button]")].filter((n) => shown(n) && /search|type|enter|ask|find/i.test(n.textContent) && /text/.test(getComputedStyle(n).cursor) || /sh-search|sh-field|sh-input/.test(String(n.className))).map((n) => `${n.tagName} ${String(n.className).slice(0, 40)}: ${n.textContent.trim().slice(0, 30)}`);
  const same = new Map(); for (const a of main.querySelectorAll("a[href]")) if (shown(a)) { const k = a.getAttribute("href"); same.set(k, (same.get(k) ?? 0) + 1); }
  const main1 = [...main.querySelectorAll(".sh-btn--primary, .sh-btn--accent, .sh-btn--ink, button[type=submit]")].filter((n) => shown(n)).map((n) => [n.textContent.trim().slice(0, 30), box(n)[1]]).slice(0, 6);
  return {
    h1: [...document.querySelectorAll("h1")].filter(shown).map((n) => [n.textContent.trim().slice(0, 90), ...box(n)]),
    heads: [...main.querySelectorAll("h2")].filter(shown).map((n) => [n.textContent.trim().slice(0, 60), box(n)[1]]).slice(0, 24),
    lead: main.querySelector(".sh-phead-lead")?.textContent.trim().slice(0, 300), height: document.documentElement.scrollHeight, wider: document.documentElement.scrollWidth - innerWidth,
    words, figure, before: firstWords, faint: [...faint].map(([k, v]) => `${k} "${v}"`).slice(0, 14), twice: [...seen].filter(([, c]) => c > 1).map(([k, c]) => `${c}x ${k.slice(0, 90)}`).slice(0, 6),
    dead: [...dead].slice(0, 12), plain: [...plain].slice(0, 10), fake, same: [...same].filter(([, c]) => c > 2).slice(0, 6), main1,
    top: lines.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 26).map(([y, , t]) => `${y} ${t.slice(0, 60)}`),
  };
}

// ---- The home page's pictures: as drawn, then with each thing laid over them taken off in turn.
if (parts.includes("home")) for (const screen of ["desktop", "phone"]) for (const theme of ["light", "dark"]) try {
  const { context, page } = await open(screen, theme, { motion: "reduce" }); await page.goto("/"); await quiet(page); await wait(1_500);
  for (const name of ["ponds", "cave", "dishes", "mill", "suburb", "port", "coast"]) {
    await page.evaluate(async (name) => { for (const p of document.querySelectorAll(".sh-top-media picture")) for (const n of p.children) for (const key of ["src", "srcset"]) if (n.getAttribute(key)) n.setAttribute(key, n.getAttribute(key).replace(/home\/[a-z]+-/, `home/${name}-`)); // A hidden picture never loads, and would be waited for without end.
      await Promise.race([new Promise((r) => setTimeout(r, 2_500)), Promise.all([...document.querySelectorAll(".sh-top-media img")].filter((i) => i.offsetWidth).map((i) => i.decode().catch(() => 0)))]); }, name);
    await wait(250); await shot(page, `home-${screen}-${theme}-${name}`);
  }
  await page.addStyleTag({ content: ".sh-top-side,.sh-top-shade{opacity:0!important}" }); await wait(200); await shot(page, `home-${screen}-${theme}-coast-no-wash`);
  await page.evaluate(() => scrollTo({ top: 0 })); await context.close();
  const again = await open(screen, theme, { motion: "reduce" }); await again.page.goto("/"); await quiet(again.page); await again.page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } scrollTo(0, 0); }); await wait(600); await shot(again.page, `home-${screen}-${theme}-whole`, { fullPage: true }); await again.context.close(); say("home", [screen, theme]);
} catch (e) { say("home stopped", [screen, theme, short(e)]); }

// ---- The search, from the press to the page, frame by frame.
if (parts.includes("search")) for (const as of [undefined, "member"]) for (const screen of ["desktop", "phone"]) for (const theme of ["light", "dark"]) for (const from of ["/", "/top"]) {
  const key = `search-${as ?? "visitor"}-${screen}-${theme}-${from === "/" ? "home" : "bar"}`; const line = { key };
  try {
    const { context, page } = await open(screen, theme, { as }); await page.goto(from); await quiet(page); await wait(900);
    const field = page.locator(".sh-find-open").filter({ visible: true }).first(); const at = (n) => n.evaluate((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); });
    line.field = await at(field); await shot(page, `${key}-0-before`);
    const t = Date.now(); if (screen === "phone") await field.tap(); else await field.click(); line.frames = [];
    for (const ms of [30, 110, 220, 420]) { await wait(Math.max(0, ms - (Date.now() - t))); await shot(page, `${key}-1-open-${ms}`); line.frames.push(Date.now() - t); }
    line.input = await at(page.locator(".sh-find input")); line.box = await at(page.locator(".sh-find-box"));
    for (const words of ["zip", "lithium", "shorted by big funds", "director sold", "house prices", "zz"]) { await page.locator(".sh-find input").fill(""); await page.keyboard.type(words, { delay: 60 }); await quiet(page, 2_500); await wait(500); line[words] = await page.locator(".sh-find [role=option], .sh-find-note, .sh-find-join").filter({ visible: true }).allInnerTexts().then((all) => all.map((one) => one.replace(/\s+/g, " ").slice(0, 70))); await shot(page, `${key}-2-${slug(words)}`); }
    await page.locator(".sh-find input").fill("lithium"); await wait(900); await page.keyboard.press("Enter"); await wait(2_500); await quiet(page); line.enter = new URL(page.url()).pathname + new URL(page.url()).search; await shot(page, `${key}-3-enter`);
    await context.close();
  } catch (e) { line.problem = short(e); }
  say("search", line);
}

// ---- Alerts: the stock search in the form, and the page for each kind of visitor.
if (parts.includes("alerts")) for (const screen of ["desktop", "phone"]) for (const theme of ["light", "dark"]) for (const as of ["member", ...(theme === "light" ? ["free", undefined] : [])]) {
  const key = `alerts-${as ?? "visitor"}-${screen}-${theme}`; const line = { key };
  try {
    const { context, page } = await open(screen, theme, { as }); await page.goto("/alerts"); await quiet(page); await wait(900);
    await shot(page, `${key}-0-first`); // Drawing the whole page drops the touch screen the phone has, so there it waits for a new page.
    if (screen !== "phone") await shot(page, `${key}-1-whole`, { fullPage: true }); line.height = await page.evaluate(() => document.documentElement.scrollHeight);
    if (as === "member") {
      const field = page.getByRole("combobox", { name: "Stock" }); await field.scrollIntoViewIfNeeded(); line.formAt = await field.evaluate((n) => Math.round(n.getBoundingClientRect().top + scrollY));
      if (screen === "phone") await field.tap(); else await field.click(); await wait(500);
      for (const words of ["minerals", "pls", "zzqq", "bank"]) { await page.keyboard.press("Control+A"); await page.keyboard.type(words, { delay: 50 }); await wait(900); const box = await page.locator(".sh-stockfield-list").boundingBox().catch(() => null); line[words] = { found: await page.locator(".sh-stockfield-list [role=option]").allInnerTexts().then((all) => all.map((t) => t.replace(/\s+/g, " "))), box: box && [box.x, box.y, box.width, box.height].map(Math.round), field: await field.evaluate((n) => Math.round(n.getBoundingClientRect().top)), hint: await page.locator(".sh-stockfield .sh-field-hint").innerText() }; await shot(page, `${key}-2-${words}`); }
      await page.keyboard.press("ArrowDown"); await wait(150); await shot(page, `${key}-3-down`);
      if (screen === "phone") await page.getByRole("option").first().tap(); else await page.keyboard.press("Enter"); await wait(500); line.taken = await field.inputValue(); await shot(page, `${key}-4-taken`);
      await page.getByRole("button", { name: "An industry" }).click(); await wait(300); await shot(page, `${key}-5-industry`);
    }
    await context.close();
  } catch (e) { line.problem = short(e); }
  say("alerts", line);
}

// ---- The clear faults of round 5, as a member, where they were.
if (parts.includes("faults")) for (const screen of ["phone", "desktop"]) for (const theme of ["light", "dark"]) {
  const key = `faults-${screen}-${theme}`; const line = { key };
  try {
    const { context, page } = await open(screen, theme, { as: "member" });
    await page.goto("/ownership/holders"); await quiet(page); await wait(600);
    const view = page.getByText("Adjust view"); if (await view.isVisible().catch(() => false)) { await view.click(); await wait(400); }
    const kinds = page.getByRole("radiogroup", { name: "Holder kind" }); await kinds.scrollIntoViewIfNeeded();
    const boxes = await kinds.locator(".segmented-control-label").evaluateAll((all) => all.map((n) => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), n.textContent]; }));
    line.kinds = boxes; line.overlaps = boxes.filter((b, i) => i && b[0] < boxes[i - 1][1]).length; line.wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); await shot(page, `${key}-holders`);
    await kinds.getByText("Banks").click(); await wait(500); line.picked = await kinds.locator("input:checked").getAttribute("value"); await shot(page, `${key}-holders-banks`);
    for (const address of ["/industry-intelligence", "/industry-intelligence?industry=Materials", "/chart/BHP", "/housing", "/screener", "/templates", "/faq"]) { await page.goto(address); await quiet(page); await wait(800); const name = address.replace(/\W+/g, "_"); line[address] = await page.evaluate(() => [...document.querySelectorAll('[aria-pressed="true"], [aria-checked="true"]')].slice(0, 12).map((n) => [n.textContent.trim().slice(0, 20), getComputedStyle(n).backgroundColor])); await shot(page, `${key}${name}`); const on = page.locator('[aria-pressed="true"]').first(); if (await on.isVisible().catch(() => false)) { await on.scrollIntoViewIfNeeded(); await wait(200); await shot(page, `${key}${name}-chosen`); } }
    await page.goto("/housing/calculators"); await quiet(page); await wait(500); await page.getByRole("link", { name: /Stamp duty/ }).first().click(); await wait(900); line.jumped = await page.evaluate(() => [location.hash, Math.round(scrollY)]); await shot(page, `${key}-calculators-jumped`);
    await context.close();
  } catch (e) { line.problem = short(e); }
  say("faults", line);
}

// ---- Every page, as it is first seen.
if (parts.includes("pages")) {
  const MEMBERS_ONLY = /^\/(alerts|portfolio|chat|dashboards|account|billing|settings|developer|strategies\/(saved|mine))/;
  const list = (await pages(async (address) => (await fetch(SITE + address, { headers: { accept: "text/html" } })).text())).pages.map((p) => p.address).filter((a) => !values.only || new RegExp(values.only).test(a));
  const all = {}; const jobs = list.flatMap((address) => Object.keys(SCREENS).flatMap((screen) => ["light", "dark"].map((theme) => ({ address, screen, theme }))));
  const began = Date.now(); let count = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { address, screen, theme } = job; const as = MEMBERS_ONLY.test(address) ? "member" : undefined; let context;
      try {
        const one = await open(screen, theme, { as, motion: "reduce" }); context = one.context; const { page } = one;
        await page.goto(address, { waitUntil: "load", timeout: 30_000 }); await quiet(page, 4_000); await wait(500);
        await shot(page, `page-${slug(address)}-${screen}-${theme}`);
        (all[address] ??= {})[`${screen}-${theme}`] = await page.evaluate(read);
        if (theme === "light") { await page.evaluate(async () => { for (let y = 0; y < Math.min(document.body.scrollHeight, 9000); y += 800) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); } scrollTo(0, 0); }); await wait(300); await shot(page, `whole-${slug(address)}-${screen}-${theme}`, { fullPage: true, quality: 45 }); }
      } catch (e) { say("page stopped", [address, screen, theme, short(e)]); }
      await context?.close().catch(() => undefined); if (++count % 40 === 0) { console.log(`LOOK ${count} drawn, ${jobs.length} left, ${Math.round((Date.now() - began) / 1000)} s`); writeFileSync(path.join(out, "pages.json"), JSON.stringify(all)); }
    }
  }));
  writeFileSync(path.join(out, "pages.json"), JSON.stringify(all, null, 1));
}
await browser.close();
console.log("LOOK finished");
