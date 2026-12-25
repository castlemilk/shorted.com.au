import type { ReactNode } from "react";
import { fmtPriceShort } from "~/@/lib/housing/price-scale";
import type { StateSuburbDirectory } from "~/@/lib/housing/state-suburb-directory";
import { STATE_NAMES, suburbHref, titleCaseName } from "~/@/lib/housing/states";
import type { SuburbLike } from "~/@/lib/housing/suburb-stats";
import { HOUSING_RANKINGS } from "~/@/lib/housing-rankings/registry";
import { Section, TextLink } from "../primitives";
import { Change, PlaceList } from "./parts";

/** The state's suburbs as links in the page itself: the map above draws only in the browser. */
export function StateDirectory({
  stateCode,
  directory,
}: {
  stateCode: string;
  directory: StateSuburbDirectory;
}) {
  const stateName = STATE_NAMES[stateCode] ?? stateCode;
  const rankings = Object.values(HOUSING_RANKINGS).filter((r) => r.stateCode === stateCode);
  // Only states with a Valuer-General feed have ranking pages.
  const more = (prefix: string, label: string) => {
    const slug = `${prefix}-${stateCode.toLowerCase()}`;
    return slug in HOUSING_RANKINGS ? { href: `/housing/rankings/${slug}`, label } : undefined;
  };
  const rows = (suburbs: readonly SuburbLike[], value: (suburb: SuburbLike) => ReactNode) =>
    suburbs.map((suburb) => ({
      key: suburb.salCode,
      name: titleCaseName(suburb.salName),
      href: suburbHref(stateCode, suburb),
      value: value(suburb),
    }));
  const count = (value: number) => value.toLocaleString("en-AU");
  return (
    <Section
      id="state-suburb-directory-heading"
      title={`${stateName} suburbs at a glance`}
      sub={
        directory.pricedCount > 0
          ? `${count(directory.pricedCount)} of ${count(directory.total)} ${stateName} suburbs carry a Valuer-General median house price${
              directory.averageOfMedians
                ? `; the average of those suburb medians is ${fmtPriceShort(directory.averageOfMedians)}.`
                : "."
            }`
          : `${count(directory.total)} ${stateName} suburbs with ABS Census demographics, amenities and electorates. No Valuer-General price feed is published for ${stateName}, so these profiles carry no median house price.`
      }
    >
      <div className="sh-pl-lists">
        <PlaceList
          numbered
          title="Most expensive"
          rows={rows(directory.mostExpensive, (s) => fmtPriceShort(s.latestMedianPrice))}
          more={more("most-expensive-suburbs", `All most expensive ${stateCode} suburbs`)}
        />
        <PlaceList
          numbered
          title="Most affordable"
          rows={rows(directory.mostAffordable, (s) => fmtPriceShort(s.latestMedianPrice))}
          more={more("cheapest-suburbs", `All cheapest ${stateCode} suburbs`)}
        />
        <PlaceList
          numbered
          title="Fastest growing, past year"
          rows={rows(directory.fastestGrowing, (s) => (
            <Change value={s.yoyPct} />
          ))}
          more={more("fastest-growing-suburbs", `All fastest growing ${stateCode} suburbs`)}
        />
        <PlaceList
          numbered
          title="Largest by population"
          rows={rows(directory.largest, (s) => count(s.population ?? 0))}
        />
      </div>
      {rankings.length > 0 && (
        <p className="sh-muted">
          Rankings:{" "}
          {rankings.map((ranking, index) => (
            <span key={ranking.slug}>
              {index > 0 && ", "}
              <TextLink href={`/housing/rankings/${ranking.slug}`}>{ranking.h1}</TextLink>
            </span>
          ))}
        </p>
      )}
    </Section>
  );
}
