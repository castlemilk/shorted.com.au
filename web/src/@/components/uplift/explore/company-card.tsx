"use client";

import { longDay } from "~/@/lib/uplift/home-day";
import { dollars } from "~/@/lib/uplift/home-lines";
import { before, inSector, placeOf, type Company } from "~/@/lib/uplift/explore";
import { seriesDates, type HomeFacts } from "~/@/lib/uplift/home-shorts";
import { sectorNamed, THEMED } from "~/@/lib/uplift/sectors";
import { alertHref } from "~/@/lib/stocks/alert-href";
import { createSlug } from "~/@/lib/industry-slug";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { cx, fixed, signed } from "../format";
import { OpenStock } from "../home/open-stock";
import { TextLink } from "../primitives";
import { StockActions } from "../stock/stock-actions";
import { StockLogo } from "../stock-logo";
import { Plot } from "./plot";

const PEERS = 5;

/** The chosen company: its figure, its line on axes, and where to go from it. */
export function CompanyCard({
  company,
  companies,
  fact,
  whole,
  periodName,
  onPick,
}: {
  company: Company;
  companies: readonly Company[];
  fact?: HomeFacts;
  whole: boolean;
  periodName: string;
  onPick: (code: string) => void;
}) {
  const { code, name, pct, change, rank, sector, series, note } = company;
  const was = before(company);
  const drawn = series && series.values.length > 1 ? series : null;
  const since = drawn && seriesDates(drawn)[0]!;
  const dated = drawn ? drawn.days.at(-1)! > 330 : false;
  const peers = inSector(companies, sector).filter((other) => other.code !== code).slice(0, PEERS);
  const { word } = sectorNamed(sector);
  const industry = industryLabel(company.industry);
  const all: (false | null | { label: string; value: string })[] = [
    drawn && { label: "High", value: `${fixed(company.high, 2)}%` },
    drawn && { label: "Low", value: `${fixed(company.low, 2)}%` },
    was !== null && { label: since ? longDay(since, dated) : `${periodName} ago`, value: `${fixed(was, 2)}%` },
    fact?.days !== undefined && {
      label: "To buy back",
      value: fact.days < 1 ? "Under 1 day" : fact.days < 1.5 ? "1 day" : `${Math.round(fact.days)} days`,
    },
    fact?.dollars !== undefined && { label: "Sold short", value: dollars(fact.dollars) },
    fact?.price !== undefined && { label: "Price, a month", value: `${signed(fact.price, 0)}%` },
  ];
  const figures = all.filter((figure): figure is { label: string; value: string } => !!figure);

  return (
    <section className="sh-ex-card" aria-label={name}>
      <div className="sh-ex-co">
        <StockLogo code={code} size={48} />
        <div>
          <h2>{name}</h2>
          <p>
            {placeOf(rank)}, {code}
            {industry && (
              <>
                , <TextLink href={`/industry/${createSlug(industry)}`}>{industry}</TextLink>
              </>
            )}
          </p>
        </div>
      </div>
      <p className="sh-ex-fig">
        {fixed(pct, 2)}
        <small>%</small>
      </p>
      <p className="sh-ex-by">
        {change === null ? (
          `No fair comparison over ${periodName}${note ? `: ${note.toLowerCase()}` : ""}`
        ) : (
          <>
            <b className={cx(change > 0 && "is-up")}>{signed(change, 2)}</b> points{" "}
            {since ? `since ${longDay(since, dated)}` : `over ${periodName}`}
          </>
        )}
      </p>
      {drawn ? (
        <Plot key={code} series={drawn} name={name} />
      ) : (
        <div className="sh-ex-plot is-empty">{whole ? "Too few reports to draw a line." : <span className="sh-wait" />}</div>
      )}
      <dl>
        {figures.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="sh-num">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="sh-ex-go">
        <OpenStock code={code} name={name} />
        <StockActions code={code} name={name} alertHref={alertHref(code, pct)} />
      </div>
      {peers.length > 0 && (
        <div className="sh-ex-peers">
          <p>
            Also in{" "}
            {THEMED.some((slug) => slug === sector) ? <TextLink href={`/themes/${sector}`}>{word}</TextLink> : word}
          </p>
          <div>
            {peers.map((peer) => (
              <button key={peer.code} type="button" title={peer.name} onClick={() => onPick(peer.code)}>
                {peer.code}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
