import { registerFlow, type RegisterHolder } from "~/@/lib/uplift/register-flow";

/**
 * PLS's substantial holders as its public register had them on 2 January 2027: the holders, their
 * voting power and what each last did. The days are made up, inside the right span of months.
 */
const holder = (
  slug: string,
  holderName: string,
  kind: string,
  votingPowerPct: number,
  previousPct: number | null,
  announcedOn: string,
): RegisterHolder => ({
  holderKey: slug,
  holderName,
  institutionSlug: slug,
  kind,
  form: previousPct === null ? "603" : "604",
  votingPowerPct,
  previousPct: previousPct ?? 0,
  hasPrevious: previousPct !== null,
  eventDate: announcedOn,
  announcedOn,
});

export const registerHolders: RegisterHolder[] = [
  holder("australiansuper", "AustralianSuper", "super_fund", 13.13, 12.09, "2026-10-29"),
  holder("state-street", "State Street", "index_manager", 12.61, 13.66, "2026-12-18"),
  holder("first-sentier", "First Sentier", "active_manager", 9.82, 8.81, "2026-11-27"),
  holder("mufg", "Mitsubishi UFJ", "bank_broker", 9.79, 8.75, "2026-12-03"),
  holder("morgan-stanley", "Morgan Stanley", "bank_broker", 8.72, 7.7, "2026-12-09"),
  holder("citigroup", "Citigroup", "bank_broker", 8.64, 7.51, "2026-12-22"),
  holder("northern-trust", "Northern Trust", "bank_broker", 6.6, null, "2026-11-12"),
  holder("blackrock", "BlackRock", "index_manager", 6.54, null, "2026-05-20"),
  holder("jpmorgan", "JPMorgan", "bank_broker", 6.21, 7.25, "2026-12-30"),
  holder("vanguard", "Vanguard", "index_manager", 5.26, null, "2025-06-17"),
];
export const PLS_DISCLOSED = 68.81;
export const upliftRegisterFlow = registerFlow("PLS", "PLS Group", registerHolders, "2026-12-31", PLS_DISCLOSED)!;
