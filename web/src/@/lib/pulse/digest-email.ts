import { type PulseDigest } from "./digest";

export interface DigestEmailOptions {
  siteUrl?: string;
  subject?: string;
  preheader?: string;
  unsubscribeUrl?: string;
}

export interface DigestQualityCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface RenderedDigestEmail {
  subject: string;
  preheader: string;
  /** Dark-mode content fragment stored in `broadcasts.html_body` (wrapped by Go `broadcast.RenderHTML` on send). */
  bodyHtml: string;
  /** Plain-text content stored in `broadcasts.text_body` (wrapped by Go `broadcast.RenderText` on send). */
  bodyText: string;
  /** Full rendered HTML email mirroring Go `broadcast.RenderHTML` 1:1 for admin preview. */
  html: string;
  /** Full plain-text email mirroring Go `broadcast.RenderText` 1:1 for admin preview. */
  text: string;
  byteLength: number;
  checks: DigestQualityCheck[];
}

const SENDER_FOOTER =
  "Gamma Systems Pty Ltd · ABN 52 682 863 690 · shorted.com.au · support@shorted.com.au";

// The Melbourne Terminal — exact dark CRT phosphor tokens (mirrors design-tokens.ts)
const T = {
  bg: "#0d0d0d", // hsl(0 0% 5%) — CRT black
  card: "#121212", // hsl(0 0% 7%) — raised surface
  rowAlt: "#161513", // warm subtle zebra surface
  muted: "#1f1f1f", // hsl(0 0% 12%) — recessed track
  border: "#352e27", // hsl(32 15% 18%) — warm amber hairline
  fg: "#e8deb5", // hsl(48 52% 81%) — warm sand ink
  fgMuted: "#a39a75", // hsl(48 20% 55%) — AA-calibrated muted sand
  primary: "#ffac4d", // hsl(32 100% 65%) — phosphor amber (the one emphasis colour)
  primaryFg: "#0d0d0d", // ink on primary fill
  lineStroke: "#FFA94D", // primary series / concentration bar amber
  // Semantic movement pair — direction of movement ONLY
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

function clampPct(value: number, min = 6, max = 100): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Mirrors `services/shorts/internal/services/shorts/broadcast/template.go` (`RenderHTML`)
 * 1:1 in the Melbourne Terminal dark CRT phosphor palette so `/admin/digest` previews
 * match the exact delivered Resend email.
 */
export function wrapShortedEmailShell(params: {
  siteUrl?: string;
  title: string;
  bodyHtml: string;
  unsubscribeUrl: string;
  preheader?: string;
}): string {
  const base = (params.siteUrl ?? "https://shorted.com.au").replace(/\/+$/, "");
  const unsub = escHtml(params.unsubscribeUrl);
  const preheaderDiv = params.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escHtml(params.preheader)}</div>`
    : "";
  const brandHeader = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;border-bottom:1px solid ${T.border};padding-bottom:16px"><tr>` +
    `<td style="vertical-align:middle"><a href="${escHtml(base)}" style="text-decoration:none"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
    `<td style="vertical-align:middle;padding-right:10px"><img src="${escHtml(base)}/email/logo.png" width="34" height="29" alt="Shorted" style="display:block;border:0;outline:none;height:29px;width:34px"/></td>` +
    `<td style="vertical-align:middle;font-size:16px;font-weight:700;letter-spacing:3px;color:${T.primary};text-transform:uppercase;font-family:${MONO}">Shorted</td>` +
    `</tr></table></a></td>` +
    `<td align="right" style="vertical-align:middle;font-size:11px;letter-spacing:1.6px;color:${T.fgMuted};text-transform:uppercase;font-family:${MONO}">ASX Short Interest</td>` +
    `</tr></table>`;

  return `<!doctype html><html lang="en-AU" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta http-equiv="X-UA-Compatible" content="IE=edge"/><title>${escHtml(params.title)}</title></head>
<body style="margin:0;padding:0;background:${T.bg};color:${T.fg};font-family:${MONO}">${preheaderDiv}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${T.bg}" style="background:${T.bg};margin:0;padding:0"><tr><td align="center" style="padding:0">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<div style="max-width:600px;margin:0 auto;padding:28px 24px;color:${T.fg};text-align:left">
${brandHeader}
<h1 style="font-family:${SERIF};font-size:26px;font-weight:600;line-height:1.22;letter-spacing:-0.015em;color:${T.fg};margin:0 0 14px">${escHtml(params.title)}</h1>
<div style="font-family:${MONO};font-size:13px;line-height:1.65;color:${T.fg}">${params.bodyHtml}</div>
<hr style="border:none;border-top:1px solid ${T.border};margin:32px 0 20px"/>
<div style="font-family:${MONO};font-size:11px;line-height:1.65;color:${T.fgMuted}">
<p style="margin:0 0 8px">${SENDER_FOOTER}</p>
<p style="margin:0 0 8px">General market information only, not personal financial advice. <a href="${escHtml(`${base}/methodology`)}" style="color:${T.fgMuted};text-decoration:underline">Methodology</a> · <a href="${escHtml(`${base}/disclaimer#report-corrections`)}" style="color:${T.fgMuted};text-decoration:underline">Corrections</a>.</p>
<p style="margin:0">Subscribed via shorted.com.au · <a href="${unsub}" style="color:${T.primary};text-decoration:underline">Unsubscribe</a></p>
</div></div>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

/** Mirrors Go `broadcast.RenderText`. */
export function wrapShortedEmailText(params: {
  title: string;
  bodyText: string;
  unsubscribeUrl: string;
}): string {
  return `${params.title}\n\n${params.bodyText}\n\n—\n${SENDER_FOOTER}\nUnsubscribe: ${params.unsubscribeUrl}\n`;
}

export function defaultDigestSubject(digest: PulseDigest): string {
  const leadBuilder = digest.topBuilders[0];
  const leadSqueeze = digest.topSqueeze[0];
  if (leadBuilder && leadSqueeze) {
    return `ASX Shorts (${digest.asOfDate}): ${leadBuilder.productCode} +${leadBuilder.change.toFixed(1)}pp · ${leadSqueeze.code} Squeeze Watch`;
  }
  if (leadBuilder) {
    return `ASX Short-Squeeze Digest (${digest.asOfDate}): ${leadBuilder.productCode} leads short building`;
  }
  return `ASX Short-Squeeze & Flow Digest — ${digest.asOfDate}`;
}

export function defaultDigestPreheader(digest: PulseDigest): string {
  const builders = digest.topBuilders
    .slice(0, 3)
    .map((m) => m.productCode)
    .join(", ");
  const covers = digest.topCovering
    .slice(0, 2)
    .map((m) => m.productCode)
    .join(", ");
  if (builders && covers) {
    return `Short building in ${builders}; covering in ${covers}. Official ASIC T+4 short-interest briefing.`;
  }
  return `Weekly ASX short-interest movers, crowded squeeze watchlists, and sector positioning from ASIC T+4 data.`;
}

function renderHairlineBar(widthPct: number, fillHex: string): string {
  const w = clampPct(widthPct, 6, 100);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:5px;background:${T.muted};border-radius:2px;height:3px;overflow:hidden;"><tr><td width="${w}%" style="background:${fillHex};height:3px;font-size:0;line-height:0;border-radius:2px;">&nbsp;</td><td style="height:3px;font-size:0;line-height:0;">&nbsp;</td></tr></table>`;
}

function renderSectionHeading(title: string, subtitle: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px;"><tr>
    <td style="font-family:${SERIF};font-size:18px;font-weight:600;color:${T.fg};line-height:1.25;">${escHtml(title)}</td>
    <td align="right" valign="bottom" style="padding-left:10px;font-family:${MONO};font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:${T.fgMuted};white-space:nowrap;">${escHtml(subtitle)}</td>
  </tr></table>`;
}

function renderSummaryLedger(digest: PulseDigest, baseUrl: string): string {
  const leadBuild = digest.topBuilders[0];
  const leadCover = digest.topCovering[0];
  const leadSqueeze = digest.topSqueeze[0];
  if (!leadBuild && !leadCover && !leadSqueeze) return "";

  const items: string[] = [];

  if (leadBuild) {
    items.push(
      `<td width="33%" valign="top" style="padding:12px 14px;">
        <div style="font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};margin-bottom:6px;">Top Build</div>
        <a href="${escHtml(`${baseUrl}/shorts/${encodeURIComponent(leadBuild.productCode)}`)}" style="font-family:${MONO};font-size:17px;font-weight:700;color:${T.fg};text-decoration:none;">${escHtml(leadBuild.productCode)}</a>
        <div style="margin-top:4px;font-family:${MONO};font-size:12px;font-weight:700;color:${T.semRed};">&#9650; +${leadBuild.change.toFixed(2)} pp</div>
        <div style="margin-top:2px;font-family:${MONO};font-size:11px;color:${T.fgMuted};">${leadBuild.latestShortPosition.toFixed(2)}% short</div>
      </td>`,
    );
  }

  if (leadCover) {
    const borderLeft = items.length > 0 ? `border-left:1px solid ${T.border};` : "";
    items.push(
      `<td width="33%" valign="top" style="padding:12px 14px;${borderLeft}">
        <div style="font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};margin-bottom:6px;">Top Cover</div>
        <a href="${escHtml(`${baseUrl}/shorts/${encodeURIComponent(leadCover.productCode)}`)}" style="font-family:${MONO};font-size:17px;font-weight:700;color:${T.fg};text-decoration:none;">${escHtml(leadCover.productCode)}</a>
        <div style="margin-top:4px;font-family:${MONO};font-size:12px;font-weight:700;color:${T.semGreen};">&#9660; ${leadCover.change.toFixed(2)} pp</div>
        <div style="margin-top:2px;font-family:${MONO};font-size:11px;color:${T.fgMuted};">${leadCover.latestShortPosition.toFixed(2)}% short</div>
      </td>`,
    );
  }

  if (leadSqueeze) {
    const borderLeft = items.length > 0 ? `border-left:1px solid ${T.border};` : "";
    items.push(
      `<td width="33%" valign="top" style="padding:12px 14px;${borderLeft}">
        <div style="font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};margin-bottom:6px;">Squeeze Watch</div>
        <a href="${escHtml(`${baseUrl}/shorts/${encodeURIComponent(leadSqueeze.code)}/short-interest`)}" style="font-family:${MONO};font-size:17px;font-weight:700;color:${T.fg};text-decoration:none;">${escHtml(leadSqueeze.code)}</a>
        <div style="margin-top:4px;font-family:${MONO};font-size:12px;font-weight:700;color:${T.primary};">Score ${leadSqueeze.squeezeScore.toFixed(0)}</div>
        <div style="margin-top:2px;font-family:${MONO};font-size:11px;color:${T.fgMuted};">${leadSqueeze.shortPct.toFixed(1)}% · ${leadSqueeze.daysToCover > 0 ? `${leadSqueeze.daysToCover.toFixed(1)}d` : "—"}</div>
      </td>`,
    );
  }

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${T.card};border:1px solid ${T.border};border-radius:8px;margin:16px 0 18px;"><tr>${items.join("")}</tr></table>`;
}

function renderMoverRows(
  movers: PulseDigest["topBuilders"],
  baseUrl: string,
  direction: "up" | "down",
): string {
  if (movers.length === 0) {
    return `<tr><td colspan="3" style="padding:14px;color:${T.fgMuted};font-size:12px;">No comparable movers recorded for this reporting window.</td></tr>`;
  }
  const isUp = direction === "up";
  const maxShort = Math.max(...movers.map((m) => m.latestShortPosition), 1);
  const deltaColor = isUp ? T.semRed : T.semGreen;
  const deltaBg = isUp ? T.semRedBg : T.semGreenBg;
  const deltaBorder = isUp ? T.semRedBorder : T.semGreenBorder;
  const arrow = isUp ? "&#9650;" : "&#9660;";

  return movers
    .map((m, idx) => {
      const href = `${baseUrl}/shorts/${encodeURIComponent(m.productCode)}`;
      const delta = `${isUp && m.change > 0 ? "+" : ""}${m.change.toFixed(2)} pp`;
      const rowBg = idx % 2 === 1 ? `background:${T.rowAlt};` : "";
      const barWidth = clampPct((m.latestShortPosition / maxShort) * 100, 10, 100);
      return `<tr style="${rowBg}">
        <td style="padding:10px 14px;border-top:1px solid ${T.border};vertical-align:middle;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
            <td width="18" valign="top" style="padding-right:8px;font-family:${MONO};font-size:11px;color:${T.fgMuted};padding-top:1px;">${idx + 1}</td>
            <td valign="top">
              <a href="${escHtml(href)}" style="font-family:${MONO};font-size:13px;font-weight:700;color:${T.fg};text-decoration:none;">${escHtml(m.productCode)}</a>
              <div style="font-family:${MONO};font-size:11px;color:${T.fgMuted};margin-top:1px;line-height:1.3;">${escHtml(m.name)}</div>
              ${renderHairlineBar(barWidth, deltaColor)}
            </td>
          </tr></table>
        </td>
        <td align="right" valign="middle" style="padding:10px 10px;border-top:1px solid ${T.border};font-family:${MONO};font-size:13px;font-weight:600;color:${T.fg};white-space:nowrap;">
          ${m.latestShortPosition.toFixed(2)}%
        </td>
        <td align="right" valign="middle" style="padding:10px 14px 10px 6px;border-top:1px solid ${T.border};white-space:nowrap;">
          <span style="display:inline-block;background:${deltaBg};color:${deltaColor};border:1px solid ${deltaBorder};font-family:${MONO};font-size:11px;font-weight:700;padding:3px 7px;border-radius:4px;">
            ${arrow} ${escHtml(delta)}
          </span>
        </td>
      </tr>`;
    })
    .join("");
}

function renderSqueezeRows(
  rows: PulseDigest["topSqueeze"],
  baseUrl: string,
): string {
  if (rows.length === 0) {
    return `<tr><td colspan="4" style="padding:14px;color:${T.fgMuted};font-size:12px;">No crowded squeeze battlegrounds available.</td></tr>`;
  }
  return rows
    .map((b, idx) => {
      const href = `${baseUrl}/shorts/${encodeURIComponent(b.code)}/short-interest`;
      const rowBg = idx % 2 === 1 ? `background:${T.rowAlt};` : "";
      const trendUp = b.shortPctChange4w > 0.05;
      const trendDown = b.shortPctChange4w < -0.05;
      const trendHtml = trendUp
        ? `<span style="color:${T.semRed};">&#9650; +${b.shortPctChange4w.toFixed(1)}pp 4w</span>`
        : trendDown
          ? `<span style="color:${T.semGreen};">&#9660; ${b.shortPctChange4w.toFixed(1)}pp 4w</span>`
          : `<span style="color:${T.fgMuted};">0.0pp 4w</span>`;
      const dtcColor = b.daysToCover >= 10 ? T.primary : T.fg;
      const ticks = b.squeezeScore >= 80 ? 5 : b.squeezeScore >= 65 ? 4 : b.squeezeScore >= 50 ? 3 : 2;
      const filled = "&#9632;".repeat(ticks);
      const empty = "&#9632;".repeat(5 - ticks);

      return `<tr style="${rowBg}">
        <td style="padding:10px 14px;border-top:1px solid ${T.border};vertical-align:middle;">
          <a href="${escHtml(href)}" style="font-family:${MONO};font-size:13px;font-weight:700;color:${T.fg};text-decoration:none;">${escHtml(b.code)}</a>
          <div style="font-family:${MONO};font-size:11px;color:${T.fgMuted};margin-top:1px;line-height:1.3;">${escHtml(b.name)}</div>
        </td>
        <td align="right" valign="middle" style="padding:10px 8px;border-top:1px solid ${T.border};font-family:${MONO};white-space:nowrap;">
          <div style="font-size:13px;font-weight:600;color:${T.fg};">${b.shortPct.toFixed(2)}%</div>
          <div style="font-size:10px;margin-top:2px;">${trendHtml}</div>
        </td>
        <td align="right" valign="middle" style="padding:10px 8px;border-top:1px solid ${T.border};font-family:${MONO};font-size:12px;font-weight:600;color:${dtcColor};white-space:nowrap;">
          ${b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d` : "—"}
        </td>
        <td align="right" valign="middle" style="padding:10px 14px 10px 6px;border-top:1px solid ${T.border};white-space:nowrap;">
          <span style="display:inline-block;background:${T.muted};color:${T.primary};border:1px solid ${T.border};font-family:${MONO};font-size:11px;font-weight:700;padding:2px 7px;border-radius:4px;">
            ${b.squeezeScore.toFixed(0)}
          </span>
          <div style="font-size:8px;letter-spacing:1px;margin-top:3px;"><span style="color:${T.primary};">${filled}</span><span style="color:${T.border};">${empty}</span></div>
        </td>
      </tr>`;
    })
    .join("");
}

function renderSectorRows(sectors: PulseDigest["topSectors"]): string {
  if (sectors.length === 0) {
    return `<tr><td colspan="2" style="padding:14px;color:${T.fgMuted};font-size:12px;">Sector breakdown unavailable.</td></tr>`;
  }
  const maxAvg = Math.max(...sectors.map((s) => s.avgShortPercent), 1);

  return sectors
    .map((sec, idx) => {
      const ratio = (sec.avgShortPercent / maxAvg) * 100;
      const rowBg = idx % 2 === 1 ? `background:${T.rowAlt};` : "";
      return `<tr style="${rowBg}">
        <td style="padding:10px 14px;border-top:1px solid ${T.border};vertical-align:middle;">
          <div style="font-family:${MONO};font-size:12px;color:${T.fg};font-weight:600;">${escHtml(sec.name)} <span style="font-weight:400;color:${T.fgMuted};">· ${sec.stockCount} stocks</span></div>
          ${renderHairlineBar(ratio, T.lineStroke)}
        </td>
        <td align="right" valign="middle" style="padding:10px 14px;border-top:1px solid ${T.border};font-family:${MONO};font-size:13px;font-weight:700;color:${T.fg};white-space:nowrap;">
          ${sec.avgShortPercent.toFixed(2)}%
        </td>
      </tr>`;
    })
    .join("");
}

export function renderPulseDigestEmail(
  digest: PulseDigest,
  options: DigestEmailOptions = {},
): RenderedDigestEmail {
  const baseUrl = (options.siteUrl ?? "https://shorted.com.au").replace(/\/+$/, "");
  const trimmedSubject = options.subject?.trim();
  const subject = (
    trimmedSubject && trimmedSubject.length > 0
      ? trimmedSubject
      : defaultDigestSubject(digest)
  ).slice(0, 140);
  const trimmedPreheader = options.preheader?.trim();
  const preheader = (
    trimmedPreheader && trimmedPreheader.length > 0
      ? trimmedPreheader
      : defaultDigestPreheader(digest)
  ).slice(0, 180);
  const unsubscribeUrl =
    options.unsubscribeUrl ?? `${baseUrl}/unsubscribe?t=PREVIEW_SIGNED_TOKEN`;

  const bodyHtml = `<div style="text-align:left;">
<div style="font-family:${MONO};font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};margin:0 0 10px;">
  ASIC T+4 Short Positions &middot; As of ${escHtml(digest.asOfDate)}
</div>
<p style="margin:0 0 16px;font-family:${MONO};font-size:13px;line-height:1.6;color:${T.fgMuted};">
  Weekly summary of the largest ASX short-position increases, reductions, high-DTC squeeze candidates, and sector averages from official ASIC filings.
</p>

${renderSummaryLedger(digest, baseUrl)}

<div style="margin:0 0 8px;">
  <a href="${escHtml(`${baseUrl}/pulse/digest?utm_source=weekly_digest&utm_medium=email&utm_campaign=short_squeeze_digest`)}" style="display:inline-block;background-color:${T.primary};color:${T.primaryFg};font-family:${MONO};font-size:12px;font-weight:700;text-decoration:none;padding:9px 15px;border-radius:6px;white-space:nowrap;margin-right:16px;margin-bottom:8px;">
    Open weekly digest &rarr;
  </a>
  <a href="${escHtml(`${baseUrl}/calculators?tab=dislocation&utm_source=weekly_digest&utm_medium=email&utm_campaign=short_squeeze_digest`)}" style="display:inline-block;font-family:${MONO};font-size:12px;font-weight:600;color:${T.primary};text-decoration:underline;white-space:nowrap;margin-bottom:8px;">
    Compare sector dislocation &rarr;
  </a>
</div>

${renderSectionHeading("Short building", "5 largest increases")}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:${T.card};border:1px solid ${T.border};border-radius:8px;overflow:hidden;">
  <tr style="background:${T.bg};">
    <td style="padding:7px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};">Stock</td>
    <td align="right" style="padding:7px 10px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};white-space:nowrap;">Short %</td>
    <td align="right" style="padding:7px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};">Change</td>
  </tr>
  ${renderMoverRows(digest.topBuilders, baseUrl, "up")}
</table>

${renderSectionHeading("Short covering", "5 largest reductions")}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:${T.card};border:1px solid ${T.border};border-radius:8px;overflow:hidden;">
  <tr style="background:${T.bg};">
    <td style="padding:7px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};">Stock</td>
    <td align="right" style="padding:7px 10px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};white-space:nowrap;">Short %</td>
    <td align="right" style="padding:7px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};">Change</td>
  </tr>
  ${renderMoverRows(digest.topCovering, baseUrl, "down")}
</table>

${renderSectionHeading("Crowded squeeze watch", "Short % · DTC · Score")}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:${T.card};border:1px solid ${T.border};border-radius:8px;overflow:hidden;">
  <tr style="background:${T.bg};">
    <td style="padding:7px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};">Stock</td>
    <td align="right" style="padding:7px 8px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};white-space:nowrap;">Short / 4w</td>
    <td align="right" style="padding:7px 8px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};">DTC</td>
    <td align="right" style="padding:7px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:${T.fgMuted};">Score</td>
  </tr>
  ${renderSqueezeRows(digest.topSqueeze, baseUrl)}
</table>

${renderSectionHeading("Sector short concentration", "ASX average")}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:${T.card};border:1px solid ${T.border};border-radius:8px;overflow:hidden;margin-bottom:22px;">
  ${renderSectorRows(digest.topSectors)}
</table>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:${T.card};border:1px solid ${T.border};border-left:2px solid ${T.primary};border-radius:6px;">
  <tr>
    <td style="padding:12px 14px;font-family:${MONO};font-size:12px;line-height:1.6;color:${T.fgMuted};">
      <strong style="color:${T.fg};">Tools on shorted.com.au:</strong>
      <a href="${escHtml(`${baseUrl}/calculators?tab=portfolio&utm_source=weekly_digest&utm_medium=email&utm_campaign=short_squeeze_digest`)}" style="color:${T.primary};text-decoration:underline;">Stress-test a portfolio</a> &middot;
      <a href="${escHtml(`${baseUrl}/strategies/short-backtest?utm_source=weekly_digest&utm_medium=email&utm_campaign=short_squeeze_digest`)}" style="color:${T.primary};text-decoration:underline;">Backtest short rules</a> &middot;
      <a href="${escHtml(`${baseUrl}/battlegrounds?utm_source=weekly_digest&utm_medium=email&utm_campaign=short_squeeze_digest`)}" style="color:${T.primary};text-decoration:underline;">Inspect battlegrounds</a>
      <div style="margin-top:8px;padding-top:8px;border-top:1px solid ${T.border};">
        <strong style="color:${T.fg};">Want automated alerts on your holdings?</strong>
        <a href="${escHtml(`${baseUrl}/signup?callbackUrl=%2Falerts&utm_source=weekly_digest&utm_medium=email&utm_campaign=short_squeeze_digest`)}" style="color:${T.primary};text-decoration:underline;">Create a free account</a>
        or
        <a href="${escHtml(`${baseUrl}/pricing?utm_source=weekly_digest&utm_medium=email&utm_campaign=short_squeeze_digest`)}" style="color:${T.primary};text-decoration:underline;">view Premium alerts</a>.
      </div>
    </td>
  </tr>
</table>
</div>`.trim();

  const bodyText = `${preheader}\n\n${digest.markdownSummary}`;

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
  const totalItems =
    digest.topBuilders.length +
    digest.topCovering.length +
    digest.topSqueeze.length;

  const checks: DigestQualityCheck[] = [
    {
      id: "subject-length",
      label: "Subject line length",
      ok: subject.length >= 20 && subject.length <= 75,
      detail: `${subject.length} chars (target 20–75 for mobile inbox preview)`,
    },
    {
      id: "preheader-length",
      label: "Preheader text",
      ok: preheader.length >= 35 && preheader.length <= 130,
      detail: `${preheader.length} chars (target 35–130)`,
    },
    {
      id: "gmail-clip-budget",
      label: "Under Gmail 102 KB clip limit",
      ok: byteLength < 95_000,
      detail: `${(byteLength / 1024).toFixed(1)} KB rendered HTML`,
    },
    {
      id: "live-data",
      label: "Live ASIC items populated",
      ok: totalItems >= 3,
      detail: `${digest.topBuilders.length} builders · ${digest.topCovering.length} covering · ${digest.topSqueeze.length} squeeze · ${digest.topSectors.length} sectors`,
    },
    {
      id: "opt-out-compliance",
      label: "Signed per-subscriber opt-out & RFC 8058 headers",
      ok: html.includes("/unsubscribe?t=") && html.includes("Gamma Systems Pty Ltd"),
      detail:
        "Backend signs a unique HMAC ?t= token & List-Unsubscribe-Post header for every subscriber on send",
    },
  ];

  return { subject, preheader, bodyHtml, bodyText, html, text, byteLength, checks };
}
