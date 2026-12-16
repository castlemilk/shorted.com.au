import { NextResponse, type NextRequest } from "next/server";
import { formatCompanyName } from "~/@/lib/company-name";
import {
  isSettledAnchor,
  sydneyDay,
} from "~/@/components/charts/chart-anchor";
import {
  buildResearchPacket,
  formatResearchPacketCsv,
  formatResearchPacketMarkdown,
  parseResearchPacketFormat,
  researchPacketFileName,
} from "~/@/lib/research/research-packet";
import { getStock } from "~/app/actions/getStock";
import {
  getChartPrices,
  getChartShorts,
  withTimeout,
} from "~/app/chart/[code]/image/chart-data";
import { isChartCode, parseEmbedChartParams } from "~/app/embed/chart/params";

export const runtime = "nodejs";

const FETCH_TIMEOUT_MS = 8000;

async function readCompanyName(code: string): Promise<string | null> {
  try {
    const stock = await withTimeout(getStock(code), FETCH_TIMEOUT_MS, null);
    return stock ? formatCompanyName(stock.name ?? "", code) || null : null;
  } catch {
    return null;
  }
}

/**
 * Public, cacheable reproducible research packet endpoint (#961).
 *
 * Serves only public ASIC short-position and ASX EOD price datasets plus any
 * sanitized public URL annotation (never private user notes or session state).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const rawCode = searchParams.get("code");
  if (!isChartCode(rawCode)) {
    return NextResponse.json(
      { error: "Provide a valid ASX stock code (e.g. ?code=BHP)." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const format = parseResearchPacketFormat(searchParams.get("format"));
  const download = searchParams.get("download") === "1";
  const { code, view, period, anchor, annotation } =
    parseEmbedChartParams(searchParams);

  const needsShorts = view === "short" || view === "combined";
  const needsPrices = view === "price" || view === "combined";

  const [companyName, shorts, prices] = await Promise.all([
    readCompanyName(code),
    needsShorts
      ? withTimeout(getChartShorts(code, period, anchor), FETCH_TIMEOUT_MS, [])
      : Promise.resolve([]),
    needsPrices
      ? withTimeout(getChartPrices(code, period, anchor), FETCH_TIMEOUT_MS, [])
      : Promise.resolve([]),
  ]);

  const manifest = buildResearchPacket({
    code,
    companyName,
    view,
    period,
    anchor: anchor ?? null,
    annotation: annotation ?? null,
    shorts,
    prices,
  });

  const fileName = researchPacketFileName(manifest, format);
  const settled =
    anchor !== undefined && isSettledAnchor(anchor, sydneyDay(new Date()));

  // Never cache empty/degraded responses so transient upstream failures self-heal.
  const cacheControl =
    manifest.completeness.status !== "complete"
      ? "no-store"
      : settled
        ? "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800"
        : "public, max-age=300, s-maxage=900, stale-while-revalidate=3600";

  const headers: Record<string, string> = {
    "Cache-Control": cacheControl,
    "X-Shorted-Packet-Id": manifest.packetId,
    "X-Shorted-Packet-Status": manifest.completeness.status,
    "X-Content-Type-Options": "nosniff",
  };

  if (format === "csv") {
    headers["Content-Type"] = "text/csv; charset=utf-8";
    headers["Content-Disposition"] = `attachment; filename="${fileName}"`;
    return new NextResponse(formatResearchPacketCsv(manifest), {
      status: 200,
      headers,
    });
  }

  if (format === "markdown") {
    headers["Content-Type"] = "text/markdown; charset=utf-8";
    if (download) {
      headers["Content-Disposition"] = `attachment; filename="${fileName}"`;
    }
    return new NextResponse(formatResearchPacketMarkdown(manifest), {
      status: 200,
      headers,
    });
  }

  headers["Content-Type"] = "application/json; charset=utf-8";
  if (download) {
    headers["Content-Disposition"] = `attachment; filename="${fileName}"`;
  }
  return new NextResponse(`${JSON.stringify(manifest, null, 2)}\n`, {
    status: 200,
    headers,
  });
}
