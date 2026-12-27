import { type Metadata } from "next";
import { pageTitle } from "~/@/lib/typography";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { siteConfig } from "~/@/config/site";
import {
  Breadcrumbs,
  BreadcrumbStructuredData,
} from "~/@/components/seo/breadcrumbs";
import { loadStockOrFail } from "~/app/shorts/[stockCode]/stock-page-data";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { canonicalSlug, parsePair } from "./pair-code";
import { fmtCap, fmtInt, pairView } from "./pair-view";
import { lastClose } from "~/@/lib/stocks/last-close";

type PageProps = {
  params: Promise<{ pair: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { pair } = await params;
  const parsed = parsePair(pair);
  if (!parsed) {
    return {
      title: "Comparison Not Found",
      robots: { index: false, follow: false },
    };
  }
  const [a, b] = parsed;
  const canonical = canonicalSlug(a, b);
  const [lo, hi] = canonical.split("-vs-") as [string, string];

  const title = `${lo} vs ${hi} — ASX Short Interest Comparison`;
  const description = `Side-by-side comparison of ${lo} and ${hi} short positions on the ASX using official ASIC data. Short interest %, industry, reported short positions, and trend — updated daily with T+4 delay.`;

  return {
    title,
    description,
    keywords: [
      `${lo} vs ${hi}`,
      `${lo} vs ${hi} short interest`,
      `${lo} vs ${hi} ASX comparison`,
      `${lo} or ${hi} shorted`,
      "ASX peer comparison short interest",
      "ASIC short position comparison",
    ],
    openGraph: {
      title,
      description,
      url: `${siteConfig.url}/compare/${canonical}`,
      siteName: siteConfig.name,
      type: "article",
      locale: "en_AU",
      // No `images` key: this route ships its own opengraph-image.tsx and an
      // explicit `images` here would SHADOW the file convention.
    },
    twitter: {
      site: "@shorted___",
      creator: "@shorted___",
      card: "summary_large_image",
      title,
      description,
    },
    alternates: {
      canonical: `${siteConfig.url}/compare/${canonical}`,
      languages: {
        "en-AU": `${siteConfig.url}/compare/${canonical}`,
        "x-default": `${siteConfig.url}/compare/${canonical}`,
      },
    },
  };
}

export const revalidate = 86400;

// On-demand ISR, the stock pages' rule: a dynamic segment is statically
// optimised only when generateStaticParams EXISTS. Without it every pair
// rendered per request (`private, no-store`, measured 2026-10-21) and the
// revalidate above was inert. Empty, so each pair generates on its first
// request. Its only read, getStock, runs in unstable_cache over
// serverFetchOutsideNextCache, so a regeneration cannot trip the no-store
// landmine; the daily sync's shorts-data revalidation busts it.
export const dynamicParams = true;
export function generateStaticParams(): Array<{ pair: string }> {
  return [];
}

export default async function ComparePage({ params }: PageProps) {
  const { pair } = await params;
  const parsed = parsePair(pair);
  if (!parsed) {
    notFound();
  }
  const [a, b] = parsed;
  const canonical = canonicalSlug(a, b);

  // 301 non-canonical orderings to the alphabetical form.
  if (pair !== canonical) {
    redirect(`/compare/${canonical}`);
  }

  const [lo, hi] = canonical.split("-vs-") as [string, string];

  // A code the API does not know is a 404. A transient read FAILS the render
  // instead: under ISR a 404 is cached like any page, so answering a blip with
  // notFound() would hide a live pair for up to a day (and a background
  // regeneration would replace the good page with it). A failed render caches
  // nothing and keeps serving the last good page.
  const [stockA, stockB] = await Promise.all([
    loadStockOrFail(lo),
    loadStockOrFail(hi),
  ]);

  const {
    pctA,
    pctB,
    posA,
    posB,
    nameA,
    nameB,
    industryA,
    industryB,
    asOfIso,
    asOfDisplay,
    sameIndustry,
    moreShorted,
    diffPct,
    pairCaveats,
    breadcrumbItems,
    webPageSchema,
  } = pairView(lo, hi, stockA, stockB);

  return (
    <main className="min-h-screen">
      <BreadcrumbStructuredData items={breadcrumbItems} />
      <JsonLd data={webPageSchema} />
      <LLMMeta
        title={`${lo} vs ${hi} — ASX Short Interest Comparison`}
        description={`Side-by-side comparison of ASIC short positions for ${nameA} (${lo}) and ${nameB} (${hi}).`}
        keywords={[`${lo} vs ${hi}`, `${lo} short interest`, `${hi} short interest`, "ASX comparison"]}
        url={`${siteConfig.url}/compare/${canonical}`}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={asOfIso ?? undefined}
      />

      <div className="container mx-auto max-w-4xl px-4 py-8">
        <div className="mb-4">
          <Breadcrumbs items={breadcrumbItems} />
        </div>

        <article>
          <h1 className={pageTitle}>
            {lo} vs {hi} — ASX Short Interest Comparison
          </h1>
          <p className="mt-3 text-base text-muted-foreground leading-relaxed">
            Side-by-side comparison of short positions for{" "}
            <Link
              href={`/shorts/${lo}`}
              className="underline hover:no-underline"
            >
              {nameA} (ASX:{lo})
            </Link>{" "}
            and{" "}
            <Link
              href={`/shorts/${hi}`}
              className="underline hover:no-underline"
            >
              {nameB} (ASX:{hi})
            </Link>
            , based on official ASIC daily short position reports
            {asOfDisplay ? ` (as of ${asOfDisplay}, T+4 reporting delay)` : " (T+4 reporting delay)"}.
          </p>

          <p className="mt-3 text-base leading-relaxed">
            {moreShorted ? (
              <>
                <strong>{moreShorted}</strong> is more heavily shorted, with{" "}
                <strong>{(moreShorted === lo ? pctA : pctB).toFixed(2)}%</strong>{" "}
                of shares reported as short positions against{" "}
                <strong>{(moreShorted === lo ? pctB : pctA).toFixed(2)}%</strong>{" "}
                for <strong>{moreShorted === lo ? hi : lo}</strong> — a gap of{" "}
                <strong>{diffPct.toFixed(2)} percentage points</strong>.{" "}
                {sameIndustry
                  ? `Both companies sit in the ${industryA} sector, making the spread a direct peer-positioning comparison.`
                  : industryA && industryB
                    ? `${lo} operates in ${industryA} while ${hi} operates in ${industryB}, so sector-level positioning differs.`
                    : null}
              </>
            ) : (
              <>
                Both {lo} and {hi} have the same reported short interest of{" "}
                <strong>{pctA.toFixed(2)}%</strong>
                {asOfDisplay ? ` as of ${asOfDisplay}` : ""}.
              </>
            )}
          </p>

          {pairCaveats.length > 0 && (
            <aside
              aria-label="Comparison data caveats"
              className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-muted-foreground space-y-1.5"
            >
              <p className="font-medium text-foreground">
                Data continuity &amp; date alignment notice
              </p>
              {pairCaveats.map((caveat, idx) => {
                const safeHref = safeExternalHref(caveat.sourceUrl);
                return (
                  <p key={`${caveat.kind}-${idx}`} className="leading-relaxed">
                    {caveat.message}
                    {safeHref && caveat.sourceLabel ? (
                      <>
                        {" "}
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-2 hover:text-foreground"
                        >
                          {caveat.sourceLabel}
                        </a>
                        .
                      </>
                    ) : null}
                  </p>
                );
              })}
            </aside>
          )}

          <section
            aria-label="Side-by-side comparison"
            className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            {[
              {
                code: lo,
                name: nameA,
                pct: pctA,
                positions: posA,
                industry: industryA,
                daysToCover: stockA.daysToCover,
                marketCap: stockA.marketCap,
                finalClose: lastClose(stockA),
              },
              {
                code: hi,
                name: nameB,
                pct: pctB,
                positions: posB,
                industry: industryB,
                daysToCover: stockB.daysToCover,
                marketCap: stockB.marketCap,
                finalClose: lastClose(stockB),
              },
            ].map((s) => (
              <div
                key={s.code}
                className="rounded-lg border bg-card p-4 md:p-5"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-xl font-semibold tracking-tight">
                    <Link
                      href={`/shorts/${s.code}`}
                      className="hover:underline"
                    >
                      {s.code}
                    </Link>
                  </h2>
                  {moreShorted === s.code && (
                    <span className="text-xs font-medium rounded-full bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200 px-2 py-0.5">
                      More shorted
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">{s.name}</p>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-muted-foreground">Short interest</dt>
                    <dd className="font-semibold text-base tabular-nums">
                      {s.pct > 0 ? `${s.pct.toFixed(2)}%` : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Reported positions</dt>
                    <dd className="font-semibold text-base tabular-nums">
                      {fmtInt(s.positions)}
                    </dd>
                  </div>
                  {s.daysToCover && s.daysToCover > 0 ? (
                    <div>
                      <dt className="text-muted-foreground">Days to cover</dt>
                      <dd className="font-semibold text-base tabular-nums">
                        {s.daysToCover.toFixed(1)}d
                      </dd>
                    </div>
                  ) : null}
                  {s.marketCap && s.marketCap > 0 ? (
                    <div>
                      <dt className="text-muted-foreground">Market cap</dt>
                      <dd className="font-semibold text-base tabular-nums">
                        {fmtCap(s.marketCap)}
                      </dd>
                    </div>
                  ) : null}
                  {s.finalClose && s.finalClose > 0 ? (
                    <div>
                      <dt className="text-muted-foreground">Last close</dt>
                      <dd className="font-semibold text-base tabular-nums">
                        A${s.finalClose.toFixed(s.finalClose < 2 ? 3 : 2)}
                      </dd>
                    </div>
                  ) : null}
                  <div className="col-span-2">
                    <dt className="text-muted-foreground">Industry</dt>
                    <dd className="font-semibold text-base">
                      {s.industry || "—"}
                    </dd>
                  </div>
                </dl>
              </div>
            ))}
          </section>

          {industryA && industryB && industryA === industryB && (
            <p className="mt-6 text-sm text-muted-foreground">
              Both {lo} and {hi} operate in the{" "}
              <strong>{industryA}</strong> industry — industry-level short
              positioning may reflect broader sector sentiment rather than
              stock-specific views.
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2.5 text-xs">
            <Link
              href={`/alerts?stock=${encodeURIComponent(lo)}`}
              prefetch={false}
              className="inline-flex items-center rounded-md border border-border bg-card px-3 py-1.5 font-medium text-foreground hover:bg-muted transition-colors"
            >
              Set short alert on {lo}
            </Link>
            <Link
              href={`/alerts?stock=${encodeURIComponent(hi)}`}
              prefetch={false}
              className="inline-flex items-center rounded-md border border-border bg-card px-3 py-1.5 font-medium text-foreground hover:bg-muted transition-colors"
            >
              Set short alert on {hi}
            </Link>
            <Link
              href={`/strategies/short-backtest?code=${encodeURIComponent(lo)}`}
              prefetch={false}
              className="inline-flex items-center rounded-md border border-border bg-card px-3 py-1.5 font-medium text-foreground hover:bg-muted transition-colors"
            >
              Backtest {lo} short rules
            </Link>
          </div>

          <div className="mt-8">
            <DigestSubscribeStrip context="compare" stockCode={lo} />
          </div>

          <p className="mt-8 text-xs text-muted-foreground">
            Source: official ASIC short position reports (T+4 delay).{" "}
            <Link href="/methodology" prefetch={false} className="underline hover:no-underline">
              Methodology
            </Link>
            {" · "}
            <Link href="/disclaimer" prefetch={false} className="underline hover:no-underline">
              Disclaimer — not financial advice
            </Link>
            .
          </p>
        </article>
      </div>
    </main>
  );
}
