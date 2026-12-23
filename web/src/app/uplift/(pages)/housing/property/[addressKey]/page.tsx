import "~/styles/uplift/places.css";
import { notFound } from "next/navigation";
import { prettifyAddressKey } from "~/app/housing/property/[addressKey]/address-name";
import type { generateMetadata as current } from "~/app/housing/property/[addressKey]/page";
import { PropertyHistoryView } from "~/@/components/housing/property-history-view-loader";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";

/**
 * `/housing/property/[addressKey]` in the uplift. The current one is
 * app/housing/property/[addressKey]/page.tsx. The history is the current view, unchanged: the
 * server decides what a visitor may see of one address, and nothing of it is in the page's HTML.
 */

export { generateMetadata } from "~/app/housing/property/[addressKey]/page";

export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ addressKey: string }> {
  return [];
}

export default async function PropertyPage({ params }: Parameters<typeof current>[0]) {
  const { addressKey } = await params;
  if (!addressKey) notFound();
  const name = prettifyAddressKey(addressKey);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <LLMMeta
        title={`${name} Property Price History`}
        description={`Price and listing history for ${name}.`}
        url={`https://shorted.com.au/housing/property/${addressKey}`}
        dataSource="realestate.com.au, domain.com.au, property.com.au"
        dataFrequency="daily"
        keywords={[`${name} price history`, `${name} listing history`]}
      />
      <PageHead
        crumbs={[{ label: "Housing", href: "/housing" }, { label: "Property" }]}
        kicker="Housing"
        title="Property price history"
        lead={`Price and listing history for ${name}.`}
      />
      <div className="sh-kept sh-pl-narrow">
        <PropertyHistoryView addressKey={addressKey} heading="h2" />
      </div>
    </main>
  );
}
