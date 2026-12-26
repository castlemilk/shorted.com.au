/** @jest-environment node */
import { auth } from "@/auth";
import { GET } from "~/app/api/flags/route";
import { browserFlagKeys, browserFlagsOn } from "../browser";
import type { FlaggrFlag } from "../evaluate";
import { isFlagOnForMember } from "../member";
import type { FlagDefinition } from "../registry";
import { flaggrIsConfigured, flagSnapshot } from "../snapshot";
import { flagReport } from "../status";

jest.mock("../snapshot", () => ({
  flagSnapshot: jest.fn(),
  flaggrIsConfigured: jest.fn(() => true),
  sayOnce: jest.fn(),
}));

const member = { userId: "u1", email: "ben@example.com" };
const forBen = (key: string): FlaggrFlag => ({
  key,
  enabled: true,
  defaultValue: false,
  targeting: [
    { conditions: [{ property: "email", operator: "equals", value: "ben@example.com" }], value: true },
  ],
});
const answers = (...flags: FlaggrFlag[]) =>
  jest.mocked(flagSnapshot).mockResolvedValue(new Map(flags.map((flag) => [flag.key, flag])));
const signedInAs = (user: { id: string; email: string } | null) =>
  (auth as unknown as jest.Mock).mockResolvedValue(user && { user });

beforeEach(() => {
  jest.mocked(flagSnapshot).mockReset().mockResolvedValue(null);
  jest.mocked(flaggrIsConfigured).mockReturnValue(true);
  (auth as unknown as jest.Mock).mockReset();
});

describe("isFlagOnForMember", () => {
  it("answers for whoever is signed in", async () => {
    answers(forBen("web-ui-uplift"));
    signedInAs({ id: "u1", email: "Ben@Example.com" });
    expect(await isFlagOnForMember("web-ui-uplift")).toBe(true);
    signedInAs({ id: "u2", email: "someone@example.com" });
    expect(await isFlagOnForMember("web-ui-uplift")).toBe(false);
    signedInAs(null);
    expect(await isFlagOnForMember("web-ui-uplift")).toBe(false);
  });
});

describe("the flags a browser may ask for", () => {
  const release: FlagDefinition = {
    kind: "release",
    surfaces: ["web"],
    purpose: "A test.",
    added: "2026-12-24",
    reviewBy: "2027-03-01",
    retire: "Delete it.",
    fallback: false,
  };

  it("are only the ones marked for it", () => {
    expect(browserFlagKeys({ one: { ...release, inBrowser: true }, two: release })).toEqual(["one"]);
  });

  it("names the ones that are on, and no other", async () => {
    answers(forBen("one"), forBen("secret"));
    expect(await browserFlagsOn(["one", "two"], member)).toEqual(["one"]);
    expect(await browserFlagsOn(["one", "two"], {})).toEqual([]);
  });

  it("are all off when Flaggr does not answer", async () => {
    expect(await browserFlagsOn(["one", "politician-interests"], member)).toEqual([]);
  });

  it("are answered for whoever asks, and never stored", async () => {
    signedInAs(null);
    const asked = async () => {
      const response = await GET();
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      return response.json() as Promise<unknown>;
    };
    expect(await asked()).toEqual({ on: [], flaggr: "no answer" });
    answers({ key: "politician-interests", enabled: true, defaultValue: false, targeting: [{ value: true }] });
    expect(await asked()).toEqual({ on: ["politician-interests"], flaggr: "answered" });
    answers();
    expect(await asked()).toEqual({ on: [], flaggr: "answered" });
    jest.mocked(flaggrIsConfigured).mockReturnValue(false);
    jest.mocked(flagSnapshot).mockResolvedValue(null);
    expect(await asked()).toEqual({ on: [], flaggr: "not set up" });
  });
});

describe("flagReport", () => {
  const find = async (key: string) =>
    (await flagReport(member)).flags.find((flag) => flag.key === key)?.answer;

  it("gives the answer and the reason for flags of the site and of the edge", async () => {
    answers(forBen("shorted-web-deephost-primary"), { ...forBen("web-ui-uplift"), enabled: false });
    expect(await find("shorted-web-deephost-primary")).toEqual({ value: true, reason: "targeting" });
    expect(await find("web-ui-uplift")).toEqual({ value: false, reason: "disabled" });
    expect(await find("shorts-api-vke-primary")).toEqual({ value: false, reason: "missing" });
  });

  it("leaves a flag that another service asks about unanswered", async () => {
    answers(forBen("chat-model"));
    expect(await find("chat-model")).toBeNull();
  });

  it("says whether Flaggr is set up and answered", async () => {
    expect((await flagReport(member)).flaggr).toBe("no answer");
    answers();
    expect((await flagReport(member)).flaggr).toBe("answered");
    jest.mocked(flagSnapshot).mockResolvedValue(null);
    jest.mocked(flaggrIsConfigured).mockReturnValue(false);
    expect((await flagReport(member)).flaggr).toBe("not set up");
  });
});
