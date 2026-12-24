import { notFound } from "next/navigation";
import { siteConfig } from "~/@/config/site";
import {
  getMarketByDateStrict,
  isValidMarketDate,
} from "~/app/actions/market/getMarketByDate";
import { JsonLd } from "~/@/components/seo/json-ld";

/** What both looks of `/market/[date]` read and say about a day (docs/web-ui-uplift.md). */

export async function getMarketSnapshot(date: string) {
  const data = await getMarketByDateStrict(date, 50, 0);
  // Strict reads throw on exhausted retries and return null only for NotFound.
  // Keep an unexpected undefined response retryable rather than caching a 404.
  if (data === undefined) throw new Error("Market snapshot temporarily unavailable");
  if (!data?.stocks?.length) notFound();
  return data;
}

export function validateDate(dateStr: string): void {
  if (!isValidMarketDate(dateStr)) notFound();
}

export function formatDate(dateStr: string): string {
  const date = new Date(dateStr + "T00:00:00Z");
  return date.toLocaleDateString("en-AU", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function DateDatasetStructuredData({ date }: { date: string }) {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `ASX Short Positions - ${formatDate(date)}`,
    description: `Top 50 reported ASX securities with positive short positions for ${formatDate(date)}, including shares, ETFs and debt. ASIC publishes position data with a T+4 delay.`,
    url: `${siteConfig.url}/market/${date}`,
    temporalCoverage: date,
    creator: {
      "@type": "Organization",
      name: "Australian Securities and Investments Commission (ASIC)",
      url: "https://asic.gov.au",
    },
    publisher: {
      "@type": "Organization",
      name: siteConfig.name,
      url: siteConfig.url,
    },
  };

  return (
    <JsonLd data={structuredData} />
  );
}
