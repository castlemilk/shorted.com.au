/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";

import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";

export const maxDuration = 15;
export const revalidate = 86400;

export const alt =
  "Shorted Features — ASX Short-Selling Intelligence & Dashboards";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image() {
  const logoSrc = await getOgLogo();

  return new ImageResponse(
    (
      <OgCard
        eyebrow="Platform features"
        title="ASX short-selling intelligence & custom dashboards"
        subtitle="Daily ASIC short history since 2010, interactive overlay math, smart-money filings, AI research briefs and threshold alerts."
        stats={[
          { label: "ASIC history", value: "2010+" },
          { label: "Math overlays", value: "10 fns" },
          { label: "MCP tools", value: "32" },
        ]}
        logoSrc={logoSrc}
      />
    ),
    size,
  );
}
