// Uses every control on every page of the redesign, on a phone and a computer, and writes down
// what a person would trip on: a control with no name, one that something covers, one that is too
// small for a finger, one that does nothing, one that breaks the page or its width.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, KEY, open, OUT, pause, session, settle, SITE, watch } from "./kit.mjs";
const PAGES = readFileSync(new URL("./pages.txt", import.meta.url), "utf8").trim().split("\n");
const MEMBER = ["/", "/portfolio", "/dashboards", "/developer", "/alerts", "/pricing", "/strategies/my", "/discord/settings", "/welcome", "/shorts/BHP", "/shorts/BHP/community", "/top"];
const dir = join(OUT, "controls"); mkdirSync(dir, { recursive: true });
const found = [];
// Never pressed: they leave the site or change an account.
const LEAVE = /sign out|log out|delete|remove all|subscribe|upgrade|manage|checkout|continue with|download|csv|export|print/i;
const SELECT = "main button, main [role=tab], main [role=radio], main [role=switch], main [role=checkbox], main select, main summary, main input:not([type=hidden])";

const survey = (page, phone) => page.evaluate(({ SELECT, phone }) => {
  const seen = (e) => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 1 && b.height > 1 && s.visibility !== "hidden" && s.opacity !== "0" && !e.closest(".sh-visually-hidden,.sr-only,[aria-hidden=true],[inert]"); };
  const name = (e) => (e.getAttribute("aria-label") || (e.getAttribute("aria-labelledby") ?? "").split(" ").map((i) => document.getElementById(i)?.textContent ?? "").join(" ").trim() || e.labels?.[0]?.textContent || e.textContent || e.title || e.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 50);
  const all = [...document.querySelectorAll(SELECT)].filter(seen);
  const out = { unnamed: [], covered: [], small: [], gaps: [], charts: 0, count: all.length, picks: [] };
  const groups = new Map();
  all.forEach((e, i) => {
    e.dataset.look = i; const n = name(e); const b = e.getBoundingClientRect();
    if (!n) out.unnamed.push(e.outerHTML.slice(0, 120));
    const hit = e.closest("label") ?? e; const h = hit.getBoundingClientRect();
    if (phone && (h.height < 32 || h.width < 28)) out.small.push(`${n} ${Math.round(h.width)}x${Math.round(h.height)}`);
    const key = `${e.parentElement?.className}|${e.className}|${e.tagName}`; const c = groups.get(key) ?? 0; groups.set(key, c + 1);
    if (c < 3 && !e.disabled && e.getAttribute("aria-disabled") !== "true") out.picks.push({ i, n, tag: e.tagName, type: e.type, on: ["true"].includes(e.getAttribute("aria-selected") ?? e.getAttribute("aria-checked") ?? e.getAttribute("aria-pressed") ?? "") || e.checked === true, top: b.top });
  });
  // The page's own blocks, one after the other: a hole between two is a hole on the screen.
  const root = document.querySelector("main"); const kids = root ? [...root.children].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height > 1 && getComputedStyle(e).position !== "absolute") : [];
  for (let i = 1; i < kids.length; i++) { const gap = kids[i].getBoundingClientRect().top - kids[i - 1].getBoundingClientRect().bottom; if (gap > (phone ? 64 : 80)) out.gaps.push(`${Math.round(gap)} before ${kids[i].tagName.toLowerCase()}.${String(kids[i].className).slice(0, 40)}`); }
  out.charts = [...document.querySelectorAll("main svg:not(.sh-icon):not(.lucide), main canvas")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 40 && b.height > 14 && getComputedStyle(e).visibility !== "hidden"; }).length;
  out.first = Math.round(document.querySelector("main table, main ul, main ol, main svg:not(.sh-icon)")?.getBoundingClientRect().top ?? 0);
  return out;
}, { SELECT, phone });

async function use(page, size, name, path, seen) {
  const phone = size === "phone"; const row = { look: name, path };
  await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 }); await settle(page);
  const s = await survey(page, phone);
  Object.assign(row, { count: s.count, charts: s.charts, first: s.first, unnamed: s.unnamed.slice(0, 6), small: [...new Set(s.small)].slice(0, 8), gaps: s.gaps, covered: [], dead: [], broke: [], opened: [] });
  await page.evaluate(() => { window.__moves = 0; new MutationObserver((m) => { window.__moves += m.length; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); });
  for (const { i, n, tag, type, on } of s.picks.filter(({ n }) => !LEAVE.test(n)).slice(0, 26)) {
    const e = page.locator(`[data-look="${i}"]`).first(); if (!(await e.count()) || !(await e.isVisible().catch(() => false))) continue;
    const errors = seen.errors.length; const url = page.url(); let asked = 0; const listen = () => { asked++; }; page.on("request", listen);
    try {
      await e.evaluate((x) => x.scrollIntoView({ block: "center" })); await pause(60);
      const over = await e.evaluate((x) => { const b = x.getBoundingClientRect(); const t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !t || x.contains(t) || t.contains(x) || x.closest("label")?.contains(t) ? "" : `${t.tagName.toLowerCase()}.${String(t.className?.baseVal ?? t.className).slice(0, 40)}`; });
      if (over) row.covered.push(`${n} under ${over}`);
      await page.evaluate(() => { window.__moves = 0; });
      if (tag === "SELECT") await e.selectOption({ index: 1 }, { timeout: 2500 }).catch(() => {});
      else if (tag === "INPUT" && !["checkbox", "radio", "range"].includes(type)) { await e.fill(type === "number" ? "3" : type === "date" ? "2026-12-01" : "b", { timeout: 2500 }); }
      else if (type === "range") { await e.focus(); await page.keyboard.press("ArrowRight"); }
      else await (phone ? e.tap({ timeout: 2500 }) : e.click({ timeout: 2500 }));
      await pause(280);
      let moves = await page.evaluate(() => window.__moves).catch(() => 1); if (!moves) { await pause(700); moves = await page.evaluate(() => window.__moves).catch(() => 1); }
      if (!moves && !asked && !on && page.url() === url) row.dead.push(n);
      const wide = await page.evaluate((w) => document.documentElement.scrollWidth - w, page.viewportSize().width).catch(() => 0); if (wide > 0 && !row.wide) row.wide = `${wide}px after ${n}`;
      if (seen.errors.length > errors) row.broke.push(`${n}: ${seen.errors.at(-1).slice(0, 140)}`);
      if (await page.locator("[role=dialog]:visible, dialog[open]").count()) {
        row.opened.push(n); if (row.opened.length <= 3) await page.screenshot({ path: join(dir, `${name}-${KEY(path)}-${row.opened.length}.jpg`), type: "jpeg", quality: 60 });
        await page.keyboard.press("Escape"); await pause(350);
        if (await page.locator("[role=dialog]:visible, dialog[open]").count()) { row.broke.push(`${n}: Escape does not close it`); await page.reload(); break; }
      } else if (await page.locator("[role=menu]:visible, [role=listbox]:visible").count()) { await page.keyboard.press("Escape"); await pause(150); }
      if (new URL(page.url()).pathname !== new URL(url).pathname) { row.opened.push(`${n} -> ${page.url().slice(SITE.length)}`); break; }
    } catch (error) { row.broke.push(`${n}: ${String(error.message).split("\n")[0].slice(0, 140)}`); }
    page.off("request", listen);
  }
  await page.evaluate(() => scrollTo(0, 0)).catch(() => {}); await pause(200);
  await page.screenshot({ path: join(dir, `${name}-${KEY(path)}.jpg`), type: "jpeg", quality: 55, fullPage: phone ? false : true, ...(phone ? {} : {}) }).catch(() => {});
  return row;
}

const browser = await chromium.launch();
// The pictures that go to the owner: the top 100's rows, and a stock's header, at a phone's sharpness.
for (const theme of ["light", "dark"]) {
  const context = await open(browser, { size: "phone", theme, session, sharp: 2 });
  for (const [name, path, at] of [["top", "/top", ".sh-toplist"], ["home", "/", ".sh-slist"], ["stock", "/shorts/BHP", ""]]) {
    const page = await context.newPage(); await page.goto(SITE + path, { waitUntil: "load" }); await settle(page);
    if (at) await page.evaluate((s) => scrollTo(0, document.querySelector(s).getBoundingClientRect().top + scrollY - 90), at);
    await pause(900); await page.screenshot({ path: join(dir, `show-${name}-${theme}.png`) }); await page.close();
  }
  await context.close();
}
for (const size of (process.env.PART ?? "desktop phone").split(" ")) for (const who of [undefined, session]) {
  const theme = size === "phone" ? "light" : "dark"; const name = `${who ? "member-" : ""}${size}`;
  const queue = [...(who ? MEMBER : PAGES)];
  await Promise.all(Array.from({ length: 4 }, async () => {
    const context = await open(browser, { size, theme, session: who });
    for (let path; (path = queue.shift()); ) {
      const page = await context.newPage(); const seen = watch(page);
      const row = await Promise.race([use(page, size, name, path, seen), pause(90000).then(() => ({ look: name, path, broke: ["took over 90 s"] }))]).catch((e) => ({ look: name, path, broke: [String(e.message).slice(0, 200)] }));
      row.errors = [...new Set(seen.errors)].slice(0, 4); row.failed = [...new Set(seen.failed)].slice(0, 4);
      found.push(row); writeFileSync(join(OUT, "controls.json"), JSON.stringify(found, null, 1)); await page.close().catch(() => {});
    }
    await context.close();
  }));
  console.log(name, "done", found.length);
}
await browser.close();
