import { sendPasswordResetEmail } from "firebase/auth";

const mockAuth = { auth: { name: "firebase" } as unknown };
jest.mock("../firebase-client", () => ({
  get auth() {
    return mockAuth.auth;
  },
}));
jest.mock("firebase/auth", () => ({ sendPasswordResetEmail: jest.fn() }));

import { requestPasswordReset } from "../password-reset";

const send = jest.mocked(sendPasswordResetEmail);
const refusal = (code: string) => Object.assign(new Error(code), { code });

describe("asking for a password reset", () => {
  const logs = ["log", "warn", "error"] as const;
  beforeEach(() => {
    send.mockReset().mockResolvedValue(undefined);
    mockAuth.auth = { name: "firebase" };
    for (const log of logs) jest.spyOn(console, log).mockImplementation(() => undefined);
  });
  afterEach(() => {
    // An address in a log is an address leaked.
    for (const log of logs) expect(console[log]).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it("asks Firebase to send the link, and to lead back to sign-in", async () => {
    await requestPasswordReset("a@example.com");
    expect(send).toHaveBeenCalledWith(mockAuth.auth, "a@example.com", {
      url: `${window.location.origin}/signin`,
    });
  });

  it.each(["auth/user-not-found", "auth/user-disabled"])(
    "answers %s as it answers a member",
    async (code) => {
      send.mockRejectedValue(refusal(code));
      await expect(requestPasswordReset("nobody@example.com")).resolves.toBeUndefined();
    },
  );

  it("still sends the email when this address may not be linked to", async () => {
    send.mockRejectedValueOnce(refusal("auth/unauthorized-continue-uri"));
    await requestPasswordReset("a@example.com");
    expect(send).toHaveBeenLastCalledWith(mockAuth.auth, "a@example.com");
  });

  it.each([
    ["auth/invalid-email", /valid email/],
    ["auth/too-many-requests", /Too many requests/],
    ["auth/network-request-failed", /Check your connection/],
    ["auth/internal-error", /could not send the email/],
  ])("says what to do about %s", async (code, words) => {
    send.mockRejectedValue(refusal(code));
    await expect(requestPasswordReset("a@example.com")).rejects.toThrow(words);
  });

  it("says so when Firebase did not start", async () => {
    mockAuth.auth = undefined;
    await expect(requestPasswordReset("a@example.com")).rejects.toThrow(/not available/);
    expect(send).not.toHaveBeenCalled();
  });
});
