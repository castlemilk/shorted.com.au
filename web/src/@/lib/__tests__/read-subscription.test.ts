import { getSubscriptionStatus } from "~/app/actions/subscription";
import { readSubscription } from "../read-subscription";

jest.mock("~/app/actions/subscription", () => ({ getSubscriptionStatus: jest.fn() }));
const read = jest.mocked(getSubscriptionStatus);

beforeEach(() => read.mockReset());

it("reads the plan once for two that ask together, and again later", async () => {
  read.mockImplementation(async () => ({ tier: "premium" }) as never);
  const [banner, page] = await Promise.all([readSubscription("a"), readSubscription("a")]);
  expect(page).toBe(banner);
  expect(read).toHaveBeenCalledTimes(1);
  await readSubscription("a");
  expect(read).toHaveBeenCalledTimes(2);
});

it("never hands one member's plan to another", async () => {
  read.mockImplementation(async () => ({ tier: "premium" }) as never);
  await Promise.all([readSubscription("a"), readSubscription("b")]);
  expect(read).toHaveBeenCalledTimes(2);
});

it("asks again after a read that failed", async () => {
  read.mockRejectedValueOnce(new Error("offline"));
  await expect(readSubscription("a")).rejects.toThrow("offline");
  read.mockImplementation(async () => ({ tier: "free" }) as never);
  await expect(readSubscription("a")).resolves.toEqual({ tier: "free" });
});
