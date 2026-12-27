// Housing, councils, the economy and the politicians' register. The places are real; every
// figure and every person here is made up.
import { chance, dayBefore, isoDay, pick } from "./random.mjs";
import { round } from "./market.mjs";

const STATES = { NSW: "New South Wales", VIC: "Victoria", QLD: "Queensland", WA: "Western Australia", SA: "South Australia", TAS: "Tasmania", ACT: "Australian Capital Territory", NT: "Northern Territory" };
const CITIES = [["1GSYD", "Greater Sydney", "NSW"], ["2GMEL", "Greater Melbourne", "VIC"], ["3GBRI", "Greater Brisbane", "QLD"], ["4GADE", "Greater Adelaide", "SA"], ["5GPER", "Greater Perth", "WA"], ["6GHOB", "Greater Hobart", "TAS"], ["7GDAR", "Greater Darwin", "NT"], ["8ACTE", "Australian Capital Territory", "ACT"]];
const REST = [["1RNSW", "Rest of NSW", "NSW"], ["2RVIC", "Rest of Vic.", "VIC"], ["3RQLD", "Rest of Qld", "QLD"], ["4RSAU", "Rest of SA", "SA"], ["5RWAU", "Rest of WA", "WA"], ["6RTAS", "Rest of Tas.", "TAS"], ["7RNTE", "Rest of NT", "NT"]];
/** council code, name, state, then its suburbs as code:name:postcode */
const COUNCILS = [
  ["17200", "Sydney", "NSW", "13730:Surry Hills:2010 13326:Redfern:2016 13121:Newtown:2042 13156:Potts Point:2011"],
  ["14170", "Inner West", "NSW", "10116:Ashfield:2131 12474:Marrickville:2204 12259:Leichhardt:2040 10249:Balmain:2041"],
  ["18050", "Waverley", "NSW", "10460:Bondi:2026 10467:Bronte:2024"],
  ["26350", "Stonnington", "VIC", "22114:Prahran:3181 22459:Toorak:3142 21640:Malvern:3144"],
  ["27350", "Yarra", "VIC", "20923:Fitzroy:3065 22161:Richmond:3121 20615:Collingwood:3066"],
  ["31000", "Brisbane", "QLD", "31996:New Farm:4005 32182:Paddington:4064 32859:West End:4101 30173:Ascot:4007"],
  ["57080", "Subiaco", "WA", "51338:Subiaco:6008 51265:Shenton Park:6008"],
  ["47140", "Unley", "SA", "41446:Unley:5061 40490:Goodwood:5034"],
  ["62810", "Hobart", "TAS", "60277:Hobart:7000 60599:Sandy Bay:7005"],
  ["89399", "Unincorporated ACT", "ACT", "80034:Braddon:2612 80067:Kingston:2604"],
  ["71000", "Darwin", "NT", "70057:Darwin City:0800 70189:Nightcliff:0810"],
].map(([code, name, state, suburbs]) => ({ code, name, state, suburbs: suburbs.split(/ (?=\d{5}:)/).map((s) => { const [sal, suburb, postcode] = s.split(":"); return { sal, suburb, postcode, state, council: code }; }) }));
export const SUBURBS = COUNCILS.flatMap(({ suburbs }) => suburbs);
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const OPEN = "CC-BY-4.0";

/** The last days of the `count` quarters (or months) before today, newest first. */
function periods(today, count, months, skip = 1) {
  const step = Math.floor(today.getUTCMonth() / months) * months;
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(today.getUTCFullYear(), step - (i + skip - 1) * months, 0)));
}

export async function seedPlaces(db, today) {
  await seedHousing(db, today);
  await seedEconomy(db, today);
  await seedRegister(db, today);
}

async function seedHousing(db, today) {
  const regions = [["AUS", "national", "Australia", null, null, null],
    ...Object.entries(STATES).map(([code, name]) => [code, "state", name, code, null, null]),
    ...CITIES.map(([code, name, state]) => [code, "gccsa", name, state, null, null]),
    ...REST.map(([code, name, state]) => [code, "rest_of_state", name, state, null, null]),
    ...SUBURBS.map(({ sal, suburb, state, postcode }) => [`SUBURB:${state}-${slug(suburb)}`, "suburb", suburb, state, postcode, `SAL${sal}`])];
  await db.rows("house_price_regions", ["region_code", "region_type", "region_name", "state_code", "postcode", "sal_code"], regions);

  const prices = [];
  const line = (region, measure, dwelling, now, growth, count, unit, source, freq = "Q") => periods(today, count, freq === "Q" ? 3 : 12, 2).forEach((period, i) => {
    const value = now * (1 - growth) ** i * (0.985 + chance(region, measure, dwelling, i) * 0.03);
    prices.push([region, measure, dwelling, isoDay(period), freq, round(value, 1), unit, source, OPEN, `${region}|${measure}|${dwelling}|${i}`]);
  });
  line("AUS", "mean_price", "all", 1_020_000, 0.013, 60, "AUD", "abs_res_dwell_st");
  line("AUS", "price_index_derived", "all", 212, 0.013, 60, "index", "abs_derived");
  line("AUS", "price_index", "all", 188, 0.012, 60, "index", "abs_rppi");
  line("AUS", "debt_to_income", "all", 182, 0.002, 60, "percent", "rba_e2");
  for (const code of Object.keys(STATES)) line(code, "mean_price", "all", 620_000 + chance(code) * 600_000, 0.012, 60, "AUD", "abs_res_dwell_st");
  for (const [code] of [...CITIES, ...REST]) {
    line(code, "median_price", "established_house", 560_000 + chance(code) * 800_000, 0.013, 60, "AUD", "abs_res_dwell");
    line(code, "median_price", "attached", 420_000 + chance(code) * 300_000, 0.009, 60, "AUD", "abs_res_dwell");
  }
  for (const { sal, suburb, state } of SUBURBS) line(`SUBURB:${state}-${slug(suburb)}`, "median_price", "house", 800_000 + chance(sal) * 1_900_000, 0.014, 24, "AUD", "state_valuer");
  await db.rows("house_prices", ["region_code", "measure", "dwelling_type", "period", "period_freq", "value", "unit", "source", "source_licence", "content_hash"], prices);

  await db.rows("suburb_demographics", ["sal_code", "sal_name", "state_code", "postcode", "population", "median_age", "median_weekly_hhd_income", "median_weekly_per_income", "median_weekly_rent", "median_monthly_mortgage", "pct_owned_outright", "pct_owned_mortgage", "pct_rented", "dwelling_count", "census_year", "source", "source_licence", "pct_born_overseas", "seifa_irsad_score", "seifa_irsad_decile_aus", "seifa_irsad_decile_state", "unemployment_rate", "pct_bachelor_or_higher", "pct_separate_house", "pct_flat_apartment", "pct_couple_with_children", "pct_lone_person_household"],
    SUBURBS.map(({ sal, suburb, state, postcode }) => [`SAL${sal}`, suburb, state, postcode, 3000 + Math.round(chance(sal, "pop") * 20000), 34 + Math.round(chance(sal, "age") * 9), 1700 + Math.round(chance(sal, "inc") * 1500), 1100, 520, 2600, 24, 26, 48, 6200, 2021, "abs_census", OPEN, 34, 1080, 9, 9, 4.2, 48, 22, 45, 21, 33]));
  await db.rows("suburb_amenities", ["sal_code", "schools_total", "nearest_train_km", "supermarkets_total", "parks_count", "dist_to_coast_km", "grocery_access_score", "amenity_density_score", "walkability_score", "family_friendly_score", "osm_source_licence", "source", "source_licence"],
    SUBURBS.map(({ sal }) => [`SAL${sal}`, 4, 0.6, 3, 12, round(chance(sal, "sea") * 14, 1), 8.1, 7.4, 8.4, 6.6, "ODbL", "osm", OPEN]));

  await db.rows("lga", ["lga_code24", "lga_name", "display_name", "slug", "kind", "state_code", "area_sqkm", "population", "erp_year", "pop_growth_pct", "median_age", "median_hhd_income", "pct_rented", "centroid_lat", "centroid_lon", "source", "source_licence", "dwellings", "median_weekly_rent", "median_mortgage_monthly", "avg_household_size", "seifa_irsad_decile", "seifa_irsd_decile"],
    COUNCILS.map(({ code, name, state }) => [code, name, name, slug(name), name.startsWith("Uninc") ? "unincorporated" : "council", state, 26, 60_000 + Math.round(chance(code) * 300_000), today.getUTCFullYear() - 1, 1.4, 35, 2300, 44, -33.9, 151.2, "abs", OPEN, 88_000, 560, 2700, 2.2, 9, 8]));
  await db.rows("suburb_lga", ["sal_code", "lga_code24", "overlap_lgas", "dominant_share"], SUBURBS.map(({ sal, council }) => [`SAL${sal}`, council, JSON.stringify([{ lga_code24: council, share: 1 }]), 1]));
  const years = Array.from({ length: 12 }, (_, i) => today.getUTCFullYear() - 1 - i);
  await db.rows("lga_series", ["lga_code24", "measure", "period", "period_label", "value", "unit", "source", "source_licence"],
    COUNCILS.flatMap(({ code }) => years.flatMap((year, i) => [
      [code, "erp", `${year}-06-30`, String(year), Math.round((60_000 + chance(code) * 300_000) * 0.985 ** i), "persons", "abs_erp_lga", OPEN],
      [code, "house_median_price", `${year}-06-30`, `FY${year}`, Math.round((900_000 + chance(code) * 1_200_000) * 0.95 ** i), "AUD", "abs_regional_lga", OPEN],
      [code, "dwelling_approvals_total", `${year}-06-30`, `FY${year}`, Math.round(300 + chance(code, year) * 1800), "count", "abs_ba_lga", OPEN],
    ])));

  // Homes for sale, a fifth of them with their price cut this month.
  const homes = SUBURBS.flatMap((s) => Array.from({ length: 18 }, (_, i) => ({ ...s, i, price: Math.round((700 + chance(s.sal, "home", i) * 2200)) * 1000, cut: i % 4 === 0 ? 0.02 + chance(s.sal, "cut", i) * 0.1 : 0 })));
  const ids = await db.rows("property_listings", ["source", "listing_id", "listing_url", "region_code", "sal_code", "suburb", "state_code", "postcode", "display_address", "address_key", "property_type", "bedrooms", "bathrooms", "car_spaces", "price", "price_display", "price_kind", "content_hash", "first_seen_at", "last_seen_at", "last_price_change_at", "agency_name"],
    homes.map((h) => {
      const address = `${h.i + 1} Sample Street, ${h.suburb} ${h.state} ${h.postcode}`;
      return ["rea", `local-${h.sal}-${h.i}`, `https://example.com/homes/${h.sal}-${h.i}`, `SUBURB:${h.state}-${slug(h.suburb)}`, `SAL${h.sal}`, h.suburb, h.state, h.postcode, address, slug(address), pick(["house", "unit", "townhouse"], h.sal, h.i), 2 + (h.i % 3), 1 + (h.i % 2), h.i % 3, Math.round(h.price * (1 - h.cut)), `$${Math.round(h.price * (1 - h.cut)).toLocaleString("en-AU")}`, "fixed", `local-${h.sal}-${h.i}`, dayBefore(today, 60), dayBefore(today, 1), h.cut ? dayBefore(today, 2 + (h.i % 20)) : null, "Sample Realty"];
    }), "returning id");
  await db.rows("property_price_events", ["listing_pk", "source", "listing_id", "region_code", "sal_code", "observed_at", "event_type", "price", "prev_price", "drop_abs", "drop_pct", "address_key", "price_kind"],
    homes.flatMap((h, n) => (h.cut ? [[ids[n].id, "rea", `local-${h.sal}-${h.i}`, `SUBURB:${h.state}-${slug(h.suburb)}`, `SAL${h.sal}`, dayBefore(today, 2 + (h.i % 20)), "price_drop", Math.round(h.price * (1 - h.cut)), h.price, Math.round(h.price * h.cut), round(h.cut, 4), slug(`${h.i + 1} Sample Street, ${h.suburb} ${h.state} ${h.postcode}`), "fixed"]] : [])));
}

// ---------------------------------------------------------------- The economy

/** key, unit, months between readings, today's value. {s} is each state, {a} each and Australia. */
const SERIES = `
rates.cash_rate_target.aus percent 1 3.6
rates.aud_usd.aus usd 1 0.66
rates.treasury_yield.3m.usa percent 1 4.1
rates.treasury_yield.2y.usa percent 1 3.8
rates.treasury_yield.10y.usa percent 1 4.2
rates.treasury_yield.30y.usa percent 1 4.6
rates.yield_curve_spread.10y_2y.usa percent 1 0.4
rates.policy_rate.fed_funds.usa percent 1 4.3
rates.breakeven_inflation.10y.usa percent 1 2.3
cpi.annual_change.all_groups.aus percent 1 2.8
cpi.index.all_groups.aus index 3 141
cpi.index.all_items.usa.seasadj index 1 322
labour.unemployment_rate.total.{a}.seasadj percent 1 4.2
labour.unemployment_rate.total.usa.seasadj percent 1 4.3
labour.participation_rate.total.{a}.seasadj percent 1 66.8
labour.employment.total.{a}.seasadj persons 1 14600000
labour.job_vacancies.{a} persons 3 330000
wages.wpi.{a} index 3 152
wages.wpi_yoy.{a} percent 3 3.3
wages.real_wpi_yoy.{a} percent 3 0.5
trade.export_value.total.{a} aud 1 9800000000
trade.import_value.total.{a} aud 1 8900000000
trade.export_value.crude_materials_inedible_except_fuels.{a} aud 1 4200000000
trade.export_value.mineral_fuels_lubricants_and_related_materials.{a} aud 1 3100000000
trade.export_value.food_and_live_animals.{a} aud 1 1400000000
petroleum.sales.diesel_oil_total.{a} ML 1 2700
petroleum.refinery_output.diesel_oil.aus ML 1 420
petroleum.refinery_output.aviation_turbine_fuel.aus ML 1 130
petroleum.refinery_output.automotive_gasoline.aus ML 1 510
petroleum.refinery_input.total.aus ML 1 1150
petroleum.imports.diesel_oil.aus ML 1 2300
approvals.dwelling_units.total.{a} count 1 15200
approvals.dwelling_units_per_100k.total.{a} rate 1 56
construction.work_done.total.{a}.seasadj aud 3 73000000000
retail.turnover.total.{a}.seasadj aud 1 37000000000
spending.household.total.{a}.seasadj aud 1 78000000000
spending.household_yoy.total.{a}.seasadj percent 1 4.4
spending.household_per_capita.total.{a}.seasadj aud 1 2850
lending.new_commitments.investor.{a}.seasadj aud 3 36000000000
lending.new_commitments.owner_occupier.{a}.seasadj aud 3 55000000000
gdp.state_final_demand_chain_volume.total.{a}.seasadj aud 3 640000000000
gdp.state_final_demand_per_capita.total.{a}.seasadj aud 3 23400
population.erp.total.{a} persons 3 27600000
business.sales.total.{a}.seasadj aud 3 210000000000
business.gross_operating_profit.total.{a}.seasadj aud 3 98000000000
credit.growth_yoy.housing.aus.seasadj percent 1 5.9
credit.growth_yoy.business.aus.seasadj percent 1 9.1
govfin.revenue.total.{s} aud 3 26000000000
govfin.revenue.taxation.{s} aud 3 9800000000
govfin.revenue.grants.{s} aud 3 11000000000
govfin.expenses.total.{s} aud 3 27000000000
govfin.expenses.employees.{s} aud 3 11800000000
govfin.expenses.interest.{s} aud 3 1500000000
crime.victims.homicide.{s} persons 12 90
crime.victims.robbery.{s} persons 12 2300
crime.victims.assault.{s} persons 12 41000
crime.victims.sexual-assault.{s} persons 12 9000
crime.victims_rate_100k.homicide.{s} rate 12 1.2
crime.victims_rate_100k.robbery.{s} rate 12 34
crime.victims_rate_100k.assault.{s} rate 12 610
crime.victims_rate_100k.sexual-assault.{s} rate 12 130
markets.short_interest_wavg.{s} percent 1 1.7
markets.price_return_index.{s} index 1 141
markets.short_interest_avg.materials.aus percent 1 3.4
markets.short_interest_avg.energy.aus percent 1 3.9
markets.short_interest_avg.software-services.aus percent 1 2.6
commodities.price_index.all_items.aus index 1 97
commodities.price_index.bulk.aus index 1 91
commodities.crude_oil.brent.eur usd 1 68
commodities.crude_oil.wti.usa usd 1 64
${["gold 3900", "silver 47", "copper 9900", "iron_ore 101", "coal_australian 106", "coal_south_african 91", "lng_japan 11.8", "natural_gas_europe 11", "natural_gas_us 3.1", "nickel 15200", "zinc 2950", "aluminium 2650", "lead 1980", "tin 34000", "platinum 1400", "wheat_us_hrw 236", "beef 6.6", "sugar 0.36", "cotton 1.7", "urea 420", "dap 780", "phosphate_rock 152", "potassium_chloride 348"].map((line) => { const [name, now] = line.split(" "); return `commodities.spot_price.${name}.world usd 1 ${now}`; }).join("\n")}`.trim().split("\n");
const COUNTRIES = { aus: "Australia", usa: "United States", eur: "Europe", world: "World" };
const SHARE = { nsw: 0.31, vic: 0.26, qld: 0.2, wa: 0.11, sa: 0.07, tas: 0.02, act: 0.02, nt: 0.01 };

async function seedEconomy(db, today) {
  const series = SERIES.flatMap((line) => {
    const [template, unit, months, now] = line.split(" ");
    const states = Object.keys(SHARE);
    const places = template.includes("{") ? [...(template.includes("{a}") ? ["aus"] : []), ...states] : [null];
    return places.map((place) => {
      const key = template.replace(/\{[as]\}/, place);
      const parts = key.split(".");
      const adjusted = parts.at(-1) === "seasadj";
      const region = place ?? parts.at(adjusted ? -2 : -1);
      const size = ["percent", "index", "rate", "usd"].includes(unit) || /per_capita/.test(key) ? 0.9 + chance(key) * 0.2 : (SHARE[region] ?? 1);
      return { key, unit, months: Number(months), now: Number(now) * size, region, adjusted, product: parts.slice(2, adjusted ? -2 : -1).join(".") || null, topic: parts[0], metric: parts[1] };
    });
  });
  const ids = await db.rows("economic_series", ["series_key", "topic", "metric", "product", "region_type", "region_code", "region_name", "unit", "frequency", "adjustment", "source_key", "licence"],
    series.map((s) => [s.key, s.topic, s.metric, s.product, SHARE[s.region] ? "state" : s.region === "aus" ? "national" : "world", s.region, COUNTRIES[s.region] ?? STATES[s.region.toUpperCase()], s.unit, { 1: "monthly", 3: "quarterly", 12: "annual" }[s.months], s.adjusted ? "seasadj" : "original", "sample", OPEN]), "returning id");
  await db.rows("economic_observations", ["series_id", "period", "value"], series.flatMap((s, n) => {
    const steady = ["percent", "rate"].includes(s.unit);
    return periods(today, { 1: 180, 3: 60, 12: 12 }[s.months], s.months).map((period, i) => {
      const wave = Math.sin((i * s.months) / 17 + chance(s.key) * 6);
      const value = steady ? s.now * (1 + 0.3 * wave * Math.min(1, i / 12)) : s.now * (1 - 0.0028 * s.months) ** i * (1 + 0.05 * wave * Math.min(1, i / 12));
      return [ids[n].id, isoDay(period), round(value * (0.99 + chance(s.key, i) * 0.02), 6)];
    });
  }));
}

// ---------------------------------------------------------------- The politicians' register

const MEMBERS = [["Alex", "Sample"], ["Robin", "Example"], ["Kim", "Placeholder"], ["Jo", "Specimen"], ["Lee", "Demonstration"], ["Sasha", "Fixture"], ["Morgan", "Testcase"], ["Casey", "Mockup"], ["Jamie", "Standin"], ["Taylor", "Dummy"], ["Riley", "Seeded"], ["Quinn", "Invented"]];
const PARTIES = [["Example Party", "EXP"], ["Sample Alliance", "SAL"], ["Independent", "IND"]];
const ITEMS = [[1, "Shareholdings in public and private companies"], [3, "Real estate"], [6, "Liabilities"], [11, "Gifts"], [12, "Sponsored travel or hospitality"]];

async function seedRegister(db, today) {
  const { rows: held } = await db.query('select stock_code as code, company_name as name from "company-metadata" order by md5(stock_code) limit 30');
  const people = await db.rows("politicians", ["person_key", "surname", "given_names", "display_name", "slug", "aph_mpid", "first_parliament", "last_parliament", "source", "source_licence"],
    MEMBERS.map(([given, surname], i) => [`local:${surname}`.toLowerCase(), surname, given, `${given} ${surname}`, slug(`${given} ${surname}`), `L${i}`, 46, 48, "sample", OPEN]), "returning id");
  const states = Object.keys(STATES);
  const place = (i) => ({ chamber: i % 3 === 2 ? "senate" : "house", state: states[i % states.length], division: i % 3 === 2 ? null : `Sample ${i + 1}`, party: PARTIES[i % PARTIES.length] });
  await db.rows("politician_terms", ["politician_id", "parliament", "chamber", "division", "state_code", "party", "party_ab", "term_start", "term_end", "source", "source_licence"],
    people.flatMap(({ id }, i) => [[46, "2019-07-02", "2022-04-11"], [47, "2022-07-26", "2025-03-28"], [48, "2025-07-22", null]].map(([parliament, from, to]) => { const p = place(i); return [id, parliament, p.chamber, p.division, p.state, ...p.party, from, to, "sample", OPEN]; })));
  const papers = await db.rows("register_documents", ["source_url", "listing_url", "chamber", "parliament", "member_hint", "last_updated_at", "fetch_status", "classify_status", "text_class", "extract_status", "extract_tier", "page_count", "source", "source_licence"],
    people.map((_, i) => [`https://example.com/register/${i}.pdf`, "https://example.com/register", place(i).chamber, 48, MEMBERS[i].join(" "), dayBefore(today, 5 + i), "fetched", "classified", "text", "extracted", "deterministic", 6, "sample", OPEN]), "returning id");
  const statements = await db.rows("register_statements", ["document_id", "politician_id", "statement_ordinal", "statement_kind", "chamber", "parliament", "declared_surname", "lodged_date", "date_is_stated", "identity_status", "source_url", "source_licence"],
    people.flatMap(({ id }, i) => [0, 1].map((n) => [papers[i].id, id, n + 1, n ? "alteration" : "base", place(i).chamber, 48, MEMBERS[i][1], n ? dayBefore(today, 3 + i * 6) : "2025-08-20", true, "resolved", `https://example.com/register/${i}.pdf`, OPEN])), "returning id");

  const holdings = people.flatMap(({ id }, i) => ITEMS.flatMap(([item, label]) => Array.from({ length: item === 1 ? 2 + (i % 5) : 1 + (i % 2) }, (_, n) => {
    const stock = item === 1 ? held[(i * 3 + n) % held.length] : null;
    const home = item === 3 ? SUBURBS[(i * 2 + n) % SUBURBS.length] : null;
    const text = stock?.name ?? home?.suburb ?? { 6: "Home loan, Sample Bank", 11: "Two tickets to a match", 12: "Return flights to a conference" }[item];
    const changed = n === 0 && item === 1;
    return { id, i, item, label, n, stock, home, text, changed, holder: ["self", "spouse_partner"][(i + n) % 2], from: changed ? dayBefore(today, 3 + i * 6) : new Date("2025-08-20") };
  })));
  await db.rows("register_declared_items", ["statement_id", "politician_id", "item_no", "item_label", "holder", "change_type", "row_ordinal", "declared_text", "source_url", "source_licence", "effective_from"],
    holdings.map((h) => [statements[h.i * 2 + (h.changed ? 1 : 0)].id, h.id, h.item, h.label, h.holder, h.changed ? "addition" : "declared", h.n + 1, h.text, `https://example.com/register/${h.i}.pdf`, OPEN, h.from]));
  await db.rows("register_holding_periods", ["politician_id", "item_no", "holder", "holding_key", "stock_code", "sal_code", "declared_text", "declared_from", "declared_from_known", "first_statement_id", "last_statement_id", "first_parliament", "source_url", "source_licence", "entity_kind"],
    holdings.map((h) => [h.id, h.item, h.holder, `${h.item}:${h.n}:${slug(h.text)}`, h.stock?.code ?? null, h.home ? `SAL${h.home.sal}` : null, h.text, h.from, true, statements[h.i * 2].id, statements[h.i * 2 + 1].id, 48, `https://example.com/register/${h.i}.pdf`, OPEN, h.stock ? "listed" : "not_an_entity"]));

  // What the parties said they were given. The donors are made up too.
  const key = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const last = today.getUTCFullYear() - 1;
  const years = [0, 1, 2].map((n) => [`${last - n - 1}-${String(last - n).slice(2)}`, last - n]);
  const donors = ["Sample Holdings Pty Ltd", "Example Family Trust", "Placeholder Industries", "Specimen Property Group", "Demo Union"];
  const each = (fn) => years.flatMap(([label, end]) => PARTIES.slice(0, 2).flatMap(([party]) => fn(label, end, party)));
  await db.rows("aec_party_returns", ["financial_year", "financial_year_end", "party_name", "party_name_norm", "party_group", "party_group_key", "total_receipts_cents", "total_payments_cents", "total_debts_cents", "source_url"],
    each((label, end, party) => [[label, end, party, key(party), party, key(party), Math.round((20 + chance(party, end) * 60) * 1e8), Math.round((18 + chance(party, end) * 50) * 1e8), 4e8, "https://example.com/returns"]]));
  await db.rows("aec_receipts", ["financial_year", "financial_year_end", "return_type", "recipient_name", "recipient_name_norm", "received_from", "received_from_norm", "receipt_type", "amount_cents", "source_url"],
    each((label, end, party) => donors.map((donor) => [label, end, "Party", party, key(party), donor, key(donor), "Donation Received", Math.round((2 + chance(donor, party, end) * 40) * 1e6), "https://example.com/returns"])));
  await db.rows("aec_donations_made", ["financial_year", "financial_year_end", "donor_name", "donor_name_norm", "made_to", "made_to_norm", "donation_date", "amount_cents", "source_url"],
    each((label, end, party) => donors.map((donor) => [label, end, donor, key(donor), party, key(party), `${end}-02-14`, Math.round((2 + chance(donor, party, end) * 40) * 1e6), "https://example.com/returns"])));
  await db.rows("aec_refresh_log", ["succeeded", "method", "corpus_snapshot_at"], [[true, "local", today]]);
}
