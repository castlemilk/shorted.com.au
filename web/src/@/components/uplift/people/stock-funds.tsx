import { PooledFundMark } from "~/@/components/ownership/pooled-fund-mark";
import { CAPTION, EMPTY_BODY, EMPTY_LEAD, SOURCE_LABEL } from "~/@/components/ownership/stock-fund-table";
import { NOT_AVAILABLE } from "~/@/lib/fundamentals/format";
import { institutionHref, isPooledFile } from "~/@/lib/ownership/kinds";
import { fileHoldingRow } from "~/@/lib/ownership/rows";
import type { FundHolding } from "~/gen/shorts/v1alpha1/ownership_pb";
import { TextLink } from "../primitives";

/** The index fund files and super options that hold a stock, each row with its file's own date. */
export function StockFunds({ rows, code }: { rows: readonly FundHolding[]; code: string }) {
  if (rows.length === 0) {
    return (
      <p className="sh-people-note">
        {EMPTY_LEAD} {code}. {EMPTY_BODY} <TextLink href="/ownership#coverage">the hub lists them</TextLink>.
      </p>
    );
  }
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>{CAPTION}</caption>
        <thead>
          <tr>
            <th scope="col">Fund</th>
            <th scope="col" className="is-wide">
              Source
            </th>
            <th scope="col" className="is-num">
              Value
            </th>
            <th scope="col" className="is-num">
              Of shares
            </th>
            <th scope="col" className="is-num is-wide">
              Of fund
            </th>
            <th scope="col" className="is-wide">
              As at
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((holding, index) => {
            const row = fileHoldingRow(holding);
            const name = holding.institutionName || "Unnamed holder";
            const href = institutionHref(holding.institutionSlug);
            const source = SOURCE_LABEL[holding.sourceKind] ?? holding.sourceKind;
            return (
              <tr key={index}>
                <th scope="row" className="is-name">
                  {href ? <TextLink href={href}>{name}</TextLink> : name}
                  <span className="sh-people-under">
                    {row.fund}
                    {isPooledFile(holding) && <PooledFundMark />}
                  </span>
                  <span className="sh-people-phone">{source}</span>
                </th>
                <td className="is-wide">{source}</td>
                <td className="is-num">
                  {row.value}
                  <span className="sh-people-phone">
                    {row.asAt ? <time dateTime={row.asAt}>{row.asAt}</time> : NOT_AVAILABLE}
                  </span>
                </td>
                <td className="is-num">
                  {row.ofShares}
                  <span className="sh-people-phone">{row.ofFund} of fund</span>
                </td>
                <td className="is-num is-wide">{row.ofFund}</td>
                <td className="is-date is-wide">
                  {row.asAt ? <time dateTime={row.asAt}>{row.asAt}</time> : NOT_AVAILABLE}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
