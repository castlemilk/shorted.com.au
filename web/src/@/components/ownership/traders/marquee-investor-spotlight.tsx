import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
  investorBySlug,
  investorCodes,
  investorHref,
} from "~/@/lib/ownership/australian-investors";

const MARQUEE_DOSSIERS: ReadonlyArray<{
  slug: string;
  group: string;
  headline: string;
  crossMarketBadge?: string;
}> = [
  {
    slug: "gina-rinehart",
    group: "Hancock Prospecting",
    headline: "7 ASX substantial holdings + US SEC Form 13F",
    crossMarketBadge: "US 13F · US$5.75B",
  },
  {
    slug: "andrew-and-nicola-forrest",
    group: "Tattarang & Minderoo",
    headline: "Fortescue (FMG 36.74%) + parliamentary records",
  },
  {
    slug: "kerry-stokes",
    group: "Australian Capital Equity",
    headline: "SGH (50.93%) + parliamentary & AEC records",
  },
  {
    slug: "chris-ellison",
    group: "Mineral Resources",
    headline: "Mineral Resources (MIN 10.54%) + public records",
  },
];

export function MarqueeInvestorSpotlight() {
  const cards = MARQUEE_DOSSIERS.flatMap((entry) => {
    const person = investorBySlug(entry.slug);
    if (!person) return [];
    const codes = investorCodes(person);
    return [
      {
        ...entry,
        person,
        codes,
        hasGifts: Boolean(person.publicRecordQueries?.length),
        hasAec: Boolean(person.aecDonorQueries?.length),
      },
    ];
  });

  if (cards.length === 0) return null;

  return (
    <section
      aria-label="Featured Australian investor dossiers"
      className="space-y-3 rounded-xl border bg-card/60 p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
            Deep-Dive Dossiers
          </p>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Compare Australia&rsquo;s largest disclosed portfolios
          </h2>
        </div>
        <Link
          href="/alerts?condition=substantial-holder"
          prefetch={false}
          className="text-xs font-medium text-primary underline underline-offset-4 hover:decoration-2"
        >
          Track Form 603 / 604 / 605 alerts →
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <Link
            key={card.slug}
            href={investorHref(card.slug)}
            prefetch={false}
            className="group flex flex-col justify-between gap-3 rounded-lg border bg-background p-3.5 transition-colors hover:border-primary/50 hover:bg-accent/20"
          >
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground group-hover:text-primary">
                    {card.person.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {card.group}
                  </p>
                </div>
                <ArrowUpRight
                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
                  aria-hidden="true"
                />
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {card.headline}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap gap-1">
                {card.codes.slice(0, 5).map((code) => (
                  <span
                    key={`${card.slug}-${code}`}
                    className="rounded border bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground"
                  >
                    {code}
                  </span>
                ))}
                {card.codes.length > 5 ? (
                  <span className="rounded border bg-muted/30 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    +{card.codes.length - 5}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-1 text-[10px]">
                {card.crossMarketBadge ? (
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-medium text-primary">
                    {card.crossMarketBadge}
                  </span>
                ) : null}
                {card.hasGifts ? (
                  <span className="rounded-full border border-border/80 bg-muted/40 px-2 py-0.5 text-muted-foreground">
                    APH Gifts
                  </span>
                ) : null}
                {card.hasAec ? (
                  <span className="rounded-full border border-border/80 bg-muted/40 px-2 py-0.5 text-muted-foreground">
                    AEC Funding
                  </span>
                ) : null}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
