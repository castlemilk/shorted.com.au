import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { graphHref, GRAPH_PATH } from "~/@/lib/ownership/graph-links";
import {
  investorBySlug,
  investorPct,
} from "~/@/lib/ownership/australian-investors";
import {
  currentFilerRow,
  disclosureRow,
} from "~/@/lib/ownership/investor-disclosures";
import {
  registerHref,
  fundHref,
  isInstitutionSlug,
  REGISTER_CODE_PATTERN,
} from "~/@/lib/ownership/kinds";
import {
  directorHref,
  directorKey,
  isNamedDirectorTrade,
  DIRECTOR_READ_LIMIT,
  tradersForHolder,
  TRADERS,
} from "~/@/lib/ownership/traders";
import {
  getStockOwnership,
  getInstitutionOrNotFound,
  listInstitutions,
} from "~/app/actions/getOwnership";
import { NotFoundError } from "~/app/actions/withRetry";
import {
  graphRows,
  graphSearchItems,
  localGraphNode,
  graphFilerNode,
  scopedAccount,
  issuerOfAccount,
} from "~/server/traders/ownership-graph";
import { getDirectorTrades } from "~/app/actions/getDirectorTrades";
import { bailOnEmptyRender } from "~/app/actions/config";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import type { DirectorTrade } from "~/gen/shorts/v1alpha1/stock_pb";
import { isUnknownRegister } from "../../../stocks/[code]/register-data";

/** What a page of the ownership graph reads and links, for both looks of the page. A server module. */

export type GraphParams = Promise<{ node?: string[] }>;

const asxManagers = TRADERS.filter((t) => t.reporting.market === "ASX");

const load = cache(async (kind: string, id: string) => {
  let focus = localGraphNode(kind, id);
  const validCompany = kind === "company" && REGISTER_CODE_PATTERN.test(id);
  const validInstitution = kind === "institution" && isInstitutionSlug(id);
  const manager =
    kind === "person" ? asxManagers.find((p) => p.slug === id) : undefined;
  const accountIssuer = kind === "account" ? issuerOfAccount(id) : undefined;
  const registerCode = validCompany ? id : accountIssuer;
  if (
    !accountIssuer &&
    !focus &&
    !validCompany &&
    !validInstitution &&
    !manager
  )
    notFound();
  const [stock, directors] = registerCode
    ? await Promise.all([
        getStockOwnership(registerCode),
        validCompany ? getDirectorTrades(id, DIRECTOR_READ_LIMIT) : undefined,
      ])
    : [];
  if (registerCode && (!stock?.summary || (validCompany && !directors)))
    await bailOnEmptyRender();
  if (validCompany && !focus) {
    if (!stock?.summary)
      throw Error("Company register is temporarily unavailable");
    if (isUnknownRegister({ ...stock, summary: stock.summary })) notFound();
    focus = { kind: "company", id, name: stock.summary.companyName || id };
  }
  if (accountIssuer && !focus) {
    if (!stock?.summary)
      throw Error("Filing register is temporarily unavailable");
    const reported = [...stock.holders, ...stock.history].find(
      (row) => scopedAccount(accountIssuer, row.holderName).id === id,
    );
    if (!reported) notFound();
    focus = scopedAccount(accountIssuer, reported.holderName);
  }
  let institution;
  if (validInstitution) {
    try {
      institution = await getInstitutionOrNotFound(id);
    } catch (e) {
      if (e instanceof NotFoundError) notFound();
      throw e;
    }
    if (!institution?.institution)
      throw Error("Institution register is temporarily unavailable");
    focus = { kind: "institution", id, name: institution.institution.name };
  }
  if (manager) focus = { kind: "person", id: manager.slug, name: manager.name };
  if (!focus) notFound();
  return { focus, stock, institution, manager, directors };
});
export async function readNode(params: GraphParams) {
  const { node } = await params;
  if (!node?.length) notFound();
  if (node.length !== 2 || !node[0] || !node[1] || node[1].length > 150)
    notFound();
  const [kind, id] = node as [string, string];
  if (kind === "company" && id !== id.toUpperCase())
    redirect(graphHref("company", id.toUpperCase()));
  return load(kind, id);
}

export type Connection = {
  name: string;
  href: string;
  detail: string;
  source?: string | null;
  document?: string;
  date?: string;
  key: string;
  personSlug?: string;
};
function directorConnections(
  code: string,
  trades: DirectorTrade[],
): Connection[] {
  const rows = new Map<string, Connection>();
  for (const t of trades.filter(isNamedDirectorTrade)) {
    const name = t.directorName.trim(),
      key = directorKey(name),
      date = t.tradeDate.slice(0, 10);
    if (rows.has(key) && (rows.get(key)?.date ?? "") >= date) continue;
    const action =
      t.tradeType === "buy"
        ? "Acquisition"
        : t.tradeType === "sell"
          ? "Disposal"
          : t.tradeType === "exercise_options"
            ? "Option exercise"
            : "Change of interest";
    rows.set(key, {
      name,
      key,
      href: directorHref(code, name),
      detail:
        action + " · " + t.sharesTraded.toLocaleString("en-AU") + " units",
      date,
      source: safeExternalHref(t.announcementUrl),
      document: "Director filing",
    });
  }
  return [...rows.values()].sort(
    (a, b) =>
      (b.date ?? "").localeCompare(a.date ?? "") ||
      a.name.localeCompare(b.name),
  );
}

export async function readGraphPage(params: GraphParams) {
  const [{ focus, stock, institution, manager, directors }, directory] =
    await Promise.all([readNode(params), listInstitutions("", "", 200, 0)]);
  const rows = graphRows(focus);
  const profile =
    focus.kind === "person" ? investorBySlug(focus.id) : undefined;
  const stockCode = focus.kind === "company" ? focus.id : "";
  const institutions: Connection[] = [];
  const accountIssuer =
    focus.kind === "account" ? issuerOfAccount(focus.id) : undefined;
  const positions =
    institution?.positions ?? (stockCode ? stock?.holders : undefined) ?? [];
  for (const h of positions) {
    const notice = currentFilerRow(h);
    const filer =
      graphFilerNode(h.stockCode, h.holderName) ??
      scopedAccount(h.stockCode, h.holderName);
    const target = institution
      ? graphHref("company", h.stockCode)
      : h.institutionSlug
        ? graphHref("institution", h.institutionSlug)
        : graphHref(filer.kind, filer.id);
    institutions.push({
      key: h.holderKey + "/" + h.holderName + "/" + h.stockCode,
      name:
        focus.kind === "institution"
          ? h.companyName || h.stockCode
          : h.holderName,
      href: target,
      detail:
        h.stockCode +
        " · " +
        (notice.pct == null
          ? "Voting power unstated"
          : investorPct(notice.pct) + " voting power"),
      source: notice.source,
      document: "Form " + notice.form,
      date: notice.date,
    });
  }
  const history: Connection[] = accountIssuer
    ? (stock?.history ?? [])
        .filter(
          (n) => scopedAccount(accountIssuer, n.holderName).id === focus.id,
        )
        .map((n) => {
          const notice = disclosureRow(n);
          return {
            name: n.companyName || accountIssuer,
            key: n.announcementUrl + "/" + n.announcedOn + "/" + n.form,
            href: graphHref("company", accountIssuer),
            detail: notice.ceased
              ? "Ceased to be substantial"
              : notice.pct != null
                ? investorPct(notice.pct) + " voting power"
                : "Voting power unstated",
            date: notice.date,
            source: notice.source,
            document: "Form " + notice.form,
          };
        })
    : [];
  // A current holder can outlive the notice window returned by this register.
  if (accountIssuer && !history.length)
    for (const h of stock?.holders ?? []) {
      if (scopedAccount(accountIssuer, h.holderName).id !== focus.id) continue;
      const n = currentFilerRow(h);
      history.push({
        name: h.companyName || accountIssuer,
        key: h.holderKey,
        href: graphHref("company", accountIssuer),
        detail:
          n.pct == null
            ? "Voting power unstated"
            : investorPct(n.pct) + " voting power",
        date: n.date,
        source: n.source,
        document: "Form " + n.form,
      });
    }
  const fundFiles: Connection[] = (stockCode ? (stock?.fundHoldings ?? []) : [])
    .filter((f) => !!f.institutionSlug)
    .map((f) => ({
      key:
        f.institutionSlug +
        "/" +
        f.sourceKind +
        "/" +
        f.fundName +
        "/" +
        f.asAt,
      href: graphHref("institution", f.institutionSlug),
      name: f.institutionName || f.institutionSlug,
      detail:
        f.fundName +
        (f.hasUnits ? " · " + f.units.toLocaleString("en-AU") + " units" : ""),
      date: f.asAt,
      source: registerHref(stockCode) + "#funds",
      document: "Register",
    }));
  const relatedManagers =
    focus.kind === "institution" ? tradersForHolder(focus.id) : [];
  const managed: Connection[] =
    manager?.reporting.market === "ASX"
      ? [
          {
            name: manager.firm,
            href: graphHref("institution", manager.reporting.holder),
            key: manager.reporting.holder,
            detail: manager.role,
            source: manager.roleSource,
            document: "Role source",
          },
        ]
      : [];
  const relatedPeople = relatedManagers.map((t) => ({
    name: t.name,
    key: t.slug,
    personSlug: t.slug,
    href: graphHref("person", t.slug),
    detail: t.role,
    source: t.roleSource,
    document: "Role source",
  }));
  const funds = (institution?.funds ?? [])
    .filter((f) => !!f.fundKey)
    .map((f) => ({
      name: f.name,
      key: f.fundKey,
      href: fundHref(f.fundKey),
      detail: f.asxCode || f.managerName || f.fundType.replaceAll("_", " "),
      date: f.asAt,
    }));
  const directorRows = directorConnections(stockCode, directors?.trades ?? []);
  const self = graphHref(focus.kind, focus.id);
  const caption =
    profile?.description ??
    (focus.kind === "organisation"
      ? "The filings below name this organisation in the reported interests."
      : focus.kind === "account"
        ? undefined
        : manager
          ? manager.role + " · " + manager.firm
          : focus.kind === "institution"
            ? institution?.institution?.description
            : undefined);
  const searchItems = [...graphSearchItems];
  const seen = new Set(searchItems.map((i) => i.href));
  for (const inst of directory?.institutions ?? []) {
    const href = graphHref("institution", inst.slug);
    if (!seen.has(href)) {
      searchItems.push({ name: inst.name, href, detail: "Institution" });
      seen.add(href);
    }
  }
  for (const r of [...institutions, ...fundFiles, ...relatedPeople, ...managed])
    if (r.href.startsWith(GRAPH_PATH + "/") && !seen.has(r.href)) {
      searchItems.push({ name: r.name, href: r.href, detail: r.detail });
      seen.add(r.href);
    }
  return {
    focus,
    stock,
    manager,
    directors,
    rows,
    profile,
    stockCode,
    accountIssuer,
    hasInstitution: !!institution,
    institutions,
    history,
    fundFiles,
    managed,
    relatedPeople,
    funds,
    directorRows,
    self,
    caption,
    searchItems,
  };
}
