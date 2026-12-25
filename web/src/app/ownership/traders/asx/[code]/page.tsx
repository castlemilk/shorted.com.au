import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { DirectorRecords } from "~/@/components/ownership/traders/director-records";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { graphHref } from "~/@/lib/ownership/graph-links";
import { registerHref } from "~/@/lib/ownership/kinds";
import {
  ASX_CODE,
  DIRECTOR_READ_LIMIT,
  directorHref,
  TRADERS_PATH,
} from "~/@/lib/ownership/traders";
import { lede, pageTitle } from "~/@/lib/typography";
import { directorRecords, readDirectorTrades } from "./directors-data";

export const revalidate = 21600;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ code: string }> {
  return [];
}

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const code = (await params).code.toUpperCase();
  await readDirectorTrades(code);
  // Canonicalise to `/insider-trading/[code]` so director-disclosure queries
  // consolidate onto one primary URL instead of cannibalising each other.
  return {
    title: `${code} director disclosures by name`,
    description: `Browse director interest changes for ASX:${code} and open the original company filings.`,
    alternates: { canonical: `https://shorted.com.au/insider-trading/${code}` },
    robots: { index: false, follow: true },
  };
}

export default async function AsxDirectorsPage({ params }: Props) {
  const raw = (await params).code;
  const code = raw.toUpperCase();
  if (!ASX_CODE.test(code)) notFound();
  const trades = await readDirectorTrades(code);
  const rows = directorRecords(trades);
  const crumbs = [
    { label: "Ownership", href: "/ownership" },
    { label: "Traders", href: TRADERS_PATH },
    { label: code, href: directorHref(code) },
  ];
  return (
    <DashboardLayout>
      <div className="mx-auto max-w-6xl space-y-7" data-public-document="ownership-trader-asx-v1">
        <Breadcrumbs items={crumbs} prefetch={false} />
        <header>
          <h1 className={pageTitle}>{code} director disclosures</h1>
          <p className={lede}>
            Changes in directors’ interests reported by ASX:{code}. Interests
            may be held directly or through another entity.
          </p>
        </header>
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-y py-3 text-sm">
          <p>
            {trades.length === DIRECTOR_READ_LIMIT
              ? `Latest ${DIRECTOR_READ_LIMIT} company records reviewed`
              : `${trades.length} company record${trades.length === 1 ? "" : "s"} reviewed`}
            . Only named changes with a reported quantity are shown.
          </p>
          <Link
            prefetch={false}
            href={graphHref("company", code)}
            className="text-primary underline-offset-4 hover:underline"
          >
            Explore {code} ownership graph →
          </Link>
          <Link
            prefetch={false}
            href={registerHref(code)}
            className="text-primary underline-offset-4 hover:underline"
          >
            Company ownership register →
          </Link>
        </div>
        <DirectorRecords code={code} rows={rows} />
      </div>
    </DashboardLayout>
  );
}
