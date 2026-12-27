import { render } from "@testing-library/react";
import { UpliftHeader } from "../header";
import { MEMBER_HINT_SCRIPT } from "../member-hint";

let status = "loading";
jest.mock("next-auth/react", () => ({
  useSession: () => ({
    data: status === "authenticated" ? { user: { id: "u1", name: "Sam" } } : null,
    status,
  }),
}));
jest.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSelectedLayoutSegments: () => [],
  useRouter: () => ({ push: jest.fn(), prefetch: jest.fn() }),
}));
jest.mock("~/@/hooks/use-flag", () => ({ useFlag: () => false }));
jest.mock("~/@/components/ui/mode-toggle", () => ({ ModeToggle: () => null }));
jest.mock("~/@/components/ui/user-auth-nav", () => ({ UserAuthNav: () => null }));

/** What a browser does with a new page: guess "signed out", then run the header's own script. */
function open(as: string) {
  document.documentElement.classList.add("anon");
  window.eval(MEMBER_HINT_SCRIPT);
  const guess = document.documentElement.classList.contains("anon") ? "guest" : "wait";
  status = as;
  render(<UpliftHeader />).unmount();
  return guess;
}

test("a member's next page holds the sign-in links back, and a visitor's never does", () => {
  expect(open("unauthenticated")).toBe("guest");
  expect(open("authenticated")).toBe("guest");
  expect(open("authenticated")).toBe("wait");
  // Signed out since: held back once, then as any visitor.
  expect(open("unauthenticated")).toBe("wait");
  expect(open("unauthenticated")).toBe("guest");
});
