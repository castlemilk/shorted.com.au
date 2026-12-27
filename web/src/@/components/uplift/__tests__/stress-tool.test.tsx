import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { StressTool } from "../tools/stress-tool";

jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/", useRouter: () => ({}) }));
jest.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }));

// With no figures from ASIC every holding counted as 0% short, and the list as "low risk".
test("a list is never called low risk because ASIC's figures did not load", () => {
  render(<StressTool references={[]} asOf={null} />);
  expect(screen.getByText(/ASIC’s figures did not load/)).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/low risk|0\.00%|Outside the hundred/);
});

test("with the figures it answers", () => {
  render(<StressTool references={[{ code: "PLS", name: "Pilbara Minerals", shortPct: 14.6 }]} asOf="2026-12-11" />);
  expect(document.body.textContent).toMatch(/risk from crowded shorts/);
});
