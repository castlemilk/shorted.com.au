/** @jest-environment node */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { NextRequest } from "next/server";
import { auth } from "@/auth";
import { isFlagOn } from "~/@/lib/flags/read";

const mockFlow = jest.fn();
jest.mock("~/app/actions/ownership/getOwnershipFlow", () => ({ getOwnershipFlow: () => mockFlow() as unknown }));
jest.mock("~/@/lib/rate-limit", () => ({
  BROWSER_READ_RATE_LIMIT: {},
  rateLimit: () => Promise.resolve({ success: true }),
}));
jest.mock("@/auth", () => ({ auth: jest.fn() }));
jest.mock("~/@/lib/flags/read", () => ({ isFlagOn: jest.fn() }));

import { GET } from "../route";

const ask = () => GET(new NextRequest("https://shorted.com.au/api/ownership-flow"));
const session = jest.mocked(auth as unknown as () => Promise<unknown>);
const member = { id: "u1", email: "member@example.com" };

beforeEach(() => {
  jest.clearAllMocks();
  mockFlow.mockResolvedValue({ stakes: [] });
  session.mockResolvedValue({ user: member });
  jest.mocked(isFlagOn).mockResolvedValue(true);
});

describe("without the uplift flag", () => {
  const refused = async () => {
    const answer = await ask();
    expect(answer.status).toBe(404);
    expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mockFlow).not.toHaveBeenCalled();
  };

  it.each([
    ["a visitor", null, {}],
    ["a signed-in member", { user: member }, { userId: "u1", email: "member@example.com" }],
  ])("is not found for %s, and reads nothing", async (_, who, visitor) => {
    session.mockResolvedValue(who);
    jest.mocked(isFlagOn).mockResolvedValue(false);
    await refused();
    expect(isFlagOn).toHaveBeenCalledWith("web-ui-uplift", visitor);
  });

  it("is not found when who is asking, or the flag, cannot be read", async () => {
    session.mockRejectedValueOnce(new Error("no session"));
    await refused();
    jest.mocked(isFlagOn).mockRejectedValueOnce(new Error("no flag"));
    await refused();
  });

  it("is used by no page of the current site", () => {
    const users = execFileSync(
      "grep",
      ["-rlE", "--include=*.ts", "--include=*.tsx", "--exclude-dir=__tests__", "ownership-flow[\"/-]|getOwnershipFlow\\b|OwnershipFlowPanel|uplift/flow-chart\"", "."],
      { cwd: path.resolve(__dirname, "../../../.."), encoding: "utf8" },
    );
    const outside = users.split("\n").filter((file) => file && !/\/uplift[/-]/.test(file));
    expect(outside.sort()).toEqual(["./app/actions/ownership/getOwnershipFlow.ts", "./app/api/ownership-flow/route.ts"]);
  });
});

describe("with the uplift flag", () => {
  it("answers with the stakes, for the member's own browser to hold", async () => {
    const answer = await ask();
    expect(answer.status).toBe(200);
    expect(answer.headers.get("Cache-Control")).toBe("private, max-age=300");
    expect(answer.headers.get("Cloudflare-CDN-Cache-Control")).toBe("no-store");
  });

  it("says so when the read fails, and nothing holds that", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockFlow.mockRejectedValue(new Error("down"));
    const answer = await ask();
    expect(answer.status).toBe(502);
    expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
  });
});
