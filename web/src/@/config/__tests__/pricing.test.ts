/**
 * Prices are stated in ONE place: ~/@/config/pricing.
 *
 * History: /docs/api once quoted "$29/mo" while /roadmap said "$20/mo" and
 * Stripe charged neither — each surface carried its own literal copy. A page
 * that quotes a price nobody charges sets an expectation the checkout breaks.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
  PLANS,
  PRICING_CURRENCY,
  PRICING_INTERVAL,
  formatPrice,
  planPricePerMonth,
} from "../pricing";
import { CHECKOUT_PLAN_CONFIG } from "~/lib/stripe-plans";

const WEB_SRC = join(__dirname, "../../..");

/**
 * Files allowed to contain a literal "$N/mo". Keep this list short — the only
 * legitimate reason is copy describing a PAST price as history.
 */
const ALLOWED = new Set([
  "@/config/pricing.ts",
  // Changelog entry recording the price at launch.
  "app/metrics/metrics-client.tsx",
  "app/uplift/(pages)/metrics/page.tsx",
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === "gen" || name === "__tests__" || name === "node_modules"
        ? []
        : sourceFiles(path);
    }
    return /\.(tsx?|mdx)$/.test(name) && !/\.(test|spec|stories)\./.test(name)
      ? [path]
      : [];
  });
}

/** Source with comments stripped, so explanatory notes don't count as copy. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("pricing config", () => {
  it("is what checkout validates the Stripe price against", () => {
    expect(CHECKOUT_PLAN_CONFIG.premium.expectedUnitAmount).toBe(
      PLANS.premium.amountCents,
    );
    expect(CHECKOUT_PLAN_CONFIG.api_access.expectedUnitAmount).toBe(
      PLANS.apiAccess.amountCents,
    );
    for (const plan of Object.values(CHECKOUT_PLAN_CONFIG)) {
      expect(plan.expectedCurrency).toBe(PRICING_CURRENCY);
      expect(plan.expectedInterval).toBe(PRICING_INTERVAL);
    }
  });

  it("formats prices for display", () => {
    expect(formatPrice(400)).toBe("$4");
    expect(formatPrice(450)).toBe("$4.50");
    expect(planPricePerMonth("free")).toBe("$0");
    expect(planPricePerMonth("premium")).toBe(
      `${formatPrice(PLANS.premium.amountCents)}/mo`,
    );
  });

  it("is the only place a monthly price is written as a literal", () => {
    const offenders = sourceFiles(WEB_SRC)
      .map((file) => relative(WEB_SRC, file))
      .filter((rel) => !ALLOWED.has(rel))
      .filter((rel) =>
        /\$\d+(?:\.\d+)?\s*(?:<[^>]*>)?\s*\/\s*(?:mo|month)\b/.test(
          code(join(WEB_SRC, rel)),
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("does not link the API Access price on /docs/api to /pricing", () => {
    // /pricing is the Premium surface; an API price linked there is a dead end.
    const line = code(join(WEB_SRC, "app/docs/api/page.tsx"))
      .split("\n")
      .find((l) => l.includes('planPricePerMonth("apiAccess")'));
    expect(line).toBeDefined();
    expect(line).not.toContain('href="/pricing"');
  });
});

/**
 * The plan lists state only what a subscriber gets.
 *
 * Until 2026-12 Premium listed a "Market Pulse dashboard" (/pulse was a
 * placeholder that read "Coming soon"), "Advanced dashboard widgets" (every
 * widget was free) and "Priority support" (nothing implemented it), and the
 * home banner, the success page and the roadmap repeated them. The numbers in
 * the lists are held to the backend by
 * components/__tests__/api-key-manager-quota-contract.test.ts.
 */
describe("the paid offer", () => {
  const REMOVED = [
    /market pulse dashboard/i,
    /advanced dashboard(?:s| widgets)/i,
    /priority support/i,
    /requests per day/i,
  ];

  it("lists no feature that does not exist, in any plan", () => {
    for (const plan of Object.values(PLANS)) {
      for (const line of [plan.tagline, ...plan.features]) {
        expect(line).not.toMatch(/pulse/i);
        expect(line).not.toMatch(/priority/i);
        expect(line).not.toMatch(/advanced/i);
        expect(line).not.toMatch(/per day|a day\b/i);
        // Plain statements: no pitch words, and no dash or exclamation for effect.
        expect(line).not.toMatch(/unlock|powerful|seamless|premium-grade|exclusive|!|—/i);
      }
    }
  });

  it("does not repeat a removed item anywhere in the app's source", () => {
    const offenders = sourceFiles(WEB_SRC)
      .map((file) => relative(WEB_SRC, file))
      .filter((rel) => {
        const source = code(join(WEB_SRC, rel));
        return REMOVED.some((pattern) => pattern.test(source));
      });
    expect(offenders).toEqual([]);
  });

  it("says in the API Access list that it carries no AI chat or alerts", () => {
    // isPremiumTier excludes api_access, so the list must not leave it open.
    expect(PLANS.apiAccess.features.join("\n")).toMatch(/does not include AI chat or alerts/i);
    expect(PLANS.apiAccess.features.join("\n")).not.toMatch(/^AI chat|alerts by email/im);
  });

  it("names API Access on /pricing, where a rate-limited API caller is sent", () => {
    const pricing = code(join(WEB_SRC, "app/pricing/pricing-content.tsx"));
    expect(pricing).toContain('data-testid="pricing-api-access-note"');
    expect(pricing).toContain('href="/docs/api#authentication"');
  });
});
