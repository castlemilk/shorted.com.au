import { type Metadata } from "next";
import { pageTitle } from "~/@/lib/typography";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import Link from "next/link";
import { Database, ExternalLink } from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { AsicDataFreshness, latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { getTopShortsData } from "~/app/actions/getTopShorts";
import { JsonLd } from "~/@/components/seo/json-ld";
import { DATASETS, buildDataHubSchema, buildDatasetSchema, datasetCitation } from "./datasets";

export const metadata: Metadata = {
  // No brand: the root layout's `%s | Shorted` template appends it.
  title: "ASX Short Selling Datasets: Data Hub",
  description:
    "Explore ASX short selling datasets from 2010 onwards, with programmatic API access for research, journalism, and analysis.",
  keywords: [
    "ASX dataset",
    "short selling data",
    "ASIC data sources",
    "Australian stock data",
    "open finance data",
    "Dataset Search",
  ],
  openGraph: {
    title: "ASX Short Selling Datasets | Shorted",
    description:
      "Explore ASX short positions, stock prices and director trades, with links to the API documentation.",
    url: `${siteConfig.url}/data`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "ASX Short Selling Datasets | Shorted",
    description:
      "Explore ASIC-reported short positions, historical ASX stock prices and director trades.",
  },
  alternates: {
    canonical: `${siteConfig.url}/data`,
    languages: {
      "en-AU": `${siteConfig.url}/data`,
      "en": `${siteConfig.url}/data`,
      "x-default": `${siteConfig.url}/data`,
    },
  },
};

export const revalidate = 86400;

export default async function DataHubPage() {
  const breadcrumbItems = [{ label: "Data", href: "/data" }];
  // The Dataset's dateModified is the ASIC report date the data runs to. The
  // homepage's top-shorts read carries it, and the same arguments share its KV
  // and fetch-cache entries, so this costs no extra backend call. Without a
  // date the field is omitted rather than stamped with the render time.
  const topShorts = await getTopShortsData("3m", 10, 0).catch(() => undefined);
  const dataAsOf = latestAsicDataDate(topShorts?.timeSeries);

  return (
    <DashboardLayout>
      <BreadcrumbStructuredData items={breadcrumbItems} />
      {DATASETS.map((d) => (
        <JsonLd key={d.slug} data={buildDatasetSchema(d)} />
      ))}
      <JsonLd data={buildDataHubSchema(dataAsOf)} />
      <section className="mb-4 flex items-center gap-3">
        <div className="rounded-lg bg-primary/10 p-2">
          <Database className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h1 className={pageTitle}>
            Explore ASX short-selling data
          </h1>
          <p className="text-sm text-muted-foreground">
            Browse ASIC-reported short positions from June 2010, historical
            stock prices and director trades. Each dataset lists its source and
            suggested citation, with links to API documentation for programmatic access.
          </p>
        </div>
      </section>

      <Breadcrumbs items={breadcrumbItems} />

      <AsicDataFreshness date={dataAsOf} className="mt-2 text-sm text-muted-foreground" />

      <section className="mt-6 grid gap-4">
        {DATASETS.map((d) => (
          <article
            key={d.slug}
            id={d.slug}
            className="rounded-lg border bg-card p-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight">
                {d.name}
              </h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {d.description}
            </p>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs md:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">
                  {d.sources.length > 1 ? "Sources" : "Source"}
                </dt>
                {d.sources.map((source) => {
                  const href = safeExternalHref(source.url);
                  return (
                    <dd key={source.url}>
                      {href ? (
                        <a href={href} className="underline hover:no-underline">
                          {source.label}
                        </a>
                      ) : source.label}
                    </dd>
                  );
                })}
              </div>
              {d.temporalCoverage && (
                <div>
                  <dt className="text-muted-foreground">Temporal coverage</dt>
                  <dd className="font-mono">{d.temporalCoverage}</dd>
                </div>
              )}
              <div>
                <dt className="text-muted-foreground">RPC</dt>
                <dd className="font-mono">{d.rpcName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Format</dt>
                <dd className="font-mono">JSON over Connect-RPC</dd>
              </div>
            </dl>

            <p className="mt-3 text-xs text-muted-foreground">
              <span className="font-medium">Suggested citation</span>{" "}
              <cite className="not-italic">{datasetCitation(d)}</cite>
            </p>

            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                Variables ({d.variables.length})
              </summary>
              <ul className="mt-2 space-y-1 text-xs">
                {d.variables.map((v) => (
                  <li key={v.name} className="flex gap-2">
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                      {v.name}
                    </code>
                    <span className="text-muted-foreground">{v.description}</span>
                    <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                      {v.unit}
                    </span>
                  </li>
                ))}
              </ul>
            </details>

            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href={d.browseHref}
                className="inline-flex items-center gap-1 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                Explore data
              </Link>
              <Link
                href="/docs/api"
                className="inline-flex items-center gap-1 rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                API documentation
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </article>
        ))}
      </section>

      <section id="citation" className="mt-8 rounded-lg border bg-card p-5">
        <h2 className="text-lg font-semibold tracking-tight">
          Research enquiries
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Check each source’s conditions and the{" "}
          <Link href="/docs/data-licence" className="underline hover:no-underline">
            data licence guide
          </Link>{" "}
          before reuse. Programmatic access requires an API token under{" "}
          <Link href="/terms" className="underline hover:no-underline">
            Shorted’s terms
          </Link>
          . For research collaborations or methodology questions, email{" "}
          <a href="mailto:ben@shorted.com.au" className="underline hover:no-underline">
            ben@shorted.com.au
          </a>
          .
        </p>
      </section>
    </DashboardLayout>
  );
}
