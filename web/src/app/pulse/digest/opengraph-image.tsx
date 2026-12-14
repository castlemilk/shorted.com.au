/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";
import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";

export const maxDuration = 15;
export const alt = "Weekly ASX Short-Squeeze & Flow Digest";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const revalidate = 86400;

export default async function Image() {
  return new ImageResponse(
    (
      <OgCard
        eyebrow="Weekly Digest"
        title="ASX Short-Squeeze and Flow Briefing"
        subtitle="Top short builders, short covering moves, crowded squeeze candidates and sector concentration."
        logoSrc={await getOgLogo()}
      />
    ),
    size,
  );
}
