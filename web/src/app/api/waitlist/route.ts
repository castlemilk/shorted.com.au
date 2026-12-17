import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { sendResendEmail } from "~/@/lib/operator-notify";
import { isWaitlistRateLimited } from "./rate-limit";

const ALLOWED_FEATURES: Record<string, string> = {
  "t1-short-flow": "ASX T+1 Daily Gross Short Sales (Early Short-Flow)",
};

const EMAIL_RE = /^[^\s@<>()[\]\\,;:\s"]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,63}$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_NOTE_LENGTH = 300;

function extractClientIp(req: NextRequest): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff) return xff;
  return "unknown";
}

function sanitizeSingleLine(value: string, maxLen: number): string {
  return value.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
}

export async function POST(req: NextRequest) {
  const ip = extractClientIp(req);
  if (isWaitlistRateLimited(ip)) {
    return NextResponse.json(
      { ok: false, error: "Too many requests. Please try again in a few minutes." },
      { status: 429, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { ok: false, error: "Invalid request payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const record = body as Record<string, unknown>;

  // Honeypot trap for automated form spammers: return 200 silently without emailing.
  if (typeof record.company === "string" && record.company.trim().length > 0) {
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const featureKey =
    typeof record.feature === "string" ? record.feature.trim() : "";
  const featureLabel = ALLOWED_FEATURES[featureKey];
  if (!featureLabel) {
    return NextResponse.json(
      { ok: false, error: "Unknown waitlist feature." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawEmail = typeof record.email === "string" ? record.email.trim() : "";
  const email = rawEmail.toLowerCase();
  if (
    !email ||
    email.length > MAX_EMAIL_LENGTH ||
    /[\r\n]/.test(email) ||
    !EMAIL_RE.test(email)
  ) {
    return NextResponse.json(
      { ok: false, error: "Please enter a valid email address." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const note =
    typeof record.note === "string"
      ? sanitizeSingleLine(record.note, MAX_NOTE_LENGTH)
      : "";

  const envTo = process.env.RESEND_TO?.trim();
  const to = envTo && envTo.length > 0 ? envTo : "support@shorted.com.au";
  const today = new Date().toISOString().slice(0, 10);

  const lines = [
    `New Shorted feature waitlist signup`,
    ``,
    `Feature: ${featureLabel} (${featureKey})`,
    `Email:   ${email}`,
    note ? `Use case: ${note}` : `Use case: (not provided)`,
    `Date:    ${new Date().toISOString()}`,
  ];

  await sendResendEmail({
    to,
    subject: `[Waitlist] ${featureKey} — ${email}`,
    text: lines.join("\n"),
    idempotencyKey: `waitlist:${featureKey}:${email}:${today}`,
  });

  return NextResponse.json(
    { ok: true, feature: featureKey },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
