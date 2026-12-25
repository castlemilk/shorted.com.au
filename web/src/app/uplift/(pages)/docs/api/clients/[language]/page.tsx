import { notFound } from "next/navigation";
import { CLIENT_GUIDES } from "~/app/docs/api/clients/[language]/client-guides";
import { CodeSample } from "~/@/components/uplift/docs/code-sample";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Section, TextLink } from "~/@/components/uplift/primitives";

/** `/docs/api/clients/[language]` in the uplift. The guides are the current page's own. */
export { generateMetadata } from "~/app/docs/api/clients/[language]/page";

/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ language: string }> {
  return [];
}

export default async function ClientGuidePage({
  params,
}: {
  params: Promise<{ language: string }>;
}) {
  const { language } = await params;
  const guide = CLIENT_GUIDES[language];
  if (!guide) notFound();

  return (
    <>
      <PageHead
        crumbs={[
          { label: "API reference", href: "/docs/api" },
          { label: "Client guides", href: "/docs/api#client-guides" },
          { label: guide.name },
        ]}
        kicker="Client guide"
        title={`${guide.name} client guide`}
        lead={guide.description}
      />

      <Section id="prerequisites" title="What you need">
        <div className="sh-doctext">
          <ul>
            {guide.prerequisites.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </Section>

      <Section
        id="authentication"
        title="Authentication"
        sub={
          <>
            Include your API key in the <code>Authorization</code> header as a Bearer token. Section
            13 of the terms of use requires a valid token for programmatic access.
          </>
        }
      >
        <CodeSample code={guide.authExample} />
      </Section>

      <Section
        id="top-shorts"
        title="Get the top shorted stocks"
        sub="Retrieve the most heavily shorted stocks on the ASX, sorted by short interest percentage."
      >
        <CodeSample code={guide.getTopShortsExample} />
      </Section>

      <Section
        id="stock"
        title="Get a stock’s details"
        sub="Fetch detailed information about a specific stock by its ASX code."
      >
        <CodeSample code={guide.getStockExample} />
      </Section>

      <Section
        id="errors"
        title="Handle errors"
        sub={
          <>
            The API returns standard HTTP status codes. Rate limited requests return <code>429</code>{" "}
            with a <code>Retry-After</code> header. Always check the response status before parsing the
            body.
          </>
        }
      >
        <CodeSample code={guide.errorHandlingExample} />
      </Section>

      <p className="sh-doctext">
        See the <TextLink href="/docs/api">full API reference</TextLink> for all available endpoints,
        request/response schemas, and the interactive &quot;Try It&quot; panel.
      </p>
    </>
  );
}
