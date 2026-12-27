import type { ReactNode } from "react";
import type { TopStockRow } from "~/@/components/reports/top-stocks-table";
import type { EnhancedWeeklyReportNarrative } from "~/app/actions/reports/getReportData";
import { PageHead } from "../page/page-head";
import type { Figure } from "../figure-strip";
import { Callout, Section } from "../primitives";
import { Questions } from "./article";
import {
  Industries,
  Movers,
  Narrative,
  ReportFigures,
  Sources,
  Story,
  TopStockCard,
  TopStocks,
} from "./report-parts";

/** What a weekly, a monthly and a yearly report each call their parts. */
export interface ReportWords {
  /** `week on week` */
  change: string;
  analysis: string;
  top: string;
  rose: { title: string; sub: string };
  fell: { title: string; sub: string };
  movers: string;
  outlook: string;
}

/** A report: its story and figures, then who is most shorted, what moved, and what to watch. */
export function ReportPage({
  crumbs,
  kicker,
  title,
  lead,
  byline,
  report,
  stocks,
  codes,
  figures,
  words,
  snapshots,
  financials,
  children,
}: {
  crumbs: readonly { label: string; href?: string }[];
  kicker: string;
  title: string;
  lead?: ReactNode;
  byline: ReactNode;
  report: EnhancedWeeklyReportNarrative | null;
  /** Most shorted first. From the report, or from the ASIC data where there is no report yet. */
  stocks: readonly TopStockRow[];
  /** The stocks the text may link. */
  codes: string[];
  figures: Figure[];
  words: ReportWords;
  snapshots?: ReactNode;
  financials?: ReactNode;
  /** Where to go next, and the notes that close the page. */
  children: ReactNode;
}) {
  const text = report?.narrative?.openingHook ? report.narrative : null;
  const citations = report?.citations ?? [];
  const say = (words: string) => <Narrative text={words} citations={citations} codes={codes} />;
  const first = stocks[0];
  const charted = (first?.history?.length ?? 0) > 2 ? first : undefined;
  const industries = report?.industryBreakdown ?? [];

  return (
    <>
      <PageHead crumbs={crumbs} kicker={kicker} title={title} lead={lead} />
      <Story
        // The words the page's Article data calls its summary.
        summary={
          text && report?.summary ? <div className="article-summary">{say(report.summary)}</div> : null
        }
        aside={charted && <TopStockCard stock={charted} />}
      />
      {figures.length > 0 && <ReportFigures items={figures} />}
      <div className="sh-rd-note">{byline}</div>

      {text && (
        <Section id="analysis" title={words.analysis}>
          <div className="sh-rd-prose">
            {say(text.openingHook)}
            {text.topAnalysis && say(text.topAnalysis)}
          </div>
        </Section>
      )}

      {stocks.length > 0 && (
        <Section id="most-shorted" title={words.top} action={{ href: "/top", label: "Today’s ranking" }}>
          <TopStocks stocks={stocks} change={report ? words.change : undefined} />
        </Section>
      )}

      {report && report.risers.length > 0 && (
        <Section id="rose-most" title={words.rose.title} sub={words.rose.sub}>
          <Movers movers={report.risers} />
        </Section>
      )}
      {report && report.fallers.length > 0 && (
        <Section id="fell-most" title={words.fell.title} sub={words.fell.sub}>
          <Movers movers={report.fallers} />
        </Section>
      )}
      {text?.moversAnalysis && (
        <Section id="movers" title={words.movers}>
          <div className="sh-rd-prose">{say(text.moversAnalysis)}</div>
        </Section>
      )}

      {(industries.length > 0 || text?.industryAnalysis) && (
        <Section id="industries" title="By industry">
          <Industries industries={industries} change={words.change} />
          {text?.industryAnalysis && (
            <div className="sh-rd-prose">{say(text.industryAnalysis)}</div>
          )}
        </Section>
      )}

      {financials}

      {text?.outlook && (
        <Callout kicker="Outlook" title={words.outlook}>
          {say(text.outlook)}
        </Callout>
      )}

      {report && report.faqs.length > 0 && (
        <Section id="questions" title="Common questions">
          <Questions items={report.faqs} />
        </Section>
      )}
      {citations.length > 0 && (
        <Section id="sources" title="Sources">
          <Sources citations={citations} />
        </Section>
      )}
      {snapshots}
      {children}
    </>
  );
}
