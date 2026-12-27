import Link from "next/link";
import { notFound } from "next/navigation";
import "~/styles/uplift/reading.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getDirectoryStocks } from "~/app/directory/directory-data";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { fixed } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { StockCell } from "~/@/components/uplift/page/stock-cell";
import { Icon, TextLink } from "~/@/components/uplift/primitives";
import { LETTERS, Letters } from "~/@/components/uplift/reading/letters";
import { siteConfig } from "~/@/config/site";
import { industryLabel } from "~/@/lib/industry-placeholder";

/** `/directory/[letter]` in the uplift. The current one is app/directory/[letter]/page.tsx. */
export { generateMetadata } from "~/app/directory/[letter]/page";

// As app/directory/[letter]/page.tsx.
export const revalidate = 21600;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ letter: string }> {
  return [];
}

export default async function DirectoryLetterPage({ params }: { params: Promise<{ letter: string }> }) {
  const letter = (await params).letter.toLowerCase();
  if (!LETTERS.includes(letter)) notFound();
  const upper = letter.toUpperCase();
  const all = await getDirectoryStocks();
  // No company at all is a read that failed, not a letter with none. Do not keep that page.
  if (all.length === 0) await bailOnEmptyRender();
  const stocks = all
    .filter(({ code }) => code.startsWith(upper))
    .sort((a, b) => a.code.localeCompare(b.code));
  const at = LETTERS.indexOf(letter);
  const before = LETTERS[at - 1];
  const after = LETTERS[at + 1];

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Directory", url: `${siteConfig.url}/directory` },
          { name: upper, url: `${siteConfig.url}/directory/${letter}` },
        ]}
      />
      <PageHead
        crumbs={[{ label: "Directory", href: "/directory" }, { label: upper }]}
        kicker="Directory"
        title={`ASX stocks: ${upper}`}
        lead={
          all.length > 0
            ? `${stocks.length} ${stocks.length === 1 ? "company" : "companies"} starting with “${upper}”`
            : undefined
        }
      />
      <Letters active={letter} />

      {stocks.length > 0 ? (
        <div className="sh-table-wrap">
          <table className="sh-table sh-table--compact">
            <caption>Short interest as a percentage of shares on issue, from ASIC data.</caption>
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col" className="is-wide">
                  Industry
                </th>
                <th scope="col" className="is-num">
                  Short
                </th>
              </tr>
            </thead>
            <tbody>
              {stocks.map((stock) => (
                <tr key={stock.code}>
                  <th scope="row">
                    <StockCell code={stock.code} name={stock.name} />
                  </th>
                  <td className="is-wide">{industryLabel(stock.industry) || "–"}</td>
                  <td className="is-num">{fixed(stock.shortPercent, 2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>
          {all.length > 0
            ? `No stocks starting with “${upper}” found with active short positions.`
            : "The list of companies did not load. Please try again shortly."}
        </p>
      )}

      <nav className="sh-rd-nav" aria-label="Next letters">
        {before && (
          <Link href={`/directory/${before}`} prefetch={false} className="sh-card">
            <span>
              <Icon name="arrow-left" size={16} /> Before
            </span>
            <span>Stocks: {before.toUpperCase()}</span>
          </Link>
        )}
        {after && (
          <Link href={`/directory/${after}`} prefetch={false} className="sh-card is-next">
            <span>
              After <Icon name="arrow-right" size={16} />
            </span>
            <span>Stocks: {after.toUpperCase()}</span>
          </Link>
        )}
      </nav>
      <p>
        <TextLink href="/directory">Back to the directory</TextLink>
      </p>
    </main>
  );
}
