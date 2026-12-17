import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import {
  getPortfolioDigestSubscription,
  upsertPortfolioDigestSubscription,
} from "~/server/portfolio-digest-store";
import { scheduleServerFunnelEvent } from "~/server/funnel-events";

export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const holdingSchema = z.object({
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/),
  shares: z.number().finite().nonnegative().max(1_000_000_000),
  averagePrice: z.number().finite().nonnegative().max(1_000_000).nullable().optional(),
});

const putSchema = z
  .object({
    enabled: z.boolean(),
    holdings: z.array(holdingSchema).max(50),
  })
  .refine((v) => !v.enabled || v.holdings.length > 0, {
    message: "Add at least one holding before enabling the weekly portfolio digest.",
  });

export async function GET(): Promise<NextResponse> {
  const session = await auth();
  const userId = session?.user?.id ?? session?.user?.email?.trim();
  if (!userId || !session?.user?.email?.trim()) {
    return NextResponse.json(
      { error: "Sign in to view your weekly portfolio digest settings." },
      { status: 401, headers: PRIVATE_HEADERS },
    );
  }

  const res = await getPortfolioDigestSubscription(userId);
  if (!res.ok) {
    return NextResponse.json(
      { error: "Unable to load portfolio digest preferences right now." },
      { status: 503, headers: PRIVATE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      subscribed: res.subscribed,
      holdingsCount: res.subscription?.holdings.length ?? 0,
      lastSentAt: res.subscription?.lastSentAt ?? null,
      updatedAt: res.subscription?.updatedAt ?? null,
    },
    { status: 200, headers: PRIVATE_HEADERS },
  );
}

export async function PUT(req: Request): Promise<NextResponse> {
  const session = await auth();
  const email = session?.user?.email?.trim();
  const userId = session?.user?.id ?? email;
  if (!userId || !email) {
    return NextResponse.json(
      { error: "Sign in to manage your weekly portfolio digest." },
      { status: 401, headers: PRIVATE_HEADERS },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const parsed = putSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Provide a valid enabled flag and 1-50 ASX holdings.",
      },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const saved = await upsertPortfolioDigestSubscription({
    userId,
    email,
    recipientName: session?.user?.name ?? null,
    holdings: parsed.data.holdings,
    enabled: parsed.data.enabled,
  });

  if (!saved.ok) {
    return NextResponse.json(
      { error: "Could not save weekly portfolio digest preferences right now." },
      { status: saved.status >= 400 && saved.status < 500 ? saved.status : 503, headers: PRIVATE_HEADERS },
    );
  }

  if (parsed.data.enabled) {
    scheduleServerFunnelEvent({
      event_name: "digest_subscribe",
      origin: "server",
      surface: "/portfolio",
      source: "portfolio_digest_dialog",
      feature: "portfolio_weekly_digest",
      action: "subscribe",
    });
  }

  return NextResponse.json(
    {
      ok: true,
      subscribed: saved.subscribed,
      email,
      holdingsCount: saved.subscription?.holdings.length ?? parsed.data.holdings.length,
      updatedAt: saved.subscription?.updatedAt ?? null,
    },
    { status: 200, headers: PRIVATE_HEADERS },
  );
}
