"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import {
  createAlertMonitor,
  deleteAlertMonitor,
  setAlertMonitorLevel,
  type CreateAlertFailure,
} from "~/app/actions/alerts";
import {
  ALERT_EVENTS_QUERY_KEY,
  ALERT_MONITORS_QUERY_KEY,
  type AlertCadence,
  type AlertCondition,
  type AlertMonitorView,
  type AlertScope,
} from "~/app/alerts/alert-model";
import { INDUSTRY_CHOICES, STOCK_CHOICES, USUAL_THRESHOLD } from "~/@/lib/uplift/alert-copy";
import { firstLevel, toLevel, type LevelPoint } from "~/@/lib/uplift/alert-levels";
import { alertAddress, type AlertStart } from "~/@/lib/uplift/alert-start";
import { KNOWN_INCOMPLETE } from "~/@/lib/uplift/home-day";
import { seriesDates, toHomeRow } from "~/@/lib/uplift/home-shorts";

/** What an alert is being set up for. */
export interface Watched {
  scope: AlertScope;
  /** A stock's code or an industry's name, as the server keeps it. */
  target: string;
  name: string;
  /** Percent of shares sold short, where it is known already. */
  pct?: number;
  industry?: string;
}

/** One alert that was asked for, and what came of it. */
export interface AlertOutcome {
  condition: AlertCondition;
  threshold: number | null;
  /** Set once it is on. */
  id?: string;
  /** It was on before. */
  had?: boolean;
  reason?: CreateAlertFailure;
  error?: string;
}
export interface AlertResult {
  watch: Watched;
  outcomes: AlertOutcome[];
  emailed: boolean;
}

/** These answer for every alert that would be asked for next. */
const FINAL: readonly (CreateAlertFailure | undefined)[] = ["premium", "sign-in", "limit"];
const LEVEL = "short-interest-above" as const;

/** Six months of one stock's reports, oldest first, and where it is now. */
export function useLevelHistory(watch: Watched | null) {
  const code = watch?.scope === "stock" ? watch.target : "";
  const query = useQuery({
    queryKey: ["alert-level-history", code],
    enabled: code !== "",
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<{ points: LevelPoint[] }> => {
      // It brings the whole API's types with it, and nobody needs them before choosing a stock.
      const { fetchStockDataClient } = await import("~/@/lib/client-api");
      const raw = await fetchStockDataClient(code, "6m");
      if (!raw) return { points: [] };
      const { series } = toHomeRow(raw, 1, "", KNOWN_INCOMPLETE);
      return { points: seriesDates(series).map((date, at) => ({ date, value: series.values[at]! })) };
    },
  });
  return {
    points: query.data?.points ?? [],
    waiting: code !== "" && query.isPending,
    failed: query.isError,
    retry: () => void query.refetch(),
  };
}

/** The choices on the alerts page, and turning them on. */
export function useAlertSetup(monitors: readonly AlertMonitorView[]) {
  const queryClient = useQueryClient();
  const { status } = useSession();
  const [watch, setWatch] = useState<Watched | null>(null);
  const [on, setOn] = useState<readonly AlertCondition[]>([]);
  const [numbers, setNumbers] = useState<AlertStart["numbers"]>({});
  const [cadence, setCadence] = useState<AlertCadence>("Daily");
  const [saving, setSaving] = useState(0);
  const [problem, setProblem] = useState<AlertOutcome | null>(null);
  const [result, setResult] = useState<AlertResult | null>(null);
  /** The alert whose level is being changed, in place of setting up new ones. */
  const [editing, setEditing] = useState<AlertMonitorView | null>(null);
  const [moved, setMoved] = useState<{ name: string; level: number } | null>(null);
  /** What an address asked for before it was known which stock for. */
  const [asked, setAsked] = useState<readonly AlertCondition[] | null>(null);
  const history = useLevelHistory(watch);

  // A stock that nobody has sold short has a figure of zero, which is no place to start from.
  const now = [watch?.pct, history.points.at(-1)?.value].find((pct) => !!pct);
  const unlevelled = watch?.scope === "stock" && !now && !history.waiting && !history.failed;
  // One that was asked for stays as it was, 17.1% included. Moving it goes by halves.
  const level = numbers[LEVEL] ?? firstLevel(now);
  /** Until the stock's own figure is here, the first level would be a guess that then jumps. */
  const levelKnown = numbers[LEVEL] !== undefined || !!now || !history.waiting;

  const thresholdOf = (condition: AlertCondition) =>
    condition === LEVEL && watch?.scope === "stock"
      ? level
      : (numbers[condition] ?? USUAL_THRESHOLD[condition]);
  const isOn = (condition: AlertCondition) =>
    monitors.some(
      (monitor) =>
        monitor.status === "active" &&
        monitor.scope === watch?.scope &&
        monitor.target.toLowerCase() === watch.target.toLowerCase() &&
        monitor.condition === condition &&
        monitor.cadence === cadence &&
        monitor.threshold === thresholdOf(condition),
    );
  const choices = watch?.scope === "industry" ? INDUSTRY_CHOICES : STOCK_CHOICES;
  const offered: readonly AlertCondition[] =
    watch?.scope === "stock" && !unlevelled ? [LEVEL, ...choices] : choices;
  const chosen = offered.filter((condition) => on.includes(condition) && !isOn(condition));

  const choose = (next: Watched, start?: AlertStart) => {
    const wanted = start ? start.on : asked;
    const allowed = wanted?.filter((one) => next.scope === "industry" || one !== "new-top-ten-entry");
    setWatch(next);
    setOn(allowed?.length ? allowed : next.scope === "industry" ? ["new-top-ten-entry"] : [LEVEL, "director-trade"]);
    if (start) {
      setNumbers(start.numbers);
      setCadence(start.cadence);
    } else if (!asked) setNumbers({});
    setAsked(null);
    setProblem(null);
    setResult(null);
    setEditing(null);
    setMoved(null);
  };

  /** Opens an alert on a stock's level, as it stands. */
  const edit = (monitor: AlertMonitorView, name: string) => {
    choose(
      { scope: "stock", target: monitor.target, name },
      {
        scope: "stock",
        target: monitor.target,
        on: [LEVEL],
        numbers: monitor.threshold === null ? {} : { [LEVEL]: monitor.threshold },
        cadence: monitor.cadence,
      },
    );
    setEditing(monitor);
  };
  const leave = () => {
    setWatch(null);
    setProblem(null);
    setNumbers({});
    setEditing(null);
  };
  const saveLevel = async () => {
    if (!editing || !watch || saving) return;
    setSaving(1);
    setProblem(null);
    const answer = await setAlertMonitorLevel(editing.id, level).catch(() => ({
      ok: false as const,
      error: undefined,
      reason: undefined,
    }));
    setSaving(0);
    if (!answer.ok) {
      setProblem({ condition: LEVEL, threshold: level, reason: answer.reason, error: answer.error });
      return;
    }
    setMoved({ name: watch.name, level });
    leave();
    changed();
  };

  /** Starts from an address. Without a target its choices wait for one. */
  const begin = (start: AlertStart) => {
    if (start.target) {
      choose({ scope: start.scope, target: start.target, name: start.target }, start);
    } else {
      setAsked(start.on);
      setNumbers(start.numbers);
      setCadence(start.cadence);
    }
  };

  const changed = () => {
    void queryClient.invalidateQueries({ queryKey: ALERT_MONITORS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ALERT_EVENTS_QUERY_KEY });
  };

  const save = async (
    target: Watched,
    wanted: readonly Pick<AlertOutcome, "condition" | "threshold">[],
    before?: AlertResult,
  ) => {
    if (saving || wanted.length === 0) return;
    setSaving(wanted.length);
    setProblem(null);
    const outcomes: AlertOutcome[] = [];
    let emailed = before?.emailed ?? true;
    for (const one of wanted) {
      const last = outcomes.at(-1);
      if (last && FINAL.includes(last.reason)) {
        outcomes.push({ ...one, reason: last.reason, error: last.error });
        continue;
      }
      // The action answers its own failures. It rejects only when it was never reached.
      const answer = await createAlertMonitor({
        scope: target.scope,
        target: target.target,
        condition: one.condition,
        threshold: one.threshold === null ? undefined : String(one.threshold),
        cadence,
      }).catch(() => ({ ok: false as const, error: undefined, reason: undefined }));
      if (answer.ok) {
        emailed = emailed && answer.emailDeliverable;
        outcomes.push({ ...one, id: answer.monitor.id });
      } else if (answer.reason === "exists") outcomes.push({ ...one, had: true });
      else outcomes.push({ ...one, reason: answer.reason, error: answer.error });
    }
    setSaving(0);
    const all = before
      ? before.outcomes.map((old) => outcomes.find(({ condition }) => condition === old.condition) ?? old)
      : outcomes;
    if (all.some(({ id, had }) => id ?? had)) {
      // What is on leaves the choices, so it is not asked for twice.
      setResult({ watch: target, outcomes: all, emailed });
      setWatch(null);
      changed();
    } else setProblem(all[0] ?? null);
  };

  /** Takes off what was just turned on, and gives the choices back. */
  const undo = async () => {
    if (!result || saving) return;
    setSaving(1);
    const answers = await Promise.all(
      result.outcomes.map(async (one) => {
        if (!one.id) return true;
        const answer = await deleteAlertMonitor(one.id).catch(() => ({ ok: false }));
        return answer.ok;
      }),
    );
    setSaving(0);
    changed();
    if (answers.every(Boolean)) {
      setWatch(result.watch);
      setResult(null);
    }
    return answers.every(Boolean);
  };

  const address = useMemo(
    () =>
      watch
        ? alertAddress({
            scope: watch.scope,
            target: watch.target,
            on: [...on],
            numbers: watch.scope === "stock" && on.includes(LEVEL) ? { ...numbers, [LEVEL]: level } : numbers,
            cadence,
          })
        : "/alerts",
    [cadence, level, numbers, on, watch],
  );

  return {
    watch,
    choose,
    begin,
    /** Back to the question, with nothing chosen. */
    leave,
    editing,
    edit,
    saveLevel,
    /** The level that was just changed, to say so. */
    moved,
    /** A stock's name and figure, for one that came by its code alone. */
    learn: (known: Watched) =>
      setWatch((current) => (current?.target === known.target ? { ...current, ...known } : current)),
    history,
    now,
    unlevelled,
    level,
    levelKnown,
    setLevel: (next: number) => setNumbers((current) => ({ ...current, [LEVEL]: toLevel(next) })),
    choices,
    chosen,
    thresholdOf,
    isOn,
    wants: (condition: AlertCondition) => on.includes(condition),
    toggle: (condition: AlertCondition) => {
      setProblem(null);
      setOn((current) =>
        current.includes(condition)
          ? current.filter((other) => other !== condition)
          : [...current, condition],
      );
    },
    cadence,
    setCadence,
    status,
    saving,
    problem,
    result,
    turnOn: () =>
      watch
        ? save(
            watch,
            chosen.map((condition) => ({ condition, threshold: thresholdOf(condition) })),
          )
        : undefined,
    /** Asks again for what did not save, and for nothing else. */
    again: () =>
      result
        ? save(
            result.watch,
            result.outcomes.filter(({ id, had }) => !id && !had),
            result,
          )
        : undefined,
    undo,
    forget: () => setResult(null),
    address,
  };
}
export type AlertSetup = ReturnType<typeof useAlertSetup>;
