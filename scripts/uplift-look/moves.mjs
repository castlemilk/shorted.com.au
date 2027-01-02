// Films the small movements: each is stopped at set moments and photographed, so a strip shows
// what a hand sees. Notes what moved, for how long, and the longest gap between two frames.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, SITE, chromium, open, pause, session } from "./kit.mjs";
const dir = join(OUT, "moves"); mkdirSync(dir, { recursive: true });
const notes = [], at = [0, 40, 80, 120, 180, 260];

/** What runs now, without the long scenes; stops it. */
const hold = (page) => page.evaluate(() => {
  window.__held = document.getAnimations().filter((a) => { const t = a.effect.getComputedTiming(); return t.duration < 1000 && t.iterations === 1 && a.playState !== "finished"; });
  return window.__held.map((a) => { a.pause(); const t = a.effect.getComputedTiming(), e = a.effect.target; return `${e?.className?.baseVal ?? e?.className ?? "?"}`.slice(0, 40) + (a.effect.pseudoElement ?? "") + ` ${a.transitionProperty ?? a.animationName} ${Math.round(t.duration)}ms`; });
});
async function strip(page, name, act, box) {
  try {
    await act(page);
    const moved = await hold(page);
    for (const t of at) {
      await page.evaluate((t) => window.__held.forEach((a) => { a.currentTime = Math.min(t, a.effect.getComputedTiming().endTime - 0.01); }), t);
      await page.screenshot({ path: join(dir, `${name}-${String(t).padStart(3, "0")}.png`), clip: box ? await box(page) : undefined, animations: "allow" });
    }
    await page.evaluate(() => window.__held.forEach((a) => a.finish()));
    notes.push({ name, moved: [...new Set(moved)].slice(0, 30) });
  } catch (e) { notes.push({ name, broke: String(e.message).slice(0, 300) }); }
  console.log(JSON.stringify(notes.at(-1)));
}
const around = (selector, pad = 12) => async (page) => { const b = await page.locator(selector).first().boundingBox(); return { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: Math.min(b.width + 2 * pad, page.viewportSize().width), height: b.height + 2 * pad }; };
const go = async (page, path) => { await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 }); await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {}); await pause(400); };
const style = (page, selector, props) => page.locator(selector).first().evaluate((e, props) => Object.fromEntries(props.map((p) => [p, getComputedStyle(e)[p]])), props);

/** Longest and usual gap between frames while `act` runs, on a processor four times slower. */
async function frames(page, name, act) {
  const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.evaluate(() => { const gaps = (window.__gaps = []); let last = performance.now(); const tick = (now) => { gaps.push(now - last); last = now; if (gaps.length < 90) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await act(page); await pause(1800);
  const gaps = await page.evaluate(() => window.__gaps.slice(2).sort((a, b) => a - b)); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  notes.push({ name: `frames-${name}`, usual: Math.round(gaps[Math.floor(gaps.length / 2)]), worst: Math.round(gaps.at(-1)), over32: gaps.filter((g) => g > 32).length }); console.log(JSON.stringify(notes.at(-1)));
}
const pickRange = (page) => page.locator(".sh-range").first().locator("button:not(.is-active)").last().click();

const browser = await chromium.launch({ args: ["--no-sandbox"] });
for (const [look, options, less] of [["desktop", { size: "desktop", theme: "dark", session }], ["phone", { size: "phone", theme: "light", session }], ["still", { size: "desktop", theme: "light" }, true]]) {
  const context = await open(browser, { ...options, sharp: 2 }); const page = await context.newPage(); page.setDefaultTimeout(8000);
  if (less) await page.emulateMedia({ reducedMotion: "reduce" });
  await go(page, "/shorts/BHP");
  if (look === "desktop") {
    await frames(page, "range", pickRange);
    await go(page, "/shorts/BHP");
  }
  await page.locator(".sh-range").first().scrollIntoViewIfNeeded();
  await strip(page, `${look}-range`, pickRange, around(".sh-range"));
  await strip(page, `${look}-view`, (p) => p.locator(".sh-seg button:not(.is-active)").first().click(), around(".sh-seg"));
  if (!less) await strip(page, `${look}-star`, (p) => p.locator(".sh-star").click(), around(".sh-stockacts", 40));
  await go(page, "/faq");
  await strip(page, `${look}-disclosure`, (p) => p.locator(".sh-disc-sum").first().click(), async (p) => ({ ...(await around(".sh-disc")(p)), height: 260 }));
  await strip(page, `${look}-disclosure-shut`, (p) => p.locator(".sh-disc-sum").first().click(), async (p) => ({ ...(await around(".sh-disc")(p)), height: 260 }));
  await go(page, "/compare/BHP-vs-RIO");
  if (await page.locator(".sh-tabs button.sh-tab:not(.is-active)").count()) await strip(page, `${look}-tabs`, (p) => p.locator(".sh-tabs button.sh-tab:not(.is-active)").last().click(), around(".sh-tabs"));
  await go(page, "/top");
  if (look !== "phone") {
    await strip(page, `${look}-menu`, (p) => p.locator(".sh-nav-trigger").nth(0).hover());
    await strip(page, `${look}-menu-next`, (p) => p.locator(".sh-nav-trigger").nth(1).hover());
    await strip(page, `${look}-menu-shut`, (p) => p.keyboard.press("Escape"));
    await page.mouse.move(700, 850);
    if (look === "desktop") { await go(page, "/top"); await frames(page, "menu", (p) => p.locator(".sh-nav-trigger").nth(0).hover()); await page.keyboard.press("Escape"); }
  }
  await strip(page, `${look}-search`, (p) => p.keyboard.press("/"));
  await strip(page, `${look}-search-shut`, (p) => p.keyboard.press("Escape"));
  // A press on each kind of thing: how far it gives, and where the keyboard's ring is.
  for (const [path, list] of [["/shorts/BHP", [".sh-btn", ".sh-ctb-btn", ".sh-range-opt:not(.is-active)", ".sh-tbtn", "a.sh-tab:not(.is-active)"]], ["/calculators", [".sh-tile-card a, .sh-card a", ".sh-tools-chip"]], ["/top", ["tbody a", "th button", ".sh-search button, .sh-find-open"]], ["/screener", [".sh-preset", ".sh-switch input"]], ["/pricing", [".sh-btn--primary", ".sh-btn--full"]]]) {
    await go(page, path);
    for (const selector of list) {
      const thing = page.locator(`main ${selector.replaceAll(", ", ", main ")}`).first();
      if (!(await thing.count())) { notes.push({ name: `${look}-press`, path, selector, none: true }); continue; }
      try {
        await thing.scrollIntoViewIfNeeded(); const b = await thing.boundingBox();
        await page.mouse.move(b.x + Math.min(b.width / 2, 40), b.y + b.height / 2); await page.mouse.down(); await pause(160);
        const down = await thing.evaluate((e) => { const card = e.closest("li,.sh-card,.sh-tile-card,tr"); return { scale: getComputedStyle(e).scale, around: card && [card.tagName, getComputedStyle(card).scale, getComputedStyle(card).backgroundColor].join(" ") }; });
        await page.mouse.move(5, 5); await page.mouse.up(); await pause(50); await thing.focus(); await page.keyboard.press("Shift"); 
        notes.push({ name: `${look}-press`, path, selector, ...down, hover: await page.evaluate(() => matchMedia("(hover: hover)").matches) });
      } catch (e) { notes.push({ name: `${look}-press`, path, selector, broke: String(e.message).slice(0, 160) }); }
      console.log(JSON.stringify(notes.at(-1)));
    }
  }
  await go(page, "/shorts/BHP");
  // Round the page with Tab: every stop has a ring that can be seen.
  const stops = [];
  for (let i = 0; i < 45; i++) { await page.keyboard.press("Tab"); stops.push(await page.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e); return s.outlineStyle === "none" || parseFloat(s.outlineWidth) < 1 ? `${e.tagName}.${e.className?.baseVal ?? e.className} shadow:${s.boxShadow.slice(0, 40)}` : null; })); }
  notes.push({ name: `${look}-no-ring`, stops: [...new Set(stops.filter(Boolean))] }); console.log(JSON.stringify(notes.at(-1)));
  writeFileSync(join(OUT, "moves.json"), JSON.stringify(notes, null, 1));
  await context.close();
}
await browser.close();
