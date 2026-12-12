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

const MONO = "ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace";
const SANS = "Helvetica,Arial,sans-serif";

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
 * so `/admin/digest` previews match the exact dark Shorted shell delivered via Resend
 * (including branded logo lockup, ABN footer, and per-subscriber signed opt-out link).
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
  const brandHeader = `<a href="${escHtml(base)}" style="text-decoration:none"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px"><tr><td style="vertical-align:middle;padding-right:10px"><img src="${escHtml(base)}/email/logo.png" width="38" height="32" alt="Shorted" style="display:block;border:0;outline:none;height:32px;width:38px"/></td><td style="vertical-align:middle;font-size:20px;font-weight:700;letter-spacing:3px;color:#ff9a3d;text-transform:uppercase;font-family:${SANS}">Shorted</td></tr></table></a>`;

  return `<!doctype html><html lang="en-AU" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta http-equiv="X-UA-Compatible" content="IE=edge"/><title>${escHtml(params.title)}</title></head>
<body style="margin:0;padding:0;background:#0b0f16;color:#e7edf5;font-family:${SANS}">${preheaderDiv}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0b0f16" style="background:#0b0f16;margin:0;padding:0"><tr><td align="center" style="padding:0">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<div style="max-width:600px;margin:0 auto;padding:24px;color:#e7edf5;text-align:left">
${brandHeader}
<h1 style="font-size:24px;line-height:1.25;color:#f4f6fa;margin:0 0 16px;letter-spacing:-0.01em">${escHtml(params.title)}</h1>
<div style="font-size:15px;line-height:1.6;color:#cdd6e3">${params.bodyHtml}</div>
<hr style="border:none;border-top:1px solid #233044;margin:32px 0"/>
<div style="font-size:12px;color:#8b97a8">
<p>${SENDER_FOOTER}</p>
<p>General market information only — not personal financial advice. <a href="${escHtml(`${base}/methodology`)}" style="color:#94a3b8">Methodology</a> · <a href="${escHtml(`${base}/disclaimer#report-corrections`)}" style="color:#94a3b8">Corrections</a>.</p>
<p>You're receiving this because you subscribed at shorted.com.au. <a href="${unsub}" style="color:#ff9a3d">Unsubscribe</a>.</p>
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

function renderInlineBar(widthPct: number, fillHex: string, trackHex = "#1e293b"): string {
  const w = clampPct(widthPct, 6, 100);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:5px;background:${trackHex};border-radius:3px;height:4px;overflow:hidden;"><tr><td width="${w}%" style="background:${fillHex};height:4px;font-size:0;line-height:0;border-radius:3px;">&nbsp;</td><td style="height:4px;font-size:0;line-height:0;">&nbsp;</td></tr></table>`;
}

function renderKpiStrip(digest: PulseDigest, baseUrl: string): string {
  const leadBuild = digest.topBuilders[0];
  const leadCover = digest.topCovering[0];
  const leadSqueeze = digest.topSqueeze[0];
  if (!leadBuild && !leadCover && !leadSqueeze) return "";

  const buildCell = leadBuild
    ? `<td width="33%" valign="top" style="background:#191018;border:1px solid #4c1d2e;border-top:3px solid #f43f5e;border-radius:8px;padding:10px 11px;">
        <div style="font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#fda4af;margin-bottom:5px;">&#9650; Top Short Build</div>
        <a href="${escHtml(`${baseUrl}/shorts/${encodeURIComponent(leadBuild.productCode)}`)}" style="font-family:${MONO};font-size:16px;font-weight:800;color:#ffffff;text-decoration:none;">${escHtml(leadBuild.productCode)}</a>
        <div style="margin-top:4px;font-family:${MONO};font-size:12px;font-weight:700;color:#fb7185;">+${leadBuild.change.toFixed(2)} pp</div>
        <div style="margin-top:2px;font-family:${MONO};font-size:11px;color:#94a3b8;">${leadBuild.latestShortPosition.toFixed(2)}% short</div>
      </td>`
    : "";

  const coverCell = leadCover
    ? `<td width="33%" valign="top" style="background:#0a1c17;border:1px solid #065f46;border-top:3px solid #10b981;border-radius:8px;padding:10px 11px;">
        <div style="font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#6ee7b7;margin-bottom:5px;">&#9660; Biggest Cover</div>
        <a href="${escHtml(`${baseUrl}/shorts/${encodeURIComponent(leadCover.productCode)}`)}" style="font-family:${MONO};font-size:16px;font-weight:800;color:#ffffff;text-decoration:none;">${escHtml(leadCover.productCode)}</a>
        <div style="margin-top:4px;font-family:${MONO};font-size:12px;font-weight:700;color:#34d399;">${leadCover.change.toFixed(2)} pp</div>
        <div style="margin-top:2px;font-family:${MONO};font-size:11px;color:#94a3b8;">${leadCover.latestShortPosition.toFixed(2)}% short</div>
      </td>`
    : "";

  const squeezeCell = leadSqueeze
    ? `<td width="33%" valign="top" style="background:#1c140c;border:1px solid #9a3412;border-top:3px solid #f97316;border-radius:8px;padding:10px 11px;">
        <div style="font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#fdba74;margin-bottom:5px;">&#128293; Squeeze Leader</div>
        <a href="${escHtml(`${baseUrl}/shorts/${encodeURIComponent(leadSqueeze.code)}/short-interest`)}" style="font-family:${MONO};font-size:16px;font-weight:800;color:#ffffff;text-decoration:none;">${escHtml(leadSqueeze.code)}</a>
        <div style="margin-top:4px;font-family:${MONO};font-size:12px;font-weight:700;color:#fb923c;">Score ${leadSqueeze.squeezeScore.toFixed(0)}</div>
        <div style="margin-top:2px;font-family:${MONO};font-size:11px;color:#94a3b8;">${leadSqueeze.shortPct.toFixed(1)}% · ${leadSqueeze.daysToCover > 0 ? `${leadSqueeze.daysToCover.toFixed(1)}d` : "—"}</div>
      </td>`
    : "";

  const cells = [buildCell, coverCell, squeezeCell].filter(Boolean);
  const spaced = cells.join(`<td width="8" style="font-size:0;line-height:0;">&nbsp;</td>`);

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:18px;"><tr>${spaced}</tr></table>`;
}

function renderMoverRows(
  movers: PulseDigest["topBuilders"],
  baseUrl: string,
  direction: "up" | "down",
): string {
  if (movers.length === 0) {
    return `<tr><td colspan="3" style="padding:14px;color:#8b97a8;font-size:13px;">No comparable movers recorded for this reporting window.</td></tr>`;
  }
  const isUp = direction === "up";
  const maxShort = Math.max(...movers.map((m) => m.latestShortPosition), 1);
  const pillBg = isUp ? "#3b0f1b" : "#062e23";
  const pillBorder = isUp ? "#9f1239" : "#047857";
  const pillText = isUp ? "#fda4af" : "#6ee7b7";
  const barHex = isUp ? "#f43f5e" : "#10b981";
  const rankBg = isUp ? "#2c1118" : "#0a241d";
  const rankText = isUp ? "#fb7185" : "#34d399";
  const arrow = isUp ? "&#9650;" : "&#9660;";

  return movers
    .map((m, idx) => {
      const href = `${baseUrl}/shorts/${encodeURIComponent(m.productCode)}`;
      const delta = `${isUp && m.change > 0 ? "+" : ""}${m.change.toFixed(2)} pp`;
      const rowBg = idx % 2 === 1 ? "background:#0e1523;" : "";
      const barWidth = clampPct((m.latestShortPosition / maxShort) * 100, 12, 100);
      return `<tr style="${rowBg}">
        <td style="padding:10px 14px;border-top:1px solid #1e293b;font-size:13px;vertical-align:middle;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
            <td width="24" valign="top" style="padding-right:8px;padding-top:1px;">
              <span style="display:inline-block;width:20px;height:20px;line-height:20px;text-align:center;border-radius:5px;background:${rankBg};color:${rankText};font-family:${MONO};font-size:10px;font-weight:700;">${idx + 1}</span>
            </td>
            <td valign="top">
              <a href="${escHtml(href)}" style="font-family:${MONO};font-size:13px;font-weight:800;color:#f8fafc;text-decoration:none;letter-spacing:0.02em;">${escHtml(m.productCode)}</a>
              <div style="font-size:11px;color:#94a3b8;margin-top:1px;line-height:1.3;">${escHtml(m.name)}</div>
              ${renderInlineBar(barWidth, barHex)}
            </td>
          </tr></table>
        </td>
        <td align="right" valign="middle" style="padding:10px 10px;border-top:1px solid #1e293b;font-family:${MONO};font-size:13px;font-weight:700;color:#f1f5f9;white-space:nowrap;">
          ${m.latestShortPosition.toFixed(2)}%
        </td>
        <td align="right" valign="middle" style="padding:10px 14px 10px 6px;border-top:1px solid #1e293b;white-space:nowrap;">
          <span style="display:inline-block;background:${pillBg};color:${pillText};border:1px solid ${pillBorder};font-family:${MONO};font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;">
            ${arrow} ${escHtml(delta)}
          </span>
        </td>
      </tr>`;
    })
    .join("");
}

function squeezeTierStyle(score: number): {
  label: string;
  bg: string;
  border: string;
  text: string;
  barHex: string;
  blocks: number;
} {
  if (score >= 80) {
    return {
      label: "EXTREME",
      bg: "#450a0a",
      border: "#dc2626",
      text: "#fca5a5",
      barHex: "#ef4444",
      blocks: 5,
    };
  }
  if (score >= 65) {
    return {
      label: "HIGH",
      bg: "#431407",
      border: "#ea580c",
      text: "#fdba74",
      barHex: "#f97316",
      blocks: 4,
    };
  }
  return {
    label: "WATCH",
    bg: "#422006",
    border: "#ca8a04",
    text: "#fde047",
    barHex: "#eab308",
    blocks: 3,
  };
}

function renderSqueezeRows(
  rows: PulseDigest["topSqueeze"],
  baseUrl: string,
): string {
  if (rows.length === 0) {
    return `<tr><td colspan="4" style="padding:14px;color:#8b97a8;font-size:13px;">No crowded squeeze battlegrounds available.</td></tr>`;
  }
  return rows
    .map((b, idx) => {
      const href = `${baseUrl}/shorts/${encodeURIComponent(b.code)}/short-interest`;
      const tier = squeezeTierStyle(b.squeezeScore);
      const rowBg = idx % 2 === 1 ? "background:#0e1523;" : "";
      const trendUp = b.shortPctChange4w > 0.05;
      const trendDown = b.shortPctChange4w < -0.05;
      const trendHtml = trendUp
        ? `<span style="color:#fb7185;">&#9650; +${b.shortPctChange4w.toFixed(1)}pp 4w</span>`
        : trendDown
          ? `<span style="color:#34d399;">&#9660; ${b.shortPctChange4w.toFixed(1)}pp 4w</span>`
          : `<span style="color:#64748b;">&#8226; flat 4w</span>`;
      const dtcColor =
        b.daysToCover >= 10
          ? "#fbbf24"
          : b.daysToCover >= 5
            ? "#fdba74"
            : "#cbd5e1";
      const filledDots = "&#9632;".repeat(tier.blocks);
      const emptyDots = "&#9632;".repeat(5 - tier.blocks);

      return `<tr style="${rowBg}">
        <td style="padding:10px 14px;border-top:1px solid #1e293b;font-size:13px;vertical-align:middle;">
          <a href="${escHtml(href)}" style="font-family:${MONO};font-size:13px;font-weight:800;color:#f8fafc;text-decoration:none;">${escHtml(b.code)}</a>
          <div style="font-size:11px;color:#94a3b8;margin-top:1px;line-height:1.3;">${escHtml(b.name)}</div>
        </td>
        <td align="right" valign="middle" style="padding:10px 8px;border-top:1px solid #1e293b;font-family:${MONO};white-space:nowrap;">
          <div style="font-size:13px;font-weight:700;color:#f1f5f9;">${b.shortPct.toFixed(2)}%</div>
          <div style="font-size:10px;margin-top:2px;">${trendHtml}</div>
        </td>
        <td align="right" valign="middle" style="padding:10px 8px;border-top:1px solid #1e293b;font-family:${MONO};font-size:12px;font-weight:700;color:${dtcColor};white-space:nowrap;">
          ${b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d` : "—"}
        </td>
        <td align="right" valign="middle" style="padding:10px 14px 10px 6px;border-top:1px solid #1e293b;white-space:nowrap;">
          <span style="display:inline-block;background:${tier.bg};color:${tier.text};border:1px solid ${tier.border};font-family:${MONO};font-size:11px;font-weight:800;padding:3px 8px;border-radius:999px;">
            ${b.squeezeScore.toFixed(0)} · ${tier.label}
          </span>
          <div style="font-size:8px;letter-spacing:1px;margin-top:3px;"><span style="color:${tier.barHex};">${filledDots}</span><span style="color:#334155;">${emptyDots}</span></div>
        </td>
      </tr>`;
    })
    .join("");
}

function renderSectorRows(sectors: PulseDigest["topSectors"]): string {
  if (sectors.length === 0) {
    return `<tr><td colspan="2" style="padding:14px;color:#8b97a8;font-size:13px;">Sector breakdown unavailable.</td></tr>`;
  }
  const maxAvg = Math.max(...sectors.map((s) => s.avgShortPercent), 1);

  return sectors
    .map((sec, idx) => {
      const ratio = (sec.avgShortPercent / maxAvg) * 100;
      const barHex =
        sec.avgShortPercent >= 4
          ? "#f97316"
          : sec.avgShortPercent >= 2.5
            ? "#38bdf8"
            : "#60a5fa";
      const rowBg = idx % 2 === 1 ? "background:#0e1523;" : "";
      return `<tr style="${rowBg}">
        <td style="padding:10px 14px;border-top:1px solid #1e293b;font-size:13px;color:#f1f5f9;font-weight:600;vertical-align:middle;">
          <div>${escHtml(sec.name)} <span style="display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;background:#172234;border:1px solid #26364d;font-family:${MONO};font-size:10px;font-weight:600;color:#94a3b8;">${sec.stockCount} stocks</span></div>
          ${renderInlineBar(ratio, barHex)}
        </td>
        <td align="right" valign="middle" style="padding:10px 14px;border-top:1px solid #1e293b;font-family:${MONO};font-size:13px;font-weight:800;color:#f8fafc;white-space:nowrap;">
          ${sec.avgShortPercent.toFixed(2)}%
          <div style="font-size:10px;font-weight:500;color:#94a3b8;">sector avg</div>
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
<div style="margin:0 0 14px;">
  <span style="display:inline-block;background:#172234;border:1px solid #2b3c57;color:#ff9a3d;font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;padding:4px 10px;border-radius:999px;">
    &#9679; Official ASIC T+4 Briefing &middot; ${escHtml(digest.asOfDate)}
  </span>
</div>
<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#cbd5e1;">
  Where institutional shorts built fastest, where short covering accelerated, and which crowded ASX stocks carry the tightest days-to-cover liquidity this week.
</p>

${renderKpiStrip(digest, baseUrl)}

<p style="margin:0 0 12px;">
  <a href="${escHtml(`${baseUrl}/pulse/digest`)}" style="display:inline-block;background-color:#ff9a3d;color:#0b0f16;font-size:13px;font-weight:800;text-decoration:none;padding:10px 16px;border-radius:8px;margin-right:8px;margin-bottom:8px;">
    View Interactive Digest &rarr;
  </a>
  <a href="${escHtml(`${baseUrl}/calculators?tab=dislocation`)}" style="display:inline-block;background-color:#151e2e;color:#e2e8f0;font-size:13px;font-weight:600;text-decoration:none;padding:10px 14px;border-radius:8px;border:1px solid #2e3f5c;margin-bottom:8px;">
    Dislocation Matrix &#8599;
  </a>
</p>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#111827;border:1px solid #291c24;border-top:3px solid #f43f5e;border-radius:10px;overflow:hidden;margin-bottom:18px;">
  <tr>
    <td colspan="3" style="background-color:#261219;padding:11px 14px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font-size:12px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#fda4af;">
          <span style="display:inline-block;background:#4c1d2e;color:#fb7185;padding:2px 6px;border-radius:4px;margin-right:6px;">&#9650;</span>Top Short Building
        </td>
        <td align="right" style="padding-left:10px;font-size:11px;color:#fda4af;opacity:0.85;">Shorts rising &middot; bearish</td>
      </tr></table>
    </td>
  </tr>
  <tr style="background:#0c121e;">
    <td style="padding:6px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Stock</td>
    <td align="right" style="padding:6px 10px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Short %</td>
    <td align="right" style="padding:6px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Delta</td>
  </tr>
  ${renderMoverRows(digest.topBuilders, baseUrl, "up")}
</table>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#111827;border:1px solid #132c24;border-top:3px solid #10b981;border-radius:10px;overflow:hidden;margin-bottom:18px;">
  <tr>
    <td colspan="3" style="background-color:#07241c;padding:11px 14px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font-size:12px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#6ee7b7;">
          <span style="display:inline-block;background:#064e3b;color:#34d399;padding:2px 6px;border-radius:4px;margin-right:6px;">&#9660;</span>Top Short Covering
        </td>
        <td align="right" style="padding-left:10px;font-size:11px;color:#6ee7b7;opacity:0.85;">Shorts unwinding &middot; relief</td>
      </tr></table>
    </td>
  </tr>
  <tr style="background:#0c121e;">
    <td style="padding:6px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Stock</td>
    <td align="right" style="padding:6px 10px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Short %</td>
    <td align="right" style="padding:6px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Delta</td>
  </tr>
  ${renderMoverRows(digest.topCovering, baseUrl, "down")}
</table>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#111827;border:1px solid #382115;border-top:3px solid #f97316;border-radius:10px;overflow:hidden;margin-bottom:18px;">
  <tr>
    <td colspan="4" style="background-color:#26160d;padding:11px 14px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font-size:12px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#fdba74;">
          <span style="display:inline-block;background:#431407;color:#fb923c;padding:2px 6px;border-radius:4px;margin-right:6px;">&#128293;</span>Crowded Squeeze Watch
        </td>
        <td align="right" style="padding-left:10px;font-size:11px;color:#fdba74;opacity:0.85;">High short % + tight DTC</td>
      </tr></table>
    </td>
  </tr>
  <tr style="background:#0c121e;">
    <td style="padding:6px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Stock</td>
    <td align="right" style="padding:6px 8px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Short / 4w</td>
    <td align="right" style="padding:6px 8px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">DTC</td>
    <td align="right" style="padding:6px 14px;font-family:${MONO};font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;">Heat</td>
  </tr>
  ${renderSqueezeRows(digest.topSqueeze, baseUrl)}
</table>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#111827;border:1px solid #1e2d42;border-top:3px solid #38bdf8;border-radius:10px;overflow:hidden;margin-bottom:20px;">
  <tr>
    <td colspan="2" style="background-color:#101c2d;padding:11px 14px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font-size:12px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#7dd3fc;">
          <span style="display:inline-block;background:#0c2d48;color:#38bdf8;padding:2px 6px;border-radius:4px;margin-right:6px;">&#9670;</span>Sector Short Concentration
        </td>
        <td align="right" style="padding-left:10px;font-size:11px;color:#7dd3fc;opacity:0.85;">ASX sector average</td>
      </tr></table>
    </td>
  </tr>
  ${renderSectorRows(digest.topSectors)}
</table>

<div style="background-color:#131c2b;border:1px solid #26364d;border-left:3px solid #ff9a3d;border-radius:8px;padding:14px 16px;font-size:13px;color:#cbd5e1;line-height:1.55;">
  <div style="font-size:12px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#ff9a3d;margin-bottom:4px;">&#9889; Put This Data to Work</div>
  Stress-test your own ASX holdings with the free
  <a href="${escHtml(`${baseUrl}/calculators?tab=portfolio`)}" style="color:#ff9a3d;font-weight:700;text-decoration:underline;">Portfolio Short-Exposure Stress-Tester</a>,
  explore the <a href="${escHtml(`${baseUrl}/battlegrounds`)}" style="color:#7dd3fc;font-weight:600;text-decoration:underline;">Squeeze Battlegrounds</a>,
  or set <a href="${escHtml(`${baseUrl}/alerts`)}" style="color:#6ee7b7;font-weight:600;text-decoration:underline;">custom threshold alerts</a>.
</div></div>`.trim();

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
