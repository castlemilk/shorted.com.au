import "~/styles/uplift/ideas.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getThemeHubStats } from "~/app/actions/getThemeData";
import { metadata as current } from "~/app/themes/page";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { ThemeTiles } from "~/@/components/uplift/ideas/theme-tiles";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { THEMES } from "~/@/lib/themes/registry";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/themes` in the uplift. The current one is app/themes/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Stock Themes" });

// As app/themes/page.tsx: the words are right with or without the one live read.
export const revalidate = 21600;

const URL = `${siteConfig.url}/themes`;

export default async function ThemesPage() {
  const themes = Object.values(THEMES);
  const stats = await getThemeHubStats(themes.map((theme) => theme.slug));
  const empty = Object.keys(stats).length === 0;
  if (empty) await bailOnEmptyRender();

  return (
    <main id="content" className="sh-page sh-page--flat">
      {empty && <span hidden data-isr-shell="empty" />}
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Themes", url: URL },
        ]}
      />
      <ItemListStructuredData
        name="ASX Stock Themes"
        description="Curated ASX stock baskets ranked by short interest, from official ASIC data."
        itemType="WebPage"
        items={themes.map((theme) => ({
          name: theme.h1,
          url: `${URL}/${theme.slug}`,
          description: theme.dek,
        }))}
      />

      <PageHead
        kicker="Themes"
        title="ASX stock themes"
        art="themes"
        lead="Hand-curated baskets of ASX codes, each ranked by how much of its register is sold short: the lithium complex, the magnet stocks, the uranium restarts, the software multiples."
      />

      <ThemeTiles themes={themes} stats={stats} />

      <div className="sh-prose">
        <p>
          For a rule-based cut of the whole market instead, use the{" "}
          <TextLink href="/scans">daily scans</TextLink> or the{" "}
          <TextLink href="/screener">screener</TextLink>.
        </p>
        <p>
          Membership is curated by hand and verified against company metadata, not inferred from a
          sector label. A wrong member is worse than a missing one. Short positions come from official
          ASIC reports with a T+4 trading-day delay. See also{" "}
          <TextLink href="/top">most shorted ASX stocks</TextLink>,{" "}
          <TextLink href="/scans">short interest scans</TextLink> and{" "}
          <TextLink href="/industry-intelligence">industry intelligence</TextLink>.
        </p>
      </div>
    </main>
  );
}
