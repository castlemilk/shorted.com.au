/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";
import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";

export const maxDuration = 15;
export const alt = "ASX Market Pulse — Unusual Short Flow & Crowded Trades";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const revalidate = 86400;

export default async function Image() {
  return new ImageResponse(
    (
      <OgCard
        eyebrow="Market Pulse"
        title="Unusual ASX short flow and crowded trades"
        subtitle="Daily short builders, short covering, squeeze setups and sector shifts from official ASIC T+4 filings."
        logoSrc={await getOgLogo()}
      />
    ),
    size,
  );
}
