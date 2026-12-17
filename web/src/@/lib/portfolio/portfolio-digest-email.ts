import {
  wrapShortedEmailShell,
  wrapShortedEmailText,
  type DigestQualityCheck,
  type RenderedDigestEmail,
} from "~/@/lib/pulse/digest-email";
import {
  REGISTER_ACTIVITY_CAVEAT,
  summarizePortfolioShortExposure,
  type HoldingShortExposure,
  type PortfolioRegisterActivityItem,
  type PortfolioShortSummary,
} from "~/app/portfolio/components/portfolio-short-brief";
import { safeExternalHref } from "~/@/lib/safe-external-href";

export interface PortfolioDigestEmailOptions {
  siteUrl?: string;
  recipientName?: string | null;
  unsubscribeUrl?: string;
  subject?: string;
  preheader?: string;
  registerActivity?: readonly PortfolioRegisterActivityItem[];
}

// Melbourne Terminal dark CRT phosphor tokens (mirrors digest-email.ts 1:1)
const T = {
  card: "#121212",
  rowAlt: "#161513",
  muted: "#1f1f1f",
  border: "#352e27",
  fg: "#e8deb5",
  fgMuted: "#a39a75",
  primary: "#ffac4d",
  primaryFg: "#0d0d0d",
  semRed: "#f87171",
  semRedBg: "#241414",
  semRedBorder: "#522626",
  semGreen: "#4ade80",
  semGreenBg: "#122317",
  semGreenBorder: "#224a2e",
} as const;

const SERIF = "Georgia,'Times New Roman',serif";
const MONO = "'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

function escHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clampBarPct(shortPct: number | null): number {
  if (shortPct === null || !Number.isFinite(shortPct) || shortPct <= 0) return 0;
  return Math.max(6, Math.min(100, Math.round((shortPct / 20) * 100)));
}

export function defaultPortfolioDigestSubject(
  summary: PortfolioShortSummary,
): string {
  const dateSuffix = summary.latestAsOfDate ? ` (${summary.latestAsOfDate})` : "";
  if (summary.risingShortHoldings.length > 0) {
    const top = summary.risingShortHoldings[0]!;
    const delta =
      top.change30dPp !== null ? ` +${top.change30dPp.toFixed(1)}pp` : "";
    return `Portfolio Short Exposure: ${top.symbol}${delta} & ${summary.coveredCount} ASX holdings${dateSuffix}`;
  }
  if (summary.weightedShortPct !== null) {
    return `Weekly Portfolio Short Brief: ${summary.weightedShortPct.toFixed(2)}% weighted exposure${dateSuffix}`;
  }
  return `Weekly ASX Portfolio Short-Exposure Brief${dateSuffix}`;
}

export function defaultPortfolioDigestPreheader(
  summary: PortfolioShortSummary,
): string {
  const weighted =
    summary.weightedShortPct !== null
      ? `${summary.weightedShortPct.toFixed(2)}% weighted short exposure`
      : `${summary.coveredCount} of ${summary.totalCount} holdings covered`;
  const rising =
    summary.risingShortHoldings.length > 0
      ? ` · ${summary.risingShortHoldings.length} rising in 30d`
      : " · No sharp short builds in 30d";
  return `${weighted}${rising} · ASIC T+4 official positions`;
}

export function renderPortfolioDigestEmail(
  exposures: readonly HoldingShortExposure[],
  options: PortfolioDigestEmailOptions = {},
): RenderedDigestEmail {
  const summary = summarizePortfolioShortExposure(exposures);
  const baseUrl = (options.siteUrl ?? "https://shorted.com.au").replace(/\/+$/, "");
  const subject = options.subject ?? defaultPortfolioDigestSubject(summary);
  const preheader = options.preheader ?? defaultPortfolioDigestPreheader(summary);
  const unsubscribeUrl =
    options.unsubscribeUrl ?? `${baseUrl}/alerts?tab=digest`;

  const sorted = [...exposures].sort((a, b) => {
    const sa = a.shortPct ?? -1;
    const sb = b.shortPct ?? -1;
    return sb - sa;
  });

  const greeting = options.recipientName?.trim()
    ? `Hi ${escHtml(options.recipientName.trim())}, here is your personalised ASX short-exposure check across ${summary.totalCount} portfolio holding${summary.totalCount === 1 ? "" : "s"}.`
    : `Your personalised ASX short-exposure check across ${summary.totalCount} portfolio holding${summary.totalCount === 1 ? "" : "s"}.`;

  const weightedText =
    summary.weightedShortPct !== null
      ? `${summary.weightedShortPct.toFixed(2)}%`
      : "Unavailable";
  const mostShortedText =
    summary.mostShorted?.shortPct != null
      ? `${summary.mostShorted.symbol} (${summary.mostShorted.shortPct.toFixed(1)}%)`
      : "—";

  const kpiStrip = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border-collapse:separate;border-spacing:8px 0">
<tr>
  <td width="33%" style="background:${T.card};border:1px solid ${T.border};border-radius:6px;padding:12px 10px;vertical-align:top">
    <div style="font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:${T.fgMuted};margin-bottom:4px">Weighted Short</div>
    <div style="font-size:18px;font-weight:700;color:${T.primary}">${escHtml(weightedText)}</div>
    <div style="font-size:10px;color:${T.fgMuted};margin-top:2px">${summary.coveredCount}/${summary.totalCount} covered</div>
  </td>
  <td width="33%" style="background:${T.card};border:1px solid ${T.border};border-radius:6px;padding:12px 10px;vertical-align:top">
    <div style="font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:${T.fgMuted};margin-bottom:4px">Most Shorted</div>
    <div style="font-size:16px;font-weight:700;color:${T.fg}">${escHtml(mostShortedText)}</div>
    <div style="font-size:10px;color:${T.fgMuted};margin-top:2px">ASIC T+4 report</div>
  </td>
  <td width="33%" style="background:${T.card};border:1px solid ${T.border};border-radius:6px;padding:12px 10px;vertical-align:top">
    <div style="font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:${T.fgMuted};margin-bottom:4px">Rising (30d)</div>
    <div style="font-size:18px;font-weight:700;color:${summary.risingShortHoldings.length > 0 ? T.semRed : T.semGreen}">${summary.risingShortHoldings.length}</div>
    <div style="font-size:10px;color:${T.fgMuted};margin-top:2px">&ge; +0.25pp build</div>
  </td>
</tr>
</table>`;

  const spotlightHtml =
    summary.risingShortHoldings.length > 0
      ? `<div style="background:${T.semRedBg};border:1px solid ${T.semRedBorder};border-radius:6px;padding:12px 14px;margin:0 0 20px">
<div style="font-size:10px;letter-spacing:1.4px;text-transform:uppercase;color:${T.semRed};font-weight:700;margin-bottom:6px">Rising Short Pressure Watch</div>
${summary.risingShortHoldings
  .slice(0, 5)
  .map((h) => {
    const pct = h.shortPct !== null ? `${h.shortPct.toFixed(2)}%` : "Unavailable";
    const delta =
      h.change30dPp !== null ? `+${h.change30dPp.toFixed(2)}pp` : "";
    return `<div style="font-size:12px;line-height:1.6;color:${T.fg}"><a href="${escHtml(`${baseUrl}/shorts/${h.symbol}`)}" style="color:${T.primary};font-weight:700;text-decoration:none">${escHtml(h.symbol)}</a> &mdash; ${escHtml(pct)} (<span style="color:${T.semRed}">${escHtml(delta)} in 30d</span>)</div>`;
  })
  .join("")}
</div>`
      : `<div style="background:${T.semGreenBg};border:1px solid ${T.semGreenBorder};border-radius:6px;padding:12px 14px;margin:0 0 20px;font-size:12px;color:${T.fg}">
<strong style="color:${T.semGreen}">Quiet week on shorts:</strong> none of your tracked holdings saw a 30-day short build of &ge; +0.25pp.
</div>`;

  const tableRowsHtml = sorted
    .slice(0, 25)
    .map((h, idx) => {
      const bg = idx % 2 === 1 ? T.rowAlt : T.card;
      const shortStr = h.shortPct !== null ? `${h.shortPct.toFixed(2)}%` : "Unavailable";
      const barPct = clampBarPct(h.shortPct);
      const deltaStr =
        h.change30dPp !== null
          ? `${h.change30dPp >= 0 ? "+" : ""}${h.change30dPp.toFixed(2)}pp`
          : "—";
      const deltaColor =
        h.change30dPp === null
          ? T.fgMuted
          : h.change30dPp >= 0.25
            ? T.semRed
            : h.change30dPp <= -0.25
              ? T.semGreen
              : T.fgMuted;

      return `<tr style="background:${bg}">
  <td style="padding:9px 10px;border-bottom:1px solid ${T.border};font-weight:700"><a href="${escHtml(`${baseUrl}/shorts/${h.symbol}`)}" style="color:${T.primary};text-decoration:none">${escHtml(h.symbol)}</a></td>
  <td align="right" style="padding:9px 10px;border-bottom:1px solid ${T.border};color:${T.fgMuted}">${h.shares.toLocaleString("en-AU")}</td>
  <td align="right" style="padding:9px 10px;border-bottom:1px solid ${T.border};color:${T.fg};font-weight:600">
    ${escHtml(shortStr)}
    ${barPct > 0 ? `<div style="height:4px;width:64px;background:${T.muted};border-radius:2px;margin:4px 0 0 auto;overflow:hidden"><div style="height:4px;width:${barPct}%;background:${T.primary}"></div></div>` : ""}
  </td>
  <td align="right" style="padding:9px 10px;border-bottom:1px solid ${T.border};color:${deltaColor};font-weight:600">${escHtml(deltaStr)}</td>
</tr>`;
    })
    .join("");

  const positionsTable = `<h2 style="font-family:${SERIF};font-size:17px;font-weight:600;color:${T.fg};margin:0 0 10px">Portfolio Short-Exposure Breakdown</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${T.border};border-radius:6px;border-collapse:collapse;margin:0 0 22px;font-family:${MONO};font-size:12px">
<thead>
  <tr style="background:${T.muted}">
    <th align="left" style="padding:8px 10px;border-bottom:1px solid ${T.border};color:${T.fgMuted};font-size:10px;letter-spacing:1px;text-transform:uppercase">Ticker</th>
    <th align="right" style="padding:8px 10px;border-bottom:1px solid ${T.border};color:${T.fgMuted};font-size:10px;letter-spacing:1px;text-transform:uppercase">Shares</th>
    <th align="right" style="padding:8px 10px;border-bottom:1px solid ${T.border};color:${T.fgMuted};font-size:10px;letter-spacing:1px;text-transform:uppercase">Short %</th>
    <th align="right" style="padding:8px 10px;border-bottom:1px solid ${T.border};color:${T.fgMuted};font-size:10px;letter-spacing:1px;text-transform:uppercase">30d &Delta;</th>
  </tr>
</thead>
<tbody>
${tableRowsHtml}
</tbody>
</table>`;

  const ctaHtml = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px"><tr>
  <td style="background:${T.primary};border-radius:6px"><a href="${escHtml(`${baseUrl}/portfolio`)}" style="display:inline-block;padding:10px 18px;font-family:${MONO};font-size:12px;font-weight:700;color:${T.primaryFg};text-decoration:none">Open Live Portfolio &rarr;</a></td>
  <td width="10"></td>
  <td style="border:1px solid ${T.border};border-radius:6px"><a href="${escHtml(`${baseUrl}/alerts`)}" style="display:inline-block;padding:10px 14px;font-family:${MONO};font-size:12px;font-weight:600;color:${T.fg};text-decoration:none">Manage Alerts</a></td>
</tr></table>`;

  const asOfLine = summary.latestAsOfDate
    ? `<p style="margin:0 0 16px;font-size:11px;color:${T.fgMuted}">Latest ASIC T+4 report date: <strong style="color:${T.fg}">${escHtml(summary.latestAsOfDate)}</strong>. Missing readings are reported as Unavailable and never coerced to zero.</p>`
    : `<p style="margin:0 0 16px;font-size:11px;color:${T.fgMuted}">Missing ASIC T+4 readings are reported as Unavailable and never coerced to zero.</p>`;

  const registerActivity = (options.registerActivity ?? []).slice(0, 10);

  const registerActivityHtml =
    registerActivity.length > 0
      ? `<div style="background:${T.card};border:1px solid ${T.border};border-radius:6px;padding:14px 16px;margin:0 0 22px">
<h2 style="font-family:${SERIF};font-size:16px;font-weight:600;color:${T.fg};margin:0 0 10px">Parliamentary Register Activity</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:${MONO};font-size:12px">
${registerActivity
  .map((item, idx) => {
    const borderTop = idx === 0 ? "" : `border-top:1px solid ${T.border};`;
    const eventLabel = item.eventKind === "added" ? "Added to register" : "Removed from register";
    const partyLabel = item.partyAb ? ` (${escHtml(item.partyAb)})` : "";
    const safeSource = safeExternalHref(item.sourceUrl);
    const sourceHtml = safeSource
      ? ` &middot; <a href="${escHtml(safeSource)}" style="color:${T.fgMuted};text-decoration:underline">Source PDF</a>`
      : "";
    return `<tr>
  <td style="${borderTop}padding:8px 0;color:${T.fg};line-height:1.5">
    <a href="${escHtml(`${baseUrl}/shorts/${item.stockCode}`)}" style="color:${T.primary};font-weight:700;text-decoration:none">${escHtml(item.stockCode)}</a>
    &mdash; <span style="color:${T.fgMuted}">${escHtml(eventLabel)}</span>
    by <a href="${escHtml(`${baseUrl}/politicians/${item.politicianSlug}`)}" style="color:${T.fg};text-decoration:underline">${escHtml(item.politicianName)}</a>${partyLabel}
    <div style="font-size:10px;color:${T.fgMuted};margin-top:2px">${escHtml(item.eventDate)}${sourceHtml}</div>
  </td>
</tr>`;
  })
  .join("")}
</table>
<p style="margin:10px 0 6px;font-size:10px;line-height:1.5;color:${T.fgMuted}">${escHtml(REGISTER_ACTIVITY_CAVEAT)}</p>
<p style="margin:0;font-size:11px"><a href="${escHtml(`${baseUrl}/politicians/changes`)}" style="color:${T.primary};text-decoration:none">View register additions &amp; removals &rarr;</a></p>
</div>`
      : "";

  const registerActivityTextLines =
    registerActivity.length > 0
      ? [
          "",
          "Parliamentary Register Activity:",
          ...registerActivity.map((item) => {
            const eventLabel =
              item.eventKind === "added" ? "Added to register" : "Removed from register";
            const party = item.partyAb ? ` (${item.partyAb})` : "";
            const safeSource = safeExternalHref(item.sourceUrl);
            const source = safeSource ? ` | Source: ${safeSource}` : "";
            return `- ${item.stockCode}: ${eventLabel} — ${item.politicianName}${party} on ${item.eventDate} | ${baseUrl}/politicians/${item.politicianSlug}${source}`;
          }),
          `Note: ${REGISTER_ACTIVITY_CAVEAT}`,
          `Register changes: ${baseUrl}/politicians/changes`,
        ]
      : [];

  const bodyHtml = `<p style="margin:0 0 14px;color:${T.fg}">${greeting}</p>${asOfLine}${kpiStrip}${spotlightHtml}${positionsTable}${registerActivityHtml}${ctaHtml}`;

  const bodyTextLines = [
    options.recipientName?.trim()
      ? `Hi ${options.recipientName.trim()},`
      : "Personalised ASX Portfolio Short-Exposure Brief",
    "",
    `Latest ASIC T+4 Report Date: ${summary.latestAsOfDate ?? "Unavailable"}`,
    `Value-Weighted Short Exposure: ${weightedText} (${summary.coveredCount}/${summary.totalCount} covered)`,
    `Most Shorted Holding: ${mostShortedText}`,
    `Rising Short Pressure (>= +0.25pp / 30d): ${summary.risingShortHoldings.length}`,
    "",
    "Holdings Breakdown:",
    ...sorted.slice(0, 25).map((h) => {
      const s = h.shortPct !== null ? `${h.shortPct.toFixed(2)}%` : "Unavailable";
      const d =
        h.change30dPp !== null
          ? `${h.change30dPp >= 0 ? "+" : ""}${h.change30dPp.toFixed(2)}pp`
          : "Unavailable";
      return `- ${h.symbol} (${h.shares.toLocaleString("en-AU")} sh): ${s} | 30d: ${d} | ${baseUrl}/shorts/${h.symbol}`;
    }),
    ...registerActivityTextLines,
    "",
    `Live Portfolio: ${baseUrl}/portfolio`,
    `Manage Alerts: ${baseUrl}/alerts`,
  ];
  const bodyText = bodyTextLines.join("\n");

  const html = wrapShortedEmailShell({
    siteUrl: baseUrl,
    title: subject,
    bodyHtml,
    unsubscribeUrl,
    preheader,
  });
  const text = wrapShortedEmailText({
    title: subject,
    bodyText,
    unsubscribeUrl,
  });

  const byteLength = new TextEncoder().encode(html).length;
  const checks: DigestQualityCheck[] = [
    {
      id: "size",
      label: "Under Gmail 102 KB clip limit",
      ok: byteLength < 100_000,
      detail: `${(byteLength / 1024).toFixed(1)} KB`,
    },
    {
      id: "unsubscribe",
      label: "Working unsubscribe / manage link",
      ok: html.includes("Unsubscribe") && text.includes("Unsubscribe:"),
      detail: unsubscribeUrl,
    },
    {
      id: "holdings",
      label: "Includes portfolio holdings table",
      ok: sorted.length > 0 && html.includes("Portfolio Short-Exposure Breakdown"),
      detail: `${sorted.length} holding${sorted.length === 1 ? "" : "s"}`,
    },
    {
      id: "truthful",
      label: "Missing data kept distinct from zero",
      ok:
        exposures.every((h) => h.shortPct !== null) ||
        html.includes("Unavailable"),
      detail: `${summary.coveredCount}/${summary.totalCount} covered`,
    },
  ];

  return {
    subject,
    preheader,
    bodyHtml,
    bodyText,
    html,
    text,
    byteLength,
    checks,
  };
}
