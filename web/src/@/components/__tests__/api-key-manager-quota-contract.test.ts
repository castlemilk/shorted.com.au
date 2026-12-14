/**
 * The published rate-limit table must match what the API actually enforces.
 *
 * This test exists because it did not. Until 2026-08-23 the developer page
 * advertised anonymous 1,000/month against an enforced 500, free 2,000 against
 * an enforced 1,000, and paid per-minute "Unlimited" against a real 120/min
 * ceiling. Over-promising a quota is worse than publishing a low one.
 *
 * So this parses the Go source of truth directly rather than restating it, and it
 * looks each tier up BY NAME. A positional read would silently pick up the wrong
 * tier if the declaration order changed.
 *
 * The app's copy of the numbers is ~/@/config/plan-limits. Every published
 * surface reads that module (the key manager table, the /docs/api table, the plan
 * lists and the API Access purchase card), and this test holds the module to the
 * Go files. The purchase card is rendered here too: it once carried its own copy
 * and said "10,000 requests per day" for a plan enforced at 10,000 a month, which
 * no check of the table could see.
 */
import "@testing-library/jest-dom";
import { createElement } from "react";
import { render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  API_RATE_LIMITS,
  BROWSER_RATE_LIMITS,
  CHAT_MESSAGE_LIMITS,
  MAX_ACTIVE_ALERT_MONITORS,
  formatCount,
  type RequestLimits,
} from "~/@/config/plan-limits";
import { PLANS } from "~/@/config/pricing";

jest.mock("next-auth/react", () => ({
  useSession: () => ({
    data: { user: { id: "uid-1", email: "dev@example.com" } },
    status: "authenticated",
  }),
}));

import { SubscriptionGate } from "../docs/subscription-gate";

const REPO = join(__dirname, "../../../../../");
const CONFIG_GO = join(REPO, "services/pkg/ratelimit/config.go");
const CHAT_CONFIG_GO = join(REPO, "services/chat-service/config.go");
const SHORTS_STORE_GO = join(REPO, "services/shorts/internal/store/shorts/store.go");
const KEY_MANAGER = join(__dirname, "../api-key-manager.tsx");
const PURCHASE_CARD = join(__dirname, "../docs/subscription-gate.tsx");
const API_DOCS_PAGE = join(__dirname, "../../../app/docs/api/page.tsx");
const API_MARKDOWN = join(__dirname, "../../../../public/docs/api-markdown.md");
const MCP_MARKDOWN = join(__dirname, "../../../../public/docs/mcp-markdown.md");
const LLMS_FULL = join(__dirname, "../../../../public/llms-full.txt");

interface EnforcedTier {
  apiPerMinute: number;
  apiPerMonth: number;
  browserPerMinute: number;
  browserPerMonth: number;
}

/**
 * The enforced limits for one tier, from DefaultConfig. Read from the block that
 * starts at `"<name>": {` and ends at its closing brace, so the lookup is by name.
 */
function enforcedTier(source: string, name: string): EnforcedTier {
  const start = source.indexOf(`"${name}": {`);
  if (start === -1) throw new Error(`tier ${name} is not in DefaultConfig`);
  const end = source.indexOf("\n\t\t\t},", start);
  const block = source.slice(start, end === -1 ? undefined : end);
  const m = block.match(
    /RequestsPerMinute:\s*(\d+),\s*RequestsPerMonth:\s*(\d+),[\s\S]*?BrowserRequestsPerMinute:\s*(\d+),\s*BrowserRequestsPerMonth:\s*(\d+)/,
  );
  if (!m) throw new Error(`could not read the limits of ${name}`);
  return {
    apiPerMinute: Number(m[1]),
    apiPerMonth: Number(m[2]),
    browserPerMinute: Number(m[3]),
    browserPerMonth: Number(m[4]),
  };
}

/** Source with comments stripped, so a note that quotes an old number is not copy. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

/** The first integer a Go source assigns under `pattern` (one capture group). */
function goInt(source: string, pattern: RegExp, what: string): number {
  const m = source.match(pattern);
  if (!m?.[1]) throw new Error(`could not read ${what}`);
  return Number(m[1]);
}

/** The cells of the markdown table row whose first cell is `name`, as numbers where they are numbers. */
function markdownRow(source: string, name: string): string[] {
  const line = source
    .split("\n")
    .find((l) => l.startsWith("|") && l.split("|")[1]?.trim() === name);
  if (!line) throw new Error(`no table row named ${name}`);
  return line
    .split("|")
    .slice(2, -1)
    .map((cell) => cell.trim());
}

function apiCells(limits: RequestLimits): string[] {
  return [formatCount(limits.perMinute), formatCount(limits.perMonth)];
}

describe("published rate-limit table vs enforced config", () => {
  const go = readFileSync(CONFIG_GO, "utf8");
  const keyManager = readFileSync(KEY_MANAGER, "utf8");

  const anonymous = enforcedTier(go, "anonymous");
  const free = enforcedTier(go, "free");
  const premium = enforcedTier(go, "premium");
  const apiAccess = enforcedTier(go, "api_access");
  const enterprise = enforcedTier(go, "enterprise");

  it("enforces the anonymous numbers this app publishes", () => {
    expect(anonymous).toEqual({ apiPerMinute: 30, apiPerMonth: 500, browserPerMinute: 60, browserPerMonth: 5000 });
  });

  it("enforces the free numbers this app publishes", () => {
    expect(free).toEqual({ apiPerMinute: 60, apiPerMonth: 1000, browserPerMinute: 120, browserPerMonth: 10000 });
  });

  it("enforces the Premium API numbers: Premium is sold without the API Access plan, so its API limits are the free ones", () => {
    expect(premium.apiPerMinute).toBe(60);
    expect(premium.apiPerMonth).toBe(1000);
    // Browser access is unlimited for paid customers. 0 is the sentinel for "no limit".
    expect(premium.browserPerMinute).toBe(0);
    expect(premium.browserPerMonth).toBe(0);
  });

  it("enforces the API Access numbers the docs and key manager publish", () => {
    expect(apiAccess).toEqual({ apiPerMinute: 120, apiPerMonth: 10000, browserPerMinute: 0, browserPerMonth: 0 });
  });

  it("enforces the enterprise numbers, above API Access", () => {
    expect(enterprise.apiPerMinute).toBeGreaterThan(apiAccess.apiPerMinute);
    expect(enterprise.apiPerMonth).toBeGreaterThan(apiAccess.apiPerMonth);
  });

  it("holds the app's published limits (config/plan-limits) to the enforced ones", () => {
    const api = (tier: EnforcedTier) => ({ perMinute: tier.apiPerMinute, perMonth: tier.apiPerMonth });
    const browser = (tier: EnforcedTier) => ({ perMinute: tier.browserPerMinute, perMonth: tier.browserPerMonth });

    expect(API_RATE_LIMITS).toEqual({
      anonymous: api(anonymous),
      free: api(free),
      premium: api(premium),
      apiAccess: api(apiAccess),
      enterprise: api(enterprise),
    });
    expect(BROWSER_RATE_LIMITS).toEqual({
      anonymous: browser(anonymous),
      free: browser(free),
      premium: browser(premium),
      apiAccess: browser(apiAccess),
    });
  });

  it("writes no limit as a literal in the key manager, the /docs/api table or the purchase card", () => {
    // Each surface reads config/plan-limits. A literal is how the card drifted.
    for (const file of [KEY_MANAGER, API_DOCS_PAGE]) {
      const source = code(file);
      expect(source).toContain("~/@/config/plan-limits");
      expect(source).not.toMatch(/perMonth: "[\d,]+"/);
      expect(source).not.toMatch(/<td[^>]*>\s*[\d,]{2,}\s*<\/td>/);
    }
    const card = code(PURCHASE_CARD);
    expect(card).toContain("PLANS.apiAccess.features");
    expect(card).not.toMatch(/\d[\d,]*\s+requests/i);
    expect(card).not.toMatch(/per day/i);
  });

  it("states the enforced API Access quota on the purchase card, per month and per minute", () => {
    render(createElement(SubscriptionGate, { subscription: null, checkoutTier: "api_access" }, null));

    const list = screen.getByTestId("api-access-plan-features");
    const expected = `API tokens at ${formatCount(apiAccess.apiPerMinute)} requests a minute, ${formatCount(apiAccess.apiPerMonth)} a month`;
    expect(within(list).getByText(expected)).toBeInTheDocument();

    const card = list.closest("div")?.parentElement?.textContent ?? "";
    expect(card).not.toMatch(/per day|a day|daily/i);
    expect(card).not.toMatch(/priority support/i);
    // The card sells API Access, and says what the plan leaves out.
    expect(within(list).getByText(/does not include AI chat or alerts/i)).toBeInTheDocument();
  });

  it("states the enforced numbers in each plan's own list", () => {
    expect(PLANS.apiAccess.features[0]).toBe(
      `API tokens at ${formatCount(apiAccess.apiPerMinute)} requests a minute, ${formatCount(apiAccess.apiPerMonth)} a month`,
    );
    expect(PLANS.apiAccess.tagline).toContain(
      `${formatCount(apiAccess.apiPerMinute)} requests a minute, ${formatCount(apiAccess.apiPerMonth)} a month`,
    );
    // Premium tokens get the free API limits, and the list says those numbers.
    expect(PLANS.premium.features).toContain(
      `API tokens at ${formatCount(premium.apiPerMinute)} requests a minute, ${formatCount(premium.apiPerMonth)} a month`,
    );
    // "No request limit" is only true while paid browser access is the 0 sentinel.
    expect(premium.browserPerMinute + premium.browserPerMonth).toBe(0);
    expect(apiAccess.browserPerMinute + apiAccess.browserPerMonth).toBe(0);
    expect(PLANS.premium.features.join("\n")).toContain(
      `a free account has ${formatCount(free.browserPerMinute)} requests a minute, ${formatCount(free.browserPerMonth)} a month`,
    );
  });

  it("never publishes a quota larger than the one enforced", () => {
    // The direction of drift matters more than the exact values: under-promising is
    // survivable, over-promising is a broken contract.
    expect(API_RATE_LIMITS.premium.perMonth).toBeLessThanOrEqual(premium.apiPerMonth);
    expect(API_RATE_LIMITS.premium.perMinute).toBeLessThanOrEqual(premium.apiPerMinute);
    expect(API_RATE_LIMITS.apiAccess.perMonth).toBeLessThanOrEqual(apiAccess.apiPerMonth);
    expect(API_RATE_LIMITS.apiAccess.perMinute).toBeLessThanOrEqual(apiAccess.apiPerMinute);
  });

  it("publishes the enforced numbers in the static docs an agent reads", () => {
    const apiMarkdown = readFileSync(API_MARKDOWN, "utf8");
    expect(markdownRow(apiMarkdown, "premium").slice(0, 2)).toEqual(apiCells(API_RATE_LIMITS.premium));
    expect(markdownRow(apiMarkdown, "api_access").slice(0, 2)).toEqual(apiCells(API_RATE_LIMITS.apiAccess));
    expect(markdownRow(apiMarkdown, "free").slice(0, 2)).toEqual(apiCells(API_RATE_LIMITS.free));

    const mcpMarkdown = readFileSync(MCP_MARKDOWN, "utf8");
    expect(markdownRow(mcpMarkdown, "Signed in, Premium")).toEqual(apiCells(API_RATE_LIMITS.premium));
    expect(markdownRow(mcpMarkdown, "Signed in, API Access")).toEqual(apiCells(API_RATE_LIMITS.apiAccess));

    const llmsFull = readFileSync(LLMS_FULL, "utf8");
    expect(markdownRow(llmsFull, "Free and Premium (authenticated)")).toEqual(apiCells(API_RATE_LIMITS.premium));
    expect(markdownRow(llmsFull, "API Access")).toEqual(apiCells(API_RATE_LIMITS.apiAccess));
  });
});

describe("published Premium limits vs enforced config", () => {
  it("publishes the chat service's own send limits", () => {
    const chat = readFileSync(CHAT_CONFIG_GO, "utf8");
    expect(CHAT_MESSAGE_LIMITS.perDay).toBe(goInt(chat, /ChatSendsPerDay:\s*(\d+),/, "ChatSendsPerDay"));
    expect(CHAT_MESSAGE_LIMITS.perThirtyDays).toBe(goInt(chat, /ChatSendsPerMonth:\s*(\d+),/, "ChatSendsPerMonth"));
    // "in any 30 days" is the chat service's month window.
    expect(readFileSync(join(REPO, "services/chat-service/chat_limits.go"), "utf8")).toMatch(
      /monthWindow\s*=\s*30 \* 24 \* time\.Hour/,
    );
    expect(PLANS.premium.features).toContain(
      `AI chat: up to ${CHAT_MESSAGE_LIMITS.perDay} messages in any 24 hours and ${CHAT_MESSAGE_LIMITS.perThirtyDays} in any 30 days`,
    );
  });

  it("publishes the web proxy's send limits, which are the same numbers", () => {
    const guards = readFileSync(join(__dirname, "../../lib/chat-server-guards.ts"), "utf8");
    expect(goInt(guards, /DEFAULT_SENDS_PER_DAY = (\d+);/, "DEFAULT_SENDS_PER_DAY")).toBe(CHAT_MESSAGE_LIMITS.perDay);
    expect(goInt(guards, /DEFAULT_SENDS_PER_MONTH = (\d+);/, "DEFAULT_SENDS_PER_MONTH")).toBe(
      CHAT_MESSAGE_LIMITS.perThirtyDays,
    );
  });

  it("publishes the store's cap on active alert monitors", () => {
    const store = readFileSync(SHORTS_STORE_GO, "utf8");
    expect(MAX_ACTIVE_ALERT_MONITORS).toBe(
      goInt(store, /const MaxActiveAlertMonitors = (\d+)/, "MaxActiveAlertMonitors"),
    );
    expect(PLANS.premium.features.join("\n")).toContain(`up to ${MAX_ACTIVE_ALERT_MONITORS} active monitors`);
  });
});
