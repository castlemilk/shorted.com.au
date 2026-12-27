import "~/styles/uplift/reading.css";
import { getStatisticsWithTimeout } from "~/app/metrics/statistics";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, Callout, Section } from "~/@/components/uplift/primitives";
import { Points } from "~/@/components/uplift/reading/points";

/** `/metrics` in the uplift. The current one is app/metrics/page.tsx. */
export { metadata } from "~/app/metrics/page";

// As app/metrics/page.tsx.
export const revalidate = 1800;

export default async function MetricsPage() {
  const { companyCount, industryCount } = await getStatisticsWithTimeout();
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        kicker="Platform metrics"
        title="Traction and growth"
        lead="Real numbers from a production platform serving daily short position intelligence for the Australian stock market."
      />

      <Section id="platform" title="Platform statistics" sub="Live data coverage and historical depth">
        <FigureStrip
          label="Platform statistics"
          items={[
            {
              label: "Companies tracked",
              value: `${companyCount.toLocaleString("en-AU")}+`,
              sub: "All reportable ASX positions",
            },
            { label: "Industries covered", value: `${industryCount}+`, sub: "Full sector breakdown" },
            { label: "Years of history", value: "5+", sub: "Deep historical data" },
            { label: "Daily updates", value: "Daily", sub: "Automated ASIC sync" },
          ]}
        />
      </Section>

      <Section
        id="pipeline"
        title="Data pipeline"
        sub="Automated processing from raw regulatory filings to actionable insights"
      >
        <Points
          items={[
            {
              title: "ASIC file processing",
              figure: "Daily",
              text: "Automated ingestion of short position CSV files from ASIC with validation and deduplication.",
            },
            {
              title: "News aggregation",
              figure: "300+/day",
              text: "50+ articles per run across 6 daily runs, with AI-powered sentiment classification.",
            },
            {
              title: "Enrichment coverage",
              figure: "80%+",
              text: "AI-generated company profiles covering summaries, risk factors, and competitive analysis.",
            },
            {
              title: "API uptime",
              figure: "99.9%",
              text: "Production API availability with health probes and automatic container restarts.",
            },
          ]}
        />
      </Section>

      <Section
        id="growth"
        title="Growth indicators"
        sub="Building a sustainable platform with multiple revenue streams"
      >
        <Points
          items={[
            {
              title: "Open data model",
              text: "Free tier access for all users. Browse short positions, charts, and company data without any paywall — lowering the barrier to entry for retail investors.",
            },
            {
              title: "Developer API",
              text: "Public API with tiered rate limits — anonymous, free authenticated, and paid tiers. Developers can build integrations, alerts, and custom dashboards.",
            },
            {
              title: "Premium subscription",
              text: "$4/month premium tier launched with AI chat and short-interest alerts by email. Custom dashboards and portfolio tracking are free with an account.",
            },
          ]}
        />
      </Section>

      <Section
        id="infrastructure"
        title="Infrastructure scale"
        sub="Production-grade cloud infrastructure managed entirely with Terraform"
      >
        <FigureStrip
          label="Infrastructure"
          items={[
            { label: "Cloud Run services", value: "10+" },
            { label: "Scheduled jobs", value: "6" },
            { label: "Cloud provider", value: "GCP" },
            { label: "Terraform managed", value: "IaC" },
          ]}
        />
        <div className="sh-card sh-rd-block">
          <h3>Technical highlights</h3>
          <ul className="sh-rd-topics">
            {[
              "Go microservices with Connect-RPC",
              "Next.js 14 with App Router",
              "Protobuf service definitions",
              "PostgreSQL with materialized views",
              "Upstash Redis rate limiting",
              "CI/CD via GitHub Actions",
              "Docker multi-stage builds",
              "Firebase Authentication",
            ].map((item) => (
              <li key={item} className="sh-badge sh-badge--neutral">
                {item}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Callout kicker="In use" title="Explore the platform">
        <p>
          See the technology and data in action. Browse short positions, explore AI-powered analysis,
          or dive into the API.
        </p>
        <p className="sh-actions">
          <ButtonLink href="/" variant="primary" iconRight="arrow-right">
            View top shorts
          </ButtonLink>
          <ButtonLink href="/technology">View technology</ButtonLink>
        </p>
      </Callout>
    </main>
  );
}
