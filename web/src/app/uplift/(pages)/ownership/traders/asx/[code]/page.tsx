import { notFound } from "next/navigation";
import { directorRecords, readDirectorTrades } from "~/app/ownership/traders/asx/[code]/directors-data";
import { DirectorRecords } from "~/@/components/ownership/traders/director-records";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { graphHref } from "~/@/lib/ownership/graph-links";
import { registerHref } from "~/@/lib/ownership/kinds";
import { ASX_CODE, DIRECTOR_READ_LIMIT, TRADERS_PATH } from "~/@/lib/ownership/traders";

/** `/ownership/traders/asx/[code]` in the uplift. The current one is app/ownership/traders/asx/[code]/page.tsx. */
export { generateMetadata } from "~/app/ownership/traders/asx/[code]/page";

export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ code: string }> {
  return [];
}

export default async function AsxDirectorsPage({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  if (!ASX_CODE.test(code)) notFound();
  const trades = await readDirectorTrades(code);
  return (
    <main id="content" className="sh-page sh-page--flat" data-public-document="ownership-trader-asx-v1">
      <PageHead
        crumbs={[
          { label: "Ownership", href: "/ownership" },
          { label: "Traders", href: TRADERS_PATH },
          { label: code },
        ]}
        kicker="Insiders"
        title={`${code} director disclosures`}
        mark={<StockLogo code={code} size={44} />}
        lead={`Changes in directors’ interests reported by ASX:${code}. Interests may be held directly or through another entity.`}
        actions={
          <>
            <ButtonLink href={graphHref("company", code)}>Explore {code} ownership graph</ButtonLink>
            <ButtonLink href={registerHref(code)}>Company ownership register</ButtonLink>
          </>
        }
      />
      <p className="sh-people-note">
        {trades.length === DIRECTOR_READ_LIMIT
          ? `Latest ${DIRECTOR_READ_LIMIT} company records reviewed`
          : `${trades.length} company record${trades.length === 1 ? "" : "s"} reviewed`}
        . Only named changes with a reported quantity are shown.
      </p>
      <div className="sh-kept">
        <DirectorRecords code={code} rows={directorRecords(trades)} />
      </div>
    </main>
  );
}
