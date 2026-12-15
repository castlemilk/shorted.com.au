/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";
import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";

export const maxDuration = 15;
export const alt = "ASX Short-Interest Strategy Backtester";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const revalidate = 86400;

export default async function Image() {
  return new ImageResponse(
    (
      <OgCard
        eyebrow="Strategy Sandbox"
        title="ASX Short-Interest Backtester"
        subtitle="Test crowded-short and short-covering rules on any ASX stock with T+4 ASIC lag enforced."
        logoSrc={await getOgLogo()}
      />
    ),
    size,
  );
}
