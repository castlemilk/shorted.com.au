/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";
import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";

export const maxDuration = 15;
export const alt = "ASX Short Squeeze, Reverse-DCF & Portfolio Stress Calculators";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const revalidate = 86400;

export default async function Image() {
  return new ImageResponse(
    (
      <OgCard
        eyebrow="Financial Modelling"
        title="ASX Short-Squeeze & Valuation Calculators"
        subtitle="Days-to-Cover simulator, RBA-anchored Reverse-DCF, Portfolio Stress-Tester and Dislocation Matrix."
        logoSrc={await getOgLogo()}
      />
    ),
    size,
  );
}
