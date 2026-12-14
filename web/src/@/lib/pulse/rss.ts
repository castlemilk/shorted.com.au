import {
  findCorporateActionForCode,
  isDeferredSettlementCode,
} from "~/@/lib/shorts/corporate-actions";

export interface PulseRssMover {
  productCode: string;
  name: string;
  latestShortPosition: number;
  change: number;
}

export interface PulseRssBattleground {
  code: string;
  name: string;
  shortPct: number;
  shortPctChange4w: number;
  daysToCover: number;
}

export interface PulseRssMarketMove {
  stockCode: string;
  companyName: string;
  headline: string;
  summary?: string;
  moveDate?: string;
  priceChangePct?: number;
}

export interface PulseRssInput {
  siteUrl: string;
  lastUpdated?: string | null;
  gainers: readonly PulseRssMover[];
  losers: readonly PulseRssMover[];
  battlegrounds: readonly PulseRssBattleground[];
  marketMoves: readonly PulseRssMarketMove[];
}

export function escapeRssXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parsePubDate(iso?: string | null): Date {
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export function buildPulseRssXml(input: PulseRssInput): string {
  const baseUrl = input.siteUrl.replace(/\/+$/, "");
  const pubDate = parsePubDate(input.lastUpdated);
  const asOfKey = pubDate.toISOString().slice(0, 10);
  const pubDateUtc = pubDate.toUTCString();

  const isComparable = (code: string) =>
    !isDeferredSettlementCode(code) &&
    findCorporateActionForCode(code, asOfKey) === null;

  const items: string[] = [];

  for (const m of input.gainers.filter((x) => isComparable(x.productCode)).slice(0, 8)) {
    const code = m.productCode.toUpperCase();
    const link = `${baseUrl}/shorts/${encodeURIComponent(code)}`;
    const title = `Short Building: ${code} (${m.name}) at ${m.latestShortPosition.toFixed(2)}% (+${m.change.toFixed(2)} pp)`;
    const desc = `${m.name} (${code}) short interest rose by +${m.change.toFixed(2)} percentage points to ${m.latestShortPosition.toFixed(2)}% of issued shares (ASIC T+4 as of ${asOfKey}).`;
    items.push(`    <item>
      <title>${escapeRssXml(title)}</title>
      <link>${escapeRssXml(link)}</link>
      <guid isPermaLink="false">${escapeRssXml(`pulse:gainer:${asOfKey}:${code}`)}</guid>
      <description>${escapeRssXml(desc)}</description>
      <pubDate>${pubDateUtc}</pubDate>
      <category>Short Building</category>
    </item>`);
  }

  for (const m of input.losers.filter((x) => isComparable(x.productCode)).slice(0, 8)) {
    const code = m.productCode.toUpperCase();
    const link = `${baseUrl}/shorts/${encodeURIComponent(code)}`;
    const title = `Short Covering: ${code} (${m.name}) down to ${m.latestShortPosition.toFixed(2)}% (${m.change.toFixed(2)} pp)`;
    const desc = `${m.name} (${code}) saw short covering of ${m.change.toFixed(2)} percentage points to ${m.latestShortPosition.toFixed(2)}% of issued shares (ASIC T+4 as of ${asOfKey}).`;
    items.push(`    <item>
      <title>${escapeRssXml(title)}</title>
      <link>${escapeRssXml(link)}</link>
      <guid isPermaLink="false">${escapeRssXml(`pulse:loser:${asOfKey}:${code}`)}</guid>
      <description>${escapeRssXml(desc)}</description>
      <pubDate>${pubDateUtc}</pubDate>
      <category>Short Covering</category>
    </item>`);
  }

  for (const bg of input.battlegrounds.filter((x) => isComparable(x.code)).slice(0, 6)) {
    const code = bg.code.toUpperCase();
    const link = `${baseUrl}/shorts/${encodeURIComponent(code)}/short-interest`;
    const dtcPart = bg.daysToCover > 0 ? `, ${bg.daysToCover.toFixed(1)} days to cover` : "";
    const title = `Crowded Squeeze Watch: ${code} at ${bg.shortPct.toFixed(2)}% short${dtcPart}`;
    const desc = `${bg.name} (${code}) is a crowded ASX short battleground at ${bg.shortPct.toFixed(2)}% short interest (4-week change: ${bg.shortPctChange4w >= 0 ? "+" : ""}${bg.shortPctChange4w.toFixed(2)} pp${dtcPart}).`;
    items.push(`    <item>
      <title>${escapeRssXml(title)}</title>
      <link>${escapeRssXml(link)}</link>
      <guid isPermaLink="false">${escapeRssXml(`pulse:battleground:${asOfKey}:${code}`)}</guid>
      <description>${escapeRssXml(desc)}</description>
      <pubDate>${pubDateUtc}</pubDate>
      <category>Crowded Battleground</category>
    </item>`);
  }

  for (const mv of input.marketMoves.slice(0, 5)) {
    const code = mv.stockCode.toUpperCase();
    const link = `${baseUrl}/shorts/${encodeURIComponent(code)}`;
    const moveDate = mv.moveDate ? parsePubDate(mv.moveDate) : pubDate;
    const moveKey = moveDate.toISOString().slice(0, 10);
    const title = `Catalyst: ${code} — ${mv.headline}`;
    const desc = mv.summary && mv.summary.trim().length > 0 ? mv.summary : mv.headline;
    items.push(`    <item>
      <title>${escapeRssXml(title)}</title>
      <link>${escapeRssXml(link)}</link>
      <guid isPermaLink="false">${escapeRssXml(`pulse:catalyst:${moveKey}:${code}`)}</guid>
      <description>${escapeRssXml(desc)}</description>
      <pubDate>${moveDate.toUTCString()}</pubDate>
      <category>Market Catalyst</category>
    </item>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Shorted.com.au — ASX Market Pulse &amp; Short Flow</title>
    <link>${escapeRssXml(`${baseUrl}/pulse`)}</link>
    <description>Daily ASX short-interest builders, short covering, crowded squeeze watchlists, and market catalysts from official ASIC T+4 data.</description>
    <language>en-au</language>
    <lastBuildDate>${pubDateUtc}</lastBuildDate>
    <atom:link href="${escapeRssXml(`${baseUrl}/pulse/rss.xml`)}" rel="self" type="application/rss+xml" />
${items.join("\n")}
  </channel>
</rss>`;
}
