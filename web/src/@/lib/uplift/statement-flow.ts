import type { StockFundamentals, StockFundamentalsPeriod } from "~/app/actions/getStockFundamentals";
import { layoutFlow, wrap, type FlowLayout, type FlowLink, type FlowNode, type Ruler } from "./flow-layout";

/**
 * One year of a company's accounts as a flow: what came in, what each cost took and what was
 * left. Every amount is the company's, or the difference between two of them, so that what runs
 * into a name is always what runs out of it.
 */

/** On the way to profit, spent, added from outside sales, kept, and the part of a loss nothing paid for. */
export const STATEMENT_KINDS = ["way", "added", "kept", "spent", "loss"] as const;
export type StatementKind = (typeof STATEMENT_KINDS)[number];
const YEARS = 4;
/** Less than this share of sales is rounding. */
const ROUNDING = 0.0005;

interface Graph {
  columns: FlowNode[][];
  links: FlowLink[];
}
export interface StatementYear {
  /** "FY26". */
  label: string;
  periodEnd: string;
  currency: string;
  revenue: number;
  profit: number;
  /** From one profit to the next. Null in a year where a step leaves nothing, as with a loss. */
  steps: Graph | null;
  /** What came in against what went out: true of any year. */
  pooled: Graph;
  /** The same amounts as lines: a cost is negative. */
  lines: { id: string; name: string; amount: number }[];
}

const SIGNS: Readonly<Record<string, string>> = { AUD: "$", USD: "US$", NZD: "NZ$", CAD: "C$", SGD: "S$", GBP: "£", EUR: "€" };
/** `$1.93B`, `US$881M`, `310K`. */
export function amount(value: number, currency: string, billions = 2): string {
  const size = Math.abs(value);
  // A currency without a sign of its own is named under the chart.
  const sign = SIGNS[currency] ?? "";
  const [by, unit] = size >= 999.5e6 ? [1e9, "B"] : size >= 999.5e3 ? [1e6, "M"] : [1e3, "K"];
  const scaled = size / by;
  const digits = unit === "B" ? billions : scaled < 9.95 ? 1 : 0;
  return `${value < 0 ? "−" : ""}${sign}${scaled.toFixed(digits)}${unit}`;
}

interface Cost {
  id: string;
  name: string;
  value: number;
  /** What it is called when it adds instead. */
  gain: string;
}

/** The profits a company reports between its sales and its net profit, and what stands between them. */
function readYear(period: StockFundamentalsPeriod) {
  const { revenue, netIncome, grossProfit, operatingIncome, ebit, taxProvision } = period;
  if (revenue === null || revenue <= 0 || netIncome === null) return null;
  const pretax = period.pretaxIncome ?? (taxProvision === null ? null : netIncome + taxProvision);
  if (pretax === null || (operatingIncome === null && ebit === null && grossProfit === null)) return null;

  const costs: Cost[] = [];
  const levels: { id: string; name: string; value: number }[] = [];
  let at = revenue;
  const step = (id: string, name: string, value: number | null, cost: Omit<Cost, "value">) => {
    // A profit that is the same as the one before it says nothing new.
    if (value === null || Math.abs(at - value) <= revenue * ROUNDING) return;
    costs.push({ ...cost, value: at - value });
    levels.push({ id, name, value });
    at = value;
  };
  step("gross", "Gross profit", grossProfit, { id: "sales", name: "Cost of sales", gain: "Added to sales" });
  step("operating", "Operating profit", operatingIncome, { id: "running", name: grossProfit === null ? "All running costs" : "Running costs", gain: "Other income" });
  const hasOperating = operatingIncome !== null;
  step("before", "Before interest, tax", ebit, { id: "other", name: hasOperating ? "Other items" : "Running costs", gain: "Other items" });
  const interest: Omit<Cost, "value"> = { id: "interest", name: ebit === null ? "Interest and other" : "Interest", gain: ebit === null ? "Other items" : "Interest earned" };
  costs.push({ ...interest, value: at - pretax });
  const tax = taxProvision ?? pretax - netIncome;
  costs.push({ id: "tax", name: "Tax", gain: "Tax credit", value: tax });
  costs.push({ id: "after", name: "After tax items", gain: "After tax items", value: pretax - tax - netIncome });
  return { revenue, netIncome, levels, costs: costs.filter(({ value }) => Math.abs(value) > revenue * ROUNDING) };
}

const linkOf = (gap: number, from: string, to: string, kind: StatementKind, shade: readonly [number, number], value: number): FlowLink => ({ gap, from, to, kind, shade, value });
const SPENT = [100, 0] as const;
const ADDED = [0, 100] as const;

/** A year's flow. Null where the company does not report enough to follow its sales to its profit. */
export function statementYear(period: StockFundamentalsPeriod): StatementYear | null {
  const read = readYear(period);
  if (!read) return null;
  const { revenue, netIncome, levels, costs } = read;
  const { currency } = period;
  const node = (id: string, name: string, value: number, kind: StatementKind): FlowNode => ({ id, name, value, figure: amount(value, currency), count: 1, kind });
  const cost = (id: string) => costs.find((one) => one.id === id);
  const shared = {
    label: `FY${String(period.fiscalYear ?? Number(period.periodEnd.slice(0, 4))).slice(-2)}`,
    periodEnd: period.periodEnd,
    currency,
    revenue,
    profit: netIncome,
    lines: [
      { id: "revenue", name: "Revenue", amount: revenue },
      ...costs.map(({ id, name, gain, value }) => ({ id, name: value > 0 ? name : gain, amount: -value })),
      { id: "net", name: netIncome < 0 ? "Loss for the year" : "Net profit", amount: netIncome },
    ],
  };

  const stepped = (): Graph | null => {
    // Only what comes from outside sales may add.
    const tail = ["interest", "tax", "after"];
    const leaves = netIncome > 0 && levels.length > 0 && levels.every(({ value }) => value > 0);
    if (!leaves || !costs.every(({ id, value }) => value > 0 || id === "other")) return null;
    const columns: FlowNode[][] = [[node("revenue", "Revenue", revenue, "way")]];
    const links: FlowLink[] = [];
    const dim = 80 / (levels.length + 1);
    let from = "revenue";
    levels.forEach((level, gap) => {
      const between = cost(["sales", "running", "other"][["gross", "operating", "before"].indexOf(level.id)]!);
      const change = between?.value ?? 0;
      const before = gap > 0 ? levels[gap - 1]!.value : revenue;
      const through = Math.min(before, level.value);
      if (change < 0) {
        columns[gap]!.unshift(node(between!.id, between!.gain, -change, "added"));
        links.push(linkOf(gap, between!.id, level.id, "added", ADDED, -change));
      }
      links.push(linkOf(gap, from, level.id, "way", [gap * dim, (gap + 1) * dim], through));
      const next = [node(level.id, level.name, level.value, "way")];
      if (change > 0) {
        next.push(node(between!.id, between!.name, change, "spent"));
        links.push(linkOf(gap, from, between!.id, "spent", SPENT, change));
      }
      columns.push(next);
      from = level.id;
    });
    const gap = levels.length;
    const last = [node("net", "Net profit", netIncome, "kept")];
    links.push(linkOf(gap, from, "net", "kept", SPENT, netIncome));
    for (const one of costs.filter(({ id }) => tail.includes(id)).sort((a, b) => b.value - a.value)) {
      last.push(node(one.id, one.name, one.value, "spent"));
      links.push(linkOf(gap, from, one.id, "spent", SPENT, one.value));
    }
    columns.push(last);
    return { columns, links };
  };

  // A loss stands with what came in, as the part that nothing paid for.
  const came = [node("revenue", "Revenue", revenue, "way"), ...costs.filter(({ value }) => value < 0).map(({ id, gain, value }) => node(id, gain, -value, "added"))];
  if (netIncome < 0) came.push(node("net", "Loss for the year", -netIncome, "loss"));
  const went = costs.filter(({ value }) => value > 0).map(({ id, name, value }) => node(id, name, value, "spent"));
  if (netIncome > 0) went.unshift(node("net", "Net profit", netIncome, "kept"));
  const all = came.reduce((sum, { value }) => sum + value, 0);
  const pooled: Graph = {
    columns: [came, [node("all", netIncome < 0 ? "All it cost" : "All that came in", all, "way")], went],
    links: [
      ...came.map(({ id, kind, value }) => linkOf(0, id, "all", kind as StatementKind, kind === "way" ? [0, 50] : ADDED, value)),
      ...went.map(({ id, kind, value }) => linkOf(1, "all", id, kind as StatementKind, SPENT, value)),
    ],
  };
  return { ...shared, steps: stepped(), pooled };
}

/**
 * The last four years that can be drawn, oldest first. None for a bank or an insurer: interest is
 * its business and not a cost after it, so these lines would not mean what they say.
 */
export function statementYears(fundamentals: StockFundamentals | null): StatementYear[] {
  if (!fundamentals || fundamentals.quality?.isFinancial) return [];
  const seen = new Set<string>();
  return fundamentals.periods
    .filter(({ periodType }) => periodType === "annual")
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))
    .flatMap((period) => {
      const year = statementYear(period);
      if (!year || seen.has(year.label)) return [];
      seen.add(year.label);
      return [year];
    })
    .slice(0, YEARS)
    .reverse();
}

/** What the year comes to, in cents of a dollar of sales. */
export function statementHeadline(company: string, { revenue, profit }: StatementYear): string {
  if (profit > revenue) return `${company} made more than it sold, from outside its sales`;
  if (profit >= 0) {
    const cents = Math.round((profit / revenue) * 100);
    return cents < 1 ? `${company} kept less than a cent of every dollar of sales` : `${company} kept ${cents} ${cents === 1 ? "cent" : "cents"} of every dollar of sales`;
  }
  const spent = (revenue - profit) / revenue;
  return spent >= 10
    ? `${company} spent ${Math.round(spent).toLocaleString("en-AU")} times what it sold`
    : `${company} spent $${Math.max(1.01, spent).toFixed(2)} for every dollar of sales`;
}

/** Across the page: five columns where there is room for them, and three down to the narrowest phone. */
export function drawStatement({ steps, pooled, currency }: StatementYear, { width, ruler, pair }: { width: number; ruler: Ruler; pair?: boolean }): FlowLayout {
  const { columns: full, links } = pair ? pooled : (steps ?? pooled);
  // Three columns of a 320px phone hold `$1.9B` and not `NZ$1.93B`. The currency is named under the chart.
  const short = (value: number) => amount(value, currency, 1).replace(/^[A-Z]+(?=\$)/, "");
  const columns = pair && width < 340 ? full.map((nodes) => nodes.map((node) => ({ ...node, figure: short(node.value) }))) : full;
  const bend = !pair ? undefined : width < 340 ? 14 : 24;
  return layoutFlow(columns, links, { width, ruler, kinds: STATEMENT_KINDS, pair, bend, height: pair ? 420 : steps ? 470 : 320, spare: 120, widest: 210 });
}

/** A name on a phone: its words, the bar under them as wide as its amount, and where they stand. */
export interface DownMark {
  key: string;
  kind: string;
  lines: string[];
  figure: string;
  x: number;
  /** The top of the words, and of the bar. */
  y: number;
  bar: number;
  /** The width of the words' box, and of the bar. */
  width: number;
  thick: number;
}
export interface DownLayout {
  width: number;
  height: number;
  marks: DownMark[];
  streams: { key: string; kind: string; shade: readonly [number, number]; from: number; to: number; path: string }[];
}

export const DOWN = { pad: 8, line: 18, top: 4, bar: 10, fall: 58, gap: 8 };

/**
 * A year that goes step by step, from the top of a phone to the bottom, where five columns have no
 * room side by side. Null without steps, or where a row of names has no room even so.
 */
export function drawDown({ steps }: StatementYear, { width, ruler }: { width: number; ruler: Ruler }): DownLayout | null {
  if (!steps) return null;
  const { columns, links } = steps;
  // Names take a second line only in a row that has no room for them on one.
  const words = columns.map((nodes) => {
    const wordsIn = (room: number) =>
      nodes.map(({ name, figure }) => {
        const lines = wrap(name, room, ruler);
        return { lines, wide: Math.max(ruler(figure.replace(/\d/g, "0")), ...lines.map((line) => ruler(line))) + DOWN.pad * 2 };
      });
    const taken = (row: ReturnType<typeof wordsIn>) => row.reduce((sum, { wide }) => sum + wide + DOWN.gap, -DOWN.gap);
    return [400, 110, 96, 84, 72].map(wordsIn).find((row) => taken(row) <= width);
  });
  if (!words.every((row) => row !== undefined)) return null;
  const taken = (k: number) =>
    Math.max(...columns.map((nodes, row) => nodes.reduce((sum, { value }, i) => sum + Math.max(words[row]![i]!.wide, value * k) + DOWN.gap, -DOWN.gap)));
  let [low, high] = [0, width / Math.max(...columns.flat().map(({ value }) => value))];
  for (let i = 0; i < 50; i++) {
    const middle = (low + high) / 2;
    if (taken(middle) > width) high = middle;
    else low = middle;
  }
  const scale = low;

  const marks: DownMark[] = [];
  const at = new Map<string, DownMark & { out: number; come: number }>();
  let y = 0;
  columns.forEach((nodes, row) => {
    const rowWords = words[row]!;
    const wides = nodes.map(({ value }, i) => Math.max(rowWords[i]!.wide, value * scale));
    const spare = (width - wides.reduce((sum, one) => sum + one, 0)) / Math.max(1, nodes.length - 1);
    const apart = Math.max(Math.min(DOWN.gap, spare), Math.min(36, spare));
    const tall = Math.max(...rowWords.map(({ lines }) => lines.length + 1)) * DOWN.line + DOWN.top * 2;
    let x = 0;
    nodes.forEach((node, i) => {
      const { lines, wide } = rowWords[i]!;
      const own = (lines.length + 1) * DOWN.line + DOWN.top * 2;
      const mark = { key: `${row}|${node.id}`, kind: node.kind ?? "way", lines, figure: node.figure, x, y: y + tall - own, bar: y + tall, width: wide, thick: Math.max(3, node.value * scale), out: 0, come: 0 };
      marks.push(mark);
      at.set(mark.key, mark);
      x += wides[i]! + apart;
    });
    y += tall + DOWN.bar + DOWN.fall;
  });

  const placed = links.map((link) => ({ link, from: at.get(`${link.gap}|${link.from}`)!, to: at.get(`${link.gap + 1}|${link.to}`)!, a: 0, b: 0 }));
  for (const mark of at.values()) {
    for (const [side, end, far] of [
      [placed.filter(({ from }) => from === mark), "a", "to"],
      [placed.filter(({ to }) => to === mark), "b", "from"],
    ] as const) {
      let x = mark.x;
      for (const one of [...side].sort((p, q) => p[far].x - q[far].x)) {
        one[end] = x;
        x += one.link.value * scale;
      }
    }
  }
  const n = (value: number) => value.toFixed(1);
  return {
    width,
    height: y - DOWN.fall,
    marks,
    streams: placed.map(({ link, from, to, a, b }) => {
      const wide = Math.max(link.value * scale, 1.2);
      const [top, end] = [from.bar + DOWN.bar - 1, to.bar + 1];
      const middle = (top + end) / 2;
      return {
        key: `${from.key}>${to.key}`,
        kind: link.kind,
        shade: link.shade,
        from: top,
        to: end,
        path: `M${n(a)} ${n(top)}C${n(a)} ${n(middle)} ${n(b)} ${n(middle)} ${n(b)} ${n(end)}H${n(b + wide)}C${n(b + wide)} ${n(middle)} ${n(a + wide)} ${n(middle)} ${n(a + wide)} ${n(top)}Z`,
      };
    }),
  };
}
