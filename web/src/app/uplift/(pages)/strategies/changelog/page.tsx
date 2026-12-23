import "~/styles/uplift/tools2.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { listStrategyVersions } from "~/app/actions/strategies/listStrategyVersions";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { STRATEGIES, STRATEGY_SLUGS } from "~/@/lib/strategies/registry";
import { versionFullText, versionStatusNote } from "~/@/lib/strategies/versions";

/** `/strategies/changelog` in the uplift. The current one is app/strategies/changelog/page.tsx. */
export { metadata } from "~/app/strategies/changelog/page";

// As app/strategies/changelog/page.tsx.
export const revalidate = 21600;

const URL = `${siteConfig.url}/strategies`;

export default async function StrategyChangelogPage() {
  const versions = await listStrategyVersions();
  if (!versions) await bailOnEmptyRender();
  const groups = STRATEGY_SLUGS.map((slug) => ({
    slug,
    entries: (versions ?? []).filter(({ version }) => version.strategyId === slug),
  })).filter(({ entries }) => entries.length > 0);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Strategies", url: URL },
          { name: "Strategy Rules Changelog", url: `${URL}/changelog` },
        ]}
      />
      <PageHead
        crumbs={[{ label: "Strategies", href: "/strategies" }, { label: "Changelog" }]}
        kicker="Stock picker"
        title="Strategy rules changelog"
        lead="Each strategy’s rules are published as a version, identified by a hash of its exact parameters. Picks and stock fits name the version they were evaluated under. Each version keeps the known issues it shipped with."
      />

      {groups.length === 0 ? (
        <p className="sh-dnote">The rules changelog is unavailable right now. Try again shortly.</p>
      ) : (
        groups.map(({ slug, entries }) => (
          <section key={slug} className="sh-section" aria-labelledby={`changelog-${slug}`}>
            <h2 id={`changelog-${slug}`}>
              <TextLink href={`/strategies/${slug}`}>{STRATEGIES[slug]?.h1 ?? slug}</TextLink>
            </h2>
            {entries.map((entry) => {
              const { version } = entry;
              const note = versionStatusNote(version, entry.supersededOn);
              return (
                <article key={version.rulesHash} id={version.rulesHash} className="sh-card sh-version">
                  <header>
                    <h3>
                      {version.label}
                      {version.status === "live" && (
                        <span className="sh-badge sh-badge--rise">Live</span>
                      )}
                      {note && <span className="sh-badge sh-badge--neutral">{note}</span>}
                    </h3>
                    <p className="sh-mono">rules_hash {version.rulesHash}</p>
                    <p>
                      {versionFullText(version)}, feature set {version.featureSet || "unknown"}
                    </p>
                  </header>
                  <Lines title="What changed" lines={entry.changes} />
                  <Lines title="Known issues" lines={entry.knownIssues} />
                  <Lines title="Universe and data policy" lines={entry.policies} />
                </article>
              );
            })}
          </section>
        ))
      )}
    </main>
  );
}

function Lines({ title, lines }: { title: string; lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <div>
      <h4>{title}</h4>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}
