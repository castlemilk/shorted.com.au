import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "~/server/admin";
import { siteConfig } from "~/@/config/site";
import { getStockData } from "~/app/actions/getStockData";
import { shortPointsFromSeries } from "~/@/lib/og/chart-image";
import { renderPortfolioDigestEmail } from "~/@/lib/portfolio/portfolio-digest-email";
import { sendResendEmail } from "~/@/lib/resend-email";
import { type HoldingShortExposure } from "~/app/portfolio/components/portfolio-short-brief";
import {
  listActivePortfolioDigestSubscriptions,
  markPortfolioDigestSent,
  type PersistedPortfolioDigestSubscription,
} from "~/server/portfolio-digest-store";
import {
  fetchRecentPortfolioRegisterActivity,
  fetchRecentRegisterActivityFeed,
  filterRegisterActivityForSymbols,
} from "~/server/portfolio-register-activity";

export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test"),
    userId: z.string().min(1).max(128),
    testTo: z.string().trim().email(),
  }),
  z.object({
    action: z.literal("release"),
    approved: z.literal(true),
    userIds: z.array(z.string().min(1).max(128)).max(500).optional(),
  }),
]);

/**
 * Hydrate persisted holdings against fresh ASIC short-position data (3m window)
 * so every previewed and approved portfolio digest reflects live reported data
 * while keeping missing ASIC observations strictly null (never coerced to 0).
 */
async function hydrateExposures(
  sub: PersistedPortfolioDigestSubscription,
): Promise<HoldingShortExposure[]> {
  const uniqueSymbols = Array.from(
    new Set(sub.holdings.map((h) => h.symbol.trim().toUpperCase())),
  );

  const seriesBySymbol = new Map<
    string,
    { shortPct: number | null; change30dPp: number | null; asOfDate: string | null }
  >();

  await Promise.all(
    uniqueSymbols.map(async (symbol) => {
      try {
        const raw = await getStockData(symbol, "3m");
        const points = shortPointsFromSeries(raw);
        if (points.length === 0) {
          seriesBySymbol.set(symbol, {
            shortPct: null,
            change30dPp: null,
            asOfDate: null,
          });
          return;
        }
        const latest = points[points.length - 1]!;
        const cutoffMs = latest.t - 30 * 24 * 60 * 60 * 1000;
        let baseline = points[0]!;
        for (const pt of points) {
          if (pt.t <= cutoffMs) baseline = pt;
          else break;
        }
        const change30dPp =
          points.length > 1
            ? Number((latest.v - baseline.v).toFixed(4))
            : null;
        seriesBySymbol.set(symbol, {
          shortPct: Number(latest.v.toFixed(4)),
          change30dPp,
          asOfDate: new Date(latest.t).toISOString().slice(0, 10),
        });
      } catch {
        seriesBySymbol.set(symbol, {
          shortPct: null,
          change30dPp: null,
          asOfDate: null,
        });
      }
    }),
  );

  return sub.holdings.map((h) => {
    const sym = h.symbol.trim().toUpperCase();
    const live = seriesBySymbol.get(sym);
    const marketValue =
      typeof h.averagePrice === "number" && h.averagePrice > 0 && h.shares > 0
        ? h.averagePrice * h.shares
        : null;
    return {
      symbol: sym,
      shares: h.shares,
      marketValue,
      shortPct: live?.shortPct ?? null,
      change30dPp: live?.change30dPp ?? null,
      asOfDate: live?.asOfDate ?? null,
    };
  });
}

function unsubscribeUrlFor(sub: PersistedPortfolioDigestSubscription): string {
  if (!sub.unsubscribeToken) return `${siteConfig.url}/portfolio`;
  return `${siteConfig.url}/api/portfolio/digest/unsubscribe?t=${encodeURIComponent(sub.unsubscribeToken)}`;
}

/**
 * Admin-only queue inspection & live rendered preview endpoint.
 * Nothing is ever emailed from GET.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  await requireAdmin();

  const listed = await listActivePortfolioDigestSubscriptions(200);
  if (!listed.ok) {
    return NextResponse.json(
      { error: listed.error ?? "Failed to load portfolio digest queue." },
      { status: 503, headers: PRIVATE_HEADERS },
    );
  }

  const previewUserId = req.nextUrl.searchParams.get("previewUserId")?.trim();
  const target = previewUserId
    ? listed.subscriptions.find((s) => s.userId === previewUserId) ?? null
    : listed.subscriptions[0] ?? null;

  let preview: {
    userId: string;
    email: string;
    subject: string;
    preheader: string;
    html: string;
    text: string;
    checks: ReturnType<typeof renderPortfolioDigestEmail>["checks"];
    exposuresCount: number;
  } | null = null;

  if (target) {
    const [exposures, registerActivity] = await Promise.all([
      hydrateExposures(target),
      fetchRecentPortfolioRegisterActivity(
        target.holdings.map((h) => h.symbol),
      ).catch(() => []),
    ]);
    const rendered = renderPortfolioDigestEmail(exposures, {
      recipientName: target.recipientName ?? null,
      siteUrl: siteConfig.url,
      unsubscribeUrl: unsubscribeUrlFor(target),
      registerActivity,
    });
    preview = {
      userId: target.userId,
      email: target.email,
      subject: rendered.subject,
      preheader: rendered.preheader,
      html: rendered.html,
      text: rendered.text,
      checks: rendered.checks,
      exposuresCount: exposures.length,
    };
  }

  return NextResponse.json(
    {
      count: listed.subscriptions.length,
      subscribers: listed.subscriptions.map((s) => ({
        userId: s.userId,
        email: s.email,
        recipientName: s.recipientName ?? null,
        holdingsCount: s.holdings.length,
        symbols: s.holdings.map((h) => h.symbol),
        lastSentAt: s.lastSentAt ?? null,
        updatedAt: s.updatedAt,
      })),
      preview,
    },
    { status: 200, headers: PRIVATE_HEADERS },
  );
}

/**
 * Admin-only test send and explicitly approved graceful release dispatch.
 * Refuses release unless `approved: true` is supplied by the reviewing admin.
 */
export async function POST(req: Request): Promise<NextResponse> {
  await requireAdmin();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Invalid dispatch request (explicit approval is required before release).",
      },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const listed = await listActivePortfolioDigestSubscriptions(500);
  if (!listed.ok) {
    return NextResponse.json(
      { error: listed.error ?? "Failed to load active subscribers." },
      { status: 503, headers: PRIVATE_HEADERS },
    );
  }

  if (parsed.data.action === "test") {
    const testRequest = parsed.data;
    const sub = listed.subscriptions.find(
      (s) => s.userId === testRequest.userId,
    );
    if (!sub) {
      return NextResponse.json(
        { error: "Subscriber not found in active queue." },
        { status: 404, headers: PRIVATE_HEADERS },
      );
    }
    const [exposures, registerActivity] = await Promise.all([
      hydrateExposures(sub),
      fetchRecentPortfolioRegisterActivity(
        sub.holdings.map((h) => h.symbol),
      ).catch(() => []),
    ]);
    const rendered = renderPortfolioDigestEmail(exposures, {
      recipientName: sub.recipientName ?? null,
      siteUrl: siteConfig.url,
      unsubscribeUrl: unsubscribeUrlFor(sub),
      registerActivity,
    });
    const sent = await sendResendEmail({
      to: parsed.data.testTo,
      subject: `[TEST] ${rendered.subject}`,
      html: rendered.html,
      text: rendered.text,
    });
    if (!sent) {
      return NextResponse.json(
        { error: "Email delivery is currently unavailable. Try again shortly." },
        { status: 503, headers: PRIVATE_HEADERS },
      );
    }
    return NextResponse.json(
      {
        ok: true,
        action: "test",
        sentTo: parsed.data.testTo,
      },
      { status: 200, headers: PRIVATE_HEADERS },
    );
  }

  // Approved graceful release across active opted-in subscribers.
  const filterSet = parsed.data.userIds ? new Set(parsed.data.userIds) : null;
  const targets = listed.subscriptions.filter(
    (s) => s.holdings.length > 0 && (!filterSet || filterSet.has(s.userId)),
  );

  const deliveredUserIds: string[] = [];
  const failures: Array<{ userId: string; error: string }> = [];

  // Best-effort single fetch of the last 14 days of parliamentary register
  // changes across the batch so release dispatch adds at most one lookup.
  const recentRegisterFeed = await fetchRecentRegisterActivityFeed(14).catch(
    () => [],
  );

  for (const sub of targets) {
    try {
      const exposures = await hydrateExposures(sub);
      const unsubUrl = unsubscribeUrlFor(sub);
      const registerActivity = filterRegisterActivityForSymbols(
        recentRegisterFeed,
        sub.holdings.map((h) => h.symbol),
      );
      const rendered = renderPortfolioDigestEmail(exposures, {
        recipientName: sub.recipientName ?? null,
        siteUrl: siteConfig.url,
        unsubscribeUrl: unsubUrl,
        registerActivity,
      });
      const sent = await sendResendEmail({
        to: sub.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      if (sent) {
        deliveredUserIds.push(sub.userId);
      } else {
        failures.push({
          userId: sub.userId,
          error: "Email delivery unavailable",
        });
      }
    } catch (err) {
      failures.push({
        userId: sub.userId,
        error: err instanceof Error ? err.message : "Unexpected error",
      });
    }
  }

  if (deliveredUserIds.length > 0) {
    await markPortfolioDigestSent(deliveredUserIds);
  }

  return NextResponse.json(
    {
      ok: true,
      action: "release",
      attempted: targets.length,
      sent: deliveredUserIds.length,
      failed: failures.length,
      failures: failures.slice(0, 20),
    },
    { status: 200, headers: PRIVATE_HEADERS },
  );
}
