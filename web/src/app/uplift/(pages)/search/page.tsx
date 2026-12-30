import "~/styles/uplift/reading.css";
import { searchStocks } from "~/app/search/search-stocks";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { fixed } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { StockCell } from "~/@/components/uplift/page/stock-cell";
import { Button, Icon, TextLink } from "~/@/components/uplift/primitives";

/** `/search` in the uplift. The current one is app/search/page.tsx. */
export { generateMetadata } from "~/app/search/page";

// As app/search/page.tsx.
export const revalidate = 3600;

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const query = ((await searchParams).q ?? "").trim();
  const results = await searchStocks(query);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData
        items={[
          {
            label: "Search",
            href: query ? `/search?q=${encodeURIComponent(query)}` : "/search",
          },
        ]}
      />
      <PageHead
        kicker="Search"
        title={query ? `Search: “${query}”` : "Search ASX stocks"}
        lead={
          query
            ? results
              ? `${results.length} ${results.length === 1 ? "match" : "matches"} found.`
              : "The search did not answer."
            : "Find an ASX stock by code (e.g. BHP) or company name."
        }
      />
      {/* A plain form, so it works before and without any script. */}
      <form action="/search" method="get" role="search" className="sh-rd-search">
        <label className="sh-search sh-search--lg">
          <Icon name="search" size={20} />
          <input
            type="search"
            name="q"
            defaultValue={query}
            aria-label="Search ASX stocks"
            placeholder="Code or company"
            autoComplete="off"
          />
        </label>
        <Button type="submit" variant="primary" size="lg">
          Search
        </Button>
      </form>

      {!query ? (
        <p>
          Type a stock code or company name above. Try{" "}
          <TextLink href="/search?q=BHP">BHP</TextLink>,{" "}
          <TextLink href="/search?q=CBA">CBA</TextLink>, or{" "}
          <TextLink href="/search?q=mining">mining</TextLink>.
        </p>
      ) : !results ? (
        <p role="alert">
          The search did not answer.{" "}
          {/* A plain link: a client one would show the page it has. */}
          <a className="sh-lnk" href={`/search?q=${encodeURIComponent(query)}`}>
            Try again
          </a>{" "}
          or browse the <TextLink href="/directory">full directory</TextLink>.
        </p>
      ) : results.length === 0 ? (
        <p>
          No stocks matched <strong>“{query}”</strong>. Try a different search term or browse the{" "}
          <TextLink href="/directory">full directory</TextLink>.
        </p>
      ) : (
        <div className="sh-table-wrap">
          <table className="sh-table">
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col" className="is-num">
                  Short
                </th>
              </tr>
            </thead>
            <tbody>
              {results.map(({ productCode, name, percentageShorted }) => (
                <tr key={productCode}>
                  <th scope="row">
                    <StockCell code={productCode} name={name || productCode} />
                  </th>
                  <td className="is-num">
                    {percentageShorted === undefined ? "–" : `${fixed(percentageShorted, 2)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
