import localFont from "next/font/local";
import "~/styles/uplift/alerts.css";
import { formatCompanyName } from "~/@/lib/company-name";
import { AlertsPanels } from "~/@/components/uplift/alerts/alerts-panels";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { isEligibleTopShortsInstrument } from "~/@/lib/top-shorts-filter";
import { getTopShortsSummary } from "~/app/actions/getTopShorts";
import { loadIndustryNames } from "~/app/alerts/industry-names";

/** `/alerts` in the uplift. The current one is app/alerts/page.tsx. */
export { metadata } from "~/app/alerts/page";

// As app/alerts/page.tsx.
export const revalidate = 21600;

/** The face of the large words, as on the home page. */
const wide = localFont({
  src: "../../../../fonts/archivo/Archivo-Latin-Wide-600.woff2",
  weight: "600",
  variable: "--font-uplift-wide",
  display: "swap",
});

/** The five most shorted, to start from. Without them the page asks its question alone. */
async function mostShorted() {
  const summary = await getTopShortsSummary("3m", 20).catch(() => undefined);
  return (summary?.timeSeries ?? [])
    .filter((item) => item != null && isEligibleTopShortsInstrument(item) && item.latestShortPosition > 0)
    .slice(0, 5)
    .map(({ productCode, name, latestShortPosition, industry }) => ({
      scope: "stock" as const,
      target: productCode,
      name: formatCompanyName(name, productCode) || productCode,
      pct: Math.round(latestShortPosition * 100) / 100,
      industry: industryLabel(industry),
    }));
}

export default async function AlertsPage() {
  const [industryNames, most] = await Promise.all([loadIndustryNames(), mostShorted()]);
  return (
    <main id="content" className={wide.variable}>
      <AlertsPanels industryNames={industryNames} most={most} />
    </main>
  );
}
