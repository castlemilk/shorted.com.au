/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";
import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";

export const maxDuration = 15;
export const alt = "ASX Short vs Insider & Substantial-Holder Divergence";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const revalidate = 86400;

export default async function Image() {
  return new ImageResponse(
    (
      <OgCard
        eyebrow="Divergence Signals"
        title="Short interest vs. register accumulation"
        subtitle="Cross-referencing ASIC short positions with ASX Forms 603–605 and Appendix 3Y director trades."
        logoSrc={await getOgLogo()}
      />
    ),
    size,
  );
}
