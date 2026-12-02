import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLANS } from "~/@/config/pricing";
import { roadmapFeatures, type RoadmapFeature } from "../roadmap-data";

/**
 * A roadmap status is a claim about the code. Until 2026-12 the roadmap showed
 * Alerts and News as planned while both were live, Pulse as shipped while
 * /pulse was a placeholder, and indicators and dashboards as Premium while
 * neither sat behind a Premium gate.
 */

const APP = join(__dirname, "../..");
const features = roadmapFeatures();

function feature(id: string): RoadmapFeature {
  const found = features.find((f) => f.id === id);
  if (!found) throw new Error(`no roadmap feature ${id}`);
  return found;
}

describe("roadmap statuses match the app", () => {
  it("shows alerts as shipped, for Premium", () => {
    expect(existsSync(join(APP, "alerts/page.tsx"))).toBe(true);
    expect(feature("alerts")).toMatchObject({ status: "done", entitlement: "premium" });
    // What the alerts do, not what they might: no price targets, no portfolio moves.
    expect(feature("alerts").description).not.toMatch(/price target|portfolio|watchlist/i);
  });

  it("shows news as shipped", () => {
    expect(existsSync(join(APP, "news/page.tsx"))).toBe(true);
    expect(feature("news").status).toBe("done");
    expect(feature("news").description).not.toMatch(/real-time/i);
  });

  it("does not show Pulse as shipped, or as part of a plan, while /pulse is a placeholder", () => {
    const pulse = readFileSync(join(APP, "pulse/pulse-content.tsx"), "utf8");
    // When the page is built this guard goes with the placeholder.
    expect(pulse).toMatch(/in development/i);
    expect(feature("market-pulse").status).not.toBe("done");
    expect(feature("market-pulse").status).not.toBe("in-progress");
    expect(feature("market-pulse").entitlement).toBeUndefined();
  });

  it("shows indicators and dashboards as shipped, and not as Premium", () => {
    for (const id of ["indicators", "advanced-dashboards"]) {
      expect(feature(id).status).toBe("done");
      expect(feature(id).entitlement).not.toBe("premium");
      expect(feature(id).description).not.toMatch(/premium/i);
    }
  });

  it("describes the plans with the plans' own words", () => {
    expect(feature("premium-plan").description).toContain(PLANS.premium.tagline);
    expect(feature("api-access-plan").description).toContain(PLANS.apiAccess.tagline);
  });

  it("marks a feature Premium only when Premium is what gates it", () => {
    // AI chat and alerts are the two premium web features
    // (services/pkg/subscription.PremiumFeatureTier), plus the plan itself.
    const premium = features.filter((f) => f.entitlement === "premium").map((f) => f.id);
    expect(premium.sort()).toEqual(["ai-chat", "alerts", "premium-plan"]);
  });

  it("repeats none of the items that were never real", () => {
    for (const f of features) {
      expect(f.description ?? "").not.toMatch(/priority support|advanced dashboards|real-time/i);
    }
  });
});
