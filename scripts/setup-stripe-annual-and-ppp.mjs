#!/usr/bin/env node
/**
 * Idempotent Stripe setup for Shorted Annual Pricing & Regional PPP Promo Code.
 *
 * Provisions (or reuses by lookup_key / coupon id):
 *  - Premium Annual Price:     A$36/year  (3600 cents AUD, interval=year, lookup_key=shorted_premium_annual_aud)
 *  - API Access Annual Price:  A$180/year (18000 cents AUD, interval=year, lookup_key=shorted_api_access_annual_aud)
 *  - Regional PPP Coupon:      shorted_ppp_40 (40% off forever) + Promotion Code GLOBAL40
 *
 * Usage:
 *   STRIPE_SECRET_KEY=sk_live_... \
 *   STRIPE_PREMIUM_PRICE_ID=price_... \
 *   STRIPE_API_ACCESS_PRICE_ID=price_... \
 *   node scripts/setup-stripe-annual-and-ppp.mjs [--sync-env]
 *
 * Never echoes STRIPE_SECRET_KEY. With `--sync-env`, writes
 * STRIPE_PREMIUM_ANNUAL_PRICE_ID and STRIPE_API_ACCESS_ANNUAL_PRICE_ID into
 * Vercel (production) and Cuttlefish (--project shorted).
 */

import { execFileSync } from "node:child_process";

const STRIPE_API = "https://api.stripe.com/v1";
const secretKey = (process.env.STRIPE_SECRET_KEY ?? "").trim();
if (!secretKey) {
  console.error("Missing STRIPE_SECRET_KEY in environment.");
  process.exit(1);
}

const syncEnv = process.argv.includes("--sync-env");
const isLive = secretKey.startsWith("sk_live_");
console.log(`Stripe mode: ${isLive ? "LIVE" : "TEST"}`);

async function stripeReq(method, path, form) {
  const headers = {
    Authorization: `Bearer ${secretKey}`,
  };
  let body;
  if (form) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(form).toString();
  }
  const res = await fetch(`${STRIPE_API}${path}`, { method, headers, body });
  const json = await res.json();
  if (!res.ok) {
    const err = new Error(
      `Stripe ${method} ${path} failed (${res.status}): ${json?.error?.message ?? "unknown"}`,
    );
    err.status = res.status;
    err.code = json?.error?.code;
    throw err;
  }
  return json;
}

async function resolveProductForTier({
  label,
  monthlyPriceId,
  fallbackProductName,
}) {
  if (monthlyPriceId) {
    try {
      const monthly = await stripeReq("GET", `/prices/${monthlyPriceId}`);
      if (monthly?.product) {
        return typeof monthly.product === "string"
          ? monthly.product
          : monthly.product.id;
      }
    } catch (err) {
      console.warn(
        `Could not read monthly price ${monthlyPriceId} for ${label}: ${err.message}`,
      );
    }
  }
  const existing = await stripeReq("GET", "/products?active=true&limit=100");
  const match = (existing.data ?? []).find(
    (p) => p.name?.toLowerCase() === fallbackProductName.toLowerCase(),
  );
  if (match) return match.id;

  const created = await stripeReq("POST", "/products", {
    name: fallbackProductName,
  });
  return created.id;
}

async function ensureAnnualPrice({
  label,
  productId,
  unitAmount,
  lookupKey,
  nickname,
}) {
  const found = await stripeReq(
    "GET",
    `/prices?lookup_keys[]=${encodeURIComponent(lookupKey)}&active=true&limit=10`,
  );
  const exact = (found.data ?? []).find(
    (p) =>
      p.active &&
      p.currency === "aud" &&
      p.unit_amount === unitAmount &&
      p.recurring?.interval === "year",
  );
  if (exact) {
    console.log(`[reused] ${label}: ${exact.id} (${unitAmount / 100} AUD/year)`);
    return exact.id;
  }

  const created = await stripeReq("POST", "/prices", {
    product: productId,
    currency: "aud",
    unit_amount: String(unitAmount),
    "recurring[interval]": "year",
    lookup_key: lookupKey,
    nickname,
  });
  console.log(`[created] ${label}: ${created.id} (${unitAmount / 100} AUD/year)`);
  return created.id;
}

async function ensurePppPromo() {
  const couponId = "shorted_ppp_40";
  let coupon;
  try {
    coupon = await stripeReq("GET", `/coupons/${couponId}`);
    console.log(`[reused] PPP coupon: ${coupon.id} (${coupon.percent_off}% off)`);
  } catch (err) {
    if (err.status !== 404) throw err;
    coupon = await stripeReq("POST", "/coupons", {
      id: couponId,
      percent_off: "40",
      duration: "forever",
      name: "Shorted Regional PPP (40% off)",
    });
    console.log(`[created] PPP coupon: ${coupon.id} (40% off)`);
  }

  const promos = await stripeReq(
    "GET",
    `/promotion_codes?code=GLOBAL40&active=true&limit=5`,
  );
  const existingPromo = (promos.data ?? []).find(
    (p) => p.code?.toUpperCase() === "GLOBAL40" && p.active,
  );
  if (existingPromo) {
    console.log(`[reused] Promotion code: ${existingPromo.code} (${existingPromo.id})`);
    return existingPromo.id;
  }

  let createdPromo;
  try {
    createdPromo = await stripeReq("POST", "/promotion_codes", {
      "promotion[type]": "coupon",
      "promotion[coupon]": coupon.id,
      code: "GLOBAL40",
      active: "true",
    });
  } catch (err) {
    if (err.status !== 400) throw err;
    createdPromo = await stripeReq("POST", "/promotion_codes", {
      coupon: coupon.id,
      code: "GLOBAL40",
      active: "true",
    });
  }
  console.log(`[created] Promotion code: ${createdPromo.code} (${createdPromo.id})`);
  return createdPromo.id;
}

function setVercelEnv(name, value) {
  try {
    execFileSync("vercel", ["env", "rm", name, "production", "-y"], {
      cwd: "web",
      stdio: "ignore",
    });
  } catch {
    // Env var may not exist yet
  }
  execFileSync("vercel", ["env", "add", name, "production"], {
    cwd: "web",
    input: `${value}\n`,
    stdio: ["pipe", "inherit", "inherit"],
  });
}

function setCuttleSecret(name, value) {
  execFileSync("cuttle", ["secrets", "set", name, "--project", "shorted"], {
    input: `${value}\n`,
    stdio: ["pipe", "inherit", "inherit"],
  });
}

async function main() {
  const premiumMonthly =
    process.env.STRIPE_PREMIUM_PRICE_ID || process.env.STRIPE_PRO_PRICE_ID;
  const apiMonthly = process.env.STRIPE_API_ACCESS_PRICE_ID;

  const premiumProduct = await resolveProductForTier({
    label: "Premium",
    monthlyPriceId: premiumMonthly,
    fallbackProductName: "Shorted Premium",
  });
  const apiProduct = await resolveProductForTier({
    label: "API Access",
    monthlyPriceId: apiMonthly,
    fallbackProductName: "Shorted API Access",
  });

  const premiumAnnualId = await ensureAnnualPrice({
    label: "STRIPE_PREMIUM_ANNUAL_PRICE_ID",
    productId: premiumProduct,
    unitAmount: 3600,
    lookupKey: "shorted_premium_annual_aud",
    nickname: "Shorted Premium Annual (A$36/yr - A$3/mo)",
  });

  const apiAnnualId = await ensureAnnualPrice({
    label: "STRIPE_API_ACCESS_ANNUAL_PRICE_ID",
    productId: apiProduct,
    unitAmount: 18000,
    lookupKey: "shorted_api_access_annual_aud",
    nickname: "Shorted API Access Annual (A$180/yr - A$15/mo)",
  });

  await ensurePppPromo();

  console.log("\nExported env vars:");
  console.log(`STRIPE_PREMIUM_ANNUAL_PRICE_ID=${premiumAnnualId}`);
  console.log(`STRIPE_API_ACCESS_ANNUAL_PRICE_ID=${apiAnnualId}`);

  if (syncEnv) {
    if (!isLive) {
      console.error("Refusing --sync-env with a non-live Stripe key.");
      process.exit(1);
    }
    console.log("\nSyncing to Vercel (production) & Cuttlefish (--project shorted)...");
    setVercelEnv("STRIPE_PREMIUM_ANNUAL_PRICE_ID", premiumAnnualId);
    setVercelEnv("STRIPE_API_ACCESS_ANNUAL_PRICE_ID", apiAnnualId);
    setCuttleSecret("STRIPE_PREMIUM_ANNUAL_PRICE_ID", premiumAnnualId);
    setCuttleSecret("STRIPE_API_ACCESS_ANNUAL_PRICE_ID", apiAnnualId);
    console.log("Synced successfully.");
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
