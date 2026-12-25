import { type Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import MetricsClient from "./metrics-client";
import { getStatisticsWithTimeout } from "./statistics";

export const metadata: Metadata = {
  title: "Metrics — Platform Traction & Growth",
  description:
    "See the numbers behind Shorted.com.au — companies tracked, data pipeline throughput, infrastructure scale, and growth metrics for Australia's short position intelligence platform.",
  keywords: [
    "Shorted metrics",
    "platform traction",
    "ASX data coverage",
    "short position data",
    "startup metrics",
    "data pipeline",
  ],
  openGraph: {
    title: "Metrics — Platform Traction & Growth",
    description:
      "See the numbers behind Shorted.com.au — companies tracked, data pipeline throughput, and infrastructure scale.",
    url: `${siteConfig.url}/metrics`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "Metrics — Platform Traction & Growth",
    description:
      "See the numbers behind Shorted.com.au — companies tracked, data pipeline throughput, and infrastructure scale.",
  },
  alternates: {
    canonical: `${siteConfig.url}/metrics`,
  },
};

export const revalidate = 1800;

export default async function Page() {
  const statistics = await getStatisticsWithTimeout();
  return <MetricsClient statistics={statistics} />;
}
