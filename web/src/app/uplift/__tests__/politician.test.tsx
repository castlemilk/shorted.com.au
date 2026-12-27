/**
 * @jest-environment jsdom
 */
import { NotFoundError } from "~/app/actions/withRetry";

/** One failed read made a member's page "not found", and it was kept that way for a day. */
const mockRead = jest.fn();
jest.mock("~/app/actions/getPoliticians", () => ({ getPoliticianOrNotFound: () => mockRead() as unknown }));
jest.mock("~/app/actions/getPoliticianExplorerProfile", () => ({ getPoliticianExplorerProfile: jest.fn() }));
jest.mock("~/app/actions/getDistinctiveHoldings", () => ({ getDistinctiveHoldings: jest.fn() }));
jest.mock("~/app/actions/getPoliticianFunding", () => ({ getPoliticianFunding: jest.fn() }));
jest.mock("~/server/parliament-v2", () => ({ fetchPoliticianAppointments: () => Promise.resolve([]) }));
jest.mock("~/app/politicians/[slug]/page", () => ({ generateMetadata: jest.fn() }));
jest.mock("next/navigation", () => ({
  ...jest.requireActual<object>("next/navigation"),
  notFound: () => {
    throw new Error("404");
  },
}));

const open = async () => {
  const { default: Page } = await import("../(pages)/politicians/[slug]/page");
  return Page({ params: Promise.resolve({ slug: "alex-sample" }) });
};

test("a read that failed is a failed page, which keeps the last good one", async () => {
  mockRead.mockResolvedValue(undefined);
  await expect(open()).rejects.toThrow("did not answer");
});

test("a member the register does not know is not found", async () => {
  mockRead.mockRejectedValue(new NotFoundError());
  await expect(open()).rejects.toThrow("404");
});
