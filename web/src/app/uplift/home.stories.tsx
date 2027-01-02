import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import UpliftLayout from "./layout";
import { SessionProvider } from "next-auth/react";
import localFont from "next/font/local";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { HomeQuestions } from "~/@/components/uplift/home/home-questions";
import { DayTiles } from "~/@/components/uplift/home/day-tiles";
import { HomeRanking } from "~/@/components/uplift/home/home-ranking";
import { HomeStory } from "~/@/components/uplift/home/home-story";
import { LeadTile } from "~/@/components/uplift/home/lead-tile";
import { LatestList } from "~/@/components/uplift/home/latest-list";
import { latestRows, type LatestItem } from "~/@/lib/uplift/home-latest";
import type { HomePicture } from "~/@/lib/uplift/home-pictures";
import type { Story as HomeStoryItem } from "~/@/lib/uplift/home-story";
import { readTheDay, type Day, type DayRow } from "~/@/lib/uplift/read-the-day";
import {
  UPLIFT_HOME_AS_OF,
  upliftHomeRows,
  upliftHomeStocks,
} from "~/@/mocks/fixtures/uplift-home";
import "~/styles/uplift/lists.css";
import "~/styles/uplift/home.css";
import "~/styles/uplift/landing.css";
import { figures, settled } from "./_story-frame";

/**
 * The uplift shell and the parts of its home page that need no server, on the real report of
 * 11 December 2026. The page itself (page.tsx) reads its data on the server.
 */
const wide = localFont({
  src: "../../fonts/archivo/Archivo-Latin-Wide-600.woff2",
  weight: "600",
  variable: "--font-uplift-wide",
});
const histories = new Map(upliftHomeRows.map(({ code, series }) => [code, series]));
const dayRows = upliftHomeStocks.map(({ code, name, pct }): DayRow => ({
  code,
  name,
  pct,
  series: histories.get(code) ?? { start: "", days: [], values: [] },
}));
const today = readTheDay(dayRows)!;
const facts = Object.fromEntries(
  upliftHomeRows.map(({ code, pct }) => [code, { days: Math.round(pct), dollars: pct * 1e8, price: 5 }]),
);

const lead = upliftHomeRows[0]!;
const Ranking = () => (
  <HomeRanking
    initialRows={upliftHomeRows}
    initialStocks={upliftHomeStocks}
    facts={facts}
    leaveOut={[]}
    reported={791}
    asOf={UPLIFT_HOME_AS_OF}
    lead={lead.code}
  />
);
const Top = ({ day = today }: { day?: Day | null }) => (
  <>
    <DayTiles day={day} hasLead={day !== null} />
    {day && <LeadTile row={lead} whole={day.slots.length < 2} />}
  </>
);
const Hero = () => (
  <>
    <Top />
    <Ranking />
  </>
);

const meta: Meta = {
  title: "Uplift/Home",
  parameters: { nextjs: { appDirectory: true, navigation: { pathname: "/", segments: [] } } },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <main id="content" className={`sh-home ${wide.variable}`}>
              <div className="sh-at">
                <Story />
              </div>
            </main>
          </UpliftLayout>
        </div>
      </SessionProvider>
    ),
  ],
  play: ({ canvasElement }) => settled(canvasElement.ownerDocument),
};
export default meta;
type Story = StoryObj;

/** The stills alone: the clip and the glow wait for a visitor who allows motion. */
const still = () => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (query) =>
    query.includes("prefers-reduced-motion")
      ? ({ matches: true, addEventListener: fn(), removeEventListener: fn() } as unknown as MediaQueryList)
      : real(query);
  return () => {
    window.matchMedia = real;
  };
};
/** Set before the theme provider mounts, and put back after. */
const inDark = () => {
  localStorage.setItem("theme", "dark");
  return () => localStorage.removeItem("theme");
};

/** Without the clip, which would be at another frame each time. */
const stillInDark = () => {
  const undo = [still(), inDark()];
  return () => undo.forEach((run) => run());
};

export const Light: Story = { render: () => <Hero />, beforeEach: still };
export const Dark: Story = { render: () => <Hero />, beforeEach: stillInDark };

/** Other industries: one with a still picture, and one with none. */
const industry = (slug: string, word: string, picture: HomePicture | null, codes: string): Day["slots"][number] => ({
  kind: "industry",
  industry: { slug, word, picture, codes: codes.split(" ") },
});
export const OtherIndustries: Story = {
  render: () => (
    <Top
      day={{
        headline: "Short sellers are crowded into data centres and biotech.",
        slots: [industry("ai-data-centres", "data centres", "dishes", "NXT MAQ IFT DXN"), industry("biotech", "biotech", null, "TLX CUV CSL CU6")],
      }}
    />
  ),
  beforeEach: still,
};
/** No industry stands out, so the week's biggest moves take the tiles. */
export const SpreadOut: Story = {
  render: () => <Top day={readTheDay(dayRows, [], [])} />,
  beforeEach: stillInDark,
};
export const NoReport: Story = { render: () => <Top day={null} />, beforeEach: still };

/** A row opened, and the list in the other order. */
export const OpenRow: Story = {
  render: () => <Ranking />,
  beforeEach: stillInDark,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Change" }));
    const row = canvas.getByRole("button", { name: /^Lynas Rare Earths/ });
    await userEvent.click(row);
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByRole("link", { name: "Open Lynas Rare Earths" })).toBeVisible();
    await userEvent.unhover(row);
    await settled(canvasElement.ownerDocument);
  },
};

const toTheMap: Story["play"] = async ({ canvasElement }) => {
  // Its code comes after the page's own.
  await waitFor(() => expect(canvasElement.querySelector(".sh-rm-tile")).not.toBeNull(), { timeout: 8000 });
  canvasElement.querySelector(".sh-rm")!.scrollIntoView({ block: "start" });
  await settled(canvasElement.ownerDocument);
};
export const MapLight: Story = { render: () => <Ranking />, beforeEach: still, play: toTheMap };
export const MapDark: Story = {
  render: () => <Ranking />,
  beforeEach: stillInDark,
  play: async (context) => {
    await toTheMap?.(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(canvas.getByRole("link", { name: /^Rio Tinto/ }));
    // It fades in.
    await waitFor(() => expect(canvas.getByRole("dialog", { name: "Rio Tinto" })).toBeVisible());
    await settled(context.canvasElement.ownerDocument);
  },
};

const latest: LatestItem[] = [
  { key: "1", kind: "News", day: "2026-12-30", title: "How is WiseTech Global expanding digital export certification?", href: "https://example.com/1", external: true, from: "News from Kalkine", code: "WTC" },
  { key: "2", kind: "News", day: "2026-12-30", title: "How could Lynas Rare Earths extend its feedstock strategy through Meteoric?", href: "https://example.com/2", external: true, from: "News from Kalkine", code: "LYC" },
  { key: "3", kind: "News", day: "2026-12-29", title: "Telix: change in substantial holding", href: "https://example.com/3", external: true, from: "ASX announcement", priceSensitive: true, code: "TLX" },
  { key: "4", kind: "Articles", day: "2026-12-24", title: "ASX Short Positioning Heading Into 2027: Five Crowded Themes and What Changes Next", href: "/blog/asx-short-interest-going-into-2027", from: "Article by Ben Ebsworth" },
  { key: "5", kind: "Articles", day: "2026-12-24", title: "How Shorted Verifies ASX Short Interest", href: "/blog/asx-short-interest-methodology-and-data-pipeline", from: "Guide by Ben Ebsworth" },
  { key: "6", kind: "Reports", day: "2026-12-14", title: "Lynas’s ninth week of building shorts", href: "/reports/weekly/2026-W51", from: "Weekly report" },
];
const Latest = ({ alone }: { alone?: boolean }) => (
  <>
    <LatestList
      rows={latestRows(latest, new Set(["WTC", "LYC"]), "2026-12-31", alone ? 6 : 4)}
      wide={alone}
    />
    <HomeQuestions wide={alone} />
  </>
);
/**
 * Whatever was published last. The tile is the same for each; only what is in it changes. The
 * covers' addresses have no leading slash, as Storybook has no image optimizer to ask for a size.
 */
const ANY: HomeStoryItem = {
  title: "Who lends the shares",
  href: "/features/sample",
  date: "2026-12-24",
  kind: "Analysis",
  standfirst: "Follow one parcel of borrowed shares from a super fund to a short seller and back.",
};
const LONG_TITLE = "What it means when a company’s short position climbs for nine weeks while its share price keeps rising";
export const Stories: Story = {
  render: () => (
    <>
      <HomeStory story={{ ...ANY, cover: { src: "assets/uplift/v1/atlas/port.webp" } }} />
      <HomeStory story={{ ...ANY, cover: { src: "assets/uplift/v1/atlas/suburb-900.webp", width: 500, height: 500 } }} />
      <HomeStory story={ANY} />
      <HomeStory story={{ ...ANY, title: LONG_TITLE, standfirst: undefined }} />
    </>
  ),
  beforeEach: still,
};
export const LatestLight: Story = { render: () => <Latest />, beforeEach: still };
export const LatestDark: Story = { render: () => <Latest alone />, beforeEach: stillInDark };

/** The end of the page: the links and the picture under them. */
const atTheEnd: Story["play"] = async ({ canvasElement }) => {
  const picture = canvasElement.querySelector(".sh-footer-pic");
  await expect(picture).not.toBeNull();
  picture?.scrollIntoView({ block: "end" });
  await settled(canvasElement.ownerDocument);
};
export const FooterLight: Story = { render: () => <></>, beforeEach: still, play: atTheEnd };
export const FooterDark: Story = {
  render: () => <></>,
  beforeEach: stillInDark,
  play: atTheEnd,
};
/** The links alone, which on a phone fill the screen. */
export const FooterLinks: Story = { render: () => <></>, beforeEach: still };

const openMenu =
  (name: "Products" | "Views"): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", { name });
    const panel = canvasElement.querySelector(`#${trigger.getAttribute("aria-controls")}`);
    await expect(panel).not.toBeVisible();
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    // It fades in from no opacity, which counts as not visible, and a busy machine can hold
    // back the frames that a fade needs for longer than the second that waitFor allows.
    await waitFor(() => expect(panel).toBeVisible(), { timeout: 8000 });
    await settled(canvasElement.ownerDocument);
  };
export const MenuViewsDark: Story = {
  render: () => <Hero />,
  beforeEach: stillInDark,
  play: openMenu("Views"),
};
export const MenuProductsLight: Story = { render: () => <Hero />, beforeEach: still, play: openMenu("Products") };
export const MenuCloses: Story = {
  render: () => <Hero />,
  tags: ["no-visual"],
  play: async (context) => {
    await openMenu("Views")(context);
    await userEvent.keyboard("{Escape}");
    const trigger = within(context.canvasElement).getByRole("button", { name: "Views" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toHaveFocus();
  },
};
