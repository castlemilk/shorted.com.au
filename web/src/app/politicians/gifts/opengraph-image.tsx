/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text */
import { ImageResponse } from "next/og";

import { OG_SIZE, OG_CONTENT_TYPE, OgCard, getOgLogo } from "~/@/lib/og/card";
import { getRegisterExplorer } from "~/app/actions/getPoliticians";

export const maxDuration = 15;

export const alt =
  "Parliamentary Gifts and Sponsored Travel Registry — Register of Interests";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const revalidate = 86400;

/**
 * The gifts & sponsored travel share card. Names nobody (the rule-8 OG
 * exemption's condition); figures are corpus-wide register entry counts only,
 * never monetary values. Fetch failure degrades to the copy-only card.
 */
export default async function Image() {
  const logoSrc = await getOgLogo();

  let stats: Array<{ label: string; value: string }> | undefined;
  try {
    const explorer = await getRegisterExplorer();
    if (explorer && (explorer.giftsTravelCount ?? 0) > 0) {
      stats = [
        {
          label: "gifts & travel entries",
          value: explorer.giftsTravelCount.toLocaleString("en-AU"),
        },
        {
          label: "parliamentarians",
          value: (explorer.politicianCount ?? 0).toLocaleString("en-AU"),
        },
      ].filter((s) => s.value !== "0");
    }
  } catch (err) {
    console.error("[opengraph-image] politician gifts fetch failed:", err);
  }

  return new ImageResponse(
    (
      <OgCard
        eyebrow="Register of interests · Items 11 & 12"
        title="Gifts & sponsored travel registry"
        subtitle="Searchable gifts, airline lounge memberships, and sponsored travel declared by federal parliamentarians. Records what was declared, never monetary value."
        stats={stats}
        footer="Registers of Members' and Senators' Interests"
        logoSrc={logoSrc}
      />
    ),
    size,
  );
}
