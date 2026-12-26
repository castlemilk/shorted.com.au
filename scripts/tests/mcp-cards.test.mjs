// Run with: node --test scripts/tests/mcp-cards.test.mjs
// Uses the web app's jsdom and a simulated MCP host: what each card says for
// each tool's result. Layout and colour are not checked here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { JSDOM } = createRequire(
  new URL("../../web/package.json", import.meta.url),
)("jsdom");
const read = (name) =>
  readFile(
    new URL(`../../services/shorts/internal/mcp/ui/${name}`, import.meta.url),
    "utf8",
  );
const cards = await read("cards.html");
const overview = await read("overview.html");

const history = {
  code: "WTC",
  name: "WiseTech Global",
  period: "3M",
  downsampled: false,
  points: [
    { date: "2026-12-08", short_percent: 10.89, short_positions: 36400000 },
    { date: "2026-12-09", short_percent: 16.38, short_positions: 54800000 },
    { date: "2026-12-10", short_percent: 14.9, short_positions: 49800000 },
  ],
};
const metric = (state, value, yoy_pct, more = {}) => ({
  region: { NSW: "New South Wales", WA: "Western Australia", VIC: "Victoria" }[
    state
  ],
  region_type: "state",
  state,
  measure: "mean_price",
  dwelling_type: "all",
  value,
  unit: "AUD",
  period: "2026-09-30",
  yoy_pct,
  ...more,
});
const pick = (code, status, score, more = {}) => ({
  code,
  name: code + " Limited",
  status,
  score,
  ...more,
});

// The page thinks it is framed: its parent is a stand-in that records what it
// sends and answers as a host does.
async function mount(html, { capabilities, answer } = {}) {
  const sent = [];
  const errors = [];
  const dom = new JSDOM(html.replaceAll("__SHORTED_MODE__", "market"), {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.addEventListener("error", (e) => errors.push(e.message));
      const host = {
        postMessage(msg) {
          sent.push(msg);
          if (msg.id === undefined || !msg.method) return;
          const result =
            msg.method === "ui/initialize"
              ? {
                  hostCapabilities: capabilities ?? {
                    openLinks: {},
                    serverTools: {},
                  },
                  hostContext: {
                    theme: "dark",
                    availableDisplayModes: ["inline", "fullscreen"],
                  },
                }
              : (answer?.(msg) ?? {});
          setTimeout(() => post({ id: msg.id, result }), 0);
        },
      };
      window.host = host;
      Object.defineProperty(window, "parent", { value: host });
    },
  });
  const { window } = dom;
  function post(msg) {
    window.dispatchEvent(
      new window.MessageEvent("message", {
        data: { jsonrpc: "2.0", ...msg },
        source: window.host,
      }),
    );
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  return {
    sent,
    errors,
    settle,
    document: window.document,
    window,
    text: () =>
      window.document
        .querySelector(".card, main")
        .textContent.replace(/\s+/g, " "),
    result: (structuredContent, more = {}) =>
      post({
        method: "ui/notifications/tool-result",
        params: { structuredContent, ...more },
      }),
    close: () => window.close(),
  };
}
const button = (page, name) =>
  [...page.document.querySelectorAll("button")].find(
    (b) => b.textContent.trim() === name,
  );

test("a stock's history draws its line, the change and where it peaked", async () => {
  const page = await mount(cards);
  page.result(history);
  assert.equal(
    page.document.getElementById("title").textContent,
    "WiseTech Global short interest",
  );
  const text = page.text();
  for (const part of ["14.90%", "▲+4.01 pp", "16.38%", "9 Dec 2026", "49.8m"])
    assert.ok(text.includes(part), `${part} in: ${text}`);
  assert.equal(
    page.document.querySelector("polyline").getAttribute("points").split(" ")
      .length,
    3,
  );
  const chart = page.document.querySelector(".chart");
  chart.dispatchEvent(
    new page.window.KeyboardEvent("keydown", { key: "ArrowLeft" }),
  );
  assert.equal(
    page.document.querySelector(".read").textContent,
    "9 Dec 2026 · 16.38%",
  );
  button(page, "Open the chart").click();
  assert.equal(
    page.sent.find((m) => m.method === "ui/open-link").params.url,
    "https://shorted.com.au/shorts/WTC",
  );
  assert.equal(page.document.documentElement.dataset.theme, "dark");
  assert.deepEqual(page.errors, []);
  page.close();
});

test("an empty or one-day history says so and draws no line", async () => {
  const page = await mount(cards);
  page.result({ ...history, points: [] });
  assert.match(page.text(), /No short positions were reported/);
  page.result({ ...history, points: history.points.slice(0, 1) });
  assert.equal(page.document.querySelector("polyline"), null);
  assert.doesNotMatch(page.text(), /pp/);
  assert.deepEqual(page.errors, []);
  page.close();
});

test("one stock shows its figure and asks for the chart only when pressed", async () => {
  const page = await mount(cards, {
    answer: (msg) =>
      msg.method === "tools/call" && { structuredContent: history },
  });
  page.result({
    code: "WTC",
    name: "WiseTech Global",
    industry: "Software",
    percent_shorted: 14.97,
    reported_short_positions: 50100000,
    total_product_in_issue: 334700000,
  });
  assert.match(page.text(), /14\.97%.*50\.1m.*334\.7m/);
  await page.settle();
  const calls = () => page.sent.filter((m) => m.method === "tools/call");
  assert.equal(calls().length, 0);
  button(page, "Show the last 6 months").click();
  await page.settle();
  // Compared as JSON: the page's objects come from another window.
  assert.equal(
    JSON.stringify(calls()[0].params),
    '{"name":"get_stock_history","arguments":{"code":"WTC","period":"6M"}}',
  );
  assert.ok(page.document.querySelector("polyline"));
  assert.deepEqual(page.errors, []);
  page.close();
});

test("housing ranks one geography and names the largest moves", async () => {
  const page = await mount(cards);
  page.result({
    source: "ABS, RBA and state Valuer-General data, CC-BY 4.0.",
    metrics: [
      metric("VIC", 891800, 1.2),
      metric("NSW", 1237100, -4.51),
      metric("WA", 1043300, 10.46),
      metric("NSW", 900000, 1, { measure: "median_price" }),
      metric("NSW", 700000, 1, { dwelling_type: "attached" }),
      {
        ...metric("NSW", 1000000, 2),
        region: "Australia",
        region_type: "national",
      },
    ],
  });
  assert.equal(
    page.document.getElementById("title").textContent,
    "Mean home price by state",
  );
  assert.deepEqual(
    [...page.document.querySelectorAll(".bars li")].map((li) => li.textContent),
    ["NSW$1,237,100", "WA$1,043,300", "VIC$891,800"],
  );
  assert.match(
    page.text(),
    /New South Wales fell 4\.51% in a year\. Western Australia rose 10\.46% in a year\./,
  );
  assert.match(page.text(), /CC-BY 4\.0/, "the licence asks for the source");
  page.result({ source: "ABS", metrics: [] });
  assert.match(page.text(), /No housing figures are available/);
  assert.deepEqual(page.errors, []);
  page.close();
});

test("a strategy counts only the stocks that triggered", async () => {
  const page = await mount(cards);
  const strategy = {
    id: "crowded-short-breakout",
    name: "Crowded-Short Breakout",
  };
  page.result({
    strategy,
    as_of: "2026-12-15",
    picks: [
      pick("NXT", "triggered", 85, { short_pct: 14.02, pivot: 11.17 }),
      pick("BMN", "triggered", 84, { close: 3.1, pivot: 3.4 }),
      pick("SRL", "setup", 68),
    ],
  });
  assert.match(page.text(), /2 stocks in this answer triggered on 15 Dec 2026/);
  assert.match(page.text(), /NXT14\.02% shortover \$11\.17 ?85/);
  assert.match(page.text(), /BMN.*under \$3\.40/);
  assert.doesNotMatch(page.text(), /SRL/);
  page.result({ strategy, picks: [pick("SRL", "setup", 68)] });
  assert.match(page.text(), /None triggered\. The closest, by rank:.*SRL/);
  assert.match(page.text(), /Not financial advice/);
  assert.deepEqual(page.errors, []);
  page.close();
});

test("an error helps where the reader can and hides the rest", async () => {
  const page = await mount(cards, { capabilities: {} });
  const failed = (text) =>
    page.result(undefined, {
      isError: true,
      content: [{ type: "text", text }],
    });
  failed("no ASX stock found with code ZZZ — check the ticker");
  assert.match(
    page.text(),
    /No answer this time.*No ASX stock found with code ZZZ/,
  );
  failed("could not look up BHP: dial tcp 10.0.0.3:5432: refused");
  assert.match(page.text(), /The data service did not reply/);
  assert.doesNotMatch(page.text(), /10\.0\.0\.3/);
  // Text from a tool is never markup.
  page.result({ ...history, name: "<img src=x onerror=alert(1)>" });
  assert.equal(page.document.querySelector("img"), null);
  assert.equal(button(page, "Open the chart"), undefined, "no host, no link");
  assert.deepEqual(page.errors, []);
  page.close();
});

test("the ranking opens on five stocks and keeps its filter", async () => {
  const page = await mount(overview);
  const stocks = Array.from({ length: 20 }, (_, i) => ({
    rank: i + 1,
    code: "AA" + String.fromCharCode(65 + i),
    name: "Company " + (i + 1),
    industry: "Materials",
    percent_shorted: 20 - i,
  }));
  page.result({ period: "1M", count: 20, stocks });
  const rows = () => page.document.querySelectorAll("#rows tr").length;
  assert.equal(rows(), 5);
  const query = page.document.getElementById("query");
  query.value = "company 1";
  query.dispatchEvent(new page.window.Event("input"));
  assert.equal(rows(), 11);
  query.value = "";
  query.dispatchEvent(new page.window.Event("input"));
  button(page, "Show all 20").click();
  assert.equal(rows(), 20);
  assert.match(page.document.querySelector("#rows tr").textContent, /^1AAA/);
  assert.deepEqual(page.errors, []);
  page.close();
});
