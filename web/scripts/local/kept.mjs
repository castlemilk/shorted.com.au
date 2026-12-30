// What a browser draws from what it kept: a stock's chart opened before the day's load, then after
// it, at a period opened before and at one that was not. The local site, the real worker's answers,
// and a door in between that holds back the newest day and says how old an answer is.
// Not a test. `up` first, then  node scripts/local/kept.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "@playwright/test";
import { GATEWAY, PORTS, SITE } from "./ports.mjs";
import { WEB } from "./services.mjs";

const out = path.join(WEB, "test-results/hard/kept"); mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const HOURS_14 = 14 * 3600;
const MAIN = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"; // what main sends today
let loaded = false; let header; let asked = [];
const door = http.createServer(async (request, response) => {
  if (/^\/edge\/v1\/stock\/BHP\/data/.test(request.url)) {
    const answer = await fetch(SITE + request.url); const data = await answer.json();
    // The newest day reads 9.99%, so that it can be told from the day before.
    if (loaded) data.points.at(-1).shortPosition = 9.99; else data.points = data.points.slice(0, -1);
    const headers = { "content-type": "application/json", "cache-control": header ?? answer.headers.get("cache-control"), ...(loaded ? {} : { age: String(HOURS_14) }) };
    asked.push(`${request.url.split("?")[1]} ${loaded ? "new day" : "day before"}`);
    response.writeHead(answer.status, headers); return response.end(JSON.stringify(data));
  }
  const onward = http.request({ host: "localhost", port: PORTS.site, path: request.url, method: request.method, headers: { ...request.headers, host: `localhost:${PORTS.site}` } }, (answer) => { response.writeHead(answer.statusCode, answer.rawHeaders); answer.pipe(response); });
  onward.on("error", () => response.destroy()); request.pipe(onward);
});
await new Promise((ready) => door.listen(0, "127.0.0.1", ready));
const at = `http://localhost:${door.address().port}`;
await fetch(`${GATEWAY}/__local/state`, { method: "POST", body: JSON.stringify({ look: "everyone", reset: true, conditions: [] }) });
for (let same = 0; same < 3; await wait(1_500)) same = (await (await fetch(`${SITE}/top`)).text()).includes("sh-header") ? same + 1 : 0;

// No routes: they switch the browser's own cache off. Other hosts do not resolve.
const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"] });
const all = [];
const chart = async (page) => { await page.locator(".sh-readout").first().waitFor({ timeout: 20_000 }); await wait(2_000); return (await page.locator(".sh-readout").first().innerText()).replace(/\s+/g, " ").slice(0, 200); };
const press = (page, period) => page.locator("main").getByRole("radio", { name: period, exact: true }).first().click();
for (const [name, sends] of [["as main sends it", MAIN], ["as the fix sends it", undefined]]) {
  const line = { name, says: {} }; all.push(line); header = sends; loaded = false; asked = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "en-AU", timezoneId: "Australia/Melbourne" });
  try {
    line.header = (await fetch(`${at}/edge/v1/stock/BHP/data?period=1y`)).headers.get("cache-control"); asked = [];
    let page = await context.newPage(); await page.goto(`${at}/shorts/BHP`); line.says["before the load, 1Y"] = await chart(page); await page.close();
    loaded = true; page = await context.newPage(); await page.goto(`${at}/shorts/BHP`); line.says["14 hours on, 1Y (opened before)"] = await chart(page);
    await page.screenshot({ path: path.join(out, `${sends ? "main" : "fix"}-1y.png`) });
    await press(page, "3M"); await wait(2_500); line.says["then 3M (not opened before)"] = await chart(page);
    await page.screenshot({ path: path.join(out, `${sends ? "main" : "fix"}-3m.png`) }); await page.close();
    page = await context.newPage(); await page.goto(`${at}/shorts/BHP`); line.says["opened once more, 1Y"] = await chart(page); await page.close();
  } catch (error) { line.problem = String(error.message).slice(0, 400); }
  line.asked = asked; await context.close();
  writeFileSync(path.join(out, "kept.json"), JSON.stringify(all, null, 1));
}
// A tab left open over the load, then come back to.
const line = { name: "a tab left open", says: {} }; all.push(line); header = undefined; loaded = false; asked = [];
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "Australia/Melbourne" })).newPage();
  await page.clock.install(); await page.goto(`${at}/shorts/BHP`); line.says["before the load"] = await chart(page);
  loaded = true; const turn = (state) => page.evaluate((s) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s }); document.dispatchEvent(new Event("visibilitychange", { bubbles: true })); }, state);
  await turn("hidden"); await page.clock.fastForward("14:00:00"); await turn("visible"); await wait(3_000); line.says["14 hours on, come back to"] = await chart(page);
} catch (error) { line.problem = String(error.message).slice(0, 400); }
line.asked = asked;
writeFileSync(path.join(out, "kept.json"), JSON.stringify(all, null, 1));
console.log(JSON.stringify(all, null, 1));
await browser.close(); door.close();
