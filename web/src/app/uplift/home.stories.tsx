import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import UpliftLayout from "./layout";
import { SessionProvider } from "next-auth/react";
import localFont from "next/font/local";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { Explorer } from "~/@/components/uplift/explore/explorer";
// The explorer asks for these when they are pressed, which a busy CI machine can be slow to answer.
import "~/@/components/uplift/explore/field";
import "~/@/components/uplift/explore/lines";
import "~/@/components/uplift/explore/treemap";
import { HomeQuestions } from "~/@/components/uplift/home/home-questions";
import { HomeStory } from "~/@/components/uplift/home/home-story";
import { LatestList } from "~/@/components/uplift/home/latest-list";
import { latestRows, type LatestItem } from "~/@/lib/uplift/home-latest";
import type { Story as HomeStoryItem } from "~/@/lib/uplift/home-story";
import type { Company } from "~/@/lib/uplift/explore";
import { readTheDay } from "~/@/lib/uplift/read-the-day";
import { sectorOf } from "~/@/lib/uplift/sector-of";
import {
  UPLIFT_HOME_AS_OF,
  upliftHomeRows,
  upliftHomeStocks,
} from "~/@/mocks/fixtures/uplift-home";
import "~/styles/uplift/lists.css";
import "~/styles/uplift/home.css";
import "~/styles/uplift/landing.css";
import "~/styles/uplift/explore.css";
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
const histories = new Map(upliftHomeRows.map((row) => [row.code, row]));
const companies = upliftHomeStocks.map((stock): Company => ({
  ...(histories.get(stock.code) ?? stock),
  sector: sectorOf(stock.code, stock.industry),
}));
const today = readTheDay(companies)!;
const facts = { LOT: { days: 18, dollars: 1.6e8, price: -4 }, LYC: { days: 11, dollars: 2.1e9, price: 5 } };

const Explore = ({ initial = companies, headline = today.headline }: { initial?: Company[]; headline?: string | null }) => (
  <Explorer
    initial={initial}
    headline={headline}
    named={today.named}
    facts={facts}
    leaveOut={[]}
    reported={791}
    asOf={UPLIFT_HOME_AS_OF}
  />
);

/** For a story that presses something: the visual run and the phone frames wait until `acted` says it has. */
const Pressed = () => (
  <>
    <Explore />
    <i hidden data-visual-ready="false" />
  </>
);
const acted = (canvasElement: HTMLElement) =>
  canvasElement.querySelector("[data-visual-ready]")?.setAttribute("data-visual-ready", "true");

const meta: Meta = {
  title: "Uplift/Home",
  parameters: { nextjs: { appDirectory: true, navigation: { pathname: "/", segments: [] } } },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <main id="content" className={`sh-home ${wide.variable}`}>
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

/** Presses a control, and waits for what it asks for. */
const press =
  (role: "button" | "radio", ...names: (string | RegExp)[]): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const name of names) {
      const control = canvas.getByRole(role, { name });
      await userEvent.click(control);
      await expect(control).toHaveAttribute(role === "radio" ? "aria-checked" : "aria-pressed", "true");
      await userEvent.unhover(control);
    }
    await settled(canvasElement.ownerDocument);
  };
/** A view comes with its own code. */
const drawn =
  (view: "Treemap" | "Field" | "Lines", mark: string): NonNullable<Story["play"]> =>
  async (context) => {
    await press("button", view)(context);
    await waitFor(() => expect(context.canvasElement.querySelector(mark)).not.toBeNull(), { timeout: 40_000 });
    await settled(context.canvasElement.ownerDocument);
    acted(context.canvasElement);
  };

export const Light: Story = { render: () => <Explore />, beforeEach: still };
export const Dark: Story = { render: () => <Explore />, beforeEach: stillInDark };
export const TreemapLight: Story = { render: () => <Pressed />, beforeEach: still, play: drawn("Treemap", ".sh-ex-tile") };
export const TreemapDark: Story = { render: () => <Pressed />, beforeEach: stillInDark, play: drawn("Treemap", ".sh-ex-tile") };
export const FieldLight: Story = { render: () => <Pressed />, beforeEach: still, play: drawn("Field", ".sh-ex-dot") };
export const FieldDark: Story = { render: () => <Pressed />, beforeEach: stillInDark, play: drawn("Field", ".sh-ex-dot") };
export const LinesLight: Story = { render: () => <Pressed />, beforeEach: still, play: drawn("Lines", ".sh-ex-end") };
export const LinesDark: Story = { render: () => <Pressed />, beforeEach: stillInDark, play: drawn("Lines", ".sh-ex-end") };

/** Another question, and a company chosen in its answer. */
export const AddedMost: Story = {
  render: () => <Pressed />,
  beforeEach: stillInDark,
  play: async (context) => {
    // A phone has a menu in place of the buttons.
    const menu = within(context.canvasElement).queryByRole("combobox", { name: "Order" });
    if (menu) await userEvent.selectOptions(menu, "Added most");
    else await press("radio", "Added most")(context);
    await expect(within(context.canvasElement).getByText(/^Liontown added most, from 4.95% to 14.53%\.$/)).toBeVisible();
    await press("button", /^Electro Optic/)(context);
    acted(context.canvasElement);
  },
};
/** Without a report there is still the title and the search. */
export const NoReport: Story = { render: () => <Explore initial={[]} headline={null} />, beforeEach: still };

const latest: LatestItem[] = [
  { key: "1", kind: "News", day: "2026-12-30", title: "How is WiseTech Global expanding digital export certification?", href: "https://example.com/1", external: true, from: "News from Kalkine", code: "WTC" },
  { key: "2", kind: "News", day: "2026-12-30", title: "How could Lynas Rare Earths extend its feedstock strategy through Meteoric?", href: "https://example.com/2", external: true, from: "News from Kalkine", code: "LYC" },
  { key: "3", kind: "News", day: "2026-12-29", title: "Telix: change in substantial holding", href: "https://example.com/3", external: true, from: "ASX announcement", priceSensitive: true, code: "TLX" },
  { key: "4", kind: "Articles", day: "2026-12-24", title: "ASX Short Positioning Heading Into 2027: Five Crowded Themes and What Changes Next", href: "/blog/asx-short-interest-going-into-2027", from: "Article by Ben Ebsworth" },
  { key: "5", kind: "Articles", day: "2026-12-24", title: "How Shorted Verifies ASX Short Interest", href: "/blog/asx-short-interest-methodology-and-data-pipeline", from: "Guide by Ben Ebsworth" },
  { key: "6", kind: "Reports", day: "2026-12-14", title: "Lynas’s ninth week of building shorts", href: "/reports/weekly/2026-W51", from: "Weekly report" },
];
const Latest = ({ alone }: { alone?: boolean }) => (
  <div className="sh-at">
    <LatestList
      rows={latestRows(latest, new Set(["WTC", "LYC"]), "2026-12-31", alone ? 6 : 4)}
      wide={alone}
    />
    <HomeQuestions wide={alone} />
  </div>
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
    <div className="sh-at">
      <HomeStory story={{ ...ANY, cover: { src: "assets/uplift/v1/atlas/port.webp" } }} />
      <HomeStory story={{ ...ANY, cover: { src: "assets/uplift/v1/atlas/suburb-900.webp", width: 500, height: 500 } }} />
      <HomeStory story={ANY} />
      <HomeStory story={{ ...ANY, title: LONG_TITLE, standfirst: undefined }} />
    </div>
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
    await waitFor(() => expect(panel).toBeVisible(), { timeout: 40_000 });
    await settled(canvasElement.ownerDocument);
  };
export const MenuViewsDark: Story = {
  render: () => <Explore />,
  beforeEach: stillInDark,
  play: openMenu("Views"),
};
export const MenuProductsLight: Story = { render: () => <Explore />, beforeEach: still, play: openMenu("Products") };
export const MenuCloses: Story = {
  render: () => <Explore />,
  tags: ["no-visual"],
  play: async (context) => {
    await openMenu("Views")(context);
    await userEvent.keyboard("{Escape}");
    const trigger = within(context.canvasElement).getByRole("button", { name: "Views" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toHaveFocus();
  },
};
