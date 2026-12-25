import { notFound } from "next/navigation";
import { bailOnEmptyRender } from "~/app/actions/config";
import { isUnknownRegister, readRegister, registerCompany } from "~/app/ownership/stocks/[code]/register-data";
import { NamedFilerRegister } from "~/@/components/ownership/traders/named-filer-register";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { AUSTRALIAN_INVESTORS_PATH } from "~/@/lib/ownership/australian-investors";
import { currentFilerRow, disclosureRow } from "~/@/lib/ownership/investor-disclosures";
import { REGISTER_CODE_PATTERN } from "~/@/lib/ownership/kinds";

/**
 * `/ownership/traders/asx/[code]/holders` in the uplift. The current one is
 * app/ownership/traders/asx/[code]/holders/page.tsx.
 */
export { generateMetadata } from "~/app/ownership/traders/asx/[code]/holders/page";

export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ code: string }> {
  return [];
}

export default async function FiledNamesPage({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  if (!REGISTER_CODE_PATTERN.test(code)) notFound();
  const data = await readRegister(code);
  if (isUnknownRegister(data)) notFound();
  if (!data.asOf) await bailOnEmptyRender();
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        crumbs={[
          { label: "Ownership", href: "/ownership" },
          { label: "Australian investors", href: AUSTRALIAN_INVESTORS_PATH },
          { label: `${code} filers` },
        ]}
        kicker="Ownership"
        title={`${code} substantial holding filers`}
        mark={<StockLogo code={code} size={44} />}
        lead={`Follow a filing name at ${registerCompany(code, data)}. A filer can be a person, a group or a company.${
          data.asOf ? ` Register read to ${data.asOf}.` : ""
        }`}
      />
      {data.asOf ? (
        <div className="sh-kept">
          <NamedFilerRegister
            code={code}
            current={data.holders.map(currentFilerRow)}
            history={data.history.map(disclosureRow)}
            limited={data.historyTotal > data.history.length}
          />
        </div>
      ) : (
        <p role="status">The issuer register is temporarily unavailable.</p>
      )}
    </main>
  );
}
