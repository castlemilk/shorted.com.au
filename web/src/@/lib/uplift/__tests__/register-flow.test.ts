import { PLS_DISCLOSED, registerHolders, upliftRegisterFlow as data } from "~/@/mocks/fixtures/uplift-register-flow";
import { interWidth } from "~/@/mocks/inter-widths";
import { PAD, PAD_PAIR, type FlowLayout } from "../flow-layout";
import { countOnce, drawRegister, pickIn, registerFlow, stakesOf, sumOf, type RegisterColumn, type RegisterHolder, type RegisterPicks } from "../register-flow";

const PAIRS: RegisterColumn[][] = [["kind", "key"], ["key", "move"], ["move", "age"]];
const draw = (picks: RegisterPicks = {}, width = 868, columns?: RegisterColumn[], from = data) => drawRegister(from, picks, { width, ruler: interWidth, columns });
const one = (over: Partial<RegisterHolder>): RegisterHolder => ({ ...registerHolders[0]!, ...over });
const flowOf = (holders: RegisterHolder[], sum = holders.reduce((total, { votingPowerPct }) => total + votingPowerPct, 0)) =>
  registerFlow("XYZ", "Xyz", holders, "2026-12-31", sum);

describe("counting each interest once", () => {
  it("counts a group's largest figure, and says whom the others are counted with", () => {
    expect(data.stakes.filter(({ countedWith }) => countedWith).map(({ name, countedWith }) => [name, countedWith])).toEqual([
      ["Mitsubishi UFJ", "First Sentier"],
      ["Morgan Stanley", "First Sentier"],
    ]);
    expect(data.total).toBeCloseTo(PLS_DISCLOSED, 2);
  });
  it("counts two holders with one figure on one day as one, the investor before the bank", () => {
    const bank = one({ holderKey: "a-bank", institutionSlug: "a-bank", kind: "bank_broker" });
    const fund = one({ holderKey: "z-fund", institutionSlug: "z-fund", kind: "active_manager" });
    expect([...countOnce([bank, fund])]).toEqual([[bank, fund]]);
    expect(countOnce([bank, { ...fund, eventDate: "2026-10-30" }]).size).toBe(0);
  });
  it("draws nothing that would disagree with the register's own sum", () => {
    expect(registerFlow("PLS", "PLS Group", registerHolders, "2026-12-31", 87.3)).toBeNull();
    expect(flowOf([])).toBeNull();
  });
});

it("reads what each notice did, and how old it is", () => {
  const at = (name: string) => data.stakes.find((stake) => stake.name === name)!;
  expect([at("AustralianSuper").move, at("State Street").move, at("Northern Trust").move]).toEqual(["added", "cut", "passed"]);
  expect([at("JPMorgan").age, at("BlackRock").age, at("Vanguard").age]).toEqual(["quarter", "year", "two"]);
  const [still] = flowOf([one({ previousPct: 13.13, announcedOn: "2023-01-10" })])!.stakes;
  expect([still!.move, still!.age]).toEqual(["stated", "older"]);
});

it("carries every counted vote through every column", () => {
  const { boxes } = draw();
  for (const at of [0, 1, 2, 3]) {
    expect(boxes.filter((box) => box.column === at && !box.aside).reduce((sum, { value }) => sum + value, 0)).toBeCloseTo(data.total, 6);
  }
  expect(boxes.filter(({ broken }) => broken).map(({ name }) => name)).toEqual(["Mitsubishi UFJ", "Morgan Stanley", "1 to 2 years ago"]);
});

it("keeps one stake short, and folds the smallest of many into one line", () => {
  const alone = drawRegister(flowOf([one({})])!, {}, { width: 868, ruler: interWidth });
  expect(alone.height).toBeLessThan(120);
  const many = flowOf(Array.from({ length: 22 }, (_, i) => one({ holderKey: `h${i}`, institutionSlug: "", holderName: `Holder ${i}`, votingPowerPct: 5 + i / 10 })))!;
  const column = drawRegister(many, {}, { width: 868, ruler: interWidth }).boxes.filter((box) => box.column === 1);
  expect(column).toHaveLength(15);
  expect(column.at(-1)!.name).toBe("8 smaller holders");
  expect(column.reduce((sum, { value }) => sum + value, 0)).toBeCloseTo(many.total, 6);
});

it("drops what no longer goes with the newest choice", () => {
  const picks = pickIn(data, { kind: "super_fund", key: "australiansuper" }, "kind", "index_manager");
  expect(picks).toEqual({ kind: "index_manager", key: undefined });
  expect(sumOf(stakesOf(data, picks))).toBeCloseTo(24.41, 2);
  expect(pickIn(data, picks, "kind", "index_manager").kind).toBeUndefined();
});

describe("words fit their boxes", () => {
  const LONG = flowOf(
    registerHolders.map((holder, i) => ({
      ...holder,
      kind: ["sovereign_public", "unclassified", "private_equity", "corporate"][i % 4]!,
      holderName: ["Commonwealth Superannuation Corporation", "Dimensional Fund Advisors LP and its associates", "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW"][i % 3]!,
    })),
    PLS_DISCLOSED,
  )!;
  const check = ({ boxes, width, height }: FlowLayout, pair: boolean) => {
    const pad = pair ? PAD_PAIR : PAD;
    for (const box of boxes) {
      const room = box.width - pad.left - pad.right;
      const widest = Math.max(...box.lines.map((line) => interWidth(line)), interWidth(box.figure));
      expect([box.name, widest <= room]).toEqual([box.name, true]);
      if (box.inline && box.figure) expect(interWidth(box.name) + 12 + interWidth(box.figure)).toBeLessThanOrEqual(room);
      expect(box.height).toBeGreaterThanOrEqual((box.inline ? 1 : box.lines.length + (box.figure ? 1 : 0)) * 18 + 12);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
  };
  it.each([["real", data], ["very long", LONG]] as const)("with %s names, whatever is chosen", (_, from) => {
    const first = from.stakes[0]!;
    for (const picks of [{}, { kind: first.kind }, { key: first.key }, { move: "added" }, { age: "two" }] as RegisterPicks[]) {
      for (const width of [720, 868, 1100]) check(draw(picks, width, undefined, from), false);
      for (const width of [288, 328, 358, 398, 700]) for (const columns of PAIRS) check(draw(picks, width, columns, from), true);
    }
  });
});
