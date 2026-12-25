import "~/styles/uplift/reading.css";
import { getTopShortsData } from "~/app/actions/getTopShorts";
import {
  DATASETS,
  buildDataHubSchema,
  buildDatasetSchema,
  datasetCitation,
} from "~/app/data/datasets";
import { metadata as current } from "~/app/data/page";
import { AsicDataFreshness, latestAsicDataDate } from "~/@/components/home/asic-data-freshness";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { PageHead } from "~/@/components/uplift/page/page-head";
import {
  ButtonLink,
  Callout,
  Disclosure,
  TextLink,
} from "~/@/components/uplift/primitives";
import { Article } from "~/@/components/uplift/reading/article";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/data` in the uplift. The current one is app/data/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Short Selling Data" });

// As app/data/page.tsx.
export const revalidate = 86400;

export default async function DataPage() {
  // The arguments of the home page's read, so this one costs nothing more.
  const topShorts = await getTopShortsData("3m", 10, 0).catch(() => undefined);
  const asOf = latestAsicDataDate(topShorts?.timeSeries);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData items={[{ label: "Data", href: "/data" }]} />
      {DATASETS.map((dataset) => (
        <JsonLd key={dataset.slug} data={buildDatasetSchema(dataset)} />
      ))}
      <JsonLd data={buildDataHubSchema(asOf)} />

      <Article
        contents={DATASETS.map(({ slug, name }) => ({ id: slug, text: name }))}
        head={
          <>
            <PageHead
              kicker="Data"
              title="Explore ASX short-selling data"
              lead="Browse ASIC-reported short positions from June 2010, historical stock prices and director trades. Each dataset lists its source and suggested citation, with links to API documentation for programmatic access."
            />
            <AsicDataFreshness date={asOf} className="sh-rd-note" />
          </>
        }
      >
        {DATASETS.map((dataset) => (
          <section
            key={dataset.slug}
            id={dataset.slug}
            className="sh-card sh-rd-dataset"
            aria-labelledby={`${dataset.slug}-name`}
          >
            <h2 id={`${dataset.slug}-name`}>{dataset.name}</h2>
            <p>{dataset.description}</p>
            <dl className="sh-rd-facts">
              <div>
                <dt>{dataset.sources.length > 1 ? "Sources" : "Source"}</dt>
                {dataset.sources.map((source) => {
                  const href = safeExternalHref(source.url);
                  return (
                    <dd key={source.url}>
                      {href ? (
                        <a href={href} className="sh-lnk">
                          {source.label}
                        </a>
                      ) : (
                        source.label
                      )}
                    </dd>
                  );
                })}
              </div>
              {dataset.temporalCoverage && (
                <div>
                  <dt>Temporal coverage</dt>
                  <dd className="sh-num">{dataset.temporalCoverage}</dd>
                </div>
              )}
              <div>
                <dt>RPC</dt>
                <dd className="sh-num">{dataset.rpcName}</dd>
              </div>
              <div>
                <dt>Format</dt>
                <dd>JSON over Connect-RPC</dd>
              </div>
            </dl>
            <p className="sh-rd-note">
              <b>Suggested citation</b> <cite>{datasetCitation(dataset)}</cite>
            </p>
            <div>
              <Disclosure title="Variables" meta={String(dataset.variables.length)}>
                <div className="sh-table-wrap">
                  <table className="sh-table sh-table--compact">
                    <thead>
                      <tr>
                        <th scope="col">Name</th>
                        <th scope="col">What it is</th>
                        <th scope="col">Unit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dataset.variables.map(({ name, unit, description }) => (
                        <tr key={name}>
                          <th scope="row">
                            <code>{name}</code>
                          </th>
                          <td>{description}</td>
                          <td>{unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Disclosure>
            </div>
            <div className="sh-actions">
              <ButtonLink href={dataset.browseHref}>Explore data</ButtonLink>
              <ButtonLink href="/docs/api" icon="code">
                API documentation
              </ButtonLink>
            </div>
          </section>
        ))}

        <div id="citation">
          <Callout kicker="Reuse" title="Research enquiries">
            <p>
              Check each source’s conditions and the{" "}
              <TextLink href="/docs/data-licence">data licence guide</TextLink> before reuse.
              Programmatic access requires an API token under{" "}
              <TextLink href="/terms">Shorted’s terms</TextLink>. For research collaborations or
              methodology questions, email{" "}
              <a href="mailto:ben@shorted.com.au" className="sh-lnk">
                ben@shorted.com.au
              </a>
              .
            </p>
          </Callout>
        </div>
      </Article>
    </main>
  );
}
