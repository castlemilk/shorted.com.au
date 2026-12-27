// Walks what a member does on the pages behind a sign-in, with a picture of each step. Not a
// test: it says what it saw, for a person to look at. `up` first, then
//   node scripts/local/journeys.mjs [--view new-phone]
// Pictures and one JSON file for each view go to test-results/journeys.
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, devices } from "@playwright/test";
import { GATEWAY, SITE } from "./ports.mjs";
import { STATE, WEB } from "./services.mjs";

const { values } = parseArgs({ options: { view: { type: "string", multiple: true }, only: { type: "string" } } });
const SCREENS = {
  phone: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
  desktop: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
};
const LOOKS = { new: "everyone", today: "off" };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const change = (body) => fetch(`${GATEWAY}/__local/state`, { method: "POST", body: JSON.stringify(body) }).then(async (r) => { if (!r.ok) throw new Error(await r.text()); });
const short = (error) => String(error.message).replace(/\u001b\[\d+m/g, "").split("\n").filter((line) => line.trim()).slice(0, 3).join(" ").slice(0, 300);
const button = (page, name) => page.getByRole("button", { name }).filter({ visible: true }).first();
const go = (address) => async (page) => { const answer = await page.goto(address, { waitUntil: "load" }); await quiet(page); return `${answer?.status()} ${page.url().replace(SITE, "")}`; };
const quiet = (page) => page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined);
const press = (name) => async (page) => { await button(page, name).click({ timeout: 5_000 }); await wait(700); };
const has = (words) => async (page) => { await page.getByText(words).filter({ visible: true }).first().waitFor({ timeout: 8_000 }); };
const rows = (page) => page.locator("main tbody tr").allInnerTexts().then((all) => all.map((one) => one.replace(/\s+/g, " ").slice(0, 110)));

/** The link that Discord's /settings answers with, signed as the local site signs it. */
function discordLink() {
  const secret = readFileSync(path.join(STATE, "secret"), "utf8").trim();
  const key = createHmac("sha256", secret).update("shorted:discord-settings:v1").digest();
  const body = Buffer.from(JSON.stringify({ s: "user", i: "100000000000000001", b: "100000000000000001", e: Math.floor(Date.now() / 1000) + 1500 })).toString("base64url");
  return `/discord/settings/open?t=v1.${body}.${createHmac("sha256", key).update(`v1.${body}`).digest("base64url")}`;
}
async function claudeLink() {
  const redirect = `${SITE}/robots.txt`;
  const client = await (await fetch(`${GATEWAY}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code"], response_types: ["code"] }) })).json();
  return `/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: client.client_id, redirect_uri: redirect, code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", code_challenge_method: "S256", resource: `${GATEWAY}/mcp`, scope: "shorts:read housing:read", state: "abc" })}`;
}
const field = (page, name) => page.getByLabel(name).filter({ visible: true }).first();
const add = (code, count, price) => [
  ["open the form", async (page) => { await button(page, /add (stock|your first|a stock)/i).click({ timeout: 5_000 }); await page.getByRole("dialog").waitFor(); await wait(400); }],
  ["fill it in", async (page) => {
    const box = page.getByPlaceholder(/search for a stock/i);
    await box.click(); await box.pressSequentially(code, { delay: 60 }); await wait(1_500);
    const option = page.getByRole("option").filter({ hasText: code }).first();
    const found = await option.isVisible().catch(() => false);
    if (found) await option.click();
    await page.getByPlaceholder("100", { exact: true }).fill(String(count)); await page.getByPlaceholder("95.50").fill(String(price));
    return found ? "picked from the list" : "no list of matches";
  }],
  ["save it", async (page) => { await page.getByRole("dialog").getByRole("button", { name: /add|save/i }).last().click(); await wait(3_000); return rows(page); }],
];

/** Each journey opens with the member's data as it was seeded. */
const JOURNEYS = {
  portfolio: { as: "member", steps: [["open", async (page) => { await go("/portfolio")(page); await wait(2_000); return rows(page); }], ...add("BHP", 10, 40), ["remove one", async (page) => { await page.locator("main tbody tr").filter({ hasText: "ZIP" }).getByRole("button").last().click({ timeout: 5_000 }); await wait(2_000); return rows(page); }], ["still so after a reload", async (page) => { await page.reload(); await wait(3_000); return rows(page); }]] },
  "first portfolio": { as: "free", steps: [["open, empty", go("/portfolio")], ...add("WTC", 25, 98.4), ["still so after a reload", async (page) => { await page.reload(); await wait(3_000); return rows(page); }]] },
  favourites: { as: "member", steps: [["a stock", go("/shorts/CBA")], ["favourite it", press(/^(favourite|add.*favourite)/i)], ["it is on the front page", async (page) => { await go("/")(page); await page.getByText("CBA").filter({ visible: true }).first().scrollIntoViewIfNeeded().catch(() => undefined); return (await page.locator("main").innerText()).includes("CBA"); }], ["back on the stock", go("/shorts/CBA")], ["let it go", press(/favourite/i)]] },
  // A slow connection: what a member sees at once, and what is kept when they leave straight after.
  "favourite, then leave": { as: "member", steps: [
    ...[["by a link on the page", "CBA", (page) => page.locator("header a, main a").filter({ hasText: /reports|stocks/i }).filter({ visible: true }).first().click()],
      ["by another address", "ANZ", (page) => page.goto("/about", { waitUntil: "commit" })],
      ["by closing the tab", "NAB", (page) => page.close()]].flatMap(([how, code, leave]) => [[`press, and leave ${how}`, async (page) => {
      const tab = await page.context().newPage();
      await tab.goto(`/shorts/${code}`, { waitUntil: "load" }); await quiet(tab);
      const line = await tab.context().newCDPSession(tab);
      await line.send("Network.enable"); await line.send("Network.emulateNetworkConditions", { offline: false, latency: 1_500, downloadThroughput: 5e4, uploadThroughput: 2e4 });
      await button(tab, /^favourite/i).click(); await wait(150);
      const at = { star: await button(tab, /favourite/i).getAttribute("aria-pressed"), says: await tab.locator("[role=status]").allInnerTexts().then((all) => all.filter(Boolean)) };
      await leave(tab); await wait(6_000);
      if (!tab.isClosed()) await tab.close();
      return at;
    }], [`${code} afterwards`, async (page) => { await go(`/shorts/${code}`)(page); await wait(1_500); return `kept: ${await button(page, /favourite/i).getAttribute("aria-pressed")}`; }]]),
  ] },
  alerts: { as: "member", steps: [["open", go("/alerts")], ["from a stock", go("/alerts?stock=WTC")], ["save", async (page) => { await button(page, /^(create|save|set)\b.*(alert|monitor)/i).click(); await has(/alert saved|^saved\./i)(page); }], ["pause", async (page) => { await button(page, /^Pause .*WTC/).click(); await button(page, /^Resume .*WTC/).waitFor(); }], ["ask to delete", async (page) => { await button(page, /^Delete .*WTC/).click(); await button(page, "Delete alert").waitFor(); await wait(300); }], ["delete", press("Delete alert")]] },
  "alerts without a plan": { as: "free", steps: [["open", go("/alerts")], ["try to save", async (page) => { await field(page, "ASX code").fill("BHP"); await button(page, /^(create|save|set|get|upgrade)\b/i).click({ timeout: 4_000 }); await wait(1_500); }]] },
  dashboards: { as: "member", steps: [["open", async (page) => { await go("/dashboards")(page); await wait(3_000); }], ["edit, where it asks for that first", async (page) => { if (await button(page, /add widget/i).isVisible()) return "not needed"; await press(/^edit( layout)?$/i)(page); }], ["add a widget", press(/add widget/i)], ["choose the first", async (page) => { await page.getByRole("dialog").getByRole("button").filter({ hasNotText: /close|cancel/i }).nth(1).click({ timeout: 4_000 }); await wait(2_000); }], ["close", async (page) => { await page.keyboard.press("Escape"); await wait(500); }], ["save", press(/^save/i)], ["after a reload", async (page) => { await page.reload(); await wait(3_500); }]] },
  strategies: { as: "member", steps: [["mine", go("/strategies/my")], ["one of them", async (page) => { await page.locator("main a[href^='/strategies/']:not([href*='/compare'], [href*='/my'], [href*='/alerts'], [href*='/short-backtest'])").filter({ visible: true }).first().click(); await wait(3_000); return page.url().replace(SITE, ""); }], ["compare", go("/strategies/compare")], ["short backtest", go("/strategies/short-backtest")]] },
  account: { as: "member", steps: [["front page", go("/")], ["open the account menu", async (page) => { for (const name of [/open menu/i, /menu/i]) { const menu = page.locator("header").getByRole("button", { name }).filter({ visible: true }).first(); if (page.viewportSize().width < 500 && await menu.isVisible()) { await menu.click(); break; } } await wait(500); }], ["the member's own menu", async (page) => { await page.keyboard.press("Escape"); await wait(500); const own = page.locator("header button, [role=dialog] button").filter({ visible: true }).filter({ has: page.locator("img, [class*=avatar], [class*=Avatar]") }).first(); if (await own.isVisible()) { await own.click(); await wait(600); return "opened"; } return "no button of the member's own"; }], ["sign out", async (page) => { await page.getByText(/^sign out$/i).filter({ visible: true }).first().click({ timeout: 5_000 }); await wait(3_500); return page.url().replace(SITE, ""); }], ["the portfolio, signed out", go("/portfolio")]] },
  billing: { as: "member", steps: [["pricing with a plan", go("/pricing")], ["manage subscription", async (page) => { await page.getByText(/manage (subscription|billing|plan|your)/i).filter({ visible: true }).first().click({ timeout: 5_000 }); await wait(4_000); return page.url().replace(SITE, ""); }], ["after a purchase", go("/subscribe/success")]] },
  "billing without a plan": { as: "free", steps: [["pricing", go("/pricing")], ["choose premium", async (page) => { await page.locator("main").getByRole("button", { name: /premium|start|subscribe|upgrade/i }).filter({ visible: true }).first().click({ timeout: 5_000 }); await wait(4_000); return page.url().replace(SITE, ""); }]] },
  chat: { as: "member", steps: [["open", go("/chat")], ["ask", async (page) => { const box = page.getByLabel("Message Shorted AI").filter({ visible: true }).first(); await box.fill("How heavily is BHP shorted?"); await box.press("Enter"); await wait(3_500); }]] },
  discord: { steps: [["with no link", go("/discord/settings")], ["an old link", go("/discord/settings/open?t=v1.x.y")], ["with a link", async (page) => go(discordLink())(page)], ["change it", async (page) => { await page.locator("main input[type=radio]").nth(1).check({ force: true, timeout: 4_000 }); await wait(400); }], ["save", press(/^save/i)], ["after a reload", async (page) => { await page.reload(); await wait(1_500); }]] },
  claude: { as: "member", steps: [["asked for access", async (page) => go(await claudeLink())(page)], ["say no", async (page) => { await button(page, /deny|cancel|don.t|no/i).click({ timeout: 4_000 }); await wait(2_000); return page.url().replace(SITE, ""); }], ["asked again", async (page) => go(await claudeLink())(page)], ["say yes", async (page) => { await button(page, /allow|approve|connect|authori[sz]e/i).click({ timeout: 4_000 }); await wait(2_000); return page.url().replace(SITE, "").replace(/code=[^&]+/, "code=…"); }], ["a broken request", go(`/oauth/authorize?client_id=nobody&redirect_uri=${SITE}/robots.txt`)]] },
  "claude, signed out": { steps: [["asked for access", async (page) => go(await claudeLink())(page)]] },
  "sign in": { steps: [["sign in", go("/signin")], ["a wrong password", async (page) => { await field(page, /^email/i).fill("nobody@example.com"); await field(page, /^password/i).fill("not-this-one"); await page.locator("main form button[type=submit], form button[type=submit]").filter({ visible: true }).first().click(); await wait(4_000); }], ["sign up", go("/signup")], ["passwords that differ", async (page) => { for (const [name, value] of [[/^name/i, "Sam"], [/^email/i, "nobody@example.com"], [/^password/i, "abcdef"], [/^confirm/i, "abcdeg"]]) await field(page, name).fill(value); await page.locator("form button[type=submit]").filter({ visible: true }).first().click(); await wait(2_000); }], ["portfolio", go("/portfolio")], ["alerts", go("/alerts")], ["dashboards", go("/dashboards")], ["my strategies", go("/strategies/my")], ["chat", go("/chat")], ["developer", go("/developer")]] },
  mail: { steps: [["welcome", go("/welcome")], ["unsubscribe", go("/unsubscribe")], ["unsubscribe with a link", go("/unsubscribe?token=abc")], ["pause an alert", go("/alerts/unsubscribe?token=abc")], ["no such page", go("/no-such-page")], ["no such stock", go("/shorts/ZZZ")]] },
  search: { as: "member", steps: [["open", async (page) => { await go("/")(page); await page.locator("header [aria-label^=Search], header input[type=search], header button:has-text('Search')").filter({ visible: true }).first().click({ timeout: 5_000 }); await wait(700); }], ["type", async (page) => { await page.keyboard.type("pilbara", { delay: 50 }); await wait(1_800); }], ["choose", async (page) => { await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await wait(4_000); return page.url().replace(SITE, ""); }]] },
};

const out = path.join(WEB, "test-results/journeys");
const browser = await chromium.launch();
for (const name of values.view ?? ["new-phone", "new-desktop", "today-phone", "today-desktop"]) {
  const [look, screen] = name.split("-");
  await change({ look: LOOKS[look], reset: true });
  for (let same = 0, tries = 0; same < 3; tries++) {
    if (tries > 60) throw new Error(`${name}: the look did not change`);
    same = (await (await fetch(`${SITE}/top`)).text()).includes("sh-header") === (look === "new") ? same + 1 : 0;
    await wait(2_000);
  }
  const dir = path.join(out, name);
  mkdirSync(dir, { recursive: true });
  const all = [];
  for (const [journey, { as, steps }] of Object.entries(JOURNEYS)) {
    if (values.only && !values.only.split(",").includes(journey)) continue;
    await change({ reset: true });
    const context = await browser.newContext({ ...SCREENS[screen], baseURL: SITE, locale: "en-AU", timezoneId: "Australia/Melbourne", reducedMotion: "reduce" });
    await context.route((url) => url.hostname !== "localhost" && !/^(data|blob):/.test(url.protocol), (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(9_000);
    let faults = [];
    page.on("pageerror", (error) => faults.push(`script: ${error.message.slice(0, 260)}`));
    page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource|ERR_FAILED/.test(message.text())) faults.push(`console: ${message.text().slice(0, 260)}`); });
    page.on("response", (response) => { if (response.status() >= 400 && response.url().includes("localhost")) faults.push(`${response.status()} ${response.url().replace(SITE, "").replace(GATEWAY, "API ").slice(0, 160)}`); });
    if (as) await page.goto(`${SITE}/__local/sign-in?as=${as}&to=/robots.txt`);
    for (const [i, [step, run]] of steps.entries()) {
      faults = [];
      const line = { journey, step };
      try { line.saw = await run(page); } catch (error) { line.problem = short(error); }
      line.says = await page.locator("[role=alert]:visible, [role=status]:visible, [data-sonner-toast]").allInnerTexts().then((list) => [...new Set(list.map((one) => one.replace(/\s+/g, " ").trim().slice(0, 160)))].filter(Boolean).slice(0, 4)).catch(() => []);
      line.side = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)).catch(() => undefined);
      line.faults = [...new Set(faults)].slice(0, 5);
      line.picture = `${journey}-${i + 1}-${step}`.replace(/[^\w-]+/g, "_") + ".jpg";
      await page.screenshot({ path: path.join(dir, line.picture), type: "jpeg", quality: 72, fullPage: /^(dashboards|billing)/.test(journey) }).catch(() => { line.picture = undefined; });
      all.push(line);
      writeFileSync(path.join(out, `${name}.json`), JSON.stringify(all, null, 1));
    }
    await context.close();
  }
  console.log(`${name}: ${all.length} steps, ${all.filter((one) => one.problem).length} that did not go through`);
}
await browser.close();
