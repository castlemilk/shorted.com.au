import { UPLIFT_ASSETS } from "~/@/components/uplift/assets";

/** The home page's pictures: `{name}.webp`, and `{name}-900.webp` for a phone. */
export type HomePicture =
  | "desert"
  | "pit"
  | "ponds"
  | "cave"
  | "dishes"
  | "mill"
  | "port"
  | "coast"
  | "suburb";

export const HOME_ART = `${UPLIFT_ASSETS}/atlas`;

/** Those with a clip: `{name}.mp4`, and `{name}-800.mp4` for a phone. */
const CLIPS: ReadonlySet<HomePicture> = new Set(["desert", "pit"]);
export const hasClip = (picture: HomePicture) => CLIPS.has(picture);

/** By the slug of a theme in lib/themes/registry.ts. Banks and biotech have none. */
const BY_THEME: Record<string, HomePicture> = {
  uranium: "desert",
  lithium: "pit",
  "battery-metals": "pit",
  "rare-earths": "ponds",
  gold: "cave",
  "iron-ore": "cave",
  copper: "cave",
  "tech-software": "dishes",
  "ai-data-centres": "dishes",
  "defence-aerospace": "mill",
  "retail-consumer": "port",
  "energy-oil-gas": "coast",
  "reits-property": "suburb",
};

export const themePicture = (slug: string): HomePicture | null => BY_THEME[slug] ?? null;
