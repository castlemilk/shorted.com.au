import { act, renderHook } from "@testing-library/react";
import { useShortBacktest } from "./use-short-backtest";

let query = "";
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(query) }));
jest.mock("~/@/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ attemptUse: () => true, usage: null }),
}));

const writeText = jest.fn().mockResolvedValue(undefined);
beforeEach(() => {
  global.fetch = jest.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

const open = (search: string) => {
  query = search;
  return renderHook(() => useShortBacktest()).result;
};

it("shares every setting, so that the link opens the same test", async () => {
  const first = open("code=BOE&rule=short_surge_20d&threshold=3.5&hold=45&lag=5&bps=50");
  act(() => first.current.setCooldownSessions(60));
  await act(() => first.current.copyShareLink());
  const link = new URL(writeText.mock.calls.at(-1)[0] as string);
  const second = open(link.search);
  const settings = (of: typeof first) => {
    const { activeCode, rule, threshold, holdSessions, cooldownSessions, lagSessions, roundTripBps } = of.current;
    return { activeCode, rule, threshold, holdSessions, cooldownSessions, lagSessions, roundTripBps };
  };
  expect(settings(second)).toEqual(settings(first));
  expect(second.current.cooldownSessions).toBe(60);
});

it("holds a level from a link to the range of its own rule", () => {
  expect(open("rule=short_surge_20d&threshold=30").current.threshold).toBe(8);
  expect(open("rule=cross_above_pct&threshold=0.5").current.threshold).toBe(1);
  expect(open("rule=cross_above_pct&threshold=28").current.threshold).toBe(25);
});

it("ignores a wait that is not one of the choices", () => {
  expect(open("wait=7").current.cooldownSessions).toBe(30);
});
