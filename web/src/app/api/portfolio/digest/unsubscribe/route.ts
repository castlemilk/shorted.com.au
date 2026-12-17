import { type NextRequest, NextResponse } from "next/server";
import { unsubscribePortfolioDigestByToken } from "~/server/portfolio-digest-store";

export const dynamic = "force-dynamic";

/**
 * RFC 8058 one-click unsubscribe target for weekly portfolio digest emails.
 * Returns bare 200 without redirecting so mail clients confirm opt-out cleanly.
 */
export async function POST(req: NextRequest): Promise<Response> {
  const token = req.nextUrl.searchParams.get("t")?.trim() ?? "";
  if (token.length >= 16 && token.length <= 128) {
    await unsubscribePortfolioDigestByToken(token);
  }
  return new Response(null, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}

/** Browser link opt-out target from the portfolio digest email footer. */
export async function GET(req: NextRequest): Promise<Response> {
  const token = req.nextUrl.searchParams.get("t")?.trim() ?? "";
  let unsubscribed = false;
  if (token.length >= 16 && token.length <= 128) {
    const res = await unsubscribePortfolioDigestByToken(token);
    unsubscribed = res.ok && res.unsubscribed;
  }

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Portfolio Digest Preferences | Shorted</title>
</head>
<body style="margin:0;padding:40px 16px;background:#0a0b0d;color:#e5e7eb;font-family:system-ui,-apple-system,sans-serif;">
  <main style="max-width:460px;margin:0 auto;padding:28px;border:1px solid #23272f;border-radius:10px;background:#111317;">
    <h1 style="margin:0 0 12px;font-size:20px;color:#ffffff;">${
      unsubscribed
        ? "Unsubscribed from Weekly Portfolio Digest"
        : "Portfolio Digest Preference Updated"
    }</h1>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#9ca3af;">${
      unsubscribed
        ? "You will no longer receive weekly personalised portfolio short-exposure emails from Shorted. You can re-enable them any time from your portfolio page."
        : "This unsubscribe link is invalid or was already used. You can manage your weekly digest preference any time on your portfolio page."
    }</p>
    <a href="/portfolio" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#10b981;color:#05140e;font-weight:600;font-size:13px;text-decoration:none;">Return to Portfolio</a>
  </main>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
