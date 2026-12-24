/** @jest-environment node */
import { evaluateFlag, type FlaggrFlag, type FlagVisitor } from "../evaluate";
import shared from "./cases.json";

const visitors = shared.visitors as Record<string, FlagVisitor>;
const flag = (parts: object): FlaggrFlag => ({
  key: "a-flag",
  enabled: true,
  defaultValue: false,
  ...parts,
});

describe("evaluateFlag", () => {
  it.each(shared.cases)("$name", ({ flag: parts, on, ...expected }) => {
    const answers = Object.entries(visitors).map(
      ([name, visitor]) => [name, evaluateFlag(parts ? flag(parts) : null, visitor)] as const,
    );
    expect(answers.filter(([, { value }]) => value).map(([name]) => name)).toEqual(on);
    if (expected.reason) {
      expect(new Set(answers.map(([, { reason }]) => reason))).toEqual(new Set([expected.reason]));
    }
  });

  it("answers the fallback only when the flag gives it nothing to go by", () => {
    expect(evaluateFlag(undefined, {}, true)).toEqual({ value: true, reason: "missing" });
    expect(evaluateFlag({ key: "a-flag", enabled: true }, {}, true).value).toBe(true);
    expect(evaluateFlag(flag({}), {}, true).value).toBe(false);
  });

  // The buckets of @flaggr/evaluator 0.3.0: its hashString of "a-flag:rollout:<key>", mod 100.
  it("puts a person in the share Flaggr would", () => {
    const share = (rolloutPercentage: number) => flag({ targeting: [{ value: true, rolloutPercentage }] });
    const bucket = (userId: string) => {
      for (let n = 1; n <= 100; n++) if (evaluateFlag(share(n), { userId }).value) return n - 1;
      return 100;
    };
    expect([bucket("user-1"), bucket("user-2"), bucket("u-ben"), bucket("é😀")]).toEqual([26, 25, 92, 70]);
  });

  it("lets the targeting key, when given, decide the share", () => {
    const half = flag({ targeting: [{ value: true, rolloutPercentage: 50 }] });
    const alone = evaluateFlag(half, { targetingKey: "k1" });
    expect(evaluateFlag(half, { targetingKey: "k1", userId: "u9", email: "z@example.com" })).toEqual(alone);
  });
});
