import { loadStockRegisters } from "~/app/actions/ownershipExplorer";
import { LEDE, LLM_SOURCE, REPORT_SUBJECT, TITLE, URL, registersPage } from "~/app/ownership/stocks/registers-data";
import { OwnershipPlate } from "~/@/components/ownership/ownership-plate";
import { RegistersExplorer } from "~/@/components/ownership/registers-explorer";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { OwnershipMethod } from "~/@/components/uplift/people/ownership-method";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";

/** `/ownership/stocks` in the uplift: every register. The current one is app/ownership/stocks/page.tsx. */
export { metadata } from "~/app/ownership/stocks/page";

// As app/ownership/stocks/page.tsx.
export const revalidate = 21600;

const PATH = "/ownership/stocks";

export default async function RegistersPage() {
  const { registers, asOf, plate, sourceLines, jsonLd, shell } = await registersPage();
  return (
    <main
      id="content"
      className="sh-page sh-page--flat"
      data-public-document={shell ? undefined : "ownership-stocks-v1"}
    >
      <JsonLd data={jsonLd} />
      <LLMMeta
        title={TITLE}
        description={LEDE}
        url={URL}
        dataSource={LLM_SOURCE}
        dataFrequency="daily"
        keywords={["substantial holders", "substantial holder registers", "ASX ownership"]}
        lastUpdated={asOf || undefined}
      />
      <BreadcrumbStructuredData
        items={[
          { label: "Ownership", href: "/ownership" },
          { label: "Registers", href: PATH },
        ]}
      />
      <PageHead
        crumbs={[{ label: "Ownership", href: "/ownership" }, { label: "Registers" }]}
        kicker="Ownership"
        title="Registers by stock"
        lead={LEDE}
      />
      <div className="sh-kept">
        <OwnershipPlate items={plate} />
      </div>
      <ShellMark when={shell} />
      <Bench>
        <RegistersExplorer initial={registers} loadPage={loadStockRegisters} basePath={PATH} />
      </Bench>
      <OwnershipMethod lines={sourceLines} subject={REPORT_SUBJECT} />
    </main>
  );
}
