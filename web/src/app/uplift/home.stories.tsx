import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import UpliftLayout from "./layout";
import { SessionProvider } from "next-auth/react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { HomeQuestions } from "~/@/components/uplift/home/home-questions";
import { HomeRanking } from "~/@/components/uplift/home/home-ranking";
import { HomeStory } from "~/@/components/uplift/home/home-story";
import { HomeTop } from "~/@/components/uplift/home/home-top";
import { LatestList } from "~/@/components/uplift/home/latest-list";
import type { DayStory } from "~/@/lib/uplift/home-day";
import { latestRows, type LatestItem } from "~/@/lib/uplift/home-latest";
import {
  UPLIFT_HOME_AS_OF,
  upliftHomeRows,
  upliftHomeStocks,
} from "~/@/mocks/fixtures/uplift-home";
import "~/styles/uplift/lists.css";
import "~/styles/uplift/home.css";
import "~/styles/uplift/landing.css";
import "~/styles/uplift/landing-rest.css";
import { figures, settled } from "./_story-frame";

/**
 * The uplift shell and the parts of its home page that need no server, on the real report of
 * 11 December 2026. The page itself (page.tsx) reads its data on the server.
 */
const day: DayStory = {
  kind: "move",
  date: "2026-12-18",
  since: "2026-12-17",
  lead: {
    code: "BMN",
    name: "Bannerman Energy",
    industry: "Energy",
    change: 4.27,
    from: 30,
    to: 9,
    passed:
      "TWE EDV CYL SLX CIA BPT CU6 CUV DVP RIO CAT CXO ELV TLX DYL FLT 4DX BOE ZIP PLS VUL".split(" "),
  },
  sides: [
    { label: "Biggest fall", code: "VUL", name: "Vulcan Energy", change: -1.85, from: 9, to: 15 },
    { label: "Outside the top 20", code: "SRL", name: "Sunrise Energy Metals", change: 2, from: 48, to: 30 },
  ],
};
const facts = Object.fromEntries(
  upliftHomeRows.map(({ code, pct }) => [code, { days: Math.round(pct), dollars: pct * 1e8, price: 5 }]),
);

const Ranking = () => (
  <HomeRanking
    initialRows={upliftHomeRows}
    initialStocks={upliftHomeStocks}
    facts={facts}
    leaveOut={[]}
    reported={791}
    asOf={UPLIFT_HOME_AS_OF}
  />
);
const Hero = ({ story = day }: { story?: DayStory | null }) => (
  <>
    <HomeTop story={story} />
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
            <main id="content" className="sh-home">
              <Story />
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

/** Little moved that day, so the month's biggest move leads. */
export const QuietDay: Story = {
  render: () => (
    <HomeTop
      story={{
        ...day,
        kind: "quiet",
        date: "2026-12-16",
        since: "2026-11-18",
        lead: { ...day.lead!, code: "WTC", name: "WiseTech Global", industry: "Software & Services", change: -5.06, from: 1, to: 6, passed: ["LYC", "LOT", "PDN", "DRO", "NXT"] },
        sides: [{ label: "Biggest rise", code: "LTR", name: "Liontown", change: 3.2, from: 14, to: 7 }],
      }}
    />
  ),
  beforeEach: still,
};
export const IncompleteReport: Story = {
  render: () => (
    <HomeTop
      story={{
        kind: "incomplete",
        date: "2026-12-10",
        since: "2026-12-09",
        sides: [],
        together: { count: 19, of: 20, way: "fell" },
      }}
    />
  ),
  beforeEach: stillInDark,
};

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
  { key: "1", kind: "News", day: "2026-12-30", title: "How is WiseTech Global expanding digital export certification?", href: "https://example.com/1", external: true, from: "News from Kalkine", code: "WTC", picture: "dishes" },
  { key: "2", kind: "News", day: "2026-12-30", title: "How could Lynas Rare Earths extend its feedstock strategy through Meteoric?", href: "https://example.com/2", external: true, from: "News from Kalkine", code: "LYC", picture: "ponds" },
  { key: "3", kind: "News", day: "2026-12-29", title: "Telix: change in substantial holding", href: "https://example.com/3", external: true, from: "ASX announcement", priceSensitive: true, code: "TLX" },
  { key: "4", kind: "Articles", day: "2026-12-24", title: "ASX Short Positioning Heading Into 2027: Five Crowded Themes and What Changes Next", href: "/blog/asx-short-interest-going-into-2027", from: "Article by Ben Ebsworth", picture: "suburb" },
  { key: "5", kind: "Articles", day: "2026-12-24", title: "How Shorted Verifies ASX Short Interest", href: "/blog/asx-short-interest-methodology-and-data-pipeline", from: "Guide by Ben Ebsworth", picture: "port" },
  { key: "6", kind: "Reports", day: "2026-12-14", title: "Lynas’s ninth week of building shorts", href: "/reports/weekly/2026-W51", from: "Weekly report", picture: "mill" },
];
const Latest = () => (
  <div className="sh-page sh-home-rest">
    <LatestList rows={latestRows(latest, new Set(["WTC", "LYC"]), "2026-12-31")} />
    <HomeQuestions />
  </div>
);
/** The same in both themes, but for the page around it. */
export const StoryWide: Story = { render: () => <HomeStory />, beforeEach: still };
/** Any other story: an ordinary picture, and a long title with no picture at all. */
const OTHER = {
  href: "/features/sample",
  kicker: "Investigation",
  headline: "Who lends the shares",
  standfirst: "Follow one parcel of borrowed shares from a super fund to a short seller and back.",
};
export const StoryPicture: Story = {
  render: () => <HomeStory item={{ ...OTHER, image: "/assets/uplift/v1/home/thumbs/port.webp" }} />,
  beforeEach: still,
};
export const StoryWords: Story = {
  render: () => (
    <HomeStory item={{ ...OTHER, headline: "How one quiet change to the margin rules moved a billion dollars of short positions" }} />
  ),
  beforeEach: stillInDark,
};
export const LatestLight: Story = { render: () => <Latest />, beforeEach: still };
export const LatestDark: Story = { render: () => <Latest />, beforeEach: stillInDark };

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
