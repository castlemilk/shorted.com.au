import { render, screen } from "@testing-library/react";
import { flagReport } from "~/@/lib/flags/status";
import { FLAGS } from "~/@/lib/flags/registry";
import { requireAdmin } from "~/server/admin";
import AdminFlagsPage from "../page";

jest.mock("~/server/admin", () => ({ requireAdmin: jest.fn() }));
jest.mock("~/@/lib/flags/status", () => ({ flagReport: jest.fn() }));

describe("/admin/flags", () => {
  const env = { ...process.env };
  const report = (flaggr: string, answer: unknown) =>
    (flagReport as jest.Mock).mockResolvedValue({
      flaggr,
      flags: [
        { key: "web-ui-uplift", flag: FLAGS["web-ui-uplift"], answer },
        { key: "chat-model", flag: FLAGS["chat-model"], answer: null },
      ],
    });

  beforeEach(() => {
    (requireAdmin as jest.Mock).mockResolvedValue({ email: "ben@example.com", userId: "u1" });
    (flagReport as jest.Mock).mockReset();
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it("asks for an admin before it asks for anything else", async () => {
    (requireAdmin as jest.Mock).mockRejectedValue(new Error("redirected"));
    await expect(AdminFlagsPage()).rejects.toThrow("redirected");
    expect(flagReport).not.toHaveBeenCalled();
  });

  it("says what each flag answers, why, and which server drew the page", async () => {
    delete process.env.VERCEL;
    process.env.SHORTED_BUILD_COMMIT = "abc1234";
    report("answered", { value: true, reason: "targeting" });
    render(await AdminFlagsPage());
    expect(flagReport).toHaveBeenCalledWith({ email: "ben@example.com", userId: "u1" });
    expect(screen.getByText("a container, not Vercel, release abc1234")).toBeInTheDocument();
    expect(screen.getByText("On for you")).toBeInTheDocument();
    expect(screen.getByText("A rule matches you.")).toBeInTheDocument();
    expect(screen.getByText("Not answered here. Read by the chat service.")).toBeInTheDocument();
  });

  it("names the settings that are missing", async () => {
    process.env.VERCEL = "1";
    report("not set up", null);
    render(await AdminFlagsPage());
    expect(screen.getByText(/^Vercel, release/)).toBeInTheDocument();
    expect(screen.getByText(/FLAGGR_API_KEY or FLAGGR_SERVICE_ID is not set/)).toBeInTheDocument();
    expect(screen.queryByText(/for you$/)).not.toBeInTheDocument();
  });
});
