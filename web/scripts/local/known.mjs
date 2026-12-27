/**
 * Faults the site has now, that are somebody's to fix. The checks say them and do not count them.
 * Take a line out with its fix: from then on the page is checked like any other.
 */
export const KNOWN = [
  { page: /^\/strategies\/[^/]+/, wrong: /temporarily unavailable/, why: "the build keeps these pages, and it is built with no API to ask, so the first visit gets the bare copy" },
  { page: /^\/housing\/drops$/, look: "new", status: 404, why: "the redesign takes this old address for a state's page, so it no longer leads to /price-drops" },
  { page: /^\/portfolio$/, browser: "400 /api/market-data/multiple-quotes", why: "one code with a digit in it (WA1, S32, A2M) and the prices of every holding are refused" },
  { page: /^\/shorts\/[A-Z0-9]+\/./, browser: "React error #418", why: "the browser's first draw is not what the server sent, so React draws the page again" },
];

export const known = (address, { look, status, wrong }) =>
  KNOWN.find((k) => !k.browser && k.page.test(address) && (!k.look || k.look === look) && (k.status ? k.status === status : Boolean(wrong) && k.wrong.test(wrong)));

/** What the browser tests, which open the redesign, are to expect: a status in place of the page, and faults on it. */
export const inBrowser = (address) => {
  const here = KNOWN.filter((k) => k.look !== "old" && k.page.test(address));
  return { knownStatus: here.find((k) => k.status)?.status, knownFaults: here.flatMap((k) => k.browser ?? []) };
};
