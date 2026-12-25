// This branch only, never to merge. Photographs /admin/flags with a stand-in Flaggr and a made-up
// admin, over loopback on the runner. Nothing is published, and no real key or data is used.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
const web = join(import.meta.dirname, "../../web"), out = join(import.meta.dirname, "out");
mkdirSync(out, { recursive: true });
const { chromium } = createRequire(join(web, "package.json"))("playwright");
const { encode } = await import(join(web, "node_modules/next-auth/jwt.js"));
const email = "admin@example.com", secret = randomUUID(), SITE = "http://localhost:3020";
const flag = (key, more) => ({ key, enabled: true, defaultValue: false, ...more });
const flags = [
  flag("web-ui-uplift", { targeting: [{ conditions: [{ property: "email", operator: "equals", value: email }], value: true }] }),
  flag("shorted-web-deephost-primary", { enabled: false }),
  flag("chat-model", { defaultValue: "a" }),
];
http.createServer((_, r) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ flags })); }).listen(4999, "127.0.0.1");
const server = (port, more) => spawn("node_modules/.bin/next", ["dev", "-p", String(port)], { cwd: web, stdio: "inherit", env: { ...process.env, SKIP_ENV_VALIDATION: "1", NEXT_TELEMETRY_DISABLED: "1", AUTH_TRUST_HOST: "true", NEXTAUTH_SECRET: secret, NEXTAUTH_URL: SITE, ADMIN_EMAILS: email, ...more } });
const next = server(3020, { FLAGGR_API_KEY: "stand-in", FLAGGR_SERVICE_ID: "stand-in", FLAGGR_API_URL: "http://localhost:4999" });
const salt = "next-auth.session-token";
const value = await encode({ secret, salt, token: { sub: "u1", id: "u1", email, name: "Sample Admin", emailVerified: true, isAdmin: true } });
for (let i = 0; i < 60 && !(await fetch(`${SITE}/api/flags`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 2000));
const browser = await chromium.launch();
let bad = 0;
for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }))
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport, colorScheme: theme });
    await context.addCookies([{ name: salt, value, url: SITE }]);
    await context.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await context.route((url) => url.hostname !== "localhost", (route) => route.abort());
    const page = await context.newPage();
    page.on("console", (m) => m.type() === "error" && console.log("SEEN", size, theme, m.text().replace(/\s+/g, " ").slice(0, 700)));
    page.on("pageerror", (e) => console.log("SEEN pageerror", size, theme, String(e.message).slice(0, 700)));
    const answer = await page.goto(`${SITE}/admin/flags`, { waitUntil: "load", timeout: 240000 });
    await page.waitForTimeout(4000);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const h1 = await page.locator("h1").first().textContent();
    console.log(size, theme, answer.status(), h1, "overflow", wide);
    if (h1 !== "Feature flags" || wide > 0) bad++;
    await page.screenshot({ path: join(out, `${size}-${theme}.png`), fullPage: true });
    if (size === "desktop" && theme === "light") {
      const menu = page.locator('header button:has(img), nav button:has(img), header button:has([class*="avatar" i])').last();
      await menu.waitFor({ timeout: 60000 }).catch(() => console.log("menu button never came"));
      await menu.click({ timeout: 8000 }).catch((e) => console.log("menu", String(e.message).split("\n")[0]));
      await page.waitForTimeout(600);
      await page.screenshot({ path: join(out, "menu.png") });
    }
    if (theme === "dark") {
      console.log("SEEN --- /admin/enrichments, a page this change leaves alone");
      await page.goto(`${SITE}/admin/enrichments`, { waitUntil: "load", timeout: 240000 }).catch((e) => console.log(e.message));
      await page.waitForTimeout(4000);
    }
    await context.close();
  }
await browser.close(); next.kill();
process.exit(bad ? 1 : 0);
