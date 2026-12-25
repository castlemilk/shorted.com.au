/**
 * What a suburb's profile says and when it says nothing, apart from how it is drawn. Both looks
 * of the page read from here, so a rule cannot hold in one and not the other.
 */
import type {
  GetSuburbProfileResponse,
  SuburbDemographics,
  SuburbSummary,
} from "~/gen/shorts/v1alpha1/housing_pb";
import type { HousingIconName } from "@/components/housing/housing-icons.generated";
import { CAPITALS } from "@/lib/housing/capitals";
import { stateSlug, titleCaseName } from "@/lib/housing/states";

export const fmtAUD = (v: number) =>
  v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(2)}M` : v >= 1_000 ? `$${Math.round(v / 1000)}k` : `$${Math.round(v)}`;
export const fmtMoney = (v: number) => `$${Math.round(v).toLocaleString()}`;

export function fmtPeriod(seconds?: number | bigint): string | null {
  const n = Number(seconds ?? 0);
  if (!n) return null;
  return new Date(n * 1000).toLocaleDateString("en-AU", { month: "short", year: "numeric" });
}

export type SuburbTile = {
  label: string;
  value: string;
  icon: HousingIconName;
  delta?: { text: string; positive: boolean };
};

export type SuburbRow = { label: string; value: string };

export type CompareRef = {
  /** Short label on the tick above the bar. */
  tick: string;
  /** Full label in the figures line and the delta text. */
  label: string;
  value: number;
  href?: string;
  dashed?: boolean;
};

export const quarterLabel = (isoDate: string) => {
  const [y, m] = isoDate.split("-").map(Number);
  return y && m ? `${["Mar", "Jun", "Sep", "Dec"][Math.floor((m - 1) / 3)]} ${y}` : isoDate;
};

/** The medians this suburb is read against: its capital and the rest of the state, and the middle suburb. */
export function suburbReferences(b: GetSuburbProfileResponse["baselines"], st: string) {
  // Price references: ABS established-house medians for the state's capital and
  // the rest of the state. There is no open national median house price, so no
  // "AU" price tick (the old one averaged NSW, VIC and SA suburbs).
  const capitalSlug = CAPITALS.find((c) => c.regionCode === b?.capitalRegionCode)?.slug;
  const priceRefs: CompareRef[] = [];
  if (b?.capitalMedianPrice) {
    const short = b.capitalRegionName.replace(/^Greater /, "");
    priceRefs.push({
      tick: short.length > 12 ? st : short, label: b.capitalRegionName, value: b.capitalMedianPrice,
      href: capitalSlug ? `/housing/capitals/${capitalSlug}` : undefined,
    });
  }
  if (b?.restOfStateMedianPrice) {
    priceRefs.push({ tick: "Rest of state", label: b.restOfStateRegionName, value: b.restOfStateMedianPrice, dashed: true });
  }
  const incomeRefs: CompareRef[] = [
    { tick: st, label: `${st} median suburb`, value: b?.stateMedianWeeklyHhdIncome ?? 0, href: st ? `/housing/${stateSlug(st)}` : undefined },
    { tick: "AU", label: "AU median suburb", value: b?.nationalMedianWeeklyHhdIncome ?? 0, href: "/housing", dashed: true },
  ];
  return { priceRefs, incomeRefs };
}

export function suburbPeople(
  d: SuburbDemographics | undefined,
  stateMedianWeeklyHhdIncome: number | undefined,
  st: string,
): SuburbTile[] {
  const incomeDelta = (value: number, base?: number) =>
    value > 0 && base && base > 0
      ? { text: `${value >= base ? "▲" : "▼"} ${Math.abs(Math.round((value / base - 1) * 100))}% vs ${st}`, positive: value >= base }
      : undefined;

  // Dwellings, tenure and the Census household mix live in the Housing stock and
  // Who lives here cards below. No "Born overseas" here either — CultureCard
  // owns the cultural figures, and it was appearing in both.
  return [
    { label: "Population", value: d?.population ? d.population.toLocaleString() : "—", icon: "population" },
    { label: "Median age", value: d?.medianAge ? `${d.medianAge} yrs` : "—", icon: "age" },
    { label: "Income / person / wk", value: d?.medianWeeklyPerIncome ? fmtMoney(d.medianWeeklyPerIncome) : "—", icon: "income" },
    {
      label: "Household income / wk",
      value: d?.medianWeeklyHhdIncome ? fmtMoney(d.medianWeeklyHhdIncome) : "—",
      icon: "income",
      delta: incomeDelta(d?.medianWeeklyHhdIncome ?? 0, stateMedianWeeklyHhdIncome),
    },
    { label: "Median rent / wk", value: d?.medianWeeklyRent ? fmtMoney(d.medianWeeklyRent) : "—", icon: "rent" },
    { label: "Mortgage / month", value: d?.medianMonthlyMortgage ? fmtMoney(d.medianMonthlyMortgage) : "—", icon: "mortgage" },
  ];
}

const CRIME_LABELS: Record<string, string> = {
  break_ins: "Break-ins",
  violent: "Violent crime",
  motor_vehicle: "Car theft",
  property_damage: "Property damage",
};
/** A type the table above has not caught up with still reads as a label
 * ("Fraud"), not as a raw key in lower case. */
export const crimeLabel = (type: string) => {
  const fallback = type.replace(/_/g, " ");
  return CRIME_LABELS[type] ?? fallback.charAt(0).toUpperCase() + fallback.slice(1);
};
export const fyLabel = (fy: number) => `FY${fy - 1}–${String(fy).slice(2)}`;

type Amenities = NonNullable<SuburbSummary["amenities"]>;

export function suburbAmenities(
  a: Amenities,
  nbn?: string,
): { brands: string; tiles: SuburbTile[] } | null {
  // Nothing meaningful (un-ingested / no amenities) → skip the section.
  if (!(a.schoolsTotal || a.supermarketsTotal || a.pubsBars || a.parksCount || a.librariesCount)) return null;
  const brands = [
    a.colesCount ? `${a.colesCount} Coles` : "",
    a.woolworthsCount ? `${a.woolworthsCount} Woolworths` : "",
    a.aldiCount ? `${a.aldiCount} Aldi` : "",
    a.igaCount ? `${a.igaCount} IGA` : "",
  ].filter(Boolean).join(" · ");
  // The amenity score itself is not a tile here: it is a composite OF these
  // counts, and listing it beside its own inputs reads as a peer measure. It is
  // reported once, ranked, in the band at the top.
  const tiles: SuburbTile[] = [
    { label: "Schools", value: `${a.schoolsTotal}`, icon: "school" },
    { label: "Supermarkets", value: `${a.supermarketsTotal}`, icon: "supermarket" },
    { label: "Pubs & bars", value: `${a.pubsBars}`, icon: "pubs" },
    { label: "Parks", value: `${a.parksCount}`, icon: "parks" },
    { label: "Libraries", value: `${a.librariesCount}`, icon: "libraries" },
    { label: "GP clinics", value: `${a.gpCount}`, icon: "healthcare" },
    { label: "Pharmacies", value: `${a.pharmacyCount}`, icon: "pharmacy" },
    { label: "Hospitals", value: `${a.hospitalsCount}`, icon: "hospital" },
    { label: "Nearest supermarket", value: a.nearestSupermarketKm > 0 ? `${a.nearestSupermarketKm.toFixed(1)} km` : "—", icon: "supermarket" },
    { label: "Nearest train", value: a.nearestTrainKm > 0 ? `${a.nearestTrainKm.toFixed(1)} km` : "—", icon: "train" },
    { label: "Nearest hospital", value: a.nearestHospitalKm > 0 ? `${a.nearestHospitalKm.toFixed(1)} km` : "—", icon: "hospital" },
    { label: "Distance to coast", value: a.distToCoastKm > 0 ? (a.distToCoastKm < 20 ? `${a.distToCoastKm.toFixed(1)} km` : `${Math.round(a.distToCoastKm)} km`) : "On the coast", icon: "coast" },
    // NBN tiers are acronyms (FTTP, HFC) — never lowercased.
    ...(nbn ? [{ label: "NBN", value: nbn.toUpperCase(), icon: "nbn" } satisfies SuburbTile] : []),
  ];
  return { brands, tiles };
}

export function suburbSchools(a: Amenities): SuburbRow[] | null {
  const total = a.schoolsGov + a.schoolsCatholic + a.schoolsIndependent;
  // Coverage signal: a suburb with no ACARA school inside it scans to 0 across
  // the board; require some sector data (or a nearest-secondary) before
  // rendering. ACARA covers every state (prod 2026-09-24: sector counts on
  // 4,940 suburbs, nearest-secondary on 15,320).
  if (total <= 0 && !(a.nearestSecondaryKm > 0)) return null;
  return [
    // A suburb with no school inside it reads 0 / 0 / 0. A row of zeros
    // reads as a claim, so the counts show only when there is at least one
    // school; the nearest-secondary distance still renders without them.
    ...(total > 0
      ? [
          { label: "Government / Catholic / Indep.", value: `${a.schoolsGov} / ${a.schoolsCatholic} / ${a.schoolsIndependent}` },
          { label: "Primary / Secondary", value: `${a.schoolsPrimary} / ${a.schoolsSecondary}` },
        ]
      : []),
    { label: "Nearest secondary", value: a.nearestSecondaryKm > 0 ? `${a.nearestSecondaryKm.toFixed(1)} km` : "—" },
  ];
}

export function suburbCulture(d: SuburbDemographics): SuburbRow[] | null {
  const pct = (v?: number) => (v && v > 0 ? `${Math.round(v)}%` : "—");
  const religion = d.topReligion
    ? `${d.topReligion}${d.pctTopReligion ? ` · ${Math.round(d.pctTopReligion)}%` : ""}`
    : "—";
  const language = d.topLanguage
    ? `${d.topLanguage}${d.pctTopLanguage ? ` · ${Math.round(d.pctTopLanguage)}%` : ""}`
    : "English only";
  // Nothing cultural to show (suppressed small suburb) → skip the section.
  if (!d.topReligion && !d.topLanguage && !(d.pctBornOverseas > 0)) return null;
  return [
    { label: "Dominant religion", value: religion },
    { label: "Top language at home", value: language },
    { label: "No religion", value: pct(d.pctNoReligion) },
    { label: "Born overseas", value: pct(d.pctBornOverseas) },
    { label: "English only at home", value: pct(d.pctEnglishOnly) },
  ];
}

export function suburbRepresentation(s: SuburbSummary): SuburbRow[] | null {
  if (!s.federalDivision && !s.stateDistrict) return null;
  const lean = s.federalTppAlp > 0
    ? (s.federalTppAlp >= 50 ? `Labor ${Math.round(s.federalTppAlp)}% 2PP` : `Coalition ${Math.round(100 - s.federalTppAlp)}% 2PP`)
    : "—";
  return [
    { label: "Federal division", value: s.federalDivision || "—" },
    { label: "Federal MP", value: s.federalMember ? `${titleCaseName(s.federalMember)}${s.federalPartyAb ? ` (${s.federalPartyAb})` : ""}` : "—" },
    { label: "Two-party-preferred", value: lean },
    { label: "State electorate", value: s.stateDistrict || "—" },
    { label: "State MP", value: s.stateMember ? `${titleCaseName(s.stateMember)}${s.statePartyAb ? ` (${s.statePartyAb})` : ""}` : "—" },
  ];
}
