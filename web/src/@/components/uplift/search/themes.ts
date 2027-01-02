import { THEMES } from "~/@/lib/themes/registry";

/** An industry or a theme that the site has a page for, as the search needs it. */
export interface FindTheme {
  slug: string;
  name: string;
  codes: readonly string[];
}

/** "Rare Earths" as "Rare earths". Only a word written like a name gives up its capital. */
const calm = (name: string) => name.replace(/(?<=[ /])[A-Z](?=[a-z])/g, (letter) => letter.toLowerCase());

/** This comes with the whole registry, so it is read once the search is open. */
export const FIND_THEMES: readonly FindTheme[] = Object.values(THEMES).map(({ slug, name, tickers }) => ({
  slug,
  name: calm(name),
  codes: tickers,
}));
