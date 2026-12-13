import {
  consumeFeatureUse,
  getFeatureUsage,
  METERED_FEATURES,
  resetUsageMeterForTests,
} from "../usage-meter";

describe("usage-meter progressive 3-stage funnel", () => {
  beforeEach(() => {
    resetUsageMeterForTests();
  });

  it("lets anonymous visitors try a feature N times, then gates to sign-in", () => {
    const now = 1_700_000_000_000;
    expect(getFeatureUsage("tear_sheet_export", "anonymous", now)).toMatchObject({
      used: 0,
      limit: METERED_FEATURES.tear_sheet_export.anonymousLimit,
      remaining: 2,
      allowed: true,
      gate: "none",
    });

    // Use 1
    const u1 = consumeFeatureUse("tear_sheet_export", "anonymous", now);
    expect(u1.allowed).toBe(true);
    expect(u1.used).toBe(1);
    expect(u1.remaining).toBe(1);

    // Use 2 (final free anonymous use)
    const u2 = consumeFeatureUse("tear_sheet_export", "anonymous", now + 1000);
    expect(u2.allowed).toBe(true);
    expect(u2.used).toBe(2);
    expect(u2.remaining).toBe(0);

    // Use 3 -> blocked with signin gate
    const u3 = consumeFeatureUse("tear_sheet_export", "anonymous", now + 2000);
    expect(u3.allowed).toBe(false);
    expect(u3.gate).toBe("signin");
    expect(u3.used).toBe(2);
  });

  it("grants a fresh free-account bucket upon sign-in, then gates to premium", () => {
    const now = 1_700_000_000_000;

    // Exhaust anonymous screener_export (limit 1)
    expect(consumeFeatureUse("screener_export", "anonymous", now).allowed).toBe(true);
    expect(consumeFeatureUse("screener_export", "anonymous", now + 10).gate).toBe("signin");

    // Signing in immediately unlocks the fresh free-account bucket (limit 3)
    const afterSignIn = getFeatureUsage("screener_export", "free", now + 20);
    expect(afterSignIn.allowed).toBe(true);
    expect(afterSignIn.used).toBe(0);
    expect(afterSignIn.remaining).toBe(3);

    expect(consumeFeatureUse("screener_export", "free", now + 30).allowed).toBe(true);
    expect(consumeFeatureUse("screener_export", "free", now + 40).allowed).toBe(true);
    expect(consumeFeatureUse("screener_export", "free", now + 50).allowed).toBe(true);

    // 4th free-account export -> blocked with premium gate
    const blocked = consumeFeatureUse("screener_export", "free", now + 60);
    expect(blocked.allowed).toBe(false);
    expect(blocked.gate).toBe("premium");
  });

  it("keeps premium unlimited and never blocks", () => {
    const now = 1_700_000_000_000;
    const state = consumeFeatureUse("screener_export", "premium", now);
    expect(state.allowed).toBe(true);
    expect(state.isUnlimited).toBe(true);
    expect(state.gate).toBe("none");
  });

  it("expires uses older than 30 days automatically", () => {
    const day0 = 1_700_000_000_000;
    const day31 = day0 + 31 * 24 * 60 * 60 * 1000;

    expect(consumeFeatureUse("screener_export", "anonymous", day0).allowed).toBe(true);
    expect(consumeFeatureUse("screener_export", "anonymous", day0 + 100).allowed).toBe(false);

    // 31 days later, rolling window resets
    const refreshed = getFeatureUsage("screener_export", "anonymous", day31);
    expect(refreshed.allowed).toBe(true);
    expect(refreshed.used).toBe(0);
    expect(refreshed.remaining).toBe(1);
  });
});
