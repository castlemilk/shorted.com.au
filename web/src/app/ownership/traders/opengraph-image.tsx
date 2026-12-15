/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";
import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";

export const maxDuration = 15;
export const alt = "Trader profiles and Australian investor tracker";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const revalidate = 86400;

export default async function Image() {
  return new ImageResponse(
    (
      <OgCard
        eyebrow="Who Owns the ASX"
        title="Trader profiles and Australian investors"
        subtitle="Named holders from ASX substantial holding notices, annual top-20 registers and SEC 13F filings."
        logoSrc={await getOgLogo()}
      />
    ),
    size,
  );
}
