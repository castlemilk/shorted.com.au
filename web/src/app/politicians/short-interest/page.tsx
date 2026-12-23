import type { Metadata } from "next";
import Link from "next/link";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { LLMMeta } from "@/components/seo/llm-meta";
import {
  CaveatNote,
  ShortInterestCaveat,
  SourceLine,
} from "@/components/politicians/compliance";
import { PoliticiansSectionNav } from "@/components/politicians/explorer/section-nav";
import {
  ShortInterestOverlapExplorer,
  type ShortInterestOverlapMember,
  type ShortInterestOverlapRow,
} from "@/components/politicians/short-interest-overlap-explorer";
import {
  listShortInterestOverlap,
  listStockPoliticians,
} from "~/app/actions/getPoliticians";
import { bailOnEmptyRender } from "~/app/actions/config";
import { pageTitle, eyebrow, lede } from "@/lib/typography";

const URL = "https://shorted.com.au/politicians/short-interest";
const TITLE = "Declared Interests in Heavily Shorted ASX Companies";
const DESCRIPTION =
  "Companies carrying short interest that federal parliamentarians declare an interest in. Short interest is a market-wide ASIC figure for the company and says nothing about any member's holding.";

export const revalidate = 21600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL },
  openGraph: { type: "website", url: URL, title: TITLE, description: DESCRIPTION, siteName: "Shorted", locale: "en_AU" },
  twitter: { card: "summary_large_image", creator: "@shorted___" },
};

const MEMBER_LOOKUP_CONCURRENCY = 8;
const MEMBER_LOOKUP_TIMEOUT_MS = 2500;

async function fetchMembersForStock(
  stockCode: string,
): Promise<ShortInterestOverlapMember[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const resp = await Promise.race([
      listStockPoliticians(stockCode),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), MEMBER_LOOKUP_TIMEOUT_MS);
      }),
    ]);
    if (!resp?.interests?.length) return [];

    const bySlug = new Map<string, ShortInterestOverlapMember>();
    for (const item of resp.interests) {
      const p = item.politician;
      if (!p?.slug || bySlug.has(p.slug)) continue;
      bySlug.set(p.slug, {
        slug: p.slug,
        displayName: p.displayName,
        partyAb: p.partyAb ?? "",
        chamber: p.chamber ?? "",
        stateCode: p.stateCode ?? "",
      });
    }
    return [...bySlug.values()].sort((a, b) =>
      a.displayName.localeCompare(b.displayName),
    );
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function enrichMembersBatch(
  stockCodes: readonly string[],
): Promise<Map<string, ShortInterestOverlapMember[]>> {
  const results = new Map<string, ShortInterestOverlapMember[]>();
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < stockCodes.length) {
      const code = stockCodes[cursor++];
      if (!code) continue;
      const members = await fetchMembersForStock(code);
      results.set(code, members);
    }
  }

  const workers = Array.from(
    { length: Math.min(MEMBER_LOOKUP_CONCURRENCY, stockCodes.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

export default async function ShortInterestOverlapPage() {
  const data = await listShortInterestOverlap(2, 60);
  if (!data || data.overlaps.length === 0) await bailOnEmptyRender();

  const overlaps = data?.overlaps ?? [];
  const membersByStock = await enrichMembersBatch(
    overlaps.map((o) => o.stockCode),
  );

  const rows: ShortInterestOverlapRow[] = overlaps.map((o) => ({
    stockCode: o.stockCode,
    companyName: o.companyName,
    industry: o.industry ?? "",
    shortPercent: o.shortPercent,
    politicianCount: o.politicianCount,
    partyCounts: (o.partyCounts ?? []).map((pc) => ({
      partyAb: pc.partyAb ?? "",
      party: pc.party ?? "",
      politicianCount: pc.politicianCount ?? 0,
    })),
    members: membersByStock.get(o.stockCode) ?? [],
  }));

  return (
    <>
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="Registers of Members'/Senators' Interests (APH); short positions (ASIC)"
        dataFrequency="daily short data; register continuous during sitting periods"
      />
      <DashboardLayout>
        <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
          <header className="space-y-3">
            <p className={eyebrow}>
              <Link href="/politicians" className="hover:underline">
                Parliament&rsquo;s Portfolio
              </Link>
            </p>
            <h1 className={pageTitle}>Declared interests in shorted companies</h1>
            <p className={lede}>
              Companies carrying short interest that federal parliamentarians declare an interest in.
              Two separate public facts, shown together.
            </p>
            <PoliticiansSectionNav active="short-interest" />
          </header>

          {/* The caveat comes from the API response, so the wording lives in one
              place and cannot drift from what the data means. */}
          <ShortInterestCaveat note={data?.disclosureNote} />

          <ShortInterestOverlapExplorer rows={rows} />

          <section
            aria-label="Weekly portfolio short-exposure brief"
            className="flex flex-col gap-3 rounded-lg border border-border/80 bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1">
              <p className="text-xs font-medium text-foreground">
                Weekly Portfolio Short-Risk Brief
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Get a weekly summary of ASIC T+4 short-interest shifts and dated parliamentary
                register additions or removals matching your own ASX holdings.
              </p>
            </div>
            <Link
              href="/portfolio"
              prefetch={false}
              className="inline-flex h-11 shrink-0 items-center justify-center rounded-md border border-input bg-background px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted sm:h-9"
            >
              Open portfolio brief →
            </Link>
          </section>

          <footer className="space-y-3 border-t pt-6">
            <SourceLine surface="short-interest overlap" />
            <CaveatNote />
          </footer>
        </div>
      </DashboardLayout>
    </>
  );
}
