/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";
import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";

export const maxDuration = 15;
export const alt = "ASX Short Interest Dashboard Templates";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const revalidate = 86400;

export default async function Image() {
  return new ImageResponse(
    (
      <OgCard
        eyebrow="Research Desks"
        title="ASX Short-Interest Dashboard Templates"
        subtitle="Ready-to-clone interactive layouts with synchronized crosshairs and portable YAML export."
        logoSrc={await getOgLogo()}
      />
    ),
    size,
  );
}
