import { bailOnEmptyRender } from "~/app/actions/config";
import { getHousingOverview } from "~/app/actions/getHousing";

/** What /housing/calculators says and starts from, for both looks of the page. */

export const URL = "https://shorted.com.au/housing/calculators";
export const TITLE = "Home Loan & Deposit Calculators — Australian House Prices";
export const DESCRIPTION =
  "Free Australian mortgage, deposit, stamp-duty and rent-vs-buy calculators — simulate repayments with extra payments and an offset, see rate-shock scenarios, work out years to a deposit, estimate transfer duty in every state, and project whether buying or renting leaves you better off.";

export const CALCULATORS_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: TITLE,
  description: DESCRIPTION,
  url: URL,
  applicationCategory: "FinanceApplication",
  operatingSystem: "Web",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "AUD" },
};

/** The national mean dwelling price from the ABS-fed tracker, in $10k steps, or $1m without it. */
export async function loadLiveDefault(): Promise<{ liveDefault: number; live: boolean }> {
  const overview = await getHousingOverview("");
  const national = overview?.metrics?.find(
    (m) => m.regionCode === "AUS" && m.measure === "mean_price",
  );
  const liveDefault = national?.value
    ? Math.round(national.value / 10_000) * 10_000
    : 1_000_000;
  // The hard-coded $1m default is this page's data-empty render: a minute in
  // the route cache, not the hour.
  if (!national?.value) await bailOnEmptyRender();
  return { liveDefault, live: Boolean(national?.value) };
}
