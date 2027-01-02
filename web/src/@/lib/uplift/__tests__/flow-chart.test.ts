import { interWidth } from "~/@/mocks/inter-widths";
import { upliftOwnershipFlow as data } from "~/@/mocks/fixtures/uplift-ownership-flow";
import { back, choose, chosen, drawFlow, money, type Column, type DrawOptions, type Picks } from "../flow-chart";
import { PAD, PAD_PAIR, REST, fit, wrap } from "../flow-layout";
import type { FlowStake, OwnershipFlowData } from "../ownership-flow";

const KINDS = { index_manager: "Index managers", super_fund: "Super funds", bank_broker: "Banks and brokers", active_manager: "Active managers", hedge_fund: "Hedge funds" };
const draw = (picks: Picks = {}, options: Partial<DrawOptions> = {}, from = data) =>
  drawFlow(from, picks, { width: 1232, measure: "value", ruler: interWidth, kindName: (kind) => KINDS[kind], ...options });
const AUSTRALIAN_SUPER = data.holders.findIndex(({ slug }) => slug === "australiansuper");
const MATERIALS = data.industries.indexOf("Materials");

/** The longest names on the register, and some no register would hold. */
const LONG: OwnershipFlowData = {
  ...data,
  holders: data.holders.map((holder, i) => ({
    ...holder,
    name: ["Mitsubishi UFJ Financial Group", "Commonwealth Superannuation Corporation", "Dimensional Fund Advisors LP and its associates"][i % 3]!,
  })),
  industries: data.industries.map((name, i) => (i % 2 ? name : "Pharmaceuticals, Biotechnology & Life Sciences")),
  stakes: data.stakes.map(
    (stake, i) =>
      Object.assign([...stake], {
        2: ["Australian United Investment Company", "Wollongongwarrnambooltoowoomba", "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW"][i % 3],
      }) as unknown as FlowStake,
  ),
};
const PAIRS: Column[][] = [["kind", "holder"], ["holder", "industry"], ["industry", "code"]];

describe("words fit their boxes", () => {
  const check = (picks: Picks, options: Partial<DrawOptions>, from: OwnershipFlowData) => {
    const { boxes, width, height } = draw(picks, options, from);
    for (const box of boxes) {
      const pad = options.columns ? PAD_PAIR : PAD;
      const room = box.width - pad.left - pad.right;
      for (const line of box.lines) expect({ name: box.name, fits: interWidth(line) <= room }).toEqual({ name: box.name, fits: true });
      if (box.inline && box.figure) expect(interWidth(box.name) + 12 + interWidth(box.figure)).toBeLessThanOrEqual(room);
      else if (box.figure) expect(interWidth(box.figure)).toBeLessThanOrEqual(room);
      const rows = box.inline ? 1 : box.lines.length + (box.figure ? 1 : 0);
      expect(box.height).toBeGreaterThanOrEqual(rows * 18 + 12);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    // No box runs into the one below it.
    for (const at of new Set(boxes.map(({ column }) => column))) {
      const column = boxes.filter((box) => box.column === at);
      column.slice(1).forEach((box, i) => expect(box.y - (column[i]!.y + column[i]!.height)).toBeGreaterThanOrEqual(4));
    }
  };
  const choices: [string, Picks][] = [
    ["nothing", {}],
    ["a type", { kind: "bank_broker" }],
    ["a holder", { kind: "super_fund", holder: AUSTRALIAN_SUPER }],
    ["an industry", { industry: MATERIALS }],
    ["a company", { code: "BHP" }],
  ];
  const from: [string, OwnershipFlowData][] = [["real", data], ["very long", LONG]];

  describe.each(from)("with %s names", (_, names) => {
    it.each(choices)("and %s chosen", (_, picks) => {
      for (const measure of ["value", "count"] as const) {
        for (const width of [720, 768, 868, 1024, 1232]) check(picks, { width, measure }, names);
        for (const width of [288, 328, 358, 398, 700]) for (const columns of PAIRS) check(picks, { width, measure, columns }, names);
      }
    });
  });
});

it("cuts nothing from a real name and breaks no word of one, even on the narrowest phone", () => {
  for (const columns of PAIRS) {
    for (const box of draw({}, { width: 288, columns }).boxes) {
      expect(box.lines.join(" ").replace("Australian Super", "AustralianSuper")).toBe(box.name);
    }
  }
});

it("breaks a word only where no line could hold it", () => {
  expect(wrap("National Australia Bank", 120, interWidth)).toEqual(["National", "Australia Bank"]);
  expect(wrap("AustralianSuper", 100, interWidth)).toEqual(["Australian", "Super"]);
  expect(wrap("Wollongongwarrnambool", 100, interWidth).join("").replaceAll("-", "")).toBe("Wollongongwarrnambool");
  expect(fit("UBS", "$5.3B", 180, interWidth)).toEqual({ lines: ["UBS"], inline: true, height: 30 });
});

it("draws every dollar in every column, at one scale", () => {
  const { boxes } = draw();
  const total = data.stakes.reduce((sum, stake) => sum + stake[5], 0);
  for (const at of [0, 1, 2, 3]) {
    const column = boxes.filter((box) => box.column === at);
    expect(column.reduce((sum, box) => sum + box.value, 0)).toBeCloseTo(total, 3);
  }
  const scales = boxes.map((box) => box.mix.reduce((sum, { height }) => sum + height, 0) / box.value);
  for (const scale of scales) expect(scale).toBeCloseTo(scales[0]!, 6);
});

it("names eight industries and eleven companies, and folds the rest into one box that says how many", () => {
  const { boxes } = draw();
  const names = (at: number) => boxes.filter((box) => box.column === at);
  expect([names(0).length, names(1).length, names(2).length, names(3).length]).toEqual([5, 10, 9, 12]);
  expect(names(2).at(-1)).toMatchObject({ id: REST, name: `${data.industries.length - 8} other industries` });
  expect(names(3).at(-1)!.name).toBe(`${new Set(data.stakes.map(([, code]) => code)).size - 11} others`);
});

it("keeps the other types and holders in their place when one is chosen", () => {
  const { boxes, streams } = draw({ kind: "super_fund", holder: AUSTRALIAN_SUPER });
  expect(boxes.filter((box) => box.column < 2 && box.aside)).toHaveLength(4 + 9);
  expect(new Set(streams.map(({ kind }) => kind))).toEqual(new Set(["super_fund"]));
});

describe("choosing", () => {
  it("takes the type along with a holder, and lets a holder go with its type", () => {
    const picks = choose(data, {}, "holder", String(AUSTRALIAN_SUPER));
    expect(picks).toMatchObject({ kind: "super_fund", holder: AUSTRALIAN_SUPER });
    expect(choose(data, picks, "kind", "hedge_fund")).toEqual({ kind: "hedge_fund", holder: undefined });
    expect(choose(data, picks, "holder", String(AUSTRALIAN_SUPER))).toMatchObject({ kind: "super_fund", holder: undefined });
  });
  it("drops what no longer goes with the newest choice, so the chart is never empty", () => {
    const picks = { kind: "super_fund" as const, holder: AUSTRALIAN_SUPER, industry: MATERIALS, code: "EVN" };
    const next = choose(data, picks, "kind", "bank_broker");
    expect(next.kind).toBe("bank_broker");
    expect(chosen(data, next).length).toBeGreaterThan(0);
  });
  it("steps back from the company towards the type", () => {
    expect(back({ kind: "super_fund", holder: 3, code: "EVN" })).toEqual({ kind: "super_fund", holder: 3, code: undefined });
    expect(back({})).toEqual({});
  });
});

it("writes money as a person would", () => {
  expect([359_800, 999.6, 863.2, 12.4, 2.41].map(money)).toEqual(["$359.8B", "$1.0B", "$863M", "$12M", "$2.4M"]);
});
