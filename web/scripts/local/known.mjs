/**
 * Faults the site has now, that are somebody's to fix. The checks say them and do not count them.
 * Take a line out with its fix: from then on the page is checked like any other.
 */
export const KNOWN = [
  { page: /^\/strategies\/[^/]+/, wrong: /temporarily unavailable/, why: "the build keeps these pages, and it is built with no API to ask, so the first visit gets the bare copy" },
  { page: /^\/housing\/drops$/, look: "new", status: 404, why: "the redesign takes this old address for a state's page, so it no longer leads to /price-drops" },
];

export const known = (address, { look, status, wrong }) =>
  KNOWN.find((k) => k.page.test(address) && (!k.look || k.look === look) && (k.status ? k.status === status : Boolean(wrong) && k.wrong.test(wrong)));

/** The status a page of the redesign is known to answer in place of the page. */
export const knownStatus = (address) => KNOWN.find((k) => k.status && k.look !== "old" && k.page.test(address))?.status;
