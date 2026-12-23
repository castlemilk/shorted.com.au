"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import type { ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useQueryClient } from "@tanstack/react-query";
import {
  CircleAlert,
  ArrowUpRight,
  Building2,
  Clock3,
  Files,
  MessageSquare,
  Plus,
  TrendingUp,
} from "lucide-react";

import { PremiumGate } from "~/@/components/premium/premium-gate";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { Badge } from "~/@/components/ui/badge";
import { Button } from "~/@/components/ui/button";
import { cn } from "~/@/lib/utils";
import { pageTitle } from "~/@/lib/typography";
import { createAlertMonitor } from "~/app/actions/alerts";
import {
  ALERT_EVENTS_QUERY_KEY,
  ALERT_MONITORS_QUERY_KEY,
  buildMonitorSummary,
  conditionHelper,
  conditionUsesThreshold,
  thresholdUnit,
  type AlertCadence,
  type AlertCondition,
  type AlertScope,
} from "./alert-model";

/**
 * The monitor and event lists load after the builder. Each needs the account session
 * and the dialogs that confirm a delete, and each only fetches once the page is up,
 * so the first load stays on the builder. The alerts page is an account tool, not an
 * indexed page, so the lists do not render on the server.
 */
const AlertMonitorList = dynamic(
  () => import("./alert-monitor-list").then((mod) => mod.AlertMonitorList),
  {
    ssr: false,
    loading: () => <ListPlaceholder label="Loading your alerts" />,
  },
);
const AlertEventsList = dynamic(
  () => import("./alert-events-list").then((mod) => mod.AlertEventsList),
  {
    ssr: false,
    loading: () => <ListPlaceholder label="Loading recent alerts" />,
  },
);

function ListPlaceholder({ label }: { label: string }) {
  return (
    <p className="text-sm text-muted-foreground" role="status">
      {label}…
    </p>
  );
}

// Client-only, so the verification code is not part of the builder's first load. It
// renders only for an unverified account.
const EmailVerificationPrompt = dynamic(
  () =>
    import("~/@/components/email-verification-prompt").then(
      (mod) => mod.EmailVerificationPrompt,
    ),
  { ssr: false, loading: () => null },
);

type AlertDraft = {
  id?: string;
  scope: AlertScope;
  target: string;
  condition: AlertCondition;
  threshold: string;
  cadence: AlertCadence;
};

const INDUSTRY_DATALIST_ID = "alert-industry-options";

function titleCase(value: string): string {
  return value
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

export function industryLabelFromSlug(slug?: string): string {
  return titleCase(slug ?? "") || "Materials";
}

function AlertsPreview({ industry }: { industry: string }) {
  const examples = [
    {
      label: "Substantial holder filings",
      detail: "Instant alert when Form 603/604/605 notices land on an ASX stock",
      icon: Files,
    },
    {
      label: `${industry} & stock short spikes`,
      detail: "Daily ASIC threshold crossings, +1.5pp surges, and top-ten entries",
      icon: TrendingUp,
    },
    {
      label: "Director trades & cash runway",
      detail: "Appendix 3Y insider buys, capital raisings, and Appendix 4C/5B flags",
      icon: MessageSquare,
    },
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {examples.map((example) => (
        <div
          key={example.label}
          className="rounded-md border border-border/60 bg-card/75 p-4"
        >
          <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-md bg-muted">
            <example.icon className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="text-sm font-medium">{example.label}</div>
          <div className="mt-1 text-xs leading-5 text-muted-foreground">
            {example.detail}
          </div>
        </div>
      ))}
    </div>
  );
}

const VALID_ALERT_CONDITIONS: readonly AlertCondition[] = [
  "short-interest-above",
  "short-interest-rises",
  "new-top-ten-entry",
  "director-trade",
  "substantial-holder",
  "capital-raising",
  "gross-short-spike",
  "cash-runway-below",
];

function parseInitialCondition(
  raw: string | undefined,
  scope: AlertScope,
): AlertCondition {
  if (raw && (VALID_ALERT_CONDITIONS as readonly string[]).includes(raw)) {
    return raw as AlertCondition;
  }
  return scope === "industry" ? "new-top-ten-entry" : "short-interest-above";
}

const QUICK_ALERT_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  detail: string;
  scope: AlertScope;
  condition: AlertCondition;
  threshold: string;
  cadence: AlertCadence;
}> = [
  {
    id: "squeeze-surge",
    label: "Squeeze surge (+1.5 pts)",
    detail: "Daily move ≥ +1.5pp on a stock",
    scope: "stock",
    condition: "short-interest-rises",
    threshold: "1.5",
    cadence: "Daily",
  },
  {
    id: "heavy-short",
    label: "Heavily shorted (>10%)",
    detail: "Crosses 10% short interest",
    scope: "stock",
    condition: "short-interest-above",
    threshold: "10",
    cadence: "Daily",
  },
  {
    id: "director-3y",
    label: "Director trade (3Y)",
    detail: "ASX Appendix 3Y buy/sell filed",
    scope: "stock",
    condition: "director-trade",
    threshold: "5",
    cadence: "Daily",
  },
  {
    id: "substantial-604",
    label: "Substantial holder",
    detail: "ASX Form 603/604/605 lodged",
    scope: "stock",
    condition: "substantial-holder",
    threshold: "5",
    cadence: "Daily",
  },
  {
    id: "capital-raising",
    label: "Capital raising",
    detail: "Placement, SPP, entitlement or 3B",
    scope: "stock",
    condition: "capital-raising",
    threshold: "5",
    cadence: "Daily",
  },
  {
    id: "gross-short-t1",
    label: "T+1 Short-Flow (≥1%)",
    detail: "ASX daily gross shorts ≥ 1% of cap",
    scope: "stock",
    condition: "gross-short-spike",
    threshold: "1",
    cadence: "Daily",
  },
  {
    id: "cash-runway-2q",
    label: "Cash runway (≤2 qtrs)",
    detail: "Appendix 4C/5B funding ≤ 2 quarters",
    scope: "stock",
    condition: "cash-runway-below",
    threshold: "2",
    cadence: "Daily",
  },
  {
    id: "sector-top10",
    label: "Sector Top-10 entry",
    detail: "New company in industry top 10",
    scope: "industry",
    condition: "new-top-ten-entry",
    threshold: "5",
    cadence: "Daily",
  },
];

function parseInitialCadence(raw: string | undefined): AlertCadence {
  if (raw && raw.toLowerCase() === "weekly") return "Weekly";
  return "Daily";
}

export function AlertsWorkspace({
  initialIndustry,
  initialStock,
  initialThreshold,
  initialCondition,
  initialCadence,
  industryNames = [],
}: {
  initialIndustry?: string;
  initialStock?: string;
  initialThreshold?: string;
  initialCondition?: string;
  initialCadence?: string;
  /** Industry names for the datalist. The server validates the choice anyway. */
  industryNames?: string[];
}) {
  const queryClient = useQueryClient();
  const normalizedStock = (initialStock ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 4);
  const defaultIndustry = industryLabelFromSlug(initialIndustry);
  const initialScope: AlertScope = normalizedStock
    ? "stock"
    : initialIndustry
      ? "industry"
      : "stock";
  const [scope, setScope] = useState<AlertScope>(initialScope);
  const [industry, setIndustry] = useState(defaultIndustry);
  const [stockCode, setStockCode] = useState(normalizedStock);
  const [condition, setCondition] = useState<AlertCondition>(() =>
    parseInitialCondition(initialCondition, initialScope),
  );
  const [threshold, setThreshold] = useState(() => {
    const parsed = Number(initialThreshold);
    return Number.isFinite(parsed) && parsed > 0 && parsed <= 100
      ? String(Number(parsed.toFixed(1)))
      : "5";
  });
  const [cadence, setCadence] = useState<AlertCadence>(() =>
    parseInitialCadence(initialCadence),
  );
  const [draft, setDraft] = useState<AlertDraft | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedWithoutEmail, setSavedWithoutEmail] = useState(false);
  const { data: session, status } = useSession();
  // The address the alert would be emailed to, when the account has one that is not yet
  // verified. Saving still works; the warning says the alert will not be emailed yet.
  const unverifiedEmail =
    status === "authenticated" &&
    session?.user?.email &&
    session.user.emailVerified !== true
      ? session.user.email
      : null;

  const target =
    scope === "industry" ? industry.trim() : stockCode.trim().toUpperCase();
  const canCreate = target.length > 0;
  const summary = useMemo(
    () =>
      buildMonitorSummary({
        target:
          target || (scope === "industry" ? "Selected industry" : "Ticker"),
        condition,
        threshold,
        cadence,
      }),
    [cadence, condition, scope, target, threshold],
  );

  const handleSave = async () => {
    if (!canCreate || saving) return;

    setSaving(true);
    setSaveError(null);
    const result = await createAlertMonitor({
      scope,
      target,
      condition,
      threshold,
      cadence,
    });
    setSaving(false);

    if (!result.ok) {
      setSaveError(result.error);
      return;
    }
    setSavedWithoutEmail(!result.emailDeliverable);

    setDraft({
      id: result.monitor.id,
      scope,
      target: result.monitor.target,
      condition,
      threshold:
        result.monitor.threshold === null
          ? threshold
          : String(result.monitor.threshold),
      cadence,
    });
    // The monitor list and the event list are other queries on this page.
    void queryClient.invalidateQueries({ queryKey: ALERT_MONITORS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ALERT_EVENTS_QUERY_KEY });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="min-w-0 rounded-lg border border-border/60 bg-card/80 p-5 shadow-amber-sm">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-primary">
              Alert builder
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">
              Configure a monitor
            </h2>
          </div>
          <Badge
            variant="outline"
            className="border-primary/25 bg-primary/10 text-primary"
          >
            Premium
          </Badge>
        </div>

        <div className="grid gap-5">
          {/* 1-click strategy & smart-money presets */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                Quick presets
              </span>
              <div className="flex items-center gap-3 text-xs">
                <Link
                  href="/portfolio"
                  prefetch={false}
                  className="text-primary hover:underline"
                >
                  Batch-monitor portfolio →
                </Link>
                <Link
                  href="/pulse/divergence"
                  prefetch={false}
                  className="text-muted-foreground hover:text-foreground hover:underline"
                >
                  3Y / Form 604 feed →
                </Link>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {QUICK_ALERT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setScope(preset.scope);
                    setCondition(preset.condition);
                    setThreshold(preset.threshold);
                    setCadence(preset.cadence);
                  }}
                  className="rounded-md border border-border/70 bg-background/60 px-3 py-2 text-left transition-colors hover:border-primary/50 hover:bg-primary/5"
                >
                  <div className="font-mono text-xs font-semibold text-foreground">
                    {preset.label}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {preset.detail}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-sm font-medium">Monitor type</div>
            <div className="grid gap-2 sm:grid-cols-2" role="group">
              <ScopeButton
                active={scope === "industry"}
                icon={<Building2 className="h-4 w-4" aria-hidden="true" />}
                label="Industry"
                detail="Watch every company in an industry"
                onClick={() => {
                  setScope("industry");
                  if (condition === "short-interest-above") {
                    setCondition("new-top-ten-entry");
                  }
                }}
              />
              <ScopeButton
                active={scope === "stock"}
                icon={<Files className="h-4 w-4" aria-hidden="true" />}
                label="Stock"
                detail="Track one ASX code"
                onClick={() => {
                  setScope("stock");
                  if (condition === "new-top-ten-entry") {
                    setCondition("short-interest-above");
                  }
                }}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {scope === "industry" ? (
              <div className="block min-w-0">
                <label className="block min-w-0">
                  <span className="text-sm font-medium">Industry</span>
                  <input
                    value={industry}
                    list={INDUSTRY_DATALIST_ID}
                    onChange={(event) => setIndustry(event.target.value)}
                    autoComplete="off"
                    className="mt-2 h-11 w-full rounded-md border border-border bg-background px-3 text-sm outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </label>
                <datalist id={INDUSTRY_DATALIST_ID}>
                  {industryNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
            ) : (
              <label className="block min-w-0">
                <span className="text-sm font-medium">ASX code</span>
                <input
                  value={stockCode}
                  onChange={(event) => setStockCode(event.target.value)}
                  placeholder="BHP"
                  className="mt-2 h-11 w-full rounded-md border border-border bg-background px-3 font-mono text-sm uppercase outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </label>
            )}

            <label className="block min-w-0">
              <span className="text-sm font-medium">Cadence</span>
              <select
                value={cadence}
                onChange={(event) =>
                  setCadence(event.target.value as AlertCadence)
                }
                className="mt-2 h-11 w-full rounded-md border border-border bg-background px-3 text-sm outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option>Daily</option>
                <option>Weekly</option>
              </select>
              <span className="mt-2 block text-xs leading-5 text-muted-foreground">
                Daily: after each new ASIC report. Weekly: once a week,
                comparing the week&apos;s last report with the previous
                week&apos;s.
              </span>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
            <label className="block min-w-0">
              <span className="text-sm font-medium">Trigger</span>
              <select
                value={condition}
                onChange={(event) =>
                  setCondition(event.target.value as AlertCondition)
                }
                className="mt-2 h-11 w-full rounded-md border border-border bg-background px-3 text-sm outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="short-interest-above">
                  Short interest above
                </option>
                <option value="short-interest-rises">
                  Short interest rises by
                </option>
                <option value="director-trade">
                  Director trade (Appendix 3Y)
                </option>
                <option value="substantial-holder">
                  Substantial holder notice (603/604/605)
                </option>
                <option value="capital-raising">
                  Capital raising (placement / SPP / 3B)
                </option>
                <option value="gross-short-spike">
                  T+1 gross short sales spike (%)
                </option>
                <option value="cash-runway-below">
                  Cash runway below (quarters)
                </option>
                {scope === "industry" ? (
                  <option value="new-top-ten-entry">New top-ten entry</option>
                ) : null}
              </select>
              <span className="mt-2 block text-xs leading-5 text-muted-foreground">
                {conditionHelper(scope, condition)}
              </span>
              {condition === "short-interest-above" ? (
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  Crossing alerts fire on the next crossing, not the current
                  level.
                </span>
              ) : null}
            </label>

            <label className="block min-w-0">
              <span className="text-sm font-medium">Threshold</span>
              <div className="mt-2 flex h-11 items-center rounded-md border border-border bg-background px-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
                <input
                  value={threshold}
                  onChange={(event) => setThreshold(event.target.value)}
                  inputMode="decimal"
                  disabled={!conditionUsesThreshold(condition)}
                  className="min-w-0 flex-1 bg-transparent font-mono text-sm outline-none disabled:text-muted-foreground"
                />
                <span className="ml-2 text-xs text-muted-foreground">
                  {thresholdUnit(condition)}
                </span>
              </div>
            </label>
          </div>

          <div className="rounded-md border border-border/60 bg-background/60 p-4">
            <div className="flex items-start gap-3">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <div className="text-sm font-medium">Alert summary</div>
                <div className="mt-1 break-words text-sm leading-6 text-muted-foreground">
                  {summary}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <Button
              type="button"
              disabled={!canCreate || saving}
              className="min-h-11"
              onClick={handleSave}
            >
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
              {saving ? "Saving monitor" : "Save monitor"}
            </Button>
            <Button asChild variant="outline" className="min-h-11">
              <Link href="/industry-intelligence" prefetch={false}>
                Open Industry Intelligence
              </Link>
            </Button>
          </div>

          {unverifiedEmail ? (
            <div
              role="note"
              className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm leading-6 uplift:border-warn/40 uplift:bg-warn/10"
            >
              <p>
                Alerts are saved but not emailed until you verify{" "}
                <span className="font-medium">{unverifiedEmail}</span>.
              </p>
              <EmailVerificationPrompt />
            </div>
          ) : null}

          {saveError ? (
            <div
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              role="alert"
            >
              {saveError}
            </div>
          ) : null}
        </div>
      </section>

      <aside className="min-w-0 rounded-lg border border-border/60 bg-card/80 p-5 shadow-amber-sm">
        <div className="mb-4 inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-primary">
          <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
          Current monitor
        </div>

        {draft ? (
          <div className="space-y-4">
            <div className="rounded-md border border-primary/25 bg-primary/10 p-4">
              <div className="text-sm font-medium">
                {draft.scope === "industry" ? "Industry" : "Stock"} monitor
                saved
              </div>
              <div className="mt-2 break-words text-sm leading-6 text-muted-foreground">
                {buildMonitorSummary(draft)}
              </div>
            </div>
            {savedWithoutEmail ? (
              <div
                role="status"
                className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm leading-6 uplift:border-warn/40 uplift:bg-warn/10"
              >
                <p>
                  Saved. It is not emailed until you verify{" "}
                  {unverifiedEmail ? (
                    <span className="font-medium">{unverifiedEmail}</span>
                  ) : (
                    "your email address"
                  )}
                  .
                </p>
                <EmailVerificationPrompt />
              </div>
            ) : null}
            <Button
              asChild
              variant="outline"
              className="min-h-10 w-full justify-between"
            >
              <Link
                href={
                  draft.scope === "industry"
                    ? `/industry-intelligence?industry=${draft.target
                        .toLowerCase()
                        .replace(/\s+/g, "-")}`
                    : `/shorts/${draft.target}`
                }
                prefetch={false}
              >
                Review source data
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="rounded-md border border-border/60 bg-background/60 p-4 text-sm leading-6 text-muted-foreground">
            Choose an industry or ASX code, set the trigger, then save the
            monitor.
          </div>
        )}
      </aside>
    </div>
  );
}

function ScopeButton({
  active,
  icon,
  label,
  detail,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-[86px] rounded-md border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        active
          ? "border-primary/40 bg-primary/10"
          : "border-border/60 bg-background/60 hover:border-primary/25 hover:bg-muted/60",
      )}
    >
      <span className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted">
          {icon}
        </span>
        <span className="min-w-0">
          <span className="block font-medium">{label}</span>
          <span className="mt-1 block text-xs leading-5 text-muted-foreground">
            {detail}
          </span>
        </span>
      </span>
    </button>
  );
}

type AlertsContentProps = {
  initialIndustry?: string;
  initialStock?: string;
  initialThreshold?: string;
  initialCondition?: string;
  initialCadence?: string;
  industryNames?: string[];
};

type QueryPrefill = {
  key: string;
  industry?: string;
  stock?: string;
  threshold?: string;
  condition?: string;
  cadence?: string;
};

export function AlertsContent(props: AlertsContentProps) {
  // Read URL prefill params client-side after hydration via window.location.search
  // (avoiding server searchParams so /alerts stays ISR, and avoiding next/navigation
  // useSearchParams so /alerts keeps its existing JS bundle budget).
  const [queryPrefill, setQueryPrefill] = useState<QueryPrefill | null>(null);

  useEffect(() => {
    const search = typeof window !== "undefined" ? window.location.search : "";
    if (!search) return;
    const params = new URLSearchParams(search);
    const pick = (key: string) => params.get(key) ?? undefined;
    const industry = pick("industry");
    const stock = pick("stock") ?? pick("code");
    const threshold = pick("threshold") ?? pick("shortPct");
    const condition = pick("condition");
    const cadence = pick("cadence");
    if ((industry ?? stock ?? threshold ?? condition ?? cadence) !== undefined) {
      setQueryPrefill({
        key: search,
        industry,
        stock,
        threshold,
        condition,
        cadence,
      });
    }
  }, []);

  const initialIndustry = props.initialIndustry ?? queryPrefill?.industry;
  const initialStock = props.initialStock ?? queryPrefill?.stock;
  const initialThreshold = props.initialThreshold ?? queryPrefill?.threshold;
  const initialCondition = props.initialCondition ?? queryPrefill?.condition;
  const initialCadence = props.initialCadence ?? queryPrefill?.cadence;
  const industryNames = props.industryNames ?? [];
  const workspaceKey = queryPrefill?.key ?? "default";
  const industry = industryLabelFromSlug(initialIndustry);

  return (
    <div className="container space-y-6 py-8">
      <section className="rounded-lg border border-border/60 bg-card/80 p-6 shadow-amber-sm">
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
          <div className="max-w-3xl">
            <Badge
              variant="outline"
              className="mb-4 border-primary/25 bg-primary/10 text-primary"
            >
              Alerts
            </Badge>
            <h1 className={pageTitle}>Short-interest monitors</h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground text-pretty md:text-base">
              Create industry or stock alerts for short-interest thresholds,
              sharp moves between reports, and new entries to an industry's top
              ten. Each one is checked against every new ASIC report.
            </p>
          </div>
          <Button asChild variant="outline" className="min-h-10 shrink-0">
            <Link href="/industry-intelligence" prefetch={false}>
              Industry Intelligence
              <ArrowUpRight className="ml-2 h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="mt-6">
          <AlertsPreview industry={industry} />
        </div>
      </section>

      <PremiumGate
        feature="Alerts"
        fallback={
          <AlertsWorkspace
            key={workspaceKey}
            initialIndustry={initialIndustry}
            initialStock={initialStock}
            initialThreshold={initialThreshold}
            initialCondition={initialCondition}
            initialCadence={initialCadence}
            industryNames={industryNames}
          />
        }
      >
        <AlertsWorkspace
          key={workspaceKey}
          initialIndustry={initialIndustry}
          initialStock={initialStock}
          initialThreshold={initialThreshold}
          initialCondition={initialCondition}
          initialCadence={initialCadence}
          industryNames={industryNames}
        />
      </PremiumGate>

      <DigestSubscribeStrip context="alerts" stockCode={initialStock} />

      <section
        aria-labelledby="alert-monitors-heading"
        className="min-w-0 rounded-lg border border-border/60 bg-card/80 p-5 shadow-amber-sm"
      >
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-primary">
          Your alerts
        </p>
        <h2
          id="alert-monitors-heading"
          className="mt-1 mb-4 text-2xl font-semibold tracking-tight"
        >
          Monitors
        </h2>
        <AlertMonitorList />
      </section>

      <section
        aria-labelledby="alert-events-heading"
        className="min-w-0 rounded-lg border border-border/60 bg-card/80 p-5 shadow-amber-sm"
      >
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-primary">
          Recent alerts
        </p>
        <h2
          id="alert-events-heading"
          className="mt-1 mb-4 text-2xl font-semibold tracking-tight"
        >
          Fired on new ASIC reports
        </h2>
        <AlertEventsList />
      </section>
    </div>
  );
}
