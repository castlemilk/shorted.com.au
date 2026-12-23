import type { FlaggrFlag, FlaggrSnapshot } from "../flaggr";
import {
  decideUiVariant,
  decisionNeedsIdentity,
  parseUiPreview,
  upliftFlagIn,
} from "../ui-uplift";

function snapshot(flag?: Partial<FlaggrFlag>): FlaggrSnapshot {
  const flags: Record<string, FlaggrFlag> = { other: { key: "other", enabled: true, defaultValue: true } };
  if (flag) {
    flags["web-ui-uplift"] = { key: "web-ui-uplift", enabled: true, defaultValue: false, overrides: [], targeting: [], ...flag };
  }
  return { flags, etag: null, fetchedAt: 0 };
}

const configured = { configured: true };

describe("decideUiVariant", () => {
  it("the kill switch wins over everything, previews included", () => {
    for (const preview of ["uplift", "classic", null] as const) {
      expect(
        decideUiVariant({
          ...configured,
          snapshot: snapshot({ enabled: false, defaultValue: true }),
          preview,
          identity: { userId: "u1" },
        }),
      ).toEqual({ variant: "classic", reason: "kill-switch" });
    }
  });

  it("a preview decides when the flag is not switched off", () => {
    expect(decideUiVariant({ ...configured, snapshot: snapshot({}), preview: "uplift" })).toEqual({
      variant: "uplift",
      reason: "preview",
    });
    expect(
      decideUiVariant({ ...configured, snapshot: snapshot({ defaultValue: true }), preview: "classic" }),
    ).toEqual({ variant: "classic", reason: "preview" });
  });

  it("previews work without Flaggr, so local dev and preview deployments can use ?ui=uplift", () => {
    expect(decideUiVariant({ configured: false, snapshot: null, preview: "uplift" })).toEqual({
      variant: "uplift",
      reason: "preview",
    });
    expect(decideUiVariant({ ...configured, snapshot: null, preview: "uplift" })).toEqual({
      variant: "uplift",
      reason: "preview",
    });
  });

  it("is classic when Flaggr is unconfigured, unavailable, or lacks the flag", () => {
    expect(decideUiVariant({ configured: false, snapshot: null, preview: null })).toEqual({
      variant: "classic",
      reason: "unconfigured",
    });
    expect(decideUiVariant({ ...configured, snapshot: null, preview: null })).toEqual({
      variant: "classic",
      reason: "unavailable",
    });
    expect(decideUiVariant({ ...configured, snapshot: snapshot(), preview: null })).toEqual({
      variant: "classic",
      reason: "flag-missing",
    });
  });

  it("evaluates the flag with the user id as the targeting key", () => {
    const snap = snapshot({ overrides: [{ identifiers: ["user-123"], value: true }] });
    expect(
      decideUiVariant({ ...configured, snapshot: snap, preview: null, identity: { userId: "user-123", email: "x@y.z" } }),
    ).toEqual({ variant: "uplift", reason: "flag" });
    expect(decideUiVariant({ ...configured, snapshot: snap, preview: null, identity: { userId: "user-9" } })).toEqual({
      variant: "classic",
      reason: "flag",
    });
    expect(decideUiVariant({ ...configured, snapshot: snap, preview: null })).toEqual({
      variant: "classic",
      reason: "flag",
    });
  });

  it("targets by email, lower-cased and trimmed, when that is what the override names", () => {
    const snap = snapshot({ overrides: [{ identifiers: ["ben@shorted.com.au"], value: true }] });
    expect(
      decideUiVariant({ ...configured, snapshot: snap, preview: null, identity: { email: " Ben@Shorted.com.au " } }),
    ).toEqual({ variant: "uplift", reason: "flag" });
    expect(
      decideUiVariant({
        ...configured,
        snapshot: snap,
        preview: null,
        identity: { userId: "user-1", email: "ben@shorted.com.au" },
      }).variant,
    ).toBe("uplift");
  });

  it("uses the email as the targeting key when there is no user id", () => {
    const snap = snapshot({
      targeting: [{ conditions: [{ property: "targetingKey", operator: "equals", value: "a@b.c" }], value: true }],
    });
    expect(decideUiVariant({ ...configured, snapshot: snap, preview: null, identity: { email: "a@b.c" } }).variant).toBe(
      "uplift",
    );
  });

  it("an everyone-on flag serves the uplift to anonymous visitors", () => {
    expect(decideUiVariant({ ...configured, snapshot: snapshot({ defaultValue: true }), preview: null })).toEqual({
      variant: "uplift",
      reason: "flag",
    });
  });
});

describe("decisionNeedsIdentity", () => {
  it("only when the flag would be evaluated", () => {
    expect(decisionNeedsIdentity({ configured: true, snapshot: snapshot({}), preview: null })).toBe(true);
    expect(decisionNeedsIdentity({ configured: true, snapshot: snapshot({}), preview: "uplift" })).toBe(false);
    expect(decisionNeedsIdentity({ configured: true, snapshot: snapshot({ enabled: false }), preview: null })).toBe(false);
    expect(decisionNeedsIdentity({ configured: true, snapshot: snapshot(), preview: null })).toBe(false);
    expect(decisionNeedsIdentity({ configured: true, snapshot: null, preview: null })).toBe(false);
    expect(decisionNeedsIdentity({ configured: false, snapshot: snapshot({}), preview: null })).toBe(false);
  });
});

describe("helpers", () => {
  it("parseUiPreview accepts only the two looks", () => {
    expect(parseUiPreview("uplift")).toBe("uplift");
    expect(parseUiPreview("classic")).toBe("classic");
    expect(parseUiPreview("reset")).toBeNull();
    expect(parseUiPreview("")).toBeNull();
    expect(parseUiPreview(undefined)).toBeNull();
  });

  it("upliftFlagIn finds only the uplift flag", () => {
    expect(upliftFlagIn(null)).toBeNull();
    expect(upliftFlagIn(snapshot())).toBeNull();
    expect(upliftFlagIn(snapshot({}))?.key).toBe("web-ui-uplift");
  });
});
