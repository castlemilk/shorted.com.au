/**
 * Federal party labels and colours.
 *
 * Extracted from `@/lib/housing/highlight-metrics` so politician surfaces can
 * colour by party WITHOUT importing that module — it pulls in d3-scale and
 * d3-scale-chromatic (~20kB) for the choropleth ramps, which no /politicians
 * route needs. highlight-metrics re-exports from here, so the housing map keeps
 * working unchanged.
 *
 * Party is not on the APH Register listing. It reaches us through
 * politician_terms.division -> suburb_demographics.federal_division ->
 * federal_party, populated by house-price-collector's -mode electorates.
 */

/** Neutral grey for a party we do not have a colour for. */
export const PARTY_OTHER_COLOR = "#8a8578";

/** AEC party abbreviation -> readable label. Colours key off the label. */
export const PARTY_LABEL: Record<string, string> = {
  ALP: "Labor",
  LP: "Liberal",
  LIB: "Liberal",
  LNP: "Liberal National",
  NP: "Nationals",
  NAT: "Nationals",
  GRN: "Greens",
  IND: "Independent",
  KAP: "Katter's",
  XEN: "Centre Alliance",
  ON: "One Nation",
  CLP: "Country Liberal",
  // Parliaments 44-48 include parties that no longer sit. Without these a whole
  // cohort renders as grey "Other" on any historical view.
  PUP: "Palmer United",
  NXT: "Nick Xenophon Team",
  LDP: "Liberal Democrats",
  UAP: "United Australia",
  AJP: "Animal Justice",
  DHJP: "Derryn Hinch's Justice",
  JLN: "Jacqui Lambie Network",
  CA: "Centre Alliance",
  SFF: "Shooters, Fishers and Farmers",
  AC: "Australian Conservatives",
  FF: "Family First",
  DLP: "Democratic Labour",
  /*
   * SENATE-ONLY CODES. The Senate seats micro-parties the House almost never
   * does, so senator identity brought in a set of abbreviations this map had
   * never seen and every one of them rendered as a grey "Other" chip beside a
   * named person's photograph — six of them, on real parliamentarians who sat
   * for real parties.
   *
   * Two of the six were NOT missing labels and are not fixed here: PHON is One
   * Nation under a second code and "UAP [2018]" is UAP with the AEC's
   * re-registration qualifier attached. Adding those as separate entries would
   * have given One Nation two chips, two colours and two facet buckets, so they
   * are normalised to ON and UAP at the point the term is written
   * (`normalisePartyAbbrev` in aph_senators.go). One party, one key, everywhere.
   *
   * These four are genuinely absent labels. FFP is the same party FF already
   * names — the Senate's code for it — and shares its colour deliberately.
   */
  FFP: "Family First",
  GLT: "Glenn Lazarus Team",
  AMEP: "Australian Motoring Enthusiast",
  AV: "Australia's Voice",
};

export const PARTY_COLORS: Record<string, string> = {
  Labor: "#d9544d",
  Liberal: "#2f6fb0",
  "Liberal National": "#3f5e96",
  Nationals: "#c79a3a",
  Greens: "#5aa05a",
  Independent: "#1fa89f",
  "Katter's": "#9c6b4f",
  "Centre Alliance": "#d98a3d",
  "One Nation": "#e8842a",
  "Country Liberal": "#7d5aa0",
  "Palmer United": "#b8863b",
  "Nick Xenophon Team": "#c2653f",
  "Liberal Democrats": "#4f7fa8",
  "United Australia": "#b5a03c",
  "Animal Justice": "#6f9a52",
  "Derryn Hinch's Justice": "#8f6f9c",
  "Jacqui Lambie Network": "#4f8f8a",
  "Shooters, Fishers and Farmers": "#7a6b4f",
  "Australian Conservatives": "#5a6f9c",
  "Family First": "#a05a7a",
  "Democratic Labour": "#b06a5a",
  // Senate micro-parties. Each is separable from every colour above and from
  // the neutral "Other" grey — a party chip that cannot be told from "we do not
  // know" is the same failure as no chip.
  "Glenn Lazarus Team": "#8a7f4f",
  "Australian Motoring Enthusiast": "#6f7f96",
  "Australia's Voice": "#a86a4f",
  Other: PARTY_OTHER_COLOR,
};

/** Legend order. Historical parties trail the sitting ones. */
export const PARTY_ORDER = [
  "Labor",
  "Liberal",
  "Liberal National",
  "Country Liberal",
  "Nationals",
  "Greens",
  "Independent",
  "One Nation",
  "Katter's",
  "Centre Alliance",
  "Jacqui Lambie Network",
  "United Australia",
  "Palmer United",
  "Nick Xenophon Team",
  "Liberal Democrats",
  "Shooters, Fishers and Farmers",
  "Australian Conservatives",
  "Animal Justice",
  "Derryn Hinch's Justice",
  "Family First",
  "Democratic Labour",
  "Glenn Lazarus Team",
  "Australian Motoring Enthusiast",
  "Australia's Voice",
  "Other",
];

export function partyColor(label: string): string {
  return PARTY_COLORS[label] ?? PARTY_OTHER_COLOR;
}

/** Resolve an abbreviation to its readable label. */
export function partyLabel(abbreviation: string | undefined | null): string {
  const key = (abbreviation ?? "").trim().toUpperCase();
  if (!key) return "Unknown";
  return PARTY_LABEL[key] ?? "Other";
}

/**
 * Every code a party is recorded under, itself included: a Liberal is LP on the House's list
 * and LIB on the Senate's. The API's own filter does the same (party_codes.go).
 */
export function partyCodes(abbreviation: string): string[] {
  const key = abbreviation.trim().toUpperCase();
  const label = PARTY_LABEL[key];
  return label
    ? Object.keys(PARTY_LABEL).filter((code) => PARTY_LABEL[code] === label)
    : [key];
}

/** The parties in a list of members, each once, by name: what a party filter offers. */
export function partyFilterOptions(
  members: readonly { partyAb: string }[],
): string[] {
  const parties = new Set(
    members.flatMap(({ partyAb }) => (partyAb ? partyCodes(partyAb)[0]! : [])),
  );
  return [...parties].sort((a, b) =>
    partyOptionLabel(a).localeCompare(partyOptionLabel(b)),
  );
}

/** A party's name in a filter: its code where we have no name, as two "Other"s tell nobody apart. */
export function partyOptionLabel(abbreviation: string): string {
  return PARTY_LABEL[abbreviation] ?? abbreviation;
}

/** Colour straight from an abbreviation. */
export function partyColorFromAb(abbreviation: string | undefined | null): string {
  return partyColor(partyLabel(abbreviation));
}
