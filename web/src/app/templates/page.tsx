import { type Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { STARTER_DASHBOARD_TEMPLATES } from "~/@/lib/dashboard-templates";
import { pageTitle, eyebrow } from "~/@/lib/typography";
import { cn } from "~/@/lib/utils";
import { TemplatesClient } from "./templates-client";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";

export const metadata: Metadata = {
  title: "ASX Short Interest Dashboard Templates — Interactive Workspaces",
  description:
    "Explore ready-to-use ASX short selling dashboards: Market Overview, Single-Stock Deep Dive, Lithium & Uranium Squeeze Desk, and Big 4 Banks Monitor. Clone or export as YAML.",
  keywords: [
    "ASX dashboard templates",
    "short interest dashboard",
    "ASX market monitor",
    "lithium short interest dashboard",
    "ASX bank short positions",
  ],
  openGraph: {
    title: "ASX Short Interest Dashboard Templates | Shorted",
    description:
      "Interactive starter dashboards for tracking ASX short positions, sector crowding, and multi-stock trends. Clone to your workspace or export as YAML.",
    url: `${siteConfig.url}/templates`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "ASX Short Interest Dashboard Templates | Shorted",
    description:
      "Interactive starter dashboards for tracking ASX short positions, sector crowding, and multi-stock trends.",
  },
  alternates: {
    canonical: `${siteConfig.url}/templates`,
    languages: {
      "en-AU": `${siteConfig.url}/templates`,
      "x-default": `${siteConfig.url}/templates`,
    },
  },
};

export const revalidate = 86400;

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Dashboard Templates", url: `${siteConfig.url}/templates` },
];

export default function TemplatesPage() {
  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <LLMMeta
        title="ASX Short Interest Dashboard Templates"
        description="Ready-to-use interactive ASX short selling dashboard layouts with YAML export."
        keywords={["ASX dashboard templates", "short interest dashboard", "ASX market monitor"]}
        url={`${siteConfig.url}/templates`}
        dataSource="ASIC"
        dataFrequency="daily"
      />
      <ItemListStructuredData
        name="ASX Short Interest Dashboard Templates"
        description="Ready-to-use ASX short interest dashboards with synchronized crosshairs, global variables, and portable YAML export."
        itemType="WebPage"
        items={STARTER_DASHBOARD_TEMPLATES.map((t) => ({
          name: t.name,
          url: `${siteConfig.url}/templates#${t.id}`,
          description: t.tagline,
        }))}
      />
      <div className="space-y-6">
        <Breadcrumbs items={[{ label: "Templates", href: "/templates" }]} />

        <section className="border-b border-border/40 pb-6">
          <p className={cn(eyebrow, "mb-2 font-medium")}>Workspaces</p>
          <h1 className={pageTitle}>ASX Short Interest Dashboard Templates</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground leading-relaxed">
            Pre-built interactive desks powered by official ASIC short-position
            data. Hover any chart to synchronize crosshairs across sibling
            panels, switch global <code className="font-mono">$ticker</code> or{" "}
            <code className="font-mono">$period</code> variables, export
            portable YAML, or clone a template straight into your personal
            workspace.
          </p>
        </section>

        <TemplatesClient templates={STARTER_DASHBOARD_TEMPLATES} />

        <DigestSubscribeStrip context="templates" />
      </div>
    </DashboardLayout>
  );
}
