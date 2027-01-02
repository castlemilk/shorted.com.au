"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { fetchStockDataClient } from "~/@/lib/client-api";
import { KNOWN_INCOMPLETE } from "~/@/lib/uplift/home-day";
import { toHomeRow, type HomeRow } from "~/@/lib/uplift/home-shorts";
import { isPlainLeftClick } from "~/@/lib/utils";
import { fixed } from "../format";
import { Icon } from "../primitives";
import { StockLogo } from "../stock-logo";
import { StockActions } from "../stock/stock-actions";
import { themeCompanies, topSentence, type FindCompany, type FindItem } from "./find";
import type { FindStart } from "./start";

/** Beside the list on a wide screen: what the row that is chosen leads to. */
export function Look({
  item,
  start,
  href,
  onGo,
}: {
  item: FindItem;
  start: FindStart;
  href: string;
  onGo: () => void;
}) {
  const open = (label: string) => (
    <Link
      href={href}
      prefetch={false}
      className="sh-find-openit"
      onClick={(event) => {
        if (!isPlainLeftClick(event)) return;
        event.preventDefault();
        onGo();
      }}
    >
      {label}
    </Link>
  );
  if (item.kind === "company") return <CompanyLook key={item.company.code} company={item.company} open={open} />;
  if (item.kind === "theme") {
    const { theme, top } = item;
    const within = themeCompanies(theme, start, 6);
    const most = within[0]?.pct ?? 1;
    return (
      <div className="sh-find-look">
        <h3>{theme.name}</h3>
        <p>
          {top > 0 && `${topSentence(top)} companies. `}
          {`This site follows ${theme.codes.length} in all.`}
        </p>
        {within.length > 0 && (
          <ul className="sh-find-bars">
            {within.map(({ code, pct = 0 }) => (
              <li key={code}>
                <StockLogo code={code} size={28} />
                <b>{code}</b>
                <i style={{ width: `${((pct / most) * 100).toFixed(1)}%` }} />
                <span className="sh-num">{fixed(pct, 2)}%</span>
              </li>
            ))}
          </ul>
        )}
        <div className="sh-find-acts">{open(`Open ${theme.name}`)}</div>
      </div>
    );
  }
  const [name, says] =
    item.kind === "page" ? [item.page.label, item.page.desc] : ["All results", `Every company that fits “${item.term}”.`];
  return (
    <div className="sh-find-look">
      <span className="sh-find-icon">
        <Icon name={item.kind === "page" ? item.page.icon : "search"} size={20} />
      </span>
      <h3>{name}</h3>
      {says && <p>{says}</p>}
      <div className="sh-find-acts">{open(item.kind === "page" ? "Open the page" : "Show them")}</div>
    </div>
  );
}

/** A hand that moves down the list asks for the one it stops on. */
const PAUSE_MS = 140;
const read = new Map<string, HomeRow>();

/** Three months of one company. Null while it is on its way, false when there is none to draw. */
function useMonths(code: string): HomeRow | null | false {
  const [row, setRow] = useState<HomeRow | null | false>(read.get(code) ?? null);
  useEffect(() => {
    if (read.has(code)) return;
    let here = true;
    const timer = setTimeout(() => {
      fetchStockDataClient(code, "3m")
        .then((data) => {
          const next = data && toHomeRow(data, 0, "", KNOWN_INCOMPLETE);
          const drawn = next && next.series.values.length > 1 ? next : false;
          if (drawn) read.set(code, drawn);
          if (here) setRow(drawn);
        })
        .catch(() => here && setRow(false));
    }, PAUSE_MS);
    return () => {
      here = false;
      clearTimeout(timer);
    };
  }, [code]);
  return row;
}

/** `2` as `2nd`. Places here run to a hundred. */
const ordinal = (place: number) => {
  const tens = place % 100;
  return `${place}${tens > 10 && tens < 14 ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th")}`;
};
const placeOf = (rank: number) =>
  rank === 1 ? "More than at any other company on the ASX." : `${ordinal(rank)} most shorted on the ASX.`;

function CompanyLook({ company, open }: { company: FindCompany; open: (label: string) => ReactNode }) {
  const { code, name, industry, rank } = company;
  const row = useMonths(code);
  const pct = company.pct ?? (row ? row.pct : undefined);
  // The ranking has the same three months: one figure, here and on the landing page.
  const change = company.change !== undefined ? company.change : row ? row.change : null;
  return (
    <div className="sh-find-look">
      <div className="sh-find-who">
        <StockLogo code={code} size={48} />
        <div>
          <h3>{name}</h3>
          <p>{[code, industry].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      {pct !== undefined ? (
        <>
          <p className="sh-find-big sh-num">
            {fixed(pct, 2)}
            <i>%</i>
          </p>
          <p>of its shares are sold short. {rank !== undefined && placeOf(rank)}</p>
        </>
      ) : (
        row === false && <p className="sh-find-nothing">ASIC has no short position for it.</p>
      )}
      <div className="sh-find-line" data-wait={row === null || undefined}>
        {row && <Months row={row} name={name} />}
      </div>
      {row && (
        <p className="sh-find-over">
          Three months
          {change !== null && `, ${Math.abs(change) < 0.005 ? "no change" : `${change > 0 ? "up" : "down"} ${Math.abs(change).toFixed(2)} points`}`}
        </p>
      )}
      <div className="sh-find-acts">
        {open(`Open ${code}`)}
        <StockActions code={code} name={name} alertHref={`/alerts?stock=${encodeURIComponent(code)}`} share={false} />
      </div>
    </div>
  );
}

function Months({ row, name }: { row: HomeRow; name: string }) {
  const { days, values } = row.series;
  const [high, low] = [row.high, row.low];
  const length = days.at(-1)! - days[0]! || 1;
  const x = (day: number) => ((day - days[0]!) / length) * 100;
  const y = (value: number) => (high > low ? ((high - value) / (high - low)) * 100 : 50);
  const line = values.map((value, at) => `${at ? "L" : "M"}${x(days[at]!).toFixed(1)} ${y(value).toFixed(1)}`).join("");
  return (
    <div
      className="sh-find-months"
      role="img"
      aria-label={`${name} over three months, from ${fixed(values[0], 2)}% to ${fixed(values.at(-1), 2)}%`}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={line} />
      </svg>
      <i style={{ top: `${y(values.at(-1)!).toFixed(1)}%` }} />
    </div>
  );
}
