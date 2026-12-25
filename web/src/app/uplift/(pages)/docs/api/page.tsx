import { WebApiSchema } from "~/@/components/seo/web-api-schema";
import { ApiAccessSection } from "~/@/components/docs/api-access-section";
import { CodeSample } from "~/@/components/uplift/docs/code-sample";
import { DocText } from "~/@/components/uplift/docs/doc-text";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Disclosure, RowList, Section, TextLink } from "~/@/components/uplift/primitives";
import { API_RATE_LIMITS, formatCount } from "~/@/config/plan-limits";
import { planPricePerMonth } from "~/@/config/pricing";
import { DOC_CLIENTS, docParts, groupName } from "~/@/lib/uplift/docs";
import { parseOpenAPISpec } from "~/lib/openapi/parser";
import { summarizePublicSurface } from "~/lib/openapi/public-surface";

/** `/docs/api` in the uplift. The current one is app/docs/api/page.tsx, and its text is this one's. */
export { metadata } from "~/app/docs/api/page";

const TIERS = [
  {
    name: "Anonymous",
    limits: API_RATE_LIMITS.anonymous,
    how: "No token, counted per IP address",
  },
  {
    name: "Free and Premium (signed in)",
    limits: API_RATE_LIMITS.premium,
    how: "Premium can create API tokens; a free account cannot",
  },
  { name: "API Access", limits: API_RATE_LIMITS.apiAccess, how: "API tokens at the higher limits" },
  { name: "Enterprise", limits: API_RATE_LIMITS.enterprise, how: "By arrangement, not sold online" },
] as const;

const HEADERS = `X-RateLimit-Limit: 120                 # Per-minute limit (0 = unlimited)
X-RateLimit-Remaining: 115             # Requests remaining this minute
X-RateLimit-Reset: 1706918400          # Unix timestamp when minute window resets
X-RateLimit-Monthly-Limit: 10000       # Monthly request cap
X-RateLimit-Monthly-Used: 150          # Requests used this month
X-RateLimit-Monthly-Reset: 1709251200  # Start of next billing month`;

export default async function ApiDocsPage() {
  const spec = await parseOpenAPISpec();
  const surface = summarizePublicSurface(spec.endpoints);
  const [lead, ...rest] = docParts(spec.info.description);

  return (
    <>
      <WebApiSchema />
      <PageHead
        kicker="Developers"
        title={spec.info.title}
        lead={
          lead?.kind === "text" ? (
            <DocText text={lead.text} />
          ) : (
            "Reference documentation for the Shorted API."
          )
        }
        art="developers"
        actions={
          <>
            <ButtonLink href="#authentication" variant="primary" icon="code">
              Get a token
            </ButtonLink>
            <ButtonLink href={`/docs/api/${spec.endpoints[0]?.id}`} iconRight="arrow-right">
              View first endpoint
            </ButtonLink>
          </>
        }
      />

      <Section id="quick-start" title="Quick start" sub="Get up and running with our API in minutes with our cURL and SDK examples.">
        <div className="sh-doctext">
          {(lead?.kind === "code" ? [lead, ...rest] : rest).map((part, index) =>
            part.kind === "code" ? (
              <CodeSample key={index} code={part.text} />
            ) : (
              <p key={index}>
                <DocText text={part.text} />
              </p>
            ),
          )}
        </div>
      </Section>

      <Section
        id="authentication"
        title="Authentication"
        sub="The Shorted API uses Bearer Tokens to authenticate requests. You can generate a personal access token directly from this dashboard if you are signed in."
      >
        <div className="sh-docs-split">
          <div className="sh-doctext">
            <h3>Bearer token</h3>
            <p>
              Include your API key in the <code>Authorization</code> header of your requests. For
              programmatic access, use a valid token as required by{" "}
              <TextLink href="/terms">section 13 of the terms of use</TextLink>. Anonymous responses
              are subject to per-IP limits and do not grant reuse rights.
            </p>
            <CodeSample code="Authorization: Bearer YOUR_API_KEY" />
            {/* From the generated spec, never restated by hand: see app/docs/api/page.tsx. */}
            <h3>Public and private</h3>
            <p>
              Every one of the <strong className="sh-num">{surface.publicCount}</strong> endpoints in
              this reference is <strong>public</strong>. This describes which methods the service
              exposes. The reference is generated from the protobuf definitions.
            </p>
            <p>
              <strong>Private</strong> methods, account and billing operations such as minting a
              token, are not documented here at all. If you cannot find an endpoint on this page, it
              is not part of the public API; there is no public endpoint that a token unlocks.
            </p>
          </div>
          <div className="sh-kept sh-keptpage sh-t2-kept">
            <ApiAccessSection checkoutTier="api_access" />
          </div>
        </div>
      </Section>

      <Section
        id="rate-limits"
        title="Rate limits and usage policy"
        sub="All API requests are subject to rate limiting. Limits vary by subscription tier and are enforced using a sliding window algorithm."
      >
        <div className="sh-table-wrap">
          <table className="sh-table">
            <caption>
              These limits apply to programmatic API access. Every endpoint answers at every tier: a
              plan changes the limits, not which endpoints you can call. Browser access via
              shorted.com.au has its own, higher limits.
            </caption>
            <thead>
              <tr>
                <th scope="col">Tier</th>
                <th scope="col" className="is-num">
                  Per minute
                </th>
                <th scope="col" className="is-num">
                  Per month
                </th>
                <th scope="col" className="is-wide">
                  How you get it
                </th>
              </tr>
            </thead>
            <tbody>
              {TIERS.map(({ name, limits, how }) => (
                <tr key={name}>
                  <th scope="row">
                    {name}
                    {/* Not /pricing, which covers Premium only: the plan is bought above. */}
                    {name === "API Access" && (
                      <>
                        {" "}
                        <a className="sh-lnk" href="#authentication">
                          ({planPricePerMonth("apiAccess")})
                        </a>
                      </>
                    )}
                    <span className="sh-docs-how">{how}</span>
                  </th>
                  <td className="is-num">{formatCount(limits.perMinute)}</td>
                  <td className="is-num">{formatCount(limits.perMonth)}</td>
                  <td className="is-wide">{how}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="sh-cols">
          <div className="sh-doctext">
            <h3>Usage policy</h3>
            <ul>
              <li>Automated access requires a valid API token.</li>
              <li>Scraping without authentication is prohibited.</li>
              <li>
                Requests without valid <code>User-Agent</code> headers may be blocked.
              </li>
              <li>
                Browser-tier rate limits only apply to requests originating from shorted.com.au.
              </li>
              <li>Abuse results in IP-level blocking.</li>
              <li>
                For bulk data access, contact{" "}
                <a className="sh-lnk" href="mailto:support@shorted.com.au">
                  support@shorted.com.au
                </a>
                .
              </li>
            </ul>
          </div>
          <div className="sh-doctext">
            <h3>Response headers</h3>
            <p>
              All API responses include rate limit headers so you can monitor your usage
              programmatically.
            </p>
            <CodeSample code={HEADERS} copy={false} />
            <p>
              When rate limited, the API returns HTTP <code>429 Too Many Requests</code> with a{" "}
              <code>Retry-After</code> header indicating how many seconds to wait.
            </p>
          </div>
        </div>
      </Section>

      <Section
        id="client-guides"
        title="Client guides"
        sub="Detailed guides for calling the Shorted API from your preferred language. All examples use standard HTTP, no SDK installation required."
      >
        <RowList
          label="Client guides"
          rows={DOC_CLIENTS.map(({ slug, name, description }) => ({
            key: slug,
            title: name,
            href: `/docs/api/clients/${slug}`,
            meta: description,
          }))}
        />
      </Section>

      <Section id="resources" title="Endpoints" sub="Every endpoint, by the part of the site it serves.">
        <div>
          {spec.groups.map((group, index) => (
            <Disclosure
              key={group.tag}
              title={groupName(group.title)}
              meta={`${group.endpoints.length} ${group.endpoints.length === 1 ? "endpoint" : "endpoints"}`}
              open={index === 0}
            >
              <ul className="sh-endpoints">
                {group.endpoints.map((endpoint) => (
                  <li key={endpoint.id}>
                    <span className="sh-method">{endpoint.method}</span>
                    <TextLink href={`/docs/api/${endpoint.id}`}>
                      {endpoint.summary ?? endpoint.path}
                    </TextLink>
                  </li>
                ))}
              </ul>
            </Disclosure>
          ))}
        </div>
      </Section>
    </>
  );
}
