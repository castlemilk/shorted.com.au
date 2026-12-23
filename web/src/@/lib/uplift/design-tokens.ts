/**
 * The UI uplift's token registry (DESIGN.md). Classic's is `lib/design-tokens.ts`.
 *
 * Documentation that cannot drift: `uplift/__tests__/design-tokens.test.ts`
 * parses the uplift blocks of `src/styles/globals.css` (:root[data-ui="uplift"]
 * and its .dark) and fails when a value here disagrees with the one the uplift
 * ships, or when a token listed here is gone. The uplift's /design-system page
 * draws its swatches from this file.
 *
 * Every colour is an HSL triplet, read as `hsl(var(--token))` or through the
 * Tailwind colour of the same name (`bg-card`, `text-gain`, `border-border-strong`).
 */

export type Token = {
  /** The custom property's name, without the leading `--`. */
  name: string;
  /** What it is for, in one line. */
  role: string;
  /** The light theme's value, as globals.css declares it. */
  light: string;
  /** The dark theme's value. Dark is the default theme. */
  dark: string;
};


/** Surfaces, ink and lines. */
export const SURFACE_TOKENS: Token[] = [
  { name: "background", role: "The page", light: "40 23% 95%", dark: "240 7% 6%" },
  { name: "card", role: "A raised surface: a card, a table, a panel", light: "0 0% 100%", dark: "240 6% 10%" },
  { name: "sunken", role: "A recessed surface: a field, a track, a code block", light: "40 19.1% 90.8%", dark: "240 11.1% 3.5%" },
  { name: "foreground", role: "Ink", light: "240 7% 6%", dark: "40 23% 95%" },
  { name: "muted-foreground", role: "Secondary ink (6.3:1 on the light page, 7.4:1 on the dark)", light: "40 5.1% 34.3%", dark: "40 4.7% 62.2%" },
  { name: "muted", role: "A quiet fill: a hovered row, a chip, a skeleton", light: "40 19.1% 90.8%", dark: "240 5.4% 14.5%" },
  { name: "border", role: "The hairline round a surface", light: "38.2 12.9% 83.3%", dark: "240 4.5% 17.3%" },
  { name: "border-subtle", role: "A rule inside a surface", light: "38.2 18.6% 88.4%", dark: "240 6.2% 12.5%" },
  { name: "border-strong", role: "A hovered edge", light: "38.2 4.7% 53.9%", dark: "240 3.5% 44.7%" },
  { name: "input", role: "A control's own boundary (3:1 on the page and on a card)", light: "38.2 4.7% 53.9%", dark: "240 3.5% 44.7%" },
  { name: "ring", role: "The focus mark", light: "9.1 75.2% 41.2%", dark: "9.2 100% 65.5%" },
];

/** Coral, the one brand accent. */
export const BRAND_TOKENS: Token[] = [
  { name: "primary", role: "Coral as a fill or a mark: the primary button, the kicker's square, a bar", light: "9 100% 59%", dark: "9 100% 59%" },
  { name: "primary-foreground", role: "Ink on a coral fill (5.8:1)", light: "240 7% 6%", dark: "240 7% 6%" },
  { name: "primary-ink", role: "Coral as text and links; `text-primary` resolves to it", light: "9.1 75.2% 41.2%", dark: "9.2 100% 65.5%" },
  { name: "primary-soft", role: "The tint behind coral text: a badge, an icon tile", light: "11.4 100% 92.7%", dark: "8.6 56.8% 14.5%" },
];

/** The direction of a number, a notice, a caution. Nothing else. */
export const MEANING_TOKENS: Token[] = [
  { name: "gain", role: "A fall in short interest, a rise in price", light: "142.4 71.8% 29.2%", dark: "149 58.6% 49.2%" },
  { name: "gain-soft", role: "The tint behind a gain", light: "144.7 43.6% 92.4%", dark: "148.7 39% 11.6%" },
  { name: "loss", role: "A rise in short interest, a fall in price", light: "352 67% 45%", dark: "353.3 86.7% 61.8%" },
  { name: "loss-soft", role: "The tint behind a loss", light: "352.8 86.2% 94.3%", dark: "352.5 38.1% 16.5%" },
  { name: "info", role: "A neutral notice", light: "193 82% 31%", dark: "191 68% 62%" },
  { name: "warn", role: "A caution", light: "39 100% 27%", dark: "38.7 100% 56.3%" },
  { name: "destructive", role: "A destructive action", light: "352 67% 45%", dark: "353.3 86.7% 61.8%" },
];

/** Chart series in the order a chart assigns them, then its furniture. */
export const CHART_TOKENS: Token[] = [
  { name: "chart-1", role: "Short interest, and the first series", light: "9.9 81.4% 51.6%", dark: "9 100% 59%" },
  { name: "chart-2", role: "Price, and the second series", light: "193 82% 31%", dark: "191 68% 62%" },
  { name: "chart-3", role: "Third series", light: "255.6 59.5% 55.5%", dark: "256.4 100% 80.6%" },
  { name: "chart-4", role: "Fourth series", light: "85.9 78.4% 27.3%", dark: "87.8 57.9% 59%" },
  { name: "chart-5", role: "Fifth series", light: "328 57% 46%", dark: "329.2 82.1% 71.6%" },
  { name: "chart-6", role: "Sixth series", light: "48 49% 32%", dark: "37 54.7% 66.3%" },
  { name: "chart-7", role: "Seventh series", light: "222 63% 50%", dark: "221.7 100% 71.8%" },
  { name: "chart-8", role: "Volume, and the muted series", light: "36 4.8% 41.2%", dark: "40 4.7% 62.2%" },
  { name: "chart-grid", role: "Grid lines", light: "38.2 16.9% 87.3%", dark: "240 6% 13%" },
  { name: "chart-axis", role: "Axis labels", light: "40 5.1% 34.3%", dark: "40 4.7% 62.2%" },
  { name: "chart-band", role: "A highlighted band behind a series", light: "13 100% 95.5%", dark: "8.9 45.8% 11.6%" },
  { name: "chart-cursor", role: "The crosshair", light: "38.2 4.7% 53.9%", dark: "240 3.5% 44.7%" },
];

/** The level ramp (how short a stock is) and the change ramp (the treemap). */
export const RAMP_TOKENS: Token[] = [
  { name: "heat-0", role: "Level, lowest", light: "15.8 100% 96.3%", dark: "7.1 30.9% 10.8%" },
  { name: "heat-1", role: "Level", light: "12.4 100% 86.7%", dark: "8.9 57.4% 18.4%" },
  { name: "heat-2", role: "Level", light: "11.2 100% 74.7%", dark: "9.1 68.3% 28.4%" },
  { name: "heat-3", role: "Level", light: "9.9 81.4% 51.6%", dark: "9.1 75.2% 41.2%" },
  { name: "heat-4", role: "Level, highest", light: "9.9 78.5% 34.7%", dark: "9 100% 59%" },
  { name: "on-heat", role: "Ink on the deep end of the level ramp", light: "0 0% 100%", dark: "240 7% 6%" },
  { name: "tm-flat", role: "No change", light: "40 19.1% 90.8%", dark: "240 5.4% 14.5%" },
  { name: "tm-gain-1", role: "A small fall in short interest", light: "144 41.7% 90.6%", dark: "147.1 41.3% 14.7%" },
  { name: "tm-gain-2", role: "A fall", light: "143.2 42.2% 73.5%", dark: "147 53% 23%" },
  { name: "tm-gain-3", role: "A large fall", light: "144.6 57.6% 32.4%", dark: "147.4 59.5% 32%" },
  { name: "tm-loss-1", role: "A small rise in short interest", light: "351.1 81.8% 93.5%", dark: "351 46% 18%" },
  { name: "tm-loss-2", role: "A rise", light: "351.9 78.6% 79.8%", dark: "349.3 58.4% 30.2%" },
  { name: "tm-loss-3", role: "A large rise", light: "352 67% 45%", dark: "351.1 63.8% 45.5%" },
  { name: "on-tm-strong", role: "Ink on the strongest change tiles", light: "0 0% 100%", dark: "0 0% 100%" },
];

export const ALL_TOKENS: Token[] = [
  ...SURFACE_TOKENS,
  ...BRAND_TOKENS,
  ...MEANING_TOKENS,
  ...CHART_TOKENS,
  ...RAMP_TOKENS,
];

/** The corner ladder: a corner softens as the surface grows. */
export const RADIUS_SCALE = [
  { px: 4, tw: "rounded-sm", use: "a tick, a swatch, a keyboard key" },
  { px: 8, tw: "rounded-md", use: "a button, a field, a chip" },
  { px: 12, tw: "rounded-lg", use: "a banner, a picture, a large field" },
  { px: 16, tw: "rounded-xl", use: "a card, a table, a panel" },
  { px: 20, tw: "rounded-2xl", use: "a callout, a hero picture" },
  { px: 999, tw: "rounded-full", use: "a badge, the header pill" },
] as const;

/** The type roles. `cls` is the class stack a role resolves to (lib/uplift/typography.ts). */
export const TYPE_SCALE = [
  { role: "display", sample: "Shorting the ASX", spec: "Space Grotesk 600, 64/64, -0.03em", cls: "font-display text-display" },
  { role: "page title", sample: "Australia's most shorted stocks", spec: "Space Grotesk 600, 32 to 44px, -0.03em", cls: "font-display text-h1" },
  { role: "section title", sample: "Where the shorts sit", spec: "Space Grotesk 600, 24/30, -0.02em", cls: "font-display text-h2" },
  { role: "sub title", sample: "Biggest moves this month", spec: "Space Grotesk 600, 18/24, -0.01em", cls: "font-display text-h3" },
  { role: "lead", sample: "Daily short positions from ASIC, four trading days behind.", spec: "Inter 400, 18/28", cls: "text-lg text-muted-foreground" },
  { role: "body", sample: "Short interest is the share of a company's stock sold short.", spec: "Inter 400, 16/24", cls: "text-base" },
  { role: "label", sample: "Positions reported", spec: "Inter 500, 13/18", cls: "text-label" },
  { role: "figure", sample: "14.62%", spec: "IBM Plex Mono 500, 32/36, tabular", cls: "font-mono text-figure-lg tabular-nums" },
  { role: "ticker", sample: "PLS", spec: "IBM Plex Mono 600, 13/18", cls: "font-mono text-label font-semibold" },
  { role: "kicker", sample: "Shorting the ASX", spec: "IBM Plex Mono 600, 11px caps, +0.1em", cls: "font-mono text-kicker uppercase text-muted-foreground" },
] as const;

export const DO_RULES = [
  "Set every figure in the mono face with tabular-nums, so columns align down a grid.",
  "Keep coral for the one thing a view is about: the primary action, the series the page is named for, the kicker's mark.",
  "Show direction with gain and loss: for short interest a rise reads as loss and a fall as gain.",
  "Say what the data cannot say: a figure the source has not supplied is absent, never a zero.",
  "Close every data surface with its source and its as-at date.",
  "Let a hairline and a step in surface do the separating; a card is flat at rest.",
] as const;

export const DONT_RULES = [
  "Coral fill as text on the light theme: it is 3:1. Use text-primary, which is the ink.",
  "Gain green or loss red for anything but the direction of a number.",
  "A second accent colour in a view: the chart palette is for series, not for chrome.",
  "Gradient text, glass panels, glow or drop shadows under a resting card.",
  "A figure in the reading face in a table: digits must align.",
  "A composite score invented in the interface: no source publishes it, so it cannot be defended.",
] as const;
