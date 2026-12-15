import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { isAnnualBillingConfigured } from "~/lib/stripe-plans";
import { resolveGeoPricing } from "~/@/lib/pricing/geo-pricing";

export const dynamic = "force-dynamic";

/**
 * Lightweight, zero-DB pricing runtime context:
 * - reports which tiers have annual Stripe Price IDs configured (fail-closed)
 * - resolves optional geo currency hint + PPP promo offer from `cf-ipcountry`
 */
export function GET(request: NextRequest) {
  const countryHeader =
    request.headers.get("cf-ipcountry") ??
    request.headers.get("x-vercel-ip-country");
  const geo = resolveGeoPricing(countryHeader);

  return NextResponse.json(
    {
      annualAvailable: {
        premium: isAnnualBillingConfigured("premium"),
        apiAccess: isAnnualBillingConfigured("api_access"),
      },
      countryCode: geo.countryCode,
      localCurrency: geo.localCurrency,
      pppOffer: geo.pppOffer,
    },
    {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    },
  );
}
