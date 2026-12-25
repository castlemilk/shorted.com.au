import { loadNoticeFeed } from "~/app/actions/ownershipExplorer";
import { LEDE, NOTICE_SOURCE, REPORT_SUBJECT, TITLE, URL, noticesPage } from "~/app/ownership/notices/notices-data";
import { metadata as current } from "~/app/ownership/notices/page";
import { ExternalLinkSymbol } from "~/@/components/ownership/external-link-glyph";
import { NoticeFeedExplorer } from "~/@/components/ownership/notice-feed-explorer";
import { OwnershipPlate } from "~/@/components/ownership/ownership-plate";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { OwnershipMethod } from "~/@/components/uplift/people/ownership-method";
import { ShellMark } from "~/@/components/uplift/people/shell-mark";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/ownership/notices` in the uplift. The current one is app/ownership/notices/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX substantial holding notices, on Shorted" });

// As app/ownership/notices/page.tsx.
export const revalidate = 21600;

const PATH = "/ownership/notices";

export default async function NoticesPage() {
  const { feed, holders, asOf, plate, sourceLines, jsonLd, failed } = await noticesPage();
  return (
    <main
      id="content"
      className="sh-page sh-page--flat"
      data-public-document={!failed && feed.rows.length > 0 ? "ownership-notices-v1" : undefined}
    >
      <JsonLd data={jsonLd} />
      <LLMMeta
        title={TITLE}
        description={LEDE}
        url={URL}
        dataSource={NOTICE_SOURCE}
        dataFrequency="daily"
        keywords={["substantial holding notices", "substantial holders", "ASX ownership"]}
        lastUpdated={asOf || undefined}
      />
      <BreadcrumbStructuredData
        items={[
          { label: "Ownership", href: "/ownership" },
          { label: "Notices", href: PATH },
        ]}
      />
      {/* The feed's ASX links point at it. */}
      <ExternalLinkSymbol />
      <PageHead
        crumbs={[{ label: "Ownership", href: "/ownership" }, { label: "Notices" }]}
        kicker="Ownership"
        title="Substantial holding notices"
        lead={LEDE}
      />
      <div className="sh-kept">
        <OwnershipPlate items={plate} />
      </div>
      <ShellMark when={failed} />
      <Bench>
        <NoticeFeedExplorer initial={feed} loadPage={loadNoticeFeed} holders={holders} basePath={PATH} />
      </Bench>
      <OwnershipMethod lines={sourceLines} subject={REPORT_SUBJECT} />
    </main>
  );
}
