import { THEMES } from "~/@/lib/themes/registry";
import { sectorOfIndustry, THEMED, type SectorId } from "./sectors";

/**
 * A company's group in the explorer. Worked out on the server: the themes come with every word of
 * their pages, which a browser has no use for here.
 */
export const sectorOf = (code: string, industry: string | undefined): SectorId =>
  THEMED.find((slug) => THEMES[slug]?.tickers.includes(code)) ?? sectorOfIndustry(industry);
