/** @jest-environment node */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { NextRequest } from "next/server";
import { auth } from "@/auth";
import { isFlagOn } from "~/@/lib/flags/read";

const mockGlobe = jest.fn();
jest.mock("~/app/actions/industry/getIndustryGlobe", () => ({
  getIndustryGlobe: () => mockGlobe() as unknown,
}));
jest.mock("~/@/lib/rate-limit", () => ({
  BROWSER_READ_RATE_LIMIT: {},
  rateLimit: () => Promise.resolve({ success: true }),
}));
jest.mock("@/auth", () => ({ auth: jest.fn() }));
jest.mock("~/@/lib/flags/read", () => ({ isFlagOn: jest.fn() }));

import { GET } from "../route";

const ask = () =>
  GET(new NextRequest("https://shorted.com.au/api/industry-globe"));
const member = { id: "u1", email: "member@example.com" };

beforeEach(() => {
  jest.clearAllMocks();
  mockGlobe.mockResolvedValue({ companies: [] });
  jest
    .mocked(auth as unknown as () => Promise<unknown>)
    .mockResolvedValue({ user: member });
  jest.mocked(isFlagOn).mockResolvedValue(true);
});

describe("without the uplift flag", () => {
  const refused = async () => {
    const answer = await ask();
    expect(answer.status).toBe(404);
    expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mockGlobe).not.toHaveBeenCalled();
  };

  it.each([
    ["a visitor", null, {}],
    [
      "a signed-in member",
      { user: member },
      { userId: "u1", email: "member@example.com" },
    ],
  ])("is not found for %s, and reads nothing", async (_, session, visitor) => {
    jest
      .mocked(auth as unknown as () => Promise<unknown>)
      .mockResolvedValue(session);
    jest.mocked(isFlagOn).mockResolvedValue(false);
    await refused();
    expect(isFlagOn).toHaveBeenCalledWith("web-ui-uplift", visitor);
  });

  it("is not found when who is asking cannot be read", async () => {
    jest
      .mocked(auth as unknown as () => Promise<unknown>)
      .mockRejectedValue(new Error("no session"));
    await refused();
  });

  it("leaves every other page without the globe", () => {
    const src = path.resolve(__dirname, "../../../..");
    const users = execFileSync(
      "grep",
      [
        "-rlE",
        "--include=*.ts",
        "--include=*.tsx",
        "--exclude-dir=__tests__",
        "industry-globe|getIndustryGlobe|globe-(pack|view)",
        ".",
      ],
      { cwd: src, encoding: "utf8" },
    );
    const outside = users
      .split("\n")
      .filter(
        (file) =>
          file &&
          !/\/uplift[/-]/.test(file) &&
          !file.startsWith("./app/api/industry-globe/"),
      );
    expect(outside).toEqual(["./app/actions/industry/getIndustryGlobe.ts"]);
  });
});

describe("with the uplift flag", () => {
  it("answers with the globe, for the member's own browser to hold", async () => {
    const answer = await ask();
    expect(answer.status).toBe(200);
    expect(answer.headers.get("Cache-Control")).toBe("private, max-age=300");
    expect(answer.headers.get("Cloudflare-CDN-Cache-Control")).toBe("no-store");
  });

  it("says so when the read fails, and nothing holds that", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockGlobe.mockRejectedValue(new Error("down"));
    const answer = await ask();
    expect(answer.status).toBe(502);
    expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
  });
});
