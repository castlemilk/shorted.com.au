import { NextResponse } from "next/server";
import { getSubscriptionStatus } from "~/app/actions/subscription";

export const dynamic = "force-dynamic";

export async function GET() {
  const info = await getSubscriptionStatus();
  return NextResponse.json(
    {
      isPremium: info.isPremium,
      tier: info.tier,
      lookupFailed: Boolean(info.lookupFailed),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
