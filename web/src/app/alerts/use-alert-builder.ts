"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { createAlertMonitor } from "~/app/actions/alerts";
import {
  industryLabelFromSlug,
  parseInitialCadence,
  parseInitialCondition,
} from "./alert-builder-model";
import {
  ALERT_EVENTS_QUERY_KEY,
  ALERT_MONITORS_QUERY_KEY,
  buildMonitorSummary,
  type AlertCadence,
  type AlertCondition,
  type AlertScope,
} from "./alert-model";

/** The alert builder's state and its save, for the current page and the uplift's. */

type AlertDraft = {
  id?: string;
  scope: AlertScope;
  target: string;
  condition: AlertCondition;
  threshold: string;
  cadence: AlertCadence;
};

export interface AlertBuilderStart {
  initialIndustry?: string;
  initialStock?: string;
  initialThreshold?: string;
  initialCondition?: string;
  initialCadence?: string;
}

export function useAlertBuilder({
  initialIndustry,
  initialStock,
  initialThreshold,
  initialCondition,
  initialCadence,
}: AlertBuilderStart) {
  const queryClient = useQueryClient();
  const normalizedStock = (initialStock ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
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
  // What was wrong was said of the alert as it was then.
  useEffect(() => setSaveError(null), [scope, target, condition, threshold, cadence]);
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
      // The action answers its own failures; it rejects only when it was never reached.
    }).catch(() => ({ ok: false as const, error: "That did not save. Check your connection and try again." }));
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

  return {
    scope,
    setScope,
    industry,
    setIndustry,
    stockCode,
    setStockCode,
    condition,
    setCondition,
    threshold,
    setThreshold,
    cadence,
    setCadence,
    draft,
    saveError,
    saving,
    savedWithoutEmail,
    unverifiedEmail,
    target,
    canCreate,
    summary,
    handleSave,
  };
}

type QueryPrefill = {
  key: string;
  industry?: string;
  stock?: string;
  threshold?: string;
  condition?: string;
  cadence?: string;
};

/** What the address asks the builder to start with, or null. */
export function useQueryPrefill(): QueryPrefill | null {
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

  return queryPrefill;
}
