import Link from "next/link";
import { safeExternalHref } from "@/lib/safe-external-href";
import type { GrossShortSaleItem } from "~/server/gross-short-sales";
import type { AppendixCashRunwayRow } from "~/server/cash-runway";
import type { CommonwealthGrantRow } from "~/server/parliament-v2";

function formatShares(n: number): string {
  return new Intl.NumberFormat("en-AU").format(Math.round(n));
}

function formatAudCompact(n: number | null, currency = "AUD"): string {
  if (n === null || !Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const prefix = currency === "AUD" ? "A$" : `${currency} `;
  if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${prefix}${(abs / 1e3).toFixed(0)}k`;
  return `${sign}${prefix}${Math.round(abs).toLocaleString("en-AU")}`;
}

export function StockExtraSignals({
  stockCode,
  grossShort,
  cashRunway,
  grants,
}: {
  stockCode: string;
  grossShort: GrossShortSaleItem | null;
  cashRunway: AppendixCashRunwayRow | null;
  grants: CommonwealthGrantRow[];
}) {
  if (!grossShort && !cashRunway && grants.length === 0) {
    return null;
  }

  const runwaySourceHref = cashRunway ? safeExternalHref(cashRunway.sourceUrl) : null;
  const grossSourceHref = grossShort ? safeExternalHref(grossShort.sourceUrl) : null;

  return (
    <div className="space-y-4">
      {(grossShort !== null || cashRunway !== null) && (
        <section
          aria-label={`${stockCode} early short flow and cash runway`}
          className="rounded-lg border bg-card px-4 py-3.5 space-y-3 text-sm"
        >
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Leading ASX Signals
          </p>

          {grossShort && (
            <div className="space-y-1 border-b border-border/60 pb-2.5 last:border-b-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  T+1 Gross Short Flow
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {grossShort.grossShortPct !== null
                    ? `${grossShort.grossShortPct.toFixed(2)}%`
                    : "—"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed tabular-nums">
                {formatShares(grossShort.grossShortSales)} shares sold short on{" "}
                {grossShort.reportDate} (daily gross turnover before netting;
                distinct from ASIC T+4 net open positions).
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px]">
                <Link
                  href="/short-flow"
                  prefetch={false}
                  className="text-primary hover:underline"
                >
                  All T+1 short flow →
                </Link>
                {grossSourceHref && (
                  <a
                    href={grossSourceHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-muted-foreground hover:text-foreground hover:underline"
                  >
                    ASX report ↗
                  </a>
                )}
              </div>
            </div>
          )}

          {cashRunway && (
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  Quarterly Cash Runway (
                  {cashRunway.formType === "appendix_5b" ? "App. 5B" : "App. 4C"})
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {cashRunway.estimatedQuartersFunding !== null
                    ? `${cashRunway.estimatedQuartersFunding.toFixed(1)} qtrs`
                    : cashRunway.isCashFlowPositive
                      ? "CF positive"
                      : "—"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed tabular-nums">
                Funding:{" "}
                {formatAudCompact(
                  cashRunway.totalAvailableFundingAud,
                  cashRunway.currency,
                )}{" "}
                · Op. CF:{" "}
                {formatAudCompact(
                  cashRunway.netOperatingCashFlowAud,
                  cashRunway.currency,
                )}
                {cashRunway.quarterEndDate && ` (quarter ended ${cashRunway.quarterEndDate})`}.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px]">
                <Link
                  href="/cash-runway"
                  prefetch={false}
                  className="text-primary hover:underline"
                >
                  Cash runway screener →
                </Link>
                {runwaySourceHref && (
                  <a
                    href={runwaySourceHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-muted-foreground hover:text-foreground hover:underline"
                  >
                    ASX filing ↗
                  </a>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {grants.length > 0 && (
        <section
          aria-label={`${stockCode} Commonwealth grant awards`}
          className="rounded-lg border bg-card px-4 py-3.5 space-y-2.5 text-sm"
        >
          <div className="space-y-0.5">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Commonwealth Grants (GrantConnect)
            </p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Published Department of Finance grant awards matched strictly by
              exact ABN (CC-BY 4.0).
            </p>
          </div>
          <ul className="divide-y divide-border/60">
            {grants.map((grant) => {
              const href = safeExternalHref(grant.sourceUrl);
              return (
                <li key={grant.grantAwardId} className="py-2 first:pt-0 last:pb-0 space-y-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-foreground line-clamp-2">
                      {grant.programTitle || grant.agency}
                    </span>
                    <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-foreground">
                      {formatAudCompact(grant.valueAud)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {grant.agency}
                    {grant.approvalDate ? ` · ${grant.approvalDate}` : ""}
                    {grant.granteeAbn ? ` · ABN ${grant.granteeAbn}` : ""}
                  </p>
                  {href && (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-[11px] text-primary hover:underline"
                    >
                      GrantConnect {grant.grantAwardId} ↗
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
