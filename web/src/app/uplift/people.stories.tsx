import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { DirectorExplorerRow } from "~/@/components/ownership/director-trades-explorer";
import type {
  PoliticianTablePage,
  PoliticianTableQuery,
} from "~/@/components/politicians/politician-register-table";
import { BarList } from "~/@/components/uplift/page/bar-list";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { KindTag, PageTiles } from "~/@/components/uplift/people/bits";
import { ChangeFeed } from "~/@/components/uplift/people/change-feed";
import { DirectorTrades } from "~/@/components/uplift/people/director-trades";
import { EntriesOverTime } from "~/@/components/uplift/people/entries-over-time";
import { FinePrint } from "~/@/components/uplift/people/fine-print";
import { OwnershipFlow } from "~/@/components/uplift/people/ownership-flow";
import { MemberTable } from "~/@/components/uplift/people/member-table";
import { HoldingsTable, NoticesTable } from "~/@/components/uplift/people/ownership-tables";
import { PartyIndustry } from "~/@/components/uplift/people/party-industry";
import { PoliticsNav } from "~/@/components/uplift/people/politics-nav";
import { FigureStrip, Section } from "~/@/components/uplift/primitives";
import { normalizeDirectorTrades } from "~/@/lib/ownership/director-holder-events";
import { upliftHomeRows } from "~/@/mocks/fixtures/uplift-home";
import { upliftOwnershipFlow } from "~/@/mocks/fixtures/uplift-ownership-flow";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/ideas.css";
import "~/styles/uplift/people.css";
import { figures, settled } from "./_story-frame";

/**
 * The ownership, director and politician pages, by the parts that need no server. Everything in
 * them is made up: the people, the holders, the seats and every figure. Only the stock codes and
 * company names are real, from the home page's fixture, and the flow chart's ten institutions.
 */
const meta: Meta = {
  title: "Uplift/People",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/politicians", segments: ["politicians"] } },
  },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <RedrawnLayout>
              <main id="content" className="sh-page sh-page--flat">
                <Story />
              </main>
            </RedrawnLayout>
          </UpliftLayout>
        </div>
      </SessionProvider>
    ),
  ],
  play: ({ canvasElement }) => settled(canvasElement.ownerDocument),
};
export default meta;
type Story = StoryObj;

/** Set before the theme provider mounts, and put back after. */
const inDark = () => {
  localStorage.setItem("theme", "dark");
  return () => localStorage.removeItem("theme");
};

const stocks = upliftHomeRows.slice(0, 8).map(({ code, name }) => ({ code, name }));
const NUMBERS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];
const PARTIES = ["ALP", "LP", "GRN", "NP", "IND", "ALP", "", "LP"];

const query: PoliticianTableQuery = {
  chamber: "",
  stateCode: "",
  partyAb: "",
  itemNo: 0,
  sort: "declared_items",
  limit: 25,
  offset: 0,
};
const members: PoliticianTablePage = {
  ok: true,
  total: NUMBERS.length,
  query,
  rows: NUMBERS.map((number, index) => ({
    slug: `member-${number.toLowerCase()}`,
    displayName: `Member ${number}`,
    partyAb: PARTIES[index]!,
    chamber: index % 4 === 3 ? "senate" : "house",
    division: index % 4 === 3 ? "" : `Seat ${number}`,
    stateCode: ["NSW", "VIC", "QLD", "WA"][index % 4]!,
    declaredItems: 64 - index * 7,
    companies: 18 - index * 2,
    realEstateEntries: index % 5,
    giftsTravel: (index * 3) % 8,
    changes90d: index % 3,
    undatedCount: index === 6 ? 4 : 0,
    trend: index === 6 ? [] : [0, 1, 2, 3, 4].map((step) => ({ month: `2026-0${step + 5}`, count: 50 - index * 7 + step * (index % 3) })),
    photoUrl: "",
    photoLicence: "",
    photoAuthor: "",
    photoSourceUrl: "",
  })),
};
const loadPage = async (next: PoliticianTableQuery): Promise<PoliticianTablePage> => {
  const rows = members.rows.filter(
    ({ chamber, partyAb }) => (!next.chamber || chamber === next.chamber) && (!next.partyAb || partyAb === next.partyAb),
  );
  return { ok: true, total: rows.length, query: next, rows };
};

const Members = () => (
  <>
    <PageHead kicker="Parliament’s Portfolio" title="What federal MPs and senators declare" lead="Made-up members." />
    <PoliticsNav active="overview" />
    <Section id="members" title="Every parliamentarian, and what they declare">
      <MemberTable
        initialPage={members}
        loadPage={loadPage}
        stateOptions={["NSW", "QLD", "VIC", "WA"]}
        partyOptions={["ALP", "GRN", "IND", "LP", "NP"]}
      />
    </Section>
    <Section id="counts" title="The registers in numbers">
      <div className="sh-people-six">
        <FigureStrip
          label="Register counts"
          items={[
            { label: "parliamentarians", value: "319" },
            { label: "entries currently declared", value: "8,123", sub: "34 changes · 30 days", href: "#members" },
            { label: "ASX-listed companies declared", value: "777" },
            { label: "declared real-estate entries", value: "555" },
            { label: "gifts & sponsored travel entries", value: "444" },
            { label: "declared liabilities entries", value: "333" },
          ]}
        />
      </div>
      <FinePrint lead="Counts of register entries and of the things they name." summary="About these counts">
        <p className="sh-people-note">How each was counted.</p>
      </FinePrint>
    </Section>
  </>
);
export const MembersLight: Story = { render: Members };
export const MembersDark: Story = { render: Members, beforeEach: inDark };
export const MembersFilter: Story = {
  render: Members,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.selectOptions(page.getByRole("combobox", { name: "Chamber" }), "senate");
    await expect(await page.findByText("Showing 1–2 of 2.")).toBeVisible();
    await expect(page.getAllByRole("link", { name: /^Member / })).toHaveLength(2);
    await userEvent.click(page.getByRole("button", { name: "Clear filters" }));
    await expect(await page.findByRole("link", { name: "Member One" })).toBeVisible();
  },
};

const INDUSTRIES = ["Banks", "Materials", "Energy", "Software & Services", "Equity Real Estate Investment Trusts (REITs)"];
const Register = () => (
  <>
    <Section id="party-industry" title="Which parties declare interests in which industries">
      <PartyIndustry
        parties={["ALP", "LP", "NP", "GRN", "IND"].map((partyAb, index) => ({ partyAb, people: 70 - index * 14 }))}
        industries={INDUSTRIES.map((industry, index) => ({ industry, people: 80 - index * 12, companies: 40 - index * 6 }))}
        cells={INDUSTRIES.flatMap((industry, row) =>
          ["ALP", "LP", "NP", "GRN"].map((partyAb, column) => ({
            partyAb,
            industry,
            people: Math.max(0, 46 - row * 9 - column * 13),
            companies: Math.max(1, 12 - row - column),
          })),
        )}
        industriesOmitted={7}
      />
    </Section>
    <div className="sh-people-pair">
      <section className="sh-card sh-people-pane" aria-labelledby="by-category">
        <h3 id="by-category">What is declared, by category</h3>
        <BarList
          label="Entries in each category"
          items={["Shareholdings", "Real estate", "Gifts", "Liabilities"].map((name, index) => ({
            key: name,
            name,
            value: 910 - index * 230,
            text: String(910 - index * 230),
          }))}
          mark={null}
        />
      </section>
      <section className="sh-card">
        <ChangeFeed
          label="Recent filings"
          entries={NUMBERS.slice(0, 4).map((number, index) => ({
            key: number,
            date: `${28 - index} Nov 2026`,
            added: index % 2 === 0,
            member: { slug: `member-${number.toLowerCase()}`, name: `Member ${number}` },
            body: "An entry in the register's words",
          }))}
        />
      </section>
    </div>
    <section className="sh-card sh-people-pane" aria-labelledby="over-time">
      <h3 id="over-time">Entries declared over time</h3>
      <EntriesOverTime
        points={Array.from({ length: 24 }, (_, index) => ({
          month: `${2025 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`,
          count: 12 + Math.floor(index / 3),
        }))}
        undatedCount={3}
      />
    </section>
  </>
);
export const RegisterLight: Story = { render: Register };
export const RegisterDark: Story = { render: Register, beforeEach: inDark };

const trades: DirectorExplorerRow[] = normalizeDirectorTrades(
  NUMBERS.slice(0, 6).map((number, index) => ({
    id: number,
    stockCode: stocks[0]!.code,
    directorName: `Director ${number}`,
    tradeType: ["buy", "sell", "exercise_options"][index % 3]!,
    sharesTraded: 1200 * (index + 1),
    pricePerShare: index % 3 === 2 ? undefined : 4.21 + index,
    totalValue: index % 3 === 2 ? undefined : 1200 * (index + 1) * (4.21 + index),
    tradeDate: `2026-11-${20 - index}`,
    announcementUrl: "https://announcements.asx.com.au/",
    securityClass: index % 3 === 2 ? "Options" : "Ordinary shares",
    changeDescription: ["On-market trade", "Off-market transfer", "Exercise of options"][index % 3],
    filingId: number,
    formPage: 1,
  })),
).map((event) => ({ ...event, actorHref: "/insider-trading" }));

const Directors = () => (
  <>
    <PageHead
      crumbs={[{ label: "Insider trading", href: "/insider-trading" }, { label: stocks[0]!.code }]}
      kicker="Insiders"
      title={`${stocks[0]!.name} director trades`}
      lead="Made-up directors and trades."
    />
    <DirectorTrades stockCode={stocks[0]!.code} events={trades} />
  </>
);
export const DirectorsLight: Story = { render: Directors };
export const DirectorsDark: Story = { render: Directors, beforeEach: inDark };
export const DirectorsFilter: Story = {
  render: Directors,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.selectOptions(page.getByRole("combobox", { name: "Action" }), "sell");
    await expect(page.getAllByRole("rowheader")).toHaveLength(2);
    await userEvent.type(page.getByRole("searchbox", { name: "Director" }), "nobody");
    await expect(page.getByText(/No disclosed director transactions match/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Export CSV" })).toBeDisabled();
    await userEvent.click(page.getByRole("button", { name: "Clear filters" }));
    await expect(page.getAllByRole("rowheader")).toHaveLength(trades.length);
  },
};

const Ownership = () => (
  <div className="sh-own sh-people-roll">
    <PageHead kicker="Super fund" title="Example holder" lead="A made-up holder and its made-up notices." />
    <HoldingsTable
      holder="Example holder"
      caption="Example holder's current substantial holdings"
      rows={stocks.slice(0, 4).map(({ code, name }, index) => ({
        code,
        company: name,
        votingPower: `${(9.41 - index).toFixed(2)}%`,
        change: index % 2 ? "-1.02 pts" : "+1.10 pts",
        asAt: "2026-11-12",
        age: index === 3 ? "over a year ago" : "",
        form: "604",
        url: "https://announcements.asx.com.au/",
      }))}
    />
    <NoticesTable
      caption="Substantial holding notices"
      limit={3}
      rows={stocks.slice(0, 6).map(({ code }, index) => ({
        released: `2026-11-${20 - index}`,
        code,
        holder: { name: `Holder ${NUMBERS[index]}`, href: "/ownership/holders" },
        form: index % 3 === 2 ? "Ceased" : "604",
        votingPower: index % 3 === 2 ? "under 5%" : `${(8.2 - index / 2).toFixed(2)}%`,
        change: index % 3 === 2 ? "" : "+1.01 pts",
        url: "https://announcements.asx.com.au/",
      }))}
    />
    <p className="sh-people-note">
      <KindTag kind="super_fund" /> <KindTag kind="hedge_fund" /> <KindTag kind="bank_broker" />
    </p>
    <PageTiles
      label="Ownership pages"
      tiles={[
        { href: "/ownership/stocks", title: "By stock", body: "Every stock with a current substantial holder.", icon: "company" },
        { href: "/ownership/holders", title: "Holders", body: "What each holder discloses.", icon: "institution" },
        { href: "/ownership/notices", title: "Notices", body: "Newest release first.", icon: "docs", count: "12" },
      ]}
    />
  </div>
);
export const OwnershipLight: Story = { render: Ownership };
export const OwnershipDark: Story = { render: Ownership, beforeEach: inDark };

const Flow = () => (
  <div className="sh-own">
    <OwnershipFlow data={upliftOwnershipFlow} />
  </div>
);
const chartOf = (element: HTMLElement) => within(within(element).getByRole("group", { name: /^Flow chart/ }));
const follow = async (element: HTMLElement, names: readonly RegExp[]) => {
  for (const name of names) await userEvent.click(chartOf(element).getByRole("button", { name }));
  // Nothing under the pointer, and nothing held by the keys.
  await userEvent.unhover(element);
  (element.ownerDocument.activeElement as HTMLElement | null)?.blur();
  await settled(element.ownerDocument);
};
export const FlowLight: Story = { render: Flow };
export const FlowDark: Story = {
  render: Flow,
  beforeEach: inDark,
  play: ({ canvasElement }) => follow(canvasElement, [/^AustralianSuper,/, /^Materials,/]),
};

/** What is wrong with the words of a button or a box: past its edge, or off its middle. */
function misfits(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll<HTMLElement>("button, a.sh-btn, .sh-flow-box")).flatMap((part) => {
    const edge = part.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(part);
    const words = Array.from(range.getClientRects()).filter(({ width, height }) => width > 0 && height > 0);
    const name = `"${part.textContent}" in ${Math.round(root.clientWidth)}px`;
    if (!words.length || edge.width === 0) return [];
    const [left, right] = [Math.min(...words.map((at) => at.left)), Math.max(...words.map((at) => at.right))];
    const [top, bottom] = [Math.min(...words.map((at) => at.top)), Math.max(...words.map((at) => at.bottom))];
    if (left < edge.left - 0.5 || right > edge.right + 0.5 || top < edge.top - 0.5 || bottom > edge.bottom + 0.5) return [`${name} is cut`];
    if (part.scrollWidth > part.clientWidth + 1) return [`${name} runs over`];
    if (part.matches(".sh-flow-box:not(.is-line)")) return [];
    return Math.abs(top + bottom - edge.top - edge.bottom) > 3 ? [`${name} is off its middle`] : [];
  });
}
/** Not a picture: every button and box holds its words, at every width, whatever is chosen. */
export const FlowFits: Story = {
  render: () => (
    <div data-room>
      <Flow />
    </div>
  ),
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    await settled(canvasElement.ownerDocument);
    const room = canvasElement.querySelector<HTMLElement>("[data-room]")!;
    const page = within(canvasElement);
    for (const width of [288, 328, 358, 398, 736, 900, 1232]) {
      room.style.width = `${width}px`;
      const ready = () => expect(Math.round(chartOf(canvasElement).getAllByRole("button")[0]!.parentElement!.clientWidth)).toBe(width);
      await waitFor(ready);
      await expect(misfits(room)).toEqual([]);
      for (const step of ["Holder", "Industry", "Type"]) {
        const button = page.queryByRole("button", { name: step });
        if (button) await userEvent.click(button);
        await expect(misfits(room)).toEqual([]);
      }
      await userEvent.click(page.getByRole("button", { name: "Number of stakes" }));
      await expect(misfits(room)).toEqual([]);
      await userEvent.click(page.getByRole("button", { name: "Estimated value" }));
      await userEvent.click(chartOf(canvasElement).getByRole("button", { name: /^Super funds,/ }));
      await expect(misfits(room)).toEqual([]);
      await userEvent.click(page.getByRole("button", { name: "Show everything" }));
      await waitFor(ready);
    }
  },
};
