"use client";

import { useCallback, useRef, useState } from "react";
import type { Company } from "~/@/lib/uplift/explore";
import { HOME_RANKED, type HomePeriod, type HomeRow } from "~/@/lib/uplift/home-shorts";
import { useKept } from "../page/use-kept";

interface Held {
  companies: Company[];
  /** Whether every history that there is has come. */
  whole: boolean;
}

/**
 * The hundred companies over each period that was asked for. The page comes with three months:
 * every figure, and the history of the first ten. The other histories, and another period, are one
 * read of the whole hundred, kept until the page is left.
 */
export function useCompanies({
  initial,
  leaveOut,
  incomplete,
}: {
  initial: Company[];
  leaveOut: readonly string[];
  /** The newest report was left out: what is read later takes its places and figures from `initial`. */
  incomplete: boolean;
}) {
  const [held, setHeld] = useKept<Partial<Record<HomePeriod, Held>>>("explorer companies", {
    "3m": { companies: initial, whole: false },
  });
  /** The period on screen. `wanted` runs ahead of it while one loads. */
  const [period, setPeriod] = useKept<HomePeriod>("explorer period", "3m");
  const [wanted, setWanted] = useState(period);
  const [missed, setMissed] = useState<HomePeriod | null>(null);
  const [reading, setReading] = useState(false);
  const newest = useRef(0);
  const known = useRef(new Map(initial.map((company) => [company.code, company])));

  const read = useCallback(
    async (of: HomePeriod, fresh: boolean): Promise<Company[]> => {
      const { loadRows } = await import("../home/load-rows");
      const rows = await loadRows(of, HOME_RANKED, 0, fresh, leaveOut);
      if (rows.length === 0) throw new Error("no rows");
      const dress = (row: HomeRow): Company => {
        const { industry, sector = "other" } = known.current.get(row.code) ?? {};
        return { ...row, sector, ...(industry ? { industry } : {}) };
      };
      if (!incomplete) return rows.map(dress);
      return rows
        .flatMap((row) => {
          const company = known.current.get(row.code);
          return company ? [{ ...dress(row), rank: company.rank, pct: company.pct }] : [];
        })
        .sort((a, b) => a.rank - b.rank);
    },
    [incomplete, leaveOut],
  );

  const load = useCallback(
    async (of: HomePeriod, fresh = false) => {
      const turn = ++newest.current;
      setWanted(of);
      setMissed(null);
      setReading(true);
      try {
        const companies = await read(of, fresh);
        setHeld((now) => ({ ...(fresh ? {} : now), [of]: { companies, whole: true } }));
        if (turn === newest.current) setPeriod(of);
      } catch {
        if (turn !== newest.current) return;
        setMissed(of);
      } finally {
        if (turn === newest.current) setReading(false);
      }
    },
    [read, setHeld, setPeriod],
  );
  // What did not load is not what was asked for any more.
  const asked = missed ? period : wanted;

  const choose = (next: HomePeriod) => {
    if (next === asked && !missed) return;
    if (!held[next]?.whole) return void load(next);
    newest.current += 1;
    setReading(false);
    setMissed(null);
    setWanted(next);
    setPeriod(next);
  };

  const now = held[period] ?? { companies: initial, whole: false };
  return {
    companies: now.companies,
    whole: now.whole,
    period,
    wanted: asked,
    missed,
    /** A read is under way, for another period or for the histories of this one. */
    reading,
    /** What is on screen is not what was asked for. */
    stale: asked !== period,
    choose,
    /** Reads the rest of this period, once. */
    complete: useCallback(() => {
      if (!now.whole && !reading && !missed) void load(period);
    }, [now.whole, reading, missed, load, period]),
    retry: () => missed && void load(missed),
    refresh: () => void load(period, true),
  };
}

