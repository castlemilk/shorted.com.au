import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PasswordResetError, requestPasswordReset } from "@/lib/password-reset";
import { SignInForm as NewSignIn } from "~/@/components/uplift/accounts/sign-in-form";
import SignInPage from "../page";

let mockParams = new URLSearchParams();
let mockStatus = "unauthenticated";
const mockRouter = { replace: jest.fn(), refresh: jest.fn() };
jest.mock("next/navigation", () => ({
  useSearchParams: () => mockParams,
  useRouter: () => mockRouter,
}));
jest.mock("next-auth/react", () => ({
  getProviders: jest.fn(async () => ({ credentials: {} })),
  signIn: jest.fn(),
  useSession: () => ({ data: null, status: mockStatus }),
}));
jest.mock("@/hooks/use-auth-preconnect", () => ({ useAuthPreconnect: jest.fn() }));
jest.mock("@/lib/firebase-client", () => ({ auth: { currentUser: null } }));
jest.mock("firebase/auth", () => ({ signInWithEmailAndPassword: jest.fn() }));
jest.mock("@/lib/firebase-sign-in", () => ({
  restoreFirebaseUser: () => Promise.resolve(null),
  signInWithGoogle: jest.fn(),
}));
jest.mock("@/lib/auth-session", () => ({ clearFirebaseSession: jest.fn() }));
jest.mock("@/lib/password-reset", () => ({
  ...jest.requireActual("@/lib/password-reset"),
  requestPasswordReset: jest.fn(),
}));

const request = jest.mocked(requestPasswordReset);

describe.each([
  ["today's look", SignInPage],
  ["the new look", NewSignIn],
])("resetting a password in %s", (_, Page) => {
  const show = async () => {
    let page!: ReturnType<typeof render>;
    await act(async () => {
      page = render(<Page />);
      await Promise.resolve();
    });
    return page;
  };
  const ask = (address: string) => {
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: address } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
  };

  beforeEach(() => {
    localStorage.clear();
    mockStatus = "unauthenticated";
    mockRouter.replace.mockClear();
    request.mockReset().mockResolvedValue(undefined);
    mockParams = new URLSearchParams({ callbackUrl: "/portfolio" });
  });

  it("opens from the sign-in form with the address typed there, and goes back to it", async () => {
    const { rerender } = await show();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.com" } });
    const forgot = screen.getByRole("link", { name: "Forgot password?" });
    expect(forgot).toHaveAttribute("href", "/signin?callbackUrl=%2Fportfolio&reset=1");

    mockParams = new URLSearchParams("callbackUrl=%2Fportfolio&reset=1");
    rerender(<Page />);
    expect(screen.getByLabelText("Email")).toHaveValue("a@example.com");
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute(
      "href",
      "/signin?callbackUrl=%2Fportfolio",
    );

    mockParams = new URLSearchParams("callbackUrl=%2Fportfolio");
    rerender(<Page />);
    expect(screen.getByLabelText("Email")).toHaveFocus();
  });

  it("promises nothing about whether the address has an account, and moves focus to the answer", async () => {
    mockParams = new URLSearchParams("reset=1");
    await show();
    ask("a@example.com");
    const answer = await screen.findByRole("status");
    expect(request).toHaveBeenCalledWith("a@example.com");
    expect(answer).toHaveTextContent("If a@example.com has a Shorted account");
    expect(answer).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Send another email" }));
    expect(screen.getByLabelText("Email")).toHaveValue("a@example.com");
    expect(screen.getByLabelText("Email")).toHaveFocus();
  });

  it("stays open for someone signed in, who may still want a new password", async () => {
    mockStatus = "authenticated";
    mockParams = new URLSearchParams("reset=1");
    await show();
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeInTheDocument();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("sends one request however often the button is pressed", async () => {
    let finish!: () => void;
    request.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    mockParams = new URLSearchParams("reset=1");
    await show();
    ask("a@example.com");
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });

  it("keeps the form and the address when the request fails", async () => {
    request.mockRejectedValue(new PasswordResetError("Check your connection, then try again."));
    mockParams = new URLSearchParams("reset=1");
    await show();
    ask("a@example.com");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Check your connection"));
    expect(screen.getByLabelText("Email")).toHaveValue("a@example.com");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
