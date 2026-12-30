import { billingProblem, checkoutProblem } from "../billing-problem";

// Someone who already paid was shown "checkout_refused", the server's own code.
test("a refused checkout is told in the sentence that came with it", () => {
  expect(checkoutProblem(409, { error: "checkout_refused", message: "Sign in with the account you subscribed with." })).toBe(
    "Sign in with the account you subscribed with.",
  );
});

test.each(["Premium pricing is not configured", "subscription_lookup_failed", ""])(
  "a checkout that failed with %p says that nothing was charged, and keeps the server's words out",
  (error) => {
    const said = checkoutProblem(500, { error });
    expect(said).toMatch(/nothing was charged/);
    if (error) expect(said).not.toContain(error);
  },
);

test("a billing page that did not open says that the plan is as it was", () => {
  expect(billingProblem("Failed to create portal session", "billing")).toMatch(/plan has not changed/);
  expect(billingProblem("No subscription found", "billing")).toMatch(/no subscription on this account/);
});
