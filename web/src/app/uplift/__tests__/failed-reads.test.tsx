/**
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";

/**
 * What the pages say when the data service does not answer. Each of these once stated something
 * untrue: today as the date of an ASIC report, no company under a letter, no holder on the
 * register, or a count of nothing.
 */
jest.mock("~/styles/uplift/markets.css", () => ({}));
jest.mock("~/styles/uplift/tools2.css", () => ({}));
jest.mock("~/styles/uplift/reading.css", () => ({}));
const mockBail = jest.fn();
jest.mock("~/app/actions/config", () => ({ bailOnEmptyRender: () => mockBail() as unknown }));
jest.mock("~/app/actions/getBattlegrounds", () => ({
  getBattlegrounds: () => Promise.reject(new Error("unavailable")),
}));
jest.mock("~/app/pulse/divergence/page", () => ({ metadata: {} }));
jest.mock("~/app/pulse/digest/page", () => ({ metadata: {} }));
jest.mock("~/app/pulse/page", () => ({ metadata: {} }));
jest.mock("~/app/directory/[letter]/page", () => ({ generateMetadata: jest.fn() }));
jest.mock("~/app/ownership/holders/page", () => ({ metadata: {} }));
jest.mock("~/@/components/pulse/digest-subscribe-strip", () => ({ DigestSubscribeStrip: () => null }));
jest.mock("~/app/pulse/pulse-community-strip", () => ({ PulseCommunityStrip: () => null }));
jest.mock("~/@/components/ownership/workspace/method-disclosure", () => ({ MethodDisclosure: () => null }));
jest.mock("~/@/components/ownership/holders/holder-browser", () => ({ HolderBrowser: () => "the browser" }));
jest.mock("~/@/components/ownership/holders/holder-connections-map", () => ({ HolderConnectionsMap: () => null }));
jest.mock("~/@/components/ownership/workspace/inspectors/holder-inspector", () => ({ HolderInspector: () => null }));
jest.mock("~/@/components/uplift/people/bench", () => ({ Bench: ({ children }: { children: unknown }) => children }));
jest.mock("~/app/actions/ownershipHolders", () => ({
  loadHolders: () => Promise.resolve({ ok: false, holders: [] }),
  loadHolderConnections: jest.fn(),
  resolveHolderInspector: jest.fn(),
}));
jest.mock("~/app/ownership/changes/page", () => ({ metadata: {} }));
jest.mock("~/app/ownership/changes/changes-data", () => ({
  NOTICE_FEED_PARAMS: [],
  changesPage: () =>
    Promise.resolve({ options: [], defaults: {}, defaultDates: [], comparison: {}, feed: {}, holders: [], failed: true }),
}));
jest.mock("~/app/actions/ownershipExplorer", () => ({ loadNoticeFeed: jest.fn() }));
jest.mock("~/app/actions/ownershipFunds", () => ({}));
jest.mock("~/@/components/ownership/funds/changes-inspector", () => ({ ChangesInspector: () => null }));
jest.mock("~/@/components/ownership/funds/fund-changes-table", () => ({ FundChangesTable: () => "the funds" }));
jest.mock("~/@/components/ownership/notice-feed-explorer", () => ({ NoticeFeedExplorer: () => null }));
jest.mock("~/@/components/ownership/funds/url-tabs", () => ({
  UrlTabs: ({ tabs }: { tabs: { panel: unknown }[] }) => tabs[0]!.panel,
}));
jest.mock("~/styles/uplift/list-pages.css", () => ({}));
jest.mock("~/app/screener/page", () => ({ metadata: {} }));
// What the edge answers when there are no reports: plain JSON, without the empty list.
jest.mock("~/app/actions/getTopShorts", () => ({ getTopShortsData: () => Promise.resolve({}) }));
jest.mock("~/@/components/uplift/screener/screener", () => ({
  Screener: ({ children }: { children: unknown }) => children,
}));
jest.mock("~/styles/uplift/places.css", () => ({}));
jest.mock("~/app/housing/[state]/council/[slug]/page", () => ({ generateMetadata: jest.fn() }));
jest.mock("~/app/housing/[state]/council/[slug]/load-council", () => ({ loadCouncil: () => Promise.resolve(null) }));
jest.mock("~/@/components/housing/council/council-client", () => ({ CouncilHubMap: () => null }));
const mockStocks = jest.fn();
jest.mock("~/app/directory/directory-data", () => ({ getDirectoryStocks: () => mockStocks() as unknown }));
const mockNow = () => new Date().toISOString();
jest.mock("~/app/pulse/divergence/load-divergence", () => ({
  loadDivergence: () =>
    Promise.resolve({
      rows: [],
      counts: { total: 0, bullishDivergence: 0, squeezeFuel: 0, bearishAlignment: 0 },
      shortAsOf: mockNow().slice(0, 10),
      noticesAsOf: null,
    }),
}));
jest.mock("~/app/pulse/digest/load-digest", () => ({
  loadDigest: () =>
    Promise.resolve({
      digest: { asOfDate: mockNow().slice(0, 10), topBuilders: [], topCovering: [], topSqueeze: [], topSectors: [], markdownSummary: "" },
      squeezeTop: [],
      raisingsTop: [],
      lastUpdated: mockNow(),
    }),
}));
jest.mock("~/app/pulse/load-pulse", () => ({
  loadPulse: () =>
    Promise.resolve({
      topData: { lastUpdated: mockNow(), movers: { biggestGainers: [], biggestLosers: [], mostVolatile: [] } },
      battlegrounds: [],
      industries: [],
      marketMoves: [],
    }),
}));

const text = () => document.body.textContent ?? "";
const today = new Date().toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });
beforeEach(() => mockBail.mockClear());

test.each([
  ["pulse", () => import("../(pages)/pulse/page")],
  ["digest", () => import("../(pages)/pulse/digest/page")],
  ["divergence", () => import("../(pages)/pulse/divergence/page")],
])("%s never gives today as the date of an ASIC report", async (_name, page) => {
  render(await (await page()).default());
  expect(text()).not.toMatch(/as of|, latest/i);
  expect(text()).not.toContain(today);
});

test("the digest says that its lists did not load, not nothing under their headings", async () => {
  render(await (await import("../(pages)/pulse/digest/page")).default());
  expect(screen.getAllByText(/These figures did not load/)).toHaveLength(3);
});

test("divergence says that the signals did not load, not that there are 0", async () => {
  render(await (await import("../(pages)/pulse/divergence/page")).default());
  expect(screen.getByRole("status")).toHaveTextContent("The signals did not load");
  expect(text()).not.toMatch(/Matched stocks|No matching signals/);
});

test("a directory letter is not empty because the list did not load", async () => {
  const { default: Page } = await import("../(pages)/directory/[letter]/page");
  const params = Promise.resolve({ letter: "b" });
  mockStocks.mockResolvedValue([]);
  const { unmount } = render(await Page({ params }));
  expect(text()).toContain("The list of companies did not load");
  expect(text()).not.toMatch(/0 companies|No stocks/);
  expect(mockBail).toHaveBeenCalled();
  unmount();
  mockBail.mockClear();
  mockStocks.mockResolvedValue([{ code: "BHP", name: "BHP Group", shortPercent: 1.6, logoUrl: null, industry: null }]);
  render(await Page({ params }));
  expect(text()).toContain("1 company starting with “B”");
  expect(mockBail).not.toHaveBeenCalled();
});

test("the holders page says that the register was not read, not that no holder matches", async () => {
  render(await (await import("../(pages)/ownership/holders/page")).default());
  expect(screen.getByRole("status")).toHaveTextContent("The holders could not be read just now");
  expect(text()).not.toContain("the browser");
});

test("the changes page says that the funds were not read, not that a fund needs two dates", async () => {
  render(await (await import("../(pages)/ownership/changes/page")).default());
  expect(screen.getByRole("status")).toHaveTextContent("The funds could not be read just now");
  expect(text()).not.toContain("the funds");
});

test("the screener opens when the answer has no reports in it", async () => {
  const { default: Page } = await import("../(pages)/screener/page");
  await act(async () => {
    render(Page());
    await Promise.resolve();
  });
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ASX short interest screener");
  expect(text()).not.toContain("highest reported short interest");
});

test("a council that did not load says so under a heading, with a way back", async () => {
  const { default: Page } = await import("../(pages)/housing/[state]/council/[slug]/page");
  render(await Page({ params: Promise.resolve({ state: "vic", slug: "wyndham" }) }));
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  expect(text()).toContain("This council did not load");
  expect(screen.getByRole("link", { name: "Councils" })).toHaveAttribute("href", "/housing/vic/council");
});
