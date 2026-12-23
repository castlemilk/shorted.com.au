/**
 * The UI uplift's type roles (DESIGN.md, "Typography"). Classic's are
 * `lib/typography.ts`; import these only from uplift-only modules (the kit,
 * the twins under app/uplift), whose classes assume the uplift's theme.
 *
 * Three faces: Space Grotesk for headings (`font-display`), Inter for
 * everything that is read (the default), IBM Plex Mono for figures, tickers and
 * kickers (`font-mono`).
 *
 * Use these instead of a hand-rolled class stack, so the same level of heading
 * is the same everywhere. Each is a plain class string: compose with `cn`, and
 * a later class wins (`cn(pageTitle, "text-h2")`). None sets a colour except
 * the muted ones, so a heading takes the ink of the surface it sits on.
 *
 * The sizes are the theme's named steps (`fontSize` in tailwind.config.ts); a
 * step carries its line height, tracking and weight.
 */

/** The page headline (h1). One per page. 32px on a phone, 44px on a desk. */
export const pageTitle = "font-display text-h1 text-balance";

/** A major section headline (h2), with space around it. */
export const sectionTitle = "font-display text-h2 text-balance";

/** A sub-section or card headline (h3). */
export const subTitle = "font-display text-h3 text-balance";

/**
 * The intro paragraph under a page headline: the lead size, muted, held to a
 * reading measure. Compose for a centred hero: `cn(lede, "mx-auto")`.
 */
export const lede = "mt-3 max-w-[42.5rem] text-lg text-pretty text-muted-foreground";

/**
 * A small uppercase label in the mono face: a column head, a field name, a
 * group label. Quiet on purpose; for the lead-in above a headline use `kicker`.
 */
export const eyebrow = "font-mono text-kicker uppercase text-muted-foreground";

/**
 * The lead-in above a headline: the eyebrow with the coral mark before it.
 * The mark is the one accent a section head carries, so keep it to one per
 * section and never put it on a label inside a dense card.
 */
export const kicker =
  "font-mono text-kicker uppercase text-muted-foreground before:mr-2 before:inline-block before:size-1.5 before:-translate-y-px before:rounded-[1px] before:bg-primary before:align-middle before:content-['']";

/** A figure in running layout: the mono face, digits that align down a column. */
export const figure = "font-mono tabular-nums";

/** The headline figure of a stat: 32px, medium, mono. */
export const figureLarge = "font-mono text-figure-lg tabular-nums";

/** A stock code: mono, semibold, a touch of tracking. */
export const ticker = "font-mono text-label font-semibold tracking-[0.02em]";
