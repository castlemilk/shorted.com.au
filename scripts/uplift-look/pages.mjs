// Every page once, top to bottom, on a phone and a computer, light and dark, with its measures.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, KEY, measure, open, OUT, session, settle, SITE, watch } from "./kit.mjs";
const PAGES = readFileSync(new URL(process.env.ONLY ?? "./pages.txt", import.meta.url), "utf8").trim().split("\n");
const MEMBER = ["/", "/portfolio", "/dashboards", "/developer", "/alerts", "/pricing", "/strategies/my", "/discord/settings", "/welcome", "/shorts/BHP", "/top", "/authors", "/authors/ben-ebsworth", "/capital-raisings", "/cash-runway", "/short-flow", "/squeeze-radar", "/press", "/chart/BHP", "/features"];
const rows = []; const browser = await chromium.launch();
for (const [size, theme] of [["phone", "light"], ["desktop", "dark"], ["phone", "dark"], ["desktop", "light"]].filter((l) => !process.env.LOOKS || process.env.LOOKS.includes(l.join("-")))) {
  const queue = [...PAGES.map((path) => [path]), ...MEMBER.map((path) => [path, session])];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let next; (next = queue.shift()); ) {
      const [path, who] = next; const name = `${process.env.LOOK_NAME ?? ""}${size}-${theme}`, dir = join(OUT, "pages", name); mkdirSync(dir, { recursive: true });
      const context = await open(browser, { size, theme, session: who }); const page = await context.newPage(); const seen = watch(page);
      try {
        const answer = await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 }); await settle(page);
        const m = await measure(page); rows.push({ look: name, path, member: !!who, status: answer?.status(), ...m, errors: seen.errors.slice(0, 3), failed: seen.failed.slice(0, 3) });
        await page.screenshot({ path: join(dir, `${who ? "member-" : ""}${KEY(path)}.jpg`), type: "jpeg", quality: 60, fullPage: true, clip: { x: 0, y: 0, width: page.viewportSize().width, height: Math.min(m.height, size === "phone" ? 5200 : 4000) } });
      } catch (error) { rows.push({ look: name, path, member: !!who, broke: String(error.message).slice(0, 160) }); }
      await context.close();
    }
  }));
  writeFileSync(join(OUT, "pages.json"), JSON.stringify(rows, null, 1)); console.log(size, theme, rows.length);
}
await browser.close();
