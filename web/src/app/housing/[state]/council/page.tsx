import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { CouncilIndexMap } from "~/@/components/housing/council/council-client";
import { CouncilIndexTable } from "~/@/components/housing/council/council-index-table";
import { SITE, councilIndexPath } from "~/@/lib/housing/council-page";
import { ALL_STATES, STATE_NAMES, slugToState, stateSlug } from "~/@/lib/housing/states";
import { cn } from "~/@/lib/utils";
import { eyebrow, pageTitle } from "~/@/lib/typography";
import { loadCouncilIndex } from "./council-index";
import { councilIndexTitle } from "./council-titles";
import { JsonLd } from "~/@/components/seo/json-ld";

export const revalidate = 86400;

interface PageProps {
  params: Promise<{ state: string }>;
}

export function generateStaticParams(): Array<{ state: string }> {
  return ALL_STATES.map((s) => ({ state: stateSlug(s) }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { state } = await params;
  const code = slugToState(state);
  if (!code) return {};
  const name = STATE_NAMES[code]!;
  const url = `${SITE}${councilIndexPath(code)}`;
  const title = councilIndexTitle(code);
  const description = `Every ${name} local government area in one place: ABS estimated resident population and growth, density, council-wide house medians, federal grants, dwelling approvals, SEIFA and hazard exposure.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, title, description, siteName: "Shorted", locale: "en_AU" },
    twitter: { card: "summary_large_image", title, description, creator: "@shorted___" },
  };
}

export default async function StateCouncilsPage({ params }: PageProps) {
  const { state } = await params;
  const code = slugToState(state);
  if (!code) notFound();
  const name = STATE_NAMES[code]!;
  const { councils, rows, dropsStamps, erpYear, approvalsThrough, medianPeriod, fagYear, url, itemList } =
    await loadCouncilIndex(code);

  return (
    <DashboardLayout>
      {(councils.length === 0) && <span hidden data-isr-shell="empty" />}
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: SITE },
          { name: "Housing", url: `${SITE}/housing` },
          { name, url: `${SITE}/housing/${stateSlug(code)}` },
          { name: "Councils", url },
        ]}
      />
      {councils.length ? (
        <JsonLd data={itemList} />
      ) : null}
      <div className="mx-auto max-w-6xl space-y-7 px-4 py-8 sm:py-10">
        <Breadcrumbs
          items={[
            { label: "Housing", href: "/housing" },
            { label: name, href: `/housing/${stateSlug(code)}` },
            { label: "Councils", href: councilIndexPath(code) },
          ]}
        />
        <header className="max-w-4xl border-b border-border/50 pb-6">
          <p className={cn(eyebrow, "mb-2 font-medium")}>Local government</p>
          <h1 className={cn(pageTitle, "leading-[1.08]")}>{name} councils</h1>
          <p className="mt-4 max-w-3xl text-base leading-relaxed text-muted-foreground">
            {code === "ACT" ? (
              <>
                The ACT has no local councils: the ACT Government delivers municipal services across the whole territory, which ABS treats
                as one unincorporated area.{" "}
                <Link href={`/housing/${stateSlug(code)}`} className="text-primary hover:underline">Explore ACT suburbs on the map →</Link>
              </>
            ) : (
              <>
                Every {name} local government area with the facts we hold for it. Population is the ABS estimated resident
                population{erpYear ? ` at 30 June ${erpYear}` : ""}; house medians are council-wide, not any suburb&rsquo;s. Sort the
                table by any column.
              </>
            )}
          </p>
        </header>

        {code !== "ACT" && rows.length > 1 ? (
          <section aria-label={`${name} council map`}>
            <CouncilIndexMap stateCode={code} councils={rows} dropsStamps={dropsStamps} />
          </section>
        ) : null}

        {councils.length === 0 ? (
          <p className="text-sm text-muted-foreground">Council data is loading. Please try again shortly.</p>
        ) : (
          <CouncilIndexTable stateCode={code} councils={rows} erpYear={erpYear} medianPeriod={medianPeriod} fagYear={fagYear} />
        )}
        <p className="text-[11px] leading-relaxed text-muted-foreground [text-wrap:pretty]">
          ABS ASGS 2024 local government areas and estimated resident population; council-wide medians from ABS Data by Region;
          grants from the Financial Assistance Grants (Dept of Infrastructure){fagYear ? `, ${fagYear},` : ""} per ABS resident; approvals
          from ABS Building Approvals{approvalsThrough ? `, 12 months to ${approvalsThrough}` : ""}; SEIFA 2021. Hazard shares are
          population-weighted over member suburbs a state layer covers, and shown only where covered suburbs hold at least half the
          council&rsquo;s residents; a dash means no source covers enough of it, not zero. ABS, Dept of Infrastructure and state data CC BY 4.0.
        </p>
      </div>
    </DashboardLayout>
  );
}
