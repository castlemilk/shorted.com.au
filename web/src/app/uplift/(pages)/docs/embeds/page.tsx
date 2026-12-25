import type { Metadata } from "next";
import "~/styles/uplift/tools2.css";
import { CodeSample } from "~/@/components/uplift/docs/code-sample";
import { DocsFrame } from "~/@/components/uplift/docs/docs-frame";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Disclosure, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { buildEmbedSnippet, type EmbedTarget } from "~/@/lib/embed/snippet";

/** `/docs/embeds`, a page only the uplift has. The code is what each page's own Embed button copies. */
export const metadata: Metadata = {
  title: "Embeds",
  description: "Put a live ASX short interest chart, table or heatmap from Shorted on your own page.",
  alternates: { canonical: `${siteConfig.url}/docs/embeds` },
};

export const revalidate = 86400;

const CHART = buildEmbedSnippet({ kind: "chart", code: "BHP" });
const OTHERS: Array<{ title: string; target: EmbedTarget }> = [
  { title: "Price and short interest, stacked", target: { kind: "chart", code: "BHP", view: "combined" } },
  { title: "Most shorted stocks", target: { kind: "top-shorts" } },
  { title: "Short positions by industry", target: { kind: "treemap" } },
];

export default function EmbedsPage() {
  return (
    <DocsFrame>
      <PageHead
        crumbs={[{ label: "Docs", href: "/docs/api" }, { label: "Embeds" }]}
        title="Embeds"
        lead="Put a live chart on any page. Copy the code, change the stock’s code, and paste it into your page."
      />
      <CodeSample title="A stock’s short interest" code={CHART.html} />

      <Section id="shows" title="What it shows">
        {/* The chart is a page of its own, so it loads only when it is near. */}
        <iframe
          className="sh-embed-sample"
          src="/embed/chart?code=BHP"
          title={CHART.title}
          height={CHART.height}
          loading="lazy"
        />
      </Section>

      <Section id="others" title="Other embeds">
        {OTHERS.map(({ title, target }) => (
          <Disclosure key={title} title={title}>
            <CodeSample code={buildEmbedSnippet(target).html} title={title} />
          </Disclosure>
        ))}
      </Section>

      <Section id="options" title="Change the chart">
        <dl className="sh-terms">
          <div>
            <dt>
              <code>code</code>
            </dt>
            <dd>The ASX code, for example WTC.</dd>
          </div>
          <div>
            <dt>
              <code>view</code>
            </dt>
            <dd>
              <code>short</code>, <code>price</code> or <code>combined</code>. Without it, short interest.
            </dd>
          </div>
          <div>
            <dt>
              <code>period</code>
            </dt>
            <dd>
              How far back it starts, for example <code>6m</code>. Without it, one year.
            </dd>
          </div>
        </dl>
        <p className="sh-note">
          Every chart, table and heatmap on the site has an Embed button that writes this code for you. The
          terms are in the <TextLink href="/docs/data-licence">data licence</TextLink>.
        </p>
      </Section>
    </DocsFrame>
  );
}
