/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";

import {
  OG_SIZE,
  OG_CONTENT_TYPE,
  OgCard,
  getOgLogo,
} from "~/@/lib/og/card";

export const maxDuration = 15;

export const alt = "Historical Australian house price drops";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

// Static copy, so the card can never fail on a flaky upstream. Cached for a
// day like the data-driven cards.
export const revalidate = 86400;

export default async function Image() {
  return new ImageResponse(
    (
      <OgCard
        eyebrow="Property"
        title="Historical asking-price cuts"
        subtitle="Explore past Australian listing reductions by state, suburb and agency. New listing collection is paused."
        logoSrc={await getOgLogo()}
      />
    ),
    size,
  );
}
