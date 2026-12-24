import "~/styles/uplift/list-pages.css";
import { loadIndustryNames } from "~/app/alerts/industry-names";
import { AlertsPanels } from "~/@/components/uplift/alerts/alerts-panels";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink } from "~/@/components/uplift/primitives";

/** `/alerts` in the uplift. The current one is app/alerts/page.tsx. */
export { metadata } from "~/app/alerts/page";

// As app/alerts/page.tsx.
export const revalidate = 21600;

export default async function AlertsPage() {
  return (
    <main id="content" className="sh-page sh-page--flat sh-lists">
      <PageHead
        kicker="Workspace"
        title="Short interest alerts"
        lead="Know when a short position crosses a level, moves sharply between reports or enters its industry’s top ten, for one stock or a whole industry. Each alert is checked against every new ASIC report."
        actions={
          <ButtonLink href="/industry-intelligence" iconRight="arrow-right">
            Industry intelligence
          </ButtonLink>
        }
      />
      <AlertsPanels industryNames={await loadIndustryNames()} />
    </main>
  );
}
