// Photographs every card Claude can show, inside a page that behaves like Claude's chat: a
// sandboxed frame with no network, the theme handed over by message, the height the card asks for.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "../../web/package.json"))("playwright");
const ui = (name) => readFileSync(join(here, "../../services/shorts/internal/mcp/ui", name), "utf8");
const dir = join(process.argv[2], "cards"); mkdirSync(dir, { recursive: true });

const walk = (from, to, n, seed) => { let x = seed; const r = () => ((x = (x * 16807) % 2147483647) / 2147483647); let v = from; return Array.from({ length: n }, (_, i) => { v += (to - from) / n + (r() - 0.5) * 0.45; const d = new Date(Date.UTC(2026, 5, 15) + i * 864e5 * (180 / n)); return { date: d.toISOString().slice(0, 10), short_percent: Number(Math.max(0.05, v).toFixed(2)), short_positions: Math.round(v * 3347000) }; }); };
const wtc = { code: "WTC", name: "WiseTech Global Limited", period: "6M", downsampled: false, points: walk(9.4, 14.97, 128, 7) };
const lot = { code: "LOT", name: "Lotus Resources Limited", period: "6M", downsampled: false, points: walk(19.2, 20.4, 128, 11).map((p, i) => (i > 88 ? { ...p, short_percent: Number((p.short_percent * 0.58).toFixed(2)) } : p)) };
const stock = { code: "WTC", name: "WiseTech Global Limited", industry: "Software & Services", percent_shorted: 14.97, reported_short_positions: 50100000, total_product_in_issue: 334700000 };
const home = (state, region, value, yoy_pct) => ({ region, region_type: "state", state, measure: "mean_price", dwelling_type: "all", value, unit: "AUD", period: "2026-06-30", yoy_pct });
const housing = { source: "ABS, RBA and state Valuer-General data, CC-BY 4.0.", metrics: [home("NSW", "New South Wales", 1237100, 2.1), home("ACT", "Australian Capital Territory", 962300, 1.3), home("QLD", "Queensland", 1061200, 11.8), home("WA", "Western Australia", 1043300, 14.6), home("VIC", "Victoria", 891800, -0.9), home("SA", "South Australia", 934500, 9.7), home("TAS", "Tasmania", 712400, 3.2), home("NT", "Northern Territory", 610200, 6.4)] };
const pick = (code, name, score, close, pivot, short_pct) => ({ code, name, status: "triggered", score, close, pivot, short_pct });
const strategy = { strategy: { id: "minervini-trend-template", name: "Minervini Trend Template" }, as_of: "2026-12-23", picks: [pick("AVH", "Avita Medical Inc", 96, 5.12, 4.9, 6.21), pick("ZIP", "Zip Co Limited..", 93, 11.04, 11.34, 3.4), pick("MYX", "Mayne Pharma Group Limited", 91, 7.4, 7.15, 1.12), pick("DTL", "Data#3 Limited", 88, 9.1, 8.88, 5.03), pick("GL1", "Global Lithium Resources Limited", 86, 0.62, 0.6)] };
const names = ["Lotus Resources Limited", "Boss Energy Ltd", "Guzman y Gomez Limited", "Domino's Pizza Enterprises Limited", "WiseTech Global Limited", "IDP Education Limited", "Pilbara Minerals Limited", "Paladin Energy Ltd", "Polynovo Limited", "Nanosonics Limited", "Flight Centre Travel Group Limited", "Treasury Wine Estates Limited", "Liontown Resources Limited", "Corporate Travel Management Limited", "Mineral Resources Limited", "IGO Limited", "Syrah Resources Limited", "Healius Limited", "Inghams Group Limited", "Bank of Queensland Limited."];
const codes = "LOT BOE GYG DMP WTC IEL PLS PDN PNV NAN FLT TWE LTR CTD MIN IGO SYR HLS ING BOQ".split(" ");
const market = { period: "1M", count: 20, stocks: codes.map((code, i) => ({ rank: i + 1, code, name: names[i], industry: ["Energy", "Energy", "Consumer Services", "Consumer Services", "Software & Services"][i % 5], percent_shorted: Number((20.4 - i * 0.66).toFixed(2)) })) };
const jobs = {
  jobs: [
    { name: "shorted-picks", displayName: "Stock picks", category: "Market", type: "job", region: "us-central1", health: "warning", lastRunStatus: "succeeded", lastRunAt: "2026-12-23T01:00:00Z", runningExecution: "shorted-picks-old", runningExecutions: [{ executionName: "shorted-picks-old", runningCount: 1, taskCount: 2, startedAt: "2026-12-22T10:00:00Z" }], scheduleHuman: "Daily at 15:00", message: "Older execution is still active." },
    { name: "housing-crawl-delta", displayName: "Housing crawl", type: "rig", health: "warning", lastRunStatus: "failed", message: "Rig heartbeat is overdue." },
    { name: "enrichment-queue", displayName: "Company enrichment queue", type: "queue", health: "running", runningCount: 3, lastRunStatus: "running" },
  ],
  observedAt: "2026-12-23T02:00:00Z", stale: false, incomplete: true, warnings: ["Housing queue task detail is not available."],
  sources: [{ name: "cloud_run", status: "available", detail: "Configured regions." }, { name: "housing_crawl", status: "unknown", detail: "Last rig report only." }],
};
const wrong = (text) => ({ isError: true, content: [{ type: "text", text }] });
const press = (name) => async (frame) => { await frame.getByRole("button", { name }).first().click(); };
// name, file, result, what to press, mode
const CARDS = [
  ["stock", "cards.html", stock], ["stock-with-chart", "cards.html", stock, press("Show the last 6 months")],
  ["history", "cards.html", lot], ["history-hover", "cards.html", lot, async (f) => { const b = f.locator(".chart").first(); await b.hover({ position: { x: 200, y: 40 } }); }],
  ["history-one-day", "cards.html", { ...wtc, points: wtc.points.slice(-1) }], ["history-none", "cards.html", { ...wtc, points: [] }],
  ["housing", "cards.html", housing], ["strategy", "cards.html", strategy], ["strategy-none", "cards.html", { ...strategy, picks: strategy.picks.slice(0, 3).map((p) => ({ ...p, status: "setup" })) }],
  ["error-yours", "cards.html", wrong("no ASX stock found with code ZZZ — check the ticker")], ["error-ours", "cards.html", wrong("could not look up BHP: dial tcp 10.0.0.3:5432: refused")],
  ["cancelled", "cards.html", "cancelled"], ["reading", "cards.html", null],
  ["market", "overview.html", market], ["market-all", "overview.html", market, press(/^Show all/)], ["market-stock", "overview.html", market, async (f) => { await f.locator("#rows .name").first().click(); }],
  ["market-full", "overview.html", market, async (f) => { await f.getByRole("button", { name: "Expand" }).first().click(); }], ["jobs", "overview.html", jobs, null, "admin"],
  // A host that says nothing of its own theme to the browser.
  ["plain-host-strategy", "cards.html", strategy], ["plain-host-market", "overview.html", market],
];
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;
const browser = await chromium.launch(), notes = [];
for (const theme of ["light", "dark"]) for (const [size, width, column] of [["desktop", 1000, 720], ["phone", 390, 358]]) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, colorScheme: theme === "light" ? "dark" : "light" }); // the reader's machine disagrees with Claude on purpose
  await context.route((u) => /^https?:/.test(u.protocol), (r) => r.abort());
  for (const [name, file, result, act, mode] of CARDS) {
    const page = await context.newPage(), errors = [], plain = name.startsWith("plain");
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 200))); page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
    await page.setContent(`<style>:root{color-scheme:${plain ? "normal" : theme}}body{margin:0;background:${theme === "dark" ? "#262624" : "#faf9f5"};color:${theme === "dark" ? "#eee" : "#222"};font:16px/1.5 system-ui}main{width:${column}px;margin:24px auto}iframe{width:100%;height:120px;border:0;display:block;margin:14px 0}</style><main><p>Here is what Shorted has on that.</p><div id=at></div><p>Tell me if you want the detail behind it.</p></main>`);
    await page.evaluate(({ html, theme, column, result, wtc, stock }) => {
      window.calls = []; const f = document.createElement("iframe"); f.sandbox = "allow-scripts";
      addEventListener("message", (e) => {
        if (e.source !== f.contentWindow) return; const m = e.data; window.calls.push(m);
        const post = (v) => f.contentWindow.postMessage({ jsonrpc: "2.0", ...v }, "*");
        if (m.method === "ui/initialize") post({ id: m.id, result: { protocolVersion: "2026-01-26", hostInfo: { name: "claude-like", version: "1" }, hostCapabilities: { openLinks: {}, serverTools: {}, message: {}, updateModelContext: {} }, hostContext: { theme, displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"], containerDimensions: { width: column, maxHeight: 6000 }, locale: "en-AU", platform: column < 500 ? "mobile" : "web" } } });
        else if (m.method === "ui/notifications/initialized") { if (result === "cancelled") post({ method: "ui/notifications/tool-cancelled", params: {} }); else if (result) post({ method: "ui/notifications/tool-result", params: result.isError ? result : { structuredContent: result } }); }
        else if (m.method === "ui/notifications/size-changed") f.style.height = m.params.height + "px";
        else if (m.method === "tools/call") post({ id: m.id, result: { structuredContent: m.params.name === "get_stock_history" ? wtc : stock } });
        else if (m.method === "ui/request-display-mode") { post({ id: m.id, result: { mode: m.params.mode } }); if (m.params.mode === "fullscreen") { f.style.cssText = "position:fixed;inset:0;width:100%;height:100%;margin:0"; post({ method: "ui/notifications/host-context-changed", params: { displayMode: "fullscreen" } }); } }
        else if (m.id !== undefined) post({ id: m.id, result: {} });
      });
      f.srcdoc = html; document.getElementById("at").append(f);
    }, { html: ui(file).replaceAll("__SHORTED_MODE__", mode ?? "market").replace("<head>", "<head>" + CSP), theme, column, result, wtc, stock });
    await page.waitForTimeout(500);
    const frame = page.frames().at(-1); let found = "ok";
    try { if (act) { await act(frame); await page.waitForTimeout(600); } } catch (e) { found = "FAILED " + e.message.slice(0, 240); }
    const inside = await frame.evaluate(() => ({ theme: document.documentElement.dataset.theme, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, tall: document.documentElement.scrollHeight - document.documentElement.clientHeight, small: [...document.querySelectorAll("button,a,input,select")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.height < 24; }).map((e) => e.textContent.trim().slice(0, 20)) }));
    const asked = await page.evaluate(() => window.calls.map((c) => c.method).filter(Boolean));
    await page.screenshot({ path: join(dir, `${name}-${size}-${theme}.png`), fullPage: true });
    notes.push({ name, size, theme, found, ...inside, csp: CSP.length > 0, asked: [...new Set(asked)], errors }); await page.close();
  }
  await context.close(); console.log("cards", size, theme);
}
await browser.close(); writeFileSync(join(process.argv[2], "cards.json"), JSON.stringify(notes, null, 1));
