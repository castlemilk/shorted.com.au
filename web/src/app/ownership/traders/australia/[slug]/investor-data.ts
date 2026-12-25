import type {
  AecDonationCrossLink,
  InvestorHoldingSnapshot,
} from "~/@/components/ownership/traders/investor-portfolio-deep-dive";
import {
  annualInterestsForInvestor,
  investorCodes,
  issuerInvestors,
  ranksForInvestor,
  type AustralianInvestor,
} from "~/@/lib/ownership/australian-investors";
import { readFilingIdentity } from "~/@/lib/ownership/investor-disclosures";
import type { PoliticianGiftEntryRow } from "@/lib/politics/gifts-types";
import { bailOnEmptyRender } from "~/app/actions/config";
import { listTopDonors } from "~/app/actions/getDonations";
import { getStockOwnership } from "~/app/actions/getOwnership";
import { getStock } from "~/app/actions/getStock";
import { fetchPoliticianGifts } from "~/server/parliament-v2";
import { getSecHoldings } from "~/server/traders/get-sec-holdings";
import { profilePictures } from "~/server/traders/portraits";
import {
  investorPageSchema,
  professionalRecord,
} from "~/server/traders/profile-metadata";
import { publicAccounts } from "~/server/traders/public-accounts";
import { edgarUrl } from "~/server/traders/sec-filings";

/** What a named Australian investor's page reads, for both looks of the page. A server module. */

export async function readInvestorPage(person: AustralianInvestor) {
  const [
    registers,
    stockMetrics,
    parliamentaryMentions,
    secHoldings,
    topDonorsResp,
  ] = await Promise.all([
      Promise.all(
        person.filings.map(async (f) =>
          readFilingIdentity(
            f,
            await getStockOwnership(f.code).catch(() => undefined),
          ),
        ),
      ),
      Promise.all(
        person.filings.map(async (f) => ({
          code: f.code,
          stock: await getStock(f.code).catch(() => undefined),
        })),
      ),
      (async (): Promise<PoliticianGiftEntryRow[]> => {
        const queries = person.publicRecordQueries ?? [];
        if (queries.length === 0) return [];
        const pages = await Promise.all(
          queries.map((query) =>
            fetchPoliticianGifts({ query, currentOnly: false, limit: 15 }).catch(
              () => undefined,
            ),
          ),
        );
        const seen = new Set<string>();
        const deduped: PoliticianGiftEntryRow[] = [];
        for (const page of pages) {
          for (const entry of page?.entries ?? []) {
            const key = `${entry.slug}|${entry.itemNo}|${entry.declaredFrom}|${entry.declaredText.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            deduped.push(entry);
          }
        }
        return deduped.slice(0, 12);
      })(),
      person.sec13f
        ? getSecHoldings(person.sec13f.cik).catch(() => null)
        : Promise.resolve(null),
      person.aecDonorQueries?.length
        ? listTopDonors({ limit: 200 }).catch(() => undefined)
        : Promise.resolve(undefined),
    ]);
  const aecDonations: AecDonationCrossLink[] = (() => {
    const terms = (person.aecDonorQueries ?? []).map((q) => q.toLowerCase());
    if (terms.length === 0 || !topDonorsResp?.donors?.length) return [];
    const matched: AecDonationCrossLink[] = [];
    for (const donor of topDonorsResp.donors) {
      const hay = `${donor.donorName} ${donor.donorNameNorm}`.toLowerCase();
      if (!terms.some((t) => hay.includes(t))) continue;
      const totalCents = Number(donor.totalCents ?? 0);
      if (!Number.isFinite(totalCents) || totalCents <= 0) continue;
      matched.push({
        donorName: donor.donorName,
        totalCents,
        receiptCount: Number(donor.receiptCount ?? 0),
        recipients: (donor.recipients ?? [])
          .map((r) => ({
            partyGroup: r.partyGroup,
            amountCents: Number(r.amountCents ?? 0),
          }))
          .filter((r) => r.partyGroup && r.amountCents > 0),
      });
    }
    return matched.slice(0, 8);
  })();
  const aecFinancialYear = topDonorsResp?.financialYear ?? undefined;
  const aecCensoringNote = topDonorsResp?.censoringNote ?? undefined;
  if (registers.some((r) => !r.asOf)) await bailOnEmptyRender();
  registers.sort((a, b) =>
    (b.current?.date ?? "").localeCompare(a.current?.date ?? ""),
  );
  const stockByCode = new Map(stockMetrics.map((m) => [m.code, m.stock]));
  const holdingSnapshots: InvestorHoldingSnapshot[] = registers.map(
    ({ filing, company, asOf, current }) => {
      const stock = stockByCode.get(filing.code);
      const rawMarketCap = Number(stock?.marketCap ?? 0);
      const marketCapAud =
        Number.isFinite(rawMarketCap) && rawMarketCap > 0 ? rawMarketCap : null;
      const totalIssued = Number(stock?.totalProductInIssue ?? 0);
      const annual = filing.annualInterest;
      const annualPct =
        annual?.amount.pct ??
        (annual?.amount.shares && totalIssued > 0
          ? (annual.amount.shares / totalIssued) * 100
          : undefined);
      const effectiveCurrent =
        current ??
        (annual && annualPct !== undefined && annualPct > 0
          ? {
              name: filing.filedName,
              form: "Annual",
              pct: Number(annualPct.toFixed(2)),
              date: annual.date,
              votes: annual.amount.shares
                ? annual.amount.shares.toLocaleString("en-AU")
                : undefined,
              source: filing.source,
            }
          : null);
      const estimatedStakeAud =
        marketCapAud !== null && effectiveCurrent && effectiveCurrent.pct > 0
          ? marketCapAud * (effectiveCurrent.pct / 100)
          : null;
      const rawShort =
        stock && typeof stock.percentageShorted === "number"
          ? stock.percentageShorted
          : null;
      const shortPercent =
        rawShort !== null && Number.isFinite(rawShort) && rawShort >= 0
          ? rawShort
          : null;
      const rawDtc =
        stock && typeof stock.daysToCover === "number"
          ? stock.daysToCover
          : null;
      const daysToCover =
        rawDtc !== null && Number.isFinite(rawDtc) && rawDtc > 0 ? rawDtc : null;
      return {
        code: filing.code,
        company: company.length > 0 ? company : (annual?.company ?? ""),
        filedName: filing.filedName,
        filingSource: filing.source,
        filingSourceLabel: filing.sourceLabel,
        filingBasis: filing.basis,
        asOf,
        current: effectiveCurrent,
        industry: stock?.industry ?? "",
        tags: stock?.tags ?? [],
        marketCapAud,
        estimatedStakeAud,
        shortPercent,
        daysToCover,
      };
    },
  );
  const hasSec13f = Boolean(
    person.sec13f && secHoldings && secHoldings.periods.length > 0,
  );
  const history = registers
    .flatMap((r) => r.history)
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.source ?? "").localeCompare(a.source ?? ""),
    );
  const ranks = ranksForInvestor(person.slug);
  const annualInterests = annualInterestsForInvestor(person);
  const annualOnly =
    (ranks.length > 0 || annualInterests.length > 0) &&
    registers.every(
      (r) => r.filing.basis === "annual" && !r.current && !r.history.length,
    );
  const related = investorCodes(person)
    .map((code) => ({ code, count: issuerInvestors(code).length }))
    .filter((r) => r.count > 1);
  const accounts = publicAccounts[person.slug];
  const hasSidebar = Boolean(
    accounts ?? profilePictures(person.slug).some((p) => p.local),
  );
  const record = professionalRecord(person);
  const schema = investorPageSchema(
          person,
          [
            ...registers.flatMap((r) =>
              r.current?.source ? [r.current.source] : [],
            ),
            ...(person.sec13f && secHoldings
              ? secHoldings.periods.flatMap((p) =>
                  p.filings.map((f) => edgarUrl(person.sec13f!.cik, f)),
                )
              : []),
          ],
        );
  return {
    registers,
    parliamentaryMentions,
    secHoldings,
    aecDonations,
    aecFinancialYear,
    aecCensoringNote,
    holdingSnapshots,
    hasSec13f,
    history,
    ranks,
    annualInterests,
    annualOnly,
    related,
    accounts,
    hasSidebar,
    record,
    schema,
  };
}
