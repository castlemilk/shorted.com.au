import { expect, test } from "@playwright/test";

const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
const stripeProPriceId =
  process.env.STRIPE_PRO_PRICE_ID?.trim() ??
  process.env.STRIPE_PREMIUM_PRICE_ID?.trim() ??
  "";

const missingStripeEnv: string[] = [];
if (!stripeSecretKey) {
  missingStripeEnv.push("STRIPE_SECRET_KEY");
}
if (!stripeProPriceId) {
  missingStripeEnv.push("STRIPE_PRO_PRICE_ID (or STRIPE_PREMIUM_PRICE_ID)");
}

const testEmail = process.env.E2E_TEST_EMAIL ?? "e2e-test@shorted.com.au";
const testPassword = process.env.E2E_TEST_PASSWORD ?? "E2ETestPassword123!";

test.describe("stripe test-mode checkout smoke", () => {
  test.skip(
    missingStripeEnv.length > 0,
    `missing required env vars for Stripe test-mode bench: ${missingStripeEnv.join(", ")}`,
  );

  test("authenticated user can start checkout and reach Stripe Checkout", async ({
    page,
  }) => {
    await page.goto("/signin?callbackUrl=%2Fpricing");
    // A freshly rendered form is visible before its React handler hydrates.
    // Exercise the password toggle before entering any credentials.
    const passwordToggle = page.getByRole("button", {
      name: /^(show|hide) password$/i,
    });
    await expect(async () => {
      if ((await passwordToggle.getAttribute("aria-pressed")) === "true") return;
      await passwordToggle.click();
      await expect(passwordToggle).toHaveAttribute("aria-pressed", "true", {
        timeout: 500,
      });
    }).toPass({ timeout: 30_000 });
    await passwordToggle.click();

    await page.locator("#email").fill(testEmail);
    await page.locator("#password").fill(testPassword);

    const signInButton = page
      .locator("form")
      .filter({ hasText: "Password" })
      .getByRole("button", { name: "Sign in" });
    await signInButton.click();

    const signInError = page.locator("form .text-destructive");
    if (await signInError.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const errorText = (await signInError.textContent())?.trim() || "unknown sign-in error";
      throw new Error(`E2E sign-in failed: ${errorText}`);
    }

    await expect(page).toHaveURL(/\/pricing$/, { timeout: 30_000 });

    const upgradeButton = page.getByRole("button", {
      name: /upgrade to premium/i,
    });
    await expect(upgradeButton).toBeVisible({ timeout: 15_000 });

    const checkoutResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/stripe/checkout") &&
        response.request().method() === "POST",
      { timeout: 30_000 },
    );

    await upgradeButton.click();
    const checkoutResponse = await checkoutResponsePromise;
    if (!checkoutResponse.ok()) {
      throw new Error(
        `Stripe checkout API failed with status ${checkoutResponse.status()} (${checkoutResponse.url()})`,
      );
    }

    await page.waitForURL(
      (url) =>
        url.origin === "https://checkout.stripe.com" &&
        url.pathname.split("/").some((segment) => segment.startsWith("cs_test_")),
      { waitUntil: "domcontentloaded", timeout: 45_000 },
    );
  });
});
