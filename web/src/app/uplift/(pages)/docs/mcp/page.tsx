import type { Metadata } from "next";
import "~/styles/uplift/tools2.css";
import { DOMAIN_TITLES, fetchCatalog, type CatalogTool } from "~/app/docs/mcp.md/catalog";
import { CodeSample } from "~/@/components/uplift/docs/code-sample";
import { DocsFrame } from "~/@/components/uplift/docs/docs-frame";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Disclosure, RowList, Section } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";

/**
 * `/docs/mcp`, a page only the uplift has. Its facts are those of the guide at /docs/mcp.md
 * (public/docs/mcp-markdown.md), and its tools are read from the server, as they are there.
 */
export const metadata: Metadata = {
  title: "MCP server",
  description:
    "Connect Claude, ChatGPT, Cursor or any MCP client to Shorted’s data on short positions, ownership, housing and the economy.",
  alternates: { canonical: `${siteConfig.url}/docs/mcp` },
};

export const revalidate = 3600;

const ADDRESS = "https://api.shorted.com.au/mcp";
const CLAUDE_CODE = `claude mcp add --transport http shorted ${ADDRESS}`;
const CLAUDE_DESKTOP = JSON.stringify({ mcpServers: { shorted: { type: "http", url: ADDRESS } } }, null, 2);

const ASKS = [
  "Which ASX stocks are above 10% short?",
  "How has short interest in WTC changed this year?",
  "Who are the substantial holders of BHP?",
];

/** The first sentence: the rest of a description is for the model that picks the tool. */
const summary = (tool: CatalogTool) => tool.description.split(/(?<=\.)\s/)[0] ?? "";

export default async function McpPage() {
  const tools = (await fetchCatalog())?.tools ?? [];
  const domains = new Map<string, CatalogTool[]>();
  for (const tool of tools) {
    const domain = tool.domain ?? "other";
    domains.set(domain, [...(domains.get(domain) ?? []), tool]);
  }

  return (
    <DocsFrame>
      <PageHead
        crumbs={[{ label: "Docs", href: "/docs/api" }, { label: "MCP server" }]}
        title="MCP server"
        lead="Ask Claude, ChatGPT or Cursor about shorts, ownership, housing and the economy, and have it answer from Shorted’s data."
        actions={
          <ButtonLink href="/docs/mcp.md" icon="docs">
            Read as markdown
          </ButtonLink>
        }
      />
      <CodeSample title="Server address" code={ADDRESS} />

      <Section id="connect" title="Connect it" sub="No account is needed for the data tools.">
        <Disclosure title="Claude Code" open>
          <CodeSample title="Run this once" code={CLAUDE_CODE} />
        </Disclosure>
        <Disclosure title="Claude Desktop">
          <CodeSample title="Add to claude_desktop_config.json" code={CLAUDE_DESKTOP} />
        </Disclosure>
        <Disclosure title="ChatGPT">
          <p>
            In a developer-mode connector, add a custom MCP server with the address above. Authentication
            can be None or OAuth. OAuth needs nothing filled in.
          </p>
        </Disclosure>
        <Disclosure title="Any other client">
          <p>
            Add the address as a streamable HTTP server, not SSE or stdio. Authentication is optional.
          </p>
        </Disclosure>
      </Section>

      <Section id="ask" title="Things to ask">
        <ul className="sh-asks">
          {ASKS.map((ask) => (
            <li key={ask}>{ask}</li>
          ))}
        </ul>
      </Section>

      {tools.length > 0 && (
        <Section
          id="tools"
          title="What it can do"
          sub={`${tools.length} tools, listed by the server itself.`}
        >
          {Array.from(domains, ([domain, list]) => (
            <Disclosure key={domain} title={DOMAIN_TITLES[domain] ?? domain} meta={`${list.length}`}>
              <dl className="sh-terms">
                {list.map((tool) => (
                  <div key={tool.name}>
                    <dt>
                      <code>{tool.name}</code>
                    </dt>
                    <dd>{summary(tool)}</dd>
                  </div>
                ))}
              </dl>
            </Disclosure>
          ))}
        </Section>
      )}

      <Section id="limits" title="Good to know">
        <dl className="sh-terms">
          <div>
            <dt>Signing in</dt>
            <dd>
              Optional. Your client opens Shorted once, shows what it is asking for, and gets nothing until
              you approve. It is needed for your own alerts, which are for Premium subscribers.
            </dd>
          </div>
          <div>
            <dt>Limits</dt>
            <dd>
              Without signing in, 60 requests in 10 seconds and 300 a minute from one address. On a 429
              reply, wait for the time in <code>Retry-After</code>.
            </dd>
          </div>
          <div>
            <dt>How fresh it is</dt>
            <dd>
              ASIC publishes short positions four trading days late, so the newest figure is already
              several days old.
            </dd>
          </div>
          <div>
            <dt>What is never there</dt>
            <dd>Single property listings, addresses and agents. Housing answers are totals by area.</dd>
          </div>
        </dl>
      </Section>

      <RowList
        label="Next"
        rows={[
          { key: "api", title: "API reference", href: "/docs/api", meta: "The same data over a REST API." },
          { key: "licence", title: "Data licence", href: "/docs/data-licence", meta: "What you can do with it." },
        ]}
      />
    </DocsFrame>
  );
}
