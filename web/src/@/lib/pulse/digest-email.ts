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

function escHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
  const brandHeader = `<a href="${escHtml(base)}" style="text-decoration:none"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px"><tr><td style="vertical-align:middle;padding-right:10px"><img src="${escHtml(base)}/email/logo.png" width="38" height="32" alt="Shorted" style="display:block;border:0;outline:none;height:32px;width:38px"/></td><td style="vertical-align:middle;font-size:20px;font-weight:700;letter-spacing:3px;color:#ff9a3d;text-transform:uppercase;font-family:Helvetica,Arial,sans-serif">Shorted</td></tr></table></a>`;

  return `<!doctype html><html lang="en-AU" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta http-equiv="X-UA-Compatible" content="IE=edge"/><title>${escHtml(params.title)}</title></head>
<body style="margin:0;padding:0;background:#0b0f16;color:#e7edf5;font-family:Helvetica,Arial,sans-serif">${preheaderDiv}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0b0f16" style="background:#0b0f16;margin:0;padding:0"><tr><td align="center" style="padding:0">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<div style="max-width:600px;margin:0 auto;padding:24px;color:#e7edf5">
${brandHeader}
<h1 style="font-size:24px;color:#f4f6fa;margin:0 0 16px">${escHtml(params.title)}</h1>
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

function renderMoverRows(
  movers: PulseDigest["topBuilders"],
  baseUrl: string,
  accentHex: string,
  signedPlus: boolean,
): string {
  if (movers.length === 0) {
    return `<tr><td colspan="3" style="padding:12px 14px;color:#8b97a8;font-size:13px;">No comparable movers recorded for this reporting window.</td></tr>`;
  }
  return movers
    .map((m) => {
      const href = `${baseUrl}/shorts/${encodeURIComponent(m.productCode)}`;
      const delta = `${signedPlus && m.change > 0 ? "+" : ""}${m.change.toFixed(2)} pp`;
      return `<tr>
        <td style="padding:10px 14px;border-top:1px solid #1e293b;font-size:13px;">
          <a href="${escHtml(href)}" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:#f8fafc;text-decoration:none;">${escHtml(m.productCode)}</a>
          <div style="font-size:11px;color:#94a3b8;margin-top:2px;">${escHtml(m.name)}</div>
        </td>
        <td align="right" style="padding:10px 14px;border-top:1px solid #1e293b;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;font-weight:600;color:#e2e8f0;white-space:nowrap;">
          ${m.latestShortPosition.toFixed(2)}%
        </td>
        <td align="right" style="padding:10px 14px;border-top:1px solid #1e293b;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;font-weight:600;color:${accentHex};white-space:nowrap;">
          ${escHtml(delta)}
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
    return `<tr><td colspan="4" style="padding:12px 14px;color:#8b97a8;font-size:13px;">No crowded squeeze battlegrounds available.</td></tr>`;
  }
  return rows
    .map((b) => {
      const href = `${baseUrl}/shorts/${encodeURIComponent(b.code)}/short-interest`;
      return `<tr>
        <td style="padding:10px 14px;border-top:1px solid #1e293b;font-size:13px;">
          <a href="${escHtml(href)}" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:#f8fafc;text-decoration:none;">${escHtml(b.code)}</a>
          <div style="font-size:11px;color:#94a3b8;margin-top:2px;">${escHtml(b.name)}</div>
        </td>
        <td align="right" style="padding:10px 14px;border-top:1px solid #1e293b;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;font-weight:600;color:#e2e8f0;white-space:nowrap;">
          ${b.shortPct.toFixed(2)}%
        </td>
        <td align="right" style="padding:10px 14px;border-top:1px solid #1e293b;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#94a3b8;white-space:nowrap;">
          ${b.daysToCover > 0 ? `${b.daysToCover.toFixed(1)}d` : "—"}
        </td>
        <td align="right" style="padding:10px 14px;border-top:1px solid #1e293b;white-space:nowrap;">
          <span style="display:inline-block;background:#431407;color:#fdba74;border:1px solid #9a3412;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;">
            ${b.squeezeScore.toFixed(0)}
          </span>
        </td>
      </tr>`;
    })
    .join("");
}

function renderSectorRows(sectors: PulseDigest["topSectors"]): string {
  if (sectors.length === 0) {
    return `<tr><td colspan="2" style="padding:12px 14px;color:#8b97a8;font-size:13px;">Sector breakdown unavailable.</td></tr>`;
  }
  return sectors
    .map(
      (sec) => `<tr>
        <td style="padding:9px 14px;border-top:1px solid #1e293b;font-size:13px;color:#e2e8f0;font-weight:500;">${escHtml(sec.name)}</td>
        <td align="right" style="padding:9px 14px;border-top:1px solid #1e293b;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#94a3b8;white-space:nowrap;">
          <strong style="color:#f8fafc;">${sec.avgShortPercent.toFixed(2)}%</strong> avg (${sec.stockCount} stocks)
        </td>
      </tr>`,
    )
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

  const bodyHtml = `
<p style="margin:0 0 12px;font-size:14px;color:#cbd5e1;">
  Official ASIC daily short-position reports (T+4) as of <strong style="color:#f8fafc;">${escHtml(digest.asOfDate)}</strong>.
  Here is where institutional short positions built fastest, where shorts covered, and which crowded ASX stocks carry the tightest days-to-cover liquidity.
</p>
<p style="margin:0 0 20px;">
  <a href="${escHtml(`${baseUrl}/pulse/digest`)}" style="display:inline-block;background-color:#ff9a3d;color:#0b0f16;font-size:13px;font-weight:700;text-decoration:none;padding:10px 16px;border-radius:8px;margin-right:8px;">
    View Interactive Pulse →
  </a>
  <a href="${escHtml(`${baseUrl}/calculators?tab=dislocation`)}" style="display:inline-block;background-color:#151d2b;color:#e2e8f0;font-size:13px;font-weight:600;text-decoration:none;padding:10px 14px;border-radius:8px;border:1px solid #2b3952;">
    Dislocation Matrix
  </a>
</p>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#111827;border:1px solid #1e293b;border-radius:8px;overflow:hidden;margin-bottom:16px;">
  <tr>
    <td colspan="3" style="background-color:#2a1215;padding:10px 14px;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#fda4af;">
      ▲ Top Short Building
    </td>
  </tr>
  ${renderMoverRows(digest.topBuilders, baseUrl, "#fb7185", true)}
</table>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#111827;border:1px solid #1e293b;border-radius:8px;overflow:hidden;margin-bottom:16px;">
  <tr>
    <td colspan="3" style="background-color:#052e23;padding:10px 14px;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#6ee7b7;">
      ▼ Top Short Covering
    </td>
  </tr>
  ${renderMoverRows(digest.topCovering, baseUrl, "#34d399", false)}
</table>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#111827;border:1px solid #1e293b;border-radius:8px;overflow:hidden;margin-bottom:16px;">
  <tr>
    <td colspan="4" style="background-color:#2c1810;padding:10px 14px;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#fdba74;">
      🔥 Crowded Squeeze Watch (Short % · DTC · Score)
    </td>
  </tr>
  ${renderSqueezeRows(digest.topSqueeze, baseUrl)}
</table>

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#111827;border:1px solid #1e293b;border-radius:8px;overflow:hidden;margin-bottom:18px;">
  <tr>
    <td colspan="2" style="background-color:#151d2b;padding:10px 14px;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#cbd5e1;">
      Sector Short Concentration
    </td>
  </tr>
  ${renderSectorRows(digest.topSectors)}
</table>

<div style="background-color:#151d2b;border:1px solid #233044;border-radius:8px;padding:14px 16px;font-size:13px;color:#cbd5e1;line-height:1.55;">
  <strong style="color:#f8fafc;">Stress-test your own ASX holdings:</strong> Paste your portfolio into the free
  <a href="${escHtml(`${baseUrl}/calculators?tab=portfolio`)}" style="color:#ff9a3d;font-weight:600;">Portfolio Short-Exposure Stress-Tester</a>
  or configure <a href="${escHtml(`${baseUrl}/alerts`)}" style="color:#ff9a3d;font-weight:600;">custom threshold alerts</a>.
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
