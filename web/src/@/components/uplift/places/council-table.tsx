"use client";

import { useMemo } from "react";
import {
  councilColumns,
  sortCouncils,
  type CouncilIndexRow,
  type SortKey,
} from "~/@/components/housing/council/council-index-columns";
import { useKept } from "../page/use-kept";
import { SearchBox } from "../page/search-box";
import { SortHeader, type Sort } from "../page/sort-header";

/** Every council in a state. A figure no source covers is blank, and sorts last either way. */
export function CouncilTable({
  stateCode,
  stateName,
  councils,
  erpYear,
  medianPeriod,
  fagYear,
}: {
  stateCode: string;
  stateName: string;
  councils: readonly CouncilIndexRow[];
  erpYear?: number;
  medianPeriod?: string;
  fagYear?: string;
}) {
  const [sort, setSort] = useKept<Sort<SortKey>>("councils sort", { key: "population", down: true });
  const [search, setSearch] = useKept("councils query", "");
  const columns = useMemo(
    () => councilColumns({ stateCode, councils, erpYear, medianPeriod, fagYear }),
    [stateCode, councils, erpYear, medianPeriod, fagYear],
  );
  const rows = useMemo(() => {
    const words = search.trim().toLowerCase();
    return sortCouncils(councils, columns, { key: sort.key, desc: sort.down }).filter(
      ({ displayName }) => !words || displayName.toLowerCase().includes(words),
    );
  }, [councils, columns, sort, search]);
  return (
    <>
      {councils.length > 1 && (
        <SearchBox
          label={`Search ${stateName} councils`}
          placeholder="Search a council"
          value={search}
          onChange={setSearch}
        />
      )}
      <div className="sh-table-wrap">
        <table className="sh-table sh-table--compact">
          <thead>
            <tr>
              {columns.map(({ key, label, numeric }) => (
                <SortHeader
                  key={key}
                  name={key}
                  label={label}
                  sort={sort}
                  // A column of names opens at A, a column of figures at the largest.
                  onSort={(next) =>
                    setSort(next.key === sort.key ? next : { key: next.key, down: numeric })
                  }
                  num={numeric}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((council) => (
              <tr key={council.lgaCode}>
                {columns.map(({ key, cell, numeric }) =>
                  key === "name" ? (
                    <th key={key} scope="row">
                      {cell(council)}
                    </th>
                  ) : (
                    <td key={key} className={numeric ? "is-num" : undefined}>
                      {cell(council)}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="sh-table-none">No councils match.</p>}
      </div>
    </>
  );
}
