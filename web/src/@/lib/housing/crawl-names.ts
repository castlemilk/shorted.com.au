import { suburbHref, titleCaseName } from "./states";

/** "Bondi, NSW 2026" -> "bondi"; a bare "Bondi" -> "bondi". */
export function cleanName(salName: string): string {
  return salName.replace(/,.*$/, "").trim().toLowerCase();
}

/**
 * A crawled suburb as a page names and links it. No link when the crawl region matched no ABS
 * suburb. The crawl's postcode is left out: the page's own address is the ABS name alone.
 */
export function crawlSuburb(row: { salName: string; salCode: string; stateCode: string }): {
  name: string;
  href?: string;
} {
  const plain = cleanName(row.salName);
  return {
    name: titleCaseName(plain.toUpperCase()),
    href: row.salCode ? suburbHref(row.stateCode, { salName: plain, postcode: "" }) : undefined,
  };
}
