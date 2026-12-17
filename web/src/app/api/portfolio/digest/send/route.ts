import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { renderPortfolioDigestEmail } from "~/@/lib/portfolio/portfolio-digest-email";
import { checkPortfolioDigestRateLimit } from "~/@/lib/portfolio/portfolio-digest-rate-limit";
import { sendResendEmail } from "~/@/lib/resend-email";
import { fetchRecentPortfolioRegisterActivity } from "~/server/portfolio-register-activity";

const holdingSchema = z.object({
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/),
  shares: z.number().finite().nonnegative().max(1_000_000_000),
  marketValue: z.number().finite().nonnegative().nullable(),
  shortPct: z.number().finite().min(0).max(100).nullable(),
  change30dPp: z.number().finite().min(-100).max(100).nullable(),
  asOfDate: z.string().max(32).nullable(),
});

const requestSchema = z.object({
  exposures: z.array(holdingSchema).min(1).max(50),
});

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  const recipientEmail = session?.user?.email?.trim();
  const userId = session?.user?.id ?? recipientEmail;

  if (!recipientEmail || !userId) {
    return NextResponse.json(
      { error: "Sign in to email your portfolio short-exposure brief." },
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

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide at least one valid ASX holding to render a digest." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  if (!checkPortfolioDigestRateLimit(userId)) {
    return NextResponse.json(
      { error: "Rate limit reached — please wait a few minutes before sending another digest." },
      { status: 429, headers: { ...PRIVATE_HEADERS, "Retry-After": "600" } },
    );
  }

  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://shorted.com.au"
  ).replace(/\/+$/, "");

  const registerActivity = await fetchRecentPortfolioRegisterActivity(
    parsed.data.exposures.map((e) => e.symbol),
  ).catch(() => []);

  const rendered = renderPortfolioDigestEmail(parsed.data.exposures, {
    siteUrl,
    recipientName: session?.user?.name ?? null,
    unsubscribeUrl: `${siteUrl}/alerts?tab=digest`,
    registerActivity,
  });

  const sent = await sendResendEmail({
    to: recipientEmail,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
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
      sentTo: recipientEmail,
      subject: rendered.subject,
      byteLength: rendered.byteLength,
    },
    { status: 200, headers: PRIVATE_HEADERS },
  );
}
