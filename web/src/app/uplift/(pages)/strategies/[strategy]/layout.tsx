import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { generateStaticParams as current } from "~/app/strategies/[strategy]/layout";
import { StrategyArtPlate } from "~/@/components/picks/strategy-art";
import { StrategyTabNav } from "~/@/components/strategies/strategy-tab-nav";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { strategyCapabilityEnabled } from "~/@/lib/strategies/capabilities";
import { getStrategy } from "~/@/lib/strategies/registry";
import { Slot } from "~/@/components/uplift/slot";

/**
 * A strategy's heading and tab bar, over the redrawn Overview and the four tabs that keep the
 * current content. One layout for all five, so changing tab keeps the bar and its scroll.
 * Reads nothing, as app/strategies/[strategy]/layout.tsx.
 */

// Next reads these from this file's own text. Closed, as the current one: an unknown strategy
// is a 404 before anything is sent.
export const dynamicParams = false;
export function generateStaticParams() {
  return current();
}

export default async function StrategyLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ strategy: string }>;
}) {
  const { strategy: slug } = await params;
  const seo = getStrategy(slug);
  if (!seo) notFound();
  return (
    <main id="content" className="sh-page sh-page--flat">
      <div className="sh-profile-head" data-scene-stage="">
        <PageHead
          crumbs={[{ label: "Strategies", href: "/strategies" }, { label: seo.h1 }]}
          kicker="Strategy"
          title={seo.h1}
          lead={seo.dek}
          actions={
            strategyCapabilityEnabled("compare") && (
              <ButtonLink href={`/strategies/compare?ids=${seo.slug}`} icon="compare">
                Compare
              </ButtonLink>
            )
          }
        />
        <StrategyArtPlate slug={seo.slug} />
      </div>
      <div className="sh-profile">
        <StrategyTabNav slug={seo.slug} />
        <Slot>{children}</Slot>
      </div>
    </main>
  );
}
