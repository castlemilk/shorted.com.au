import { revalidatePath } from "next/cache";
import { revalidateUpliftTwin } from "../revalidate";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

describe("revalidateUpliftTwin", () => {
  beforeEach(() => jest.clearAllMocks());

  // Page-typed: a plain path expires everything beneath it on Vercel.
  it("expires the uplift home page alone when the home page is expired", () => {
    revalidateUpliftTwin("/");
    expect(jest.mocked(revalidatePath).mock.calls).toEqual([["/uplift", "page"]]);
  });

  it("does nothing for a page with no uplift version", () => {
    revalidateUpliftTwin("/about");
    revalidateUpliftTwin("/reports/weekly/[slug]");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
