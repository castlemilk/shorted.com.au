import { notFound } from "next/navigation";
import { CodePanel } from "~/@/components/docs/code-panel";
import { SchemaViewer } from "~/@/components/docs/schema-viewer";
import { DocText } from "~/@/components/uplift/docs/doc-text";
import { CodeSample } from "~/@/components/uplift/docs/code-sample";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Section } from "~/@/components/uplift/primitives";
import { docParts, groupName } from "~/@/lib/uplift/docs";
import { getApiBaseUrl, getEndpoint } from "~/lib/openapi/parser";

/** `/docs/api/[endpoint]` in the uplift. The current one is app/docs/api/[endpoint]/page.tsx. */
export { generateMetadata } from "~/app/docs/api/[endpoint]/page";

/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ endpoint: string }> {
  return [];
}

export default async function EndpointPage({ params }: { params: Promise<{ endpoint: string }> }) {
  const { endpoint: id } = await params;
  const endpoint = await getEndpoint(id);
  if (!endpoint) notFound();

  // As the current page: the endpoint's own server when its path declares one.
  const baseUrl = endpoint.servers?.[0]?.url ?? (await getApiBaseUrl());
  const title = endpoint.summary ?? endpoint.path;
  const [lead, ...rest] = docParts(endpoint.description);
  const group = groupName(endpoint.tags[0]?.split(".").pop() ?? "default");

  return (
    <>
      <PageHead
        crumbs={[{ label: "API reference", href: "/docs/api" }, { label: title }]}
        kicker={group}
        title={title}
        lead={lead?.kind === "text" ? <DocText text={lead.text} /> : undefined}
      />
      <p className="sh-endpoint">
        <span className="sh-method">{endpoint.method}</span>
        <code>{endpoint.path}</code>
      </p>
      {rest.length > 0 && (
        <div className="sh-doctext">
          {rest.map((part, index) =>
            part.kind === "code" ? (
              <CodeSample key={index} code={part.text} />
            ) : (
              <p key={index}>
                <DocText text={part.text} />
              </p>
            ),
          )}
        </div>
      )}

      <Section id="request" title="Call it">
        <div className="sh-kept sh-keptpage sh-t2-kept sh-codepanel">
          <CodePanel endpoint={endpoint} baseUrl={baseUrl} />
        </div>
      </Section>

      {endpoint.parameters.length > 0 && (
        <Section id="parameters" title="Parameters">
          <ul className="sh-params">
            {endpoint.parameters.map((param) => (
              <li key={`${param.in}-${param.name}`}>
                <p className="sh-params-head">
                  <code>{param.name}</code>
                  <span>{param.in}</span>
                  {param.required && <span className="sh-badge sh-badge--outline">Required</span>}
                </p>
                {param.description && (
                  <p>
                    <DocText text={param.description} />
                  </p>
                )}
                <div className="sh-kept">
                  <SchemaViewer schema={param.schema as unknown} depth={1} />
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {endpoint.requestBody && (
        <Section id="request-body" title="Request body" sub={endpoint.requestBody.description}>
          <Bodies content={endpoint.requestBody.content} />
        </Section>
      )}

      <Section id="responses" title="Responses">
        {Object.entries(endpoint.responses).map(([code, response]) => (
          <div key={code} className="sh-response">
            <h3>
              <span className={`sh-badge ${code.startsWith("2") ? "sh-badge--rise" : "sh-badge--coral"}`}>
                {code}
              </span>
              {response.description}
            </h3>
            {response.content && <Bodies content={response.content} />}
          </div>
        ))}
      </Section>
    </>
  );
}

function Bodies({ content }: { content: Record<string, { schema: unknown }> }) {
  return Object.entries(content).map(([type, body]) => (
    <div key={type} className="sh-card sh-schema">
      <p className="sh-mono sh-muted">{type}</p>
      <div className="sh-kept">
        <SchemaViewer schema={body.schema} />
      </div>
    </div>
  ));
}
