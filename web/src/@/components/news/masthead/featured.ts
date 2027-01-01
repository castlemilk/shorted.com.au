/**
 * Curated, hand-built feature investigations that live outside the DB-driven
 * editorial_takes pipeline (bespoke `/features/*` pages). These are pinned into
 * the /news masthead as a "Featured investigation" card so flagship long-reads
 * stay discoverable without being faked as auto-generated takes.
 *
 * Newest first; the masthead pins the first entry.
 */
export interface FeaturedItem {
  /** Where the card links — a bespoke feature page, not /news/[slug]. */
  href: string;
  /** Small amber eyebrow, e.g. "Featured investigation". */
  kicker: string;
  headline: string;
  standfirst: string;
  /** Optional topic-specific editorial thumbnail. */
  image?: string;
  /** Short meta facts, joined with dots under the standfirst. */
  meta?: string[];
  /** For a story with a picture drawn to run the width of the redesign's home page. */
  wide?: {
    /**
     * 1672 by 941, and the same 1000 wide for a phone. Its subject stands in the left two
     * thirds, clear of the words, and its edges end in `ground`, a dark colour.
     */
    art: string;
    artSmall: string;
    ground: string;
    /** Shorter than the one on the news page. */
    standfirst?: string;
    action?: string;
  };
}

export const FEATURED: FeaturedItem[] = [
  {
    href: "/features/the-widow-maker",
    kicker: "Featured investigation",
    headline: "The Widow-Maker",
    standfirst:
      "Why betting against Australian housing keeps failing — negative gearing, the 1999 CGT switch, the buying power of four banks, and what Japan and China teach about the day it breaks.",
    image: "/assets/features/the-widow-maker/thumbnail-editorial-v2.webp",
    meta: ["4 interactive dashboards", "27 sources", "23 June 2026"],
    wide: {
      art: "/assets/features/the-widow-maker/wide.webp",
      artSmall: "/assets/features/the-widow-maker/wide-1000.webp",
      ground: "#6b0e0e",
      standfirst:
        "Why betting against Australian housing keeps failing, and what Japan and China teach about the day it breaks.",
      action: "Read the investigation",
    },
  },
];
