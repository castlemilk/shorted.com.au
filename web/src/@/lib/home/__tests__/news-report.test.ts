import { toHomeBlog } from "../blog";
import { selectNews, splitAggregatorTitle, type LooseNewsArticle } from "../news";
import {
  buildLeadPanel,
  identifyLead,
  toHomeReport,
  toReportRows,
  type ReportMoverInput,
} from "../report";

function article(
  id: string,
  code: string,
  publishedAt: string | null,
  extra: Partial<LooseNewsArticle> = {},
): LooseNewsArticle {
  return {
    id,
    headline: `Headline ${id}`,
    url: `https://example.com/${id}`,
    source: "stockhead",
    publishedAt,
    stockCode: code,
    ...extra,
  };
}

describe("selectNews", () => {
  const ranking = new Set(["AAA", "BBB"]);

  it("prefers stocks in the ranking, fills with the newest of the rest, and lists newest first", () => {
    const news = selectNews(
      [
        article("1", "ZZZ", "2026-12-18T01:00:00Z"),
        article("2", "AAA", "2026-12-16T01:00:00Z"),
        article("3", "YYY", "2026-12-17T01:00:00Z"),
        article("4", "BBB", "2026-12-15T01:00:00Z"),
        article("5", "XXX", "2026-12-10T01:00:00Z"),
      ],
      ranking,
      { limit: 3 },
    );
    expect(news.map((n) => n.id)).toEqual(["1", "2", "4"]);
    expect(news.map((n) => n.inRanking)).toEqual([false, true, true]);
    expect(news[0]).toMatchObject({ source: "Stockhead", date: "2026-12-18" });
  });

  it("answers [] for no articles and drops unsafe links, duplicates and empty sources", () => {
    expect(selectNews([], ranking)).toEqual([]);
    expect(selectNews(null, ranking)).toEqual([]);
    const news = selectNews(
      [
        article("1", "AAA", null, { url: "javascript:alert(1)" }),
        article("2", "NEW", null, { source: "" }),
        article("3", "AAA", null, { url: "https://example.com/2" }),
      ],
      ranking,
    );
    expect(news).toHaveLength(1);
    // "NEW" is an English word, not a code; no source and no date stay null.
    expect(news[0]).toMatchObject({ id: "2", code: null, source: null, date: null });
  });

  it("takes a Google News title's publisher as the source", () => {
    expect(splitAggregatorTitle("AUB sells Tysers - Stocks Down Under", "googlenews")).toEqual({
      title: "AUB sells Tysers",
      publisher: "Stocks Down Under",
    });
    expect(splitAggregatorTitle("Up - and away", "stockhead").publisher).toBeNull();
  });
});

describe("weekly report lead", () => {
  const riser: ReportMoverInput = {
    code: "WTC",
    name: "WISETECH GLOBAL LIMITED",
    currentPct: 16.38,
    previousPct: 10.93,
    change: 5.45,
    significance: 9,
  };
  const faller: ReportMoverInput = {
    code: "PLS",
    name: "PILBARA MINERALS LIMITED",
    currentPct: 8,
    previousPct: 10,
    change: -2,
    significance: 4,
  };

  it("leads with the top mover the headline or summary names, by code or by name", () => {
    expect(
      identifyLead({ headline: "WTC detonates: 16.38% short", summary: "" }, [riser], [faller]),
    ).toMatchObject({ kind: "riser", mover: { code: "WTC" } });
    expect(
      identifyLead({ headline: "Shorts retreat", summary: "Pilbara Minerals led the falls." }, [riser], [faller]),
    ).toMatchObject({ kind: "faller", mover: { code: "PLS" } });
  });

  it("has no lead when the text names no top mover", () => {
    expect(
      identifyLead({ headline: "Shorting broadened sharply", summary: "289 risers versus 72 fallers." }, [riser], [faller]),
    ).toBeNull();
    // A lower-case word that spells the code is not a mention.
    expect(identifyLead({ headline: "pls note", summary: "" }, [], [faller])).toBeNull();
    expect(identifyLead({ headline: "WTC", summary: "" }, [], [])).toBeNull();
  });

  it("builds the block, leaving out counts the report does not have", () => {
    const weekly = {
      slug: "2026-W50",
      headline: "WTC detonates",
      summary: "WTC surged [ref-1] from 10.93% .",
      reportDate: "2026-12-07",
    };
    expect(toHomeReport(weekly, { riserCount: 289, fallerCount: 72 })).toMatchObject({
      label: "Weekly report, 2026-W50",
      href: "/reports/weekly/10-most-shorted-asx-stocks-week-50-2026",
      summary: "WTC surged from 10.93%.",
      counts: { more: 289, less: 72 },
      lead: null,
    });
    expect(toHomeReport(weekly, { riserCount: 0, fallerCount: 0 })?.counts).toBeNull();
    expect(toHomeReport({ ...weekly, reportDate: "" }, null)).toBeNull();
    expect(toReportRows(weekly, { ...weekly, slug: "2026-11", reportDate: "2026-11-30" }).map((r) => r.meta)).toEqual([
      "Weekly · Week 50, 2026",
      "Monthly · November 2026",
    ]);
  });

  it("puts price, short interest and volume on one axis, with the reports since", () => {
    const panel = buildLeadPanel(
      { mover: riser, kind: "riser" },
      true,
      "2026-12-07",
      [
        { date: "2026-12-07", value: 16.38 },
        { date: "2026-12-08", value: 15.63 },
        { date: "2026-12-11", value: 15.2 },
      ],
      [
        { date: "2026-12-08", close: 80, volume: 1000 },
        { date: "2026-12-09", close: 0, volume: 0 },
        { date: "2026-12-12", close: 82, volume: null },
      ],
    )!;
    expect(panel.dates).toEqual(["2026-12-07", "2026-12-08", "2026-12-11", "2026-12-12"]);
    expect(panel.price).toEqual([null, 80, null, 82]);
    expect(panel.short).toEqual([16.38, 15.63, 15.2, null]);
    expect(panel.volume).toEqual([null, 1000, null, null]);
    expect(panel.since).toEqual({
      first: { date: "2026-12-08", si: 15.63 },
      latest: { date: "2026-12-11", si: 15.2 },
    });
    expect(panel.mover).toEqual({ kind: "riser", from: 10.93, to: 16.38, change: 5.45, enteredTop10: true });
    expect(buildLeadPanel({ mover: riser, kind: "riser" }, false, "2026-12-07", [], [])).toBeNull();
  });
});

describe("toHomeBlog", () => {
  it("keeps the newest three readable posts", () => {
    expect(
      toHomeBlog([
        { slug: "a", title: "A", date: "2026-11-10" },
        { slug: "b", title: "", date: "2026-11-09" },
        { slug: "c", title: "C", date: "2026-11-08T22:00:00Z" },
        { slug: "d", title: "D", date: "not a date" },
        { slug: "e", title: "E", date: "2026-11-01" },
        { slug: "f", title: "F", date: "2026-10-01" },
      ]),
    ).toEqual([
      { title: "A", href: "/blog/a", date: "2026-11-10" },
      { title: "C", href: "/blog/c", date: "2026-11-09" },
      { title: "E", href: "/blog/e", date: "2026-11-01" },
    ]);
  });
});
