import { PLS_FY25, PLS_FY26, annual, fundamentalsOf, upliftStatementYears } from "~/@/mocks/fixtures/uplift-statement-flow";
import { interWidth } from "~/@/mocks/inter-widths";
import { PAD, PAD_PAIR } from "../flow-layout";
import { DOWN, amount, drawDown, drawStatement, statementHeadline, statementYear, statementYears, type StatementYear } from "../statement-flow";

const year = (period: Parameters<typeof statementYear>[0]) => statementYear(period)!;
const graphs = ({ steps, pooled }: StatementYear) => (steps ? [steps, pooled] : [pooled]);
const names = ({ steps, pooled }: StatementYear) => (steps ?? pooled).columns.map((nodes) => nodes.map(({ name, figure }) => `${name} ${figure}`));
/** What runs into a name is what runs out of it, and both are its own amount. */
const balances = (made: StatementYear) => {
  for (const { columns, links } of graphs(made)) columns.forEach((nodes, at) =>
    nodes.forEach(({ id, name, value }) => {
      const sum = (side: typeof links) => side.reduce((total, one) => total + one.value, 0);
      const [come, out] = [links.filter((one) => one.gap === at - 1 && one.to === id), links.filter((one) => one.gap === at && one.from === id)];
      for (const side of [come, out]) if (side.length > 0) expect([name, Math.round(sum(side) / 1e4)]).toEqual([name, Math.round(value / 1e4)]);
      expect(come.length + out.length).toBeGreaterThan(0);
    }),
  );
};

it("follows a year with a profit step by step", () => {
  const made = year(PLS_FY26);
  expect(names(made)).toEqual([
    ["Revenue $1.93B"],
    ["Gross profit $881M", "Cost of sales $1.05B"],
    ["Other items $433M", "Operating profit $446M", "Running costs $435M"],
    ["Before interest, tax $879M"],
    ["Net profit $526M", "Tax $268M", "Interest $85M"],
  ]);
  balances(made);
  expect(statementHeadline("PLS", made)).toBe("PLS kept 27 cents of every dollar of sales");
});

it("turns a year with a loss around: the loss fills the gap on the left", () => {
  const made = year(PLS_FY25);
  expect(names(made)).toEqual([
    ["Revenue $769M", "Tax credit $25M", "Loss for the year $196M"],
    ["All it cost $990M"],
    ["Cost of sales $437M", "Running costs $354M", "Other items $124M", "Interest $75M"],
  ]);
  balances(made);
  expect(statementHeadline("PLS", made)).toBe("PLS spent $1.25 for every dollar of sales");
});

it.each([
  ["no gross profit", { revenue: 100, operatingIncome: 30, ebit: 30, pretaxIncome: 28, taxProvision: 8, netIncome: 20 }],
  ["other items that take", { revenue: 100, grossProfit: 60, operatingIncome: 30, ebit: 22, pretaxIncome: 20, taxProvision: 6, netIncome: 14 }],
  ["only a pre-tax profit after sales", { revenue: 100, operatingIncome: 30, pretaxIncome: 28, taxProvision: 8, netIncome: 20 }],
  ["interest earned", { revenue: 100, grossProfit: 60, operatingIncome: 30, ebit: 30, pretaxIncome: 33, taxProvision: 9, netIncome: 24 }],
  ["a tax credit on a profit", { revenue: 100, grossProfit: 60, operatingIncome: 30, ebit: 30, pretaxIncome: 28, taxProvision: -2, netIncome: 30 }],
  ["a share for other owners", { revenue: 100, grossProfit: 60, operatingIncome: 30, ebit: 30, pretaxIncome: 28, taxProvision: 8, netIncome: 15 }],
  ["costs larger than its sales, and a sale that saves the year", { revenue: 10, grossProfit: 4, operatingIncome: -40, ebit: 60, pretaxIncome: 58, taxProvision: 3, netIncome: 55 }],
  ["hardly any sales", { revenue: 0.02, operatingIncome: -9, ebit: -9, pretaxIncome: -9.1, taxProvision: 0, netIncome: -9.1 }],
])("balances a year with %s", (_, lines) => balances(year(annual(2026, lines))));

it("says it plainly when the sentence would not fit", () => {
  const say = (lines: Parameters<typeof annual>[1]) => statementHeadline("XYZ", year(annual(2026, { operatingIncome: 1, pretaxIncome: lines.netIncome, taxProvision: 0, ...lines })));
  expect(say({ revenue: 10, netIncome: 55 })).toMatch(/made more than it sold/);
  expect(say({ revenue: 1000, netIncome: 2 })).toBe("XYZ kept less than a cent of every dollar of sales");
  expect(say({ revenue: 1, netIncome: -400 })).toBe("XYZ spent 401 times what it sold");
});

it("draws nothing it cannot follow: no sales, no profit line, or a bank", () => {
  expect(statementYear(annual(2026, { netIncome: -5, operatingIncome: -5, pretaxIncome: -5 }))).toBeNull();
  expect(statementYear(annual(2026, { revenue: 5, netIncome: 1 }))).toBeNull();
  expect(statementYears(fundamentalsOf([PLS_FY26], true))).toEqual([]);
  expect(statementYears(null)).toEqual([]);
});

it("keeps the last four years, oldest first, and only annual ones", () => {
  const periods = [2021, 2022, 2023, 2024, 2025, 2026].map((fiscalYear) => ({ ...PLS_FY26, fiscalYear, periodEnd: `${fiscalYear}-06-30` }));
  expect(statementYears(fundamentalsOf([...periods, { ...PLS_FY26, periodType: "half" }])).map(({ label }) => label)).toEqual(["FY23", "FY24", "FY25", "FY26"]);
  expect(upliftStatementYears.map(({ label }) => label)).toEqual(["FY25", "FY26"]);
});

it("writes money in the company's currency", () => {
  expect([amount(1.93e9, "AUD"), amount(880.7e6, "USD"), amount(-4.2e6, "GBP"), amount(310e3, "PGK")]).toEqual(["$1.93B", "US$881M", "−£4.2M", "310K"]);
});

it("leaves the steps for the three columns where a row of names has no room on a phone", () => {
  const every = year(annual(2026, { revenue: 1000, grossProfit: 800, operatingIncome: 500, ebit: 400, pretaxIncome: 300, taxProvision: 90, netIncome: 180 }, "NZD"));
  expect(every.steps).not.toBeNull();
  expect(drawDown(every, { width: 288, ruler: interWidth })).toBeNull();
  expect(drawDown(every, { width: 390, ruler: interWidth })).not.toBeNull();
  expect(drawDown(year(PLS_FY25), { width: 390, ruler: interWidth })).toBeNull();
});

describe("words fit", () => {
  const YEARS: [string, StatementYear][] = [
    ["a profit", year(PLS_FY26)],
    ["a loss", year(PLS_FY25)],
    ["another currency", year({ ...PLS_FY26, currency: "PGK" })],
    ["every line", year(annual(2026, { revenue: 1000, grossProfit: 800, operatingIncome: 500, ebit: 400, pretaxIncome: 300, taxProvision: 90, netIncome: 180 }, "NZD"))],
    ["every line the wrong way", year(annual(2026, { revenue: 10, grossProfit: -5, operatingIncome: -200, ebit: -180, pretaxIncome: -170, taxProvision: -12, netIncome: -160 }, "PGK"))],
  ];
  it.each(YEARS)("across the page, in a year with %s", (_, from) => {
    for (const width of [288, 328, 358, 398, 700, 720, 800, 960, 1232]) {
      const pair = width < 720;
      for (const box of drawStatement(from, { width, ruler: interWidth, pair }).boxes) {
        const pad = pair ? PAD_PAIR : PAD;
        const room = box.width - pad.left - pad.right;
        expect([width, box.name, Math.max(...box.lines.map((line) => interWidth(line)), interWidth(box.figure)) <= room]).toEqual([width, box.name, true]);
        expect(box.lines.join("")).not.toContain("…");
        expect(box.height).toBeGreaterThanOrEqual((box.inline ? 1 : box.lines.length + 1) * 18 + 12);
      }
    }
  });
  it.each(YEARS.slice(0, 1))("down a phone, in a year with %s", (_, from) => {
    for (const width of [288, 328, 358, 398, 700]) {
      const { marks } = drawDown(from, { width, ruler: interWidth })!;
      for (const mark of marks) {
        expect([width, mark.lines, Math.max(...mark.lines.map((line) => interWidth(line)), interWidth(mark.figure)) <= mark.width - DOWN.pad * 2 + 0.01]).toEqual([width, mark.lines, true]);
        expect([width, mark.lines, mark.x + Math.max(mark.width, mark.thick) <= width + 0.5]).toEqual([width, mark.lines, true]);
        expect(mark.lines.join("")).not.toMatch(/…|-/);
        // No name or bar touches the one beside it.
        for (const other of marks.filter((one) => one.bar === mark.bar && one.x > mark.x)) {
          expect(other.x - mark.x - Math.max(mark.width, mark.thick)).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
});
