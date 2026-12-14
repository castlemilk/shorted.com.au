import { resolveSuccessPlan } from "../success-plan";

const entitled = (tier: string) => ({ tier, hasActiveSubscription: true });
const notEntitled = (tier: string) => ({ tier, hasActiveSubscription: false });

describe("which plan the checkout success page describes", () => {
  it("describes the plan the account holds, as confirmed", () => {
    expect(resolveSuccessPlan(entitled("premium"), undefined)).toEqual({ plan: "premium", confirmed: true });
    expect(resolveSuccessPlan(entitled("pro"), undefined)).toEqual({ plan: "premium", confirmed: true });
    expect(resolveSuccessPlan(entitled("api_access"), undefined)).toEqual({ plan: "apiAccess", confirmed: true });
  });

  it("lets the subscription win over the address", () => {
    // A hand-edited link cannot show an API Access subscriber the Premium list.
    expect(resolveSuccessPlan(entitled("api_access"), "premium")).toEqual({ plan: "apiAccess", confirmed: true });
    expect(resolveSuccessPlan(entitled("premium"), "api_access")).toEqual({ plan: "premium", confirmed: true });
  });

  it("falls back to the address, unconfirmed, while the webhook is on its way", () => {
    expect(resolveSuccessPlan(notEntitled("free"), "api_access")).toEqual({ plan: "apiAccess", confirmed: false });
    expect(resolveSuccessPlan(null, "premium")).toEqual({ plan: "premium", confirmed: false });
  });

  it("never confirms a plan from the address alone", () => {
    for (const tier of ["premium", "api_access"]) {
      expect(resolveSuccessPlan(null, tier)?.confirmed).toBe(false);
      expect(resolveSuccessPlan(notEntitled(tier), tier)?.confirmed).toBe(false);
    }
  });

  it("describes no plan for anything it does not recognise", () => {
    expect(resolveSuccessPlan(null, undefined)).toBeNull();
    expect(resolveSuccessPlan(null, "enterprise")).toBeNull();
    expect(resolveSuccessPlan(null, "Premium")).toBeNull();
    expect(resolveSuccessPlan(null, ["premium", "api_access"])).toBeNull();
    expect(resolveSuccessPlan(null, "<script>")).toBeNull();
    expect(resolveSuccessPlan(notEntitled("free"), "free")).toBeNull();
    // Enterprise is not sold through checkout, so it has no list to show.
    expect(resolveSuccessPlan(entitled("enterprise"), undefined)).toBeNull();
  });
});
