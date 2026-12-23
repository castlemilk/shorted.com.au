import type { ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, userEvent, within } from "storybook/test";
import type { EnhancedWeeklyReportNarrative } from "~/app/actions/reports/getReportData";
import { articlesData } from "~/app/learn/[slug]/articles-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Section } from "~/@/components/uplift/primitives";
import { Article, ArticleText, Questions } from "~/@/components/uplift/reading/article";
import { LeadCard, PostCards } from "~/@/components/uplift/reading/cards";
import { withContents } from "~/@/components/uplift/reading/headings";
import { ReportArchive } from "~/@/components/uplift/reading/report-list";
import { ReportPage } from "~/@/components/uplift/reading/report-page";
import { reportFigures } from "~/@/components/uplift/reading/report-parts";
import type { ReportRow } from "~/@/components/uplift/reading/report-rows";
import type { BlogCard } from "~/@/lib/blog/cards";
import { BLOG_CATEGORIES } from "~/@/lib/blog/categories";
import { byIndustry } from "~/@/lib/uplift/top-stocks";
import { upliftHomeRows } from "~/@/mocks/fixtures/uplift-home";
import GlossaryPage from "./(pages)/glossary/page";
import RedrawnLayout from "./(pages)/layout";
import LearnPage from "./(pages)/learn/page";
import TermsPage from "./(pages)/terms/page";
import UpliftLayout from "./layout";
import "~/styles/uplift/reading.css";
import { figures, settled } from "./_story-frame";

/**
 * The pages that are read. The guides, the terms and the glossary are the site's own. Short
 * interest is ASIC's for 11 December 2026, from the home page's fixture. A report's words, its
 * changes over the week, its days to cover and the blog posts' titles are made up.
 */
const stocks = upliftHomeRows.map(({ series, high, low, ...stock }) => ({
  ...stock,
  trend: series.values,
  range: high - low,
}));
const top = stocks.slice(0, 10).map(({ code, name, pct, rank, industry, trend }, index) => ({
  rank,
  code,
  name,
  shortPct: pct,
  wowChange: Math.round(((index % 5) - 2) * 11) / 100,
  daysToCover: 28 - index * 1.7,
  isNewEntrant: index === 7,
  industry: industry ?? "",
  history: trend.filter((_, at) => at % 2 === 0).slice(-13),
  logoUrl: "",
}));
const mover = (sign: 1 | -1) =>
  stocks.slice(10, 15).map(({ code, name, pct, industry, trend }, index) => ({
    code,
    name,
    currentPct: pct,
    previousPct: pct - sign * (0.8 - index * 0.12),
    change: sign * (0.8 - index * 0.12),
    daysToCover: 6,
    zScore: 2.6 - index * 0.5,
    streakWeeks: index === 1 ? 4 : 0,
    industry: industry ?? "",
    history: trend.slice(-13),
    logoUrl: "",
    significance: 1,
  }));
const [first] = top;
const report: EnhancedWeeklyReportNarrative = {
  headline: `A made-up headline about ${first!.code} and its nine-week build`,
  summary: `A made-up summary. ${first!.code} is the most shorted stock on the ASX, and shorts have added for nine weeks in a row. [ref-1]`,
  narrative: {
    openingHook: `The opening of a report, made up for this story. ${first!.code} leads the list again. [ref-1]`,
    topAnalysis: "A second paragraph on the stocks at the top, long enough to run over two lines at the width the text keeps to.",
    moversAnalysis: "What moved this week, and what the company said about it.",
    industryAnalysis: "Which industries carry the most short interest, and which are changing.",
    outlook: "What to look for in the next report.",
  },
  topShorted: top,
  risers: mover(1),
  fallers: mover(-1),
  faqs: [{ question: "Is this a real report?", answer: "No. It shows how one is laid out." }],
  citations: [
    {
      id: "ref-1",
      source: "ASIC short position report",
      date: "2026-12-11",
      url: "https://asic.gov.au/",
      type: "asic_data",
    },
  ],
  industryBreakdown: byIndustry(stocks)
    .slice(0, 8)
    .map(({ name, average, stocks: members }, index) => ({
      industry: name,
      avgShortPct: average,
      wowChange: (index % 3) * 0.05 - 0.05,
      stockCount: members.length,
      topStockCode: members[0]?.code ?? "",
      topStockPct: members[0]?.pct ?? 0,
    })),
  marketStats: {
    totalStocksShorted: 702,
    avgShortPct: 1.6,
    maxShortPct: first!.shortPct,
    maxShortCode: first!.code,
    wowAvgChange: 0.01,
    medianShortPct: 0.36,
    stocksAbove10Pct: 18,
    stocksAbove5Pct: 71,
    riserCount: 132,
    fallerCount: 149,
  },
  qualityScore: 1,
};
const rows: ReportRow[] = [
  { kind: "weekly", period: "Week 50, 2026", date: "11 Dec 2026" },
  { kind: "monthly", period: "November 2026", date: "30 Nov 2026" },
  { kind: "weekly", period: "Week 49, 2026", date: "4 Dec 2026" },
  { kind: "yearly", period: "2025 Year in Review", date: "31 Dec 2025" },
].map((row, index) => ({
  ...row,
  kind: row.kind as ReportRow["kind"],
  href: `/reports#${index}`,
  title: `A made-up headline for ${row.period}`,
  codes: top.slice(index, index + 4).map(({ code }) => code),
  most: `${top[index]!.code} ${top[index]!.shortPct.toFixed(1)}%`,
  stocks: 702,
}));
const posts: BlogCard[] = BLOG_CATEGORIES.map((category, index) => ({
  slug: `post-${index}`,
  title: `A made-up post in ${category.label.toLowerCase()}`,
  excerpt: category.description,
  coverImage: "",
  date: "2026-12-01",
  author: { name: "Shorted", picture: "" },
  category,
  readingMinutes: 6 + index,
}));

const meta: Meta = {
  title: "Uplift/Reading",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/reports", segments: ["reports"] } },
  },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <RedrawnLayout>
              <Story />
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
const Main = ({ children }: { children: ReactNode }) => (
  <main id="content" className="sh-page sh-page--flat">
    {children}
  </main>
);

const Report = () => (
  <Main>
    <ReportPage
      crumbs={[{ label: "Reports", href: "/reports" }, { label: "Week 50, 2026" }]}
      kicker="The 10 most shorted ASX stocks · Week 50, 2026"
      title={report.headline}
      lead="Reporting period: 7 Dec 2026 to 11 Dec 2026"
      byline={<p>By Shorted AI Research (AI-assisted narrative).</p>}
      report={report}
      stocks={top}
      codes={top.map(({ code }) => code)}
      figures={reportFigures({ stats: report.marketStats, stocks: 702, days: 5 })}
      words={{
        change: "week on week",
        analysis: "This week’s analysis",
        top: "Most shorted this week",
        rose: { title: "Shorts rose most", sub: "The largest increases this week." },
        fell: { title: "Shorts fell most", sub: "The largest decreases this week." },
        movers: "What moved, and why",
        outlook: "What to watch next",
      }}
    >
      {null}
    </ReportPage>
  </Main>
);
export const ReportLight: Story = { render: Report };
export const ReportDark: Story = { render: Report, beforeEach: inDark };

const Reports = () => (
  <Main>
    <PageHead
      kicker="Reports"
      title="ASX short selling reports"
      lead="Weekly and monthly analysis of ASX short selling activity, from official ASIC data."
      art="reports"
    />
    <Section id="earlier" title="Earlier reports">
      <ReportArchive rows={rows} notes={{ weekly: "Showing latest 12 weeks." }} />
    </Section>
  </Main>
);
export const ReportsLight: Story = { render: Reports };
export const ReportsDark: Story = { render: Reports, beforeEach: inDark };
export const ReportsByKind: Story = {
  render: Reports,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const list = page.getByRole("list", { name: "Earlier reports" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(rows.length);
    await userEvent.click(page.getByRole("tab", { name: "Weekly" }));
    await expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    await expect(page.getByText("Showing latest 12 weeks.")).toBeVisible();
  },
};

export const LearnLight: Story = { render: () => <LearnPage /> };
export const LearnDark: Story = { render: () => <LearnPage />, beforeEach: inDark };

const Lesson = () => {
  const guide = articlesData["how-to-short-the-asx"]!;
  const { body, contents } = withContents(guide.content);
  return (
    <Main>
      <Article
        contents={contents}
        head={
          <PageHead
            crumbs={[{ label: "Learn", href: "/learn" }, { label: guide.title }]}
            kicker={`${guide.level} · ${guide.readTime}`}
            title={guide.title}
            lead={guide.description}
          />
        }
      >
        <ArticleText>{body}</ArticleText>
        <Section id="questions" title="Common questions">
          <Questions items={guide.faqs} />
        </Section>
      </Article>
    </Main>
  );
};
export const LessonLight: Story = { render: Lesson };
export const LessonDark: Story = { render: Lesson, beforeEach: inDark };

const Posts = () => (
  <Main>
    <PageHead kicker="Blog" title="Notes on shorting the ASX" />
    <LeadCard
      id="lead-post"
      href="/blog"
      kicker="Latest · Guides"
      title={posts[0]!.title}
      text={posts[0]!.excerpt}
      stamp="LYC"
      foot={<span>6 min read</span>}
    />
    <PostCards posts={posts} label="Articles" level="h2" />
  </Main>
);
export const PostsLight: Story = { render: Posts };
export const PostsDark: Story = { render: Posts, beforeEach: inDark };

export const TermsLight: Story = { render: () => <TermsPage /> };
export const TermsDark: Story = { render: () => <TermsPage />, beforeEach: inDark };
export const GlossaryLight: Story = { render: () => <GlossaryPage /> };
export const GlossaryDark: Story = { render: () => <GlossaryPage />, beforeEach: inDark };
