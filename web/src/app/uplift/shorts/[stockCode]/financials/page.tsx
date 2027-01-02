import "~/styles/uplift/flow.css";
import Current from "~/app/shorts/[stockCode]/financials/page";
import { loadStockOrFail } from "~/app/shorts/[stockCode]/stock-page-data";
import { STOCK_CODE_PATTERN } from "~/app/shorts/[stockCode]/stock-page-shared";
import { getStockFundamentals } from "~/app/actions/getStockFundamentals";
import { StatementFlowLoader } from "~/@/components/uplift/stock/statement-flow-loader";
import { cleanCompanyName } from "~/@/lib/company-name";
import { statementYears } from "~/@/lib/uplift/statement-flow";

/** The current tab's content and metadata, under the uplift's stock layout, after a year of the accounts as one stream. */
export { generateMetadata } from "~/app/shorts/[stockCode]/financials/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ stockCode: string }> {
  return [];
}

export default async function UpliftFinancialsPage(props: Parameters<typeof Current>[0]) {
  return (
    <>
      <Accounts {...props} />
      <Current {...props} />
    </>
  );
}

/** Nothing where the accounts cannot be followed: the current tab says what is held. */
async function Accounts({ params }: Parameters<typeof Current>[0]) {
  const code = (await params).stockCode.toUpperCase();
  if (!STOCK_CODE_PATTERN.test(code)) return null;
  // The same reads as the tab's own, which React holds for the request.
  const years = statementYears(await getStockFundamentals(code).catch(() => null));
  if (years.length === 0) return null;
  const stock = await loadStockOrFail(code);
  return <StatementFlowLoader company={cleanCompanyName(stock.name || code, code)} years={years} />;
}
