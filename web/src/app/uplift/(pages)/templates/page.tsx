import "~/styles/uplift/ideas.css";
import "~/styles/uplift/kept-page.css";
import "~/styles/uplift/tools2.css";
import { metadata as current } from "~/app/templates/page";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { Templates } from "~/@/components/uplift/desks/templates";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { STARTER_DASHBOARD_TEMPLATES } from "~/@/lib/dashboard-templates";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/templates` in the uplift. The current one is app/templates/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Short Interest Dashboard Templates" });

// As app/templates/page.tsx.
export const revalidate = 86400;

const URL = `${siteConfig.url}/templates`;

export default function TemplatesPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Dashboard Templates", url: URL },
        ]}
      />
      <LLMMeta
        title="ASX Short Interest Dashboard Templates"
        description="Ready-to-use interactive ASX short selling dashboard layouts with YAML export."
        keywords={["ASX dashboard templates", "short interest dashboard", "ASX market monitor"]}
        url={URL}
        dataSource="ASIC"
        dataFrequency="daily"
      />
      <ItemListStructuredData
        name="ASX Short Interest Dashboard Templates"
        description="Ready-to-use ASX short interest dashboards with synchronized crosshairs, global variables, and portable YAML export."
        itemType="WebPage"
        items={STARTER_DASHBOARD_TEMPLATES.map((template) => ({
          name: template.name,
          url: `${URL}#${template.id}`,
          description: template.tagline,
        }))}
      />
      <PageHead
        kicker="Workspace"
        title="ASX short interest dashboard templates"
        lead="Ready-made dashboards built on ASIC’s short position figures. Try one here, then copy it to your own and change it."
        actions={
          <ButtonLink href="/calculators?tab=portfolio" icon="shield">
            Stress-test your portfolio
          </ButtonLink>
        }
      />
      <Templates templates={STARTER_DASHBOARD_TEMPLATES} />
      <div className="sh-kept">
        <DigestSubscribeStrip context="templates" />
      </div>
    </main>
  );
}
