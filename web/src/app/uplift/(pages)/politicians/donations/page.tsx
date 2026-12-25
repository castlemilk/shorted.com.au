import { bailOnEmptyRender } from "~/app/actions/config";
import { clampDonationsQuery, loadDonationsExplorer } from "~/app/actions/donationsExplorer";
import { metadata as current } from "~/app/politicians/donations/page";
import { ReportErrorLink } from "~/@/components/politicians/compliance";
import { DonationsExplorer } from "~/@/components/politicians/donations-explorer";
import { AboutThisData } from "~/@/components/politicians/explorer/about-this-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PoliticsNav } from "~/@/components/uplift/people/politics-nav";
import { formatCount } from "~/@/lib/politics/funding-money";
import { REPORT_ERROR_EMAIL } from "~/@/lib/report-error";
import { metaText } from "~/@/lib/uplift/meta-text";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/politicians/donations` in the uplift. The current one is app/politicians/donations/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "Party funding and donations — AEC Transparency Register",
});

// As app/politicians/donations/page.tsx.
export const revalidate = 21600;

export default async function DonationsPage() {
  const page = await loadDonationsExplorer(await clampDonationsQuery({}));

  // As the current page: a read that did not answer must not be kept as the page.
  if (
    !page.overviewOk ||
    !page.payersOk ||
    !page.listedOk ||
    page.parties.length === 0
  ) {
    await bailOnEmptyRender();
  }

  const corpus = page.corpus;
  const yearsCovered =
    corpus && corpus.firstFinancialYearEnd > 0 && corpus.lastFinancialYearEnd > 0
      ? `${corpus.firstFinancialYearEnd - 1}–${corpus.lastFinancialYearEnd}`
      : "";

  return (
    <main id="content" className="sh-page sh-page--flat">
      <LLMMeta
        {...metaText(current)}
        dataSource="AEC Transparency Register, Australian Electoral Commission"
        dataFrequency="annual returns published each February, amended continuously"
      />
      <PageHead
        crumbs={[{ label: "Parliament’s Portfolio", href: "/politicians" }, { label: "Donations" }]}
        kicker="Parliament’s Portfolio"
        title="Party funding and declared donations"
        lead="What registered political parties declared receiving in each financial year, who the payers were, and which of those payers are ASX-listed companies — as lodged with the Australian Electoral Commission."
      />
      <PoliticsNav active="donations" />

      {/* Above the figures it qualifies, as on the current page. */}
      <section className="sh-card sh-people-notes" aria-labelledby="how-to-read-these-figures">
        <h2 id="how-to-read-these-figures">How to read these figures</h2>
        <p className="sh-people-note">
          A <strong>return</strong> is a disclosure form lodged with the AEC. Parties lodge an
          annual return of what they received, paid and owed; party branches itemise the
          receipts above the year&rsquo;s threshold; donors lodge their own return of what
          they gave; and candidates lodge a return after each election. Each of those is a
          separate form, filled in by a different person, and this page keeps them separate.
        </p>
        {page.notes.censoring ? (
          <p className="sh-people-note">
            {page.notes.censoring}
          </p>
        ) : null}
        {page.notes.reform ? (
          <p className="sh-people-note">
            {page.notes.reform}
          </p>
        ) : null}
        {page.notes.verbatim ? (
          <p className="sh-people-note">
            {page.notes.verbatim}
          </p>
        ) : null}
        {page.notes.coverage ? (
          <p className="sh-people-note">
            {page.notes.coverage}
          </p>
        ) : null}
        {corpus ? (
          <p className="sh-people-note">
            What is loaded here: <span className="sh-num">{formatCount(corpus.partyReturnCount)}</span>{" "}
            party returns, <span className="sh-num">{formatCount(corpus.receiptCount)}</span>{" "}
            itemised receipts and{" "}
            <span className="sh-num">{formatCount(corpus.donationMadeCount)}</span>{" "}
            donor-declared donations{yearsCovered ? `, covering ${yearsCovered}` : ""}. The
            member layer is far thinner:{" "}
            <span className="sh-num">{formatCount(corpus.mpReturnCount)}</span> annual
            member and senator returns exist in the whole corpus, of which{" "}
            <span className="sh-num">{formatCount(corpus.mpReturnResolvedCount)}</span>{" "}
            are linked to a member page here, alongside{" "}
            <span className="sh-num">
              {formatCount(corpus.candidateReturnResolvedCount)}
            </span>{" "}
            linked election returns.{" "}
            <span className="sh-num">{formatCount(corpus.matchedPayerNameCount)}</span>{" "}
            payer or donor names lodged in these returns match an ASX listing by exact name or
            a human-verified alias
            {corpus.matchedPayerCodeCount > 0 ? (
              <>
                , resolving to{" "}
                <span className="sh-num">
                  {formatCount(corpus.matchedPayerCodeCount)}
                </span>{" "}
                distinct listings
              </>
            ) : null}
            {corpus.matchableCompanyNameCount > 0 ? (
              <>
                {" "}
                — matched against{" "}
                <span className="sh-num">
                  {formatCount(corpus.matchableCompanyNameCount)}
                </span>{" "}
                listed company names we hold, which is the size of what could be matched and
                not a count of payers
              </>
            ) : null}
            .
          </p>
        ) : null}
        <p className="sh-people-note">
          Party funding is not attributable to any individual parliamentarian. Money declared
          as given to a party, a branch or an associated entity appears here and never on a
          member&rsquo;s page.
        </p>
      </section>

      <div className="sh-kept">
        <DonationsExplorer initialPage={page} loadPage={loadDonationsExplorer} />
      </div>

      <div className="sh-kept sh-people-about">
        <AboutThisData
          sourceLabel="AEC Transparency Register (transparency.aec.gov.au)"
          sourceHref="https://transparency.aec.gov.au/"
          licence={
            page.notes.licence
              ? `${page.notes.licence} — ${page.notes.attribution}`
              : page.notes.attribution
          }
          asAt={page.asAt}
          updateCadence="Annual returns publish each February; the AEC amends them continuously"
          methodologyHref="#how-to-read-these-figures"
          reportErrorHref={`mailto:${REPORT_ERROR_EMAIL}?subject=${encodeURIComponent(
            "AEC funding data — party funding explorer",
          )}`}
        />

        <p className="sh-people-note">
          {page.notes.attribution || "© Commonwealth of Australia — AEC Transparency Register"}
          {page.asAt ? (
            <>
              , as at{" "}
              <time dateTime={page.asAt.slice(0, 10)}>
                {new Date(page.asAt).toLocaleDateString("en-AU", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              </time>
            </>
          ) : null}
          . Reused under {page.notes.licence || "CC-BY-4.0"}. The AEC does not endorse this
          site or its analysis. <ReportErrorLink surface="AEC party funding" />
        </p>
        <p className="sh-people-note">
          Method: every figure is a sum or a count over returns lodged with the AEC, ordered
          only by an amount the AEC itself published. Nothing here is a ratio, a share, a rank
          or a score, and no figure is adjusted for inflation or restated. Payer names are
          reproduced as lodged; the source is not normalised, so one organisation can appear
          under several spellings, and we group only spellings that normalise identically.
          Payers are linked to an ASX listing on an exact normalised name or a human-verified
          alias only — a name that collides across stock codes is left unlinked entirely.
        </p>
      </div>
    </main>
  );
}
