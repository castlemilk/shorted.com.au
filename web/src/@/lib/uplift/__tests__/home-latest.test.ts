import { asxHeadline, cleanHeadline, latestRows, type LatestItem } from "../home-latest";

const TODAY = "2026-12-31";
const item = (kind: LatestItem["kind"], day: string, title: string, more: Partial<LatestItem> = {}): LatestItem => ({
  key: `${kind} ${title}`,
  kind,
  day,
  title,
  href: "/x",
  from: kind,
  ...more,
});
const ranked = new Set(["LYC", "WTC", "BMN"]);
const titles = (items: LatestItem[], count: number) =>
  latestRows(items, ranked, TODAY, count).map(({ title }) => title);

test("a company has one story, its newest", () => {
  const news = [
    item("News", "2026-12-28", "Lynas, older", { code: "LYC" }),
    item("News", "2026-12-30", "Lynas, newest", { code: "LYC" }),
  ];
  expect(titles(news, 6)).toEqual(["Lynas, newest"]);
});

test("a busy news day leaves room for the site's own work, and the days run down", () => {
  const news = Array.from({ length: 20 }, (_, i) => item("News", TODAY, `News ${i}`, { code: `N${i}` }));
  const own = [
    item("Articles", "2026-12-24", "Five themes"),
    item("Articles", "2026-12-20", "Older article"),
    item("Articles", "2026-12-25", "Newest article"),
    item("Reports", "2026-12-25", "Week 52"),
    item("Reports", "2026-12-18", "Week 51"),
  ];
  expect(titles([...own, ...news], 6)).toEqual(["News 0", "News 1", "News 2", "Newest article", "Week 52", "Five themes"]);
  // Beside the questions there is room for four: the articles have a tile of their own.
  expect(titles([...own, ...news], 4)).toEqual(["News 0", "News 1", "News 2", "Week 52"]);
});

test("where one kind could not be read, the others take its places", () => {
  const own = [
    item("Articles", "2026-12-24", "Five themes"),
    item("Articles", "2026-12-20", "Older article"),
    item("Articles", "2026-12-10", "Oldest article"),
    item("Reports", "2026-12-25", "Week 52"),
  ];
  expect(titles(own, 4)).toEqual(["Week 52", "Five themes", "Older article", "Oldest article"]);
  expect(titles([], 4)).toEqual([]);
});

test("a shorted company's fresh news comes before newer news of anyone; its stale news does not", () => {
  const news = [
    item("News", TODAY, "A fund's notice", { code: "AAA" }),
    item("News", TODAY, "A warrant's terms", { code: "BBB" }),
    item("News", TODAY, "No company at all"),
    item("News", "2026-12-28", "WiseTech", { code: "WTC" }),
    item("News", "2026-12-01", "Bannerman, weeks ago", { code: "BMN" }),
  ];
  expect(titles(news, 3)).toEqual(["A fund's notice", "A warrant's terms", "WiseTech"]);
});

test("a new market move and new price sensitive news keep their places; old ones do not", () => {
  const crowd = ["LYC", "WTC", "BMN"].map((code) => item("News", TODAY, code, { code }));
  const move = item("News", "2026-12-29", "BHP falls", { code: "BHP", move: true });
  const told = item("News", "2026-12-28", "Trading halt", { code: "TLX", priceSensitive: true });
  expect(titles([...crowd, move, told], 3)).toEqual(["LYC", "BHP falls", "Trading halt"]);
  const old = { ...move, day: "2026-11-06" };
  expect(titles([...crowd, old], 4)).toEqual(["LYC", "WTC", "BMN"]);
});

test("a headline leaves out what the row says beside it", () => {
  expect(cleanHeadline("How is WiseTech Global (ASX:WTC) expanding? - Kalkine Media", "Kalkine")).toBe("How is WiseTech Global expanding?");
  expect(cleanHeadline("Kalkine", "Kalkine")).toBe("Kalkine");
  expect(cleanHeadline("Short-term lift", "")).toBe("Short-term lift");
});

test("an ASX title gets its company in front", () => {
  expect(asxHeadline("Change in substantial holding", "Bannerman Energy")).toBe("Bannerman Energy: change in substantial holding");
  expect(asxHeadline("FY27 guidance", "Telix")).toBe("Telix: FY27 guidance");
  expect(asxHeadline("Quarterly Activities Report", "Boss Energy")).toBe("Boss Energy: Quarterly Activities Report");
  expect(asxHeadline("Lynas Rare Earths update", "Lynas Rare Earths")).toBe("Lynas Rare Earths update");
  expect(asxHeadline("Trading halt", undefined)).toBe("Trading halt");
});
