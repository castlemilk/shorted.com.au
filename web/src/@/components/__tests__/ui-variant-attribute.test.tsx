import { render } from "@testing-library/react";

import { forgetLookOfPage } from "~/@/components/chrome/look-only";

import { UiVariantAttribute } from "../ui-variant-attribute";

// The observer's callback runs as a microtask after the mutation.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setCookie(value: string) {
  Object.defineProperty(document, "cookie", { configurable: true, get: () => value, set: () => undefined });
}

describe("UiVariantAttribute", () => {
  const root = document.documentElement;

  afterEach(() => {
    root.removeAttribute("data-ui");
    forgetLookOfPage();
    // Back to jsdom's own cookie accessor.
    delete (document as unknown as Record<string, unknown>).cookie;
  });

  it("puts data-ui back after React strips it, on a page drawn in the uplift", async () => {
    root.setAttribute("data-ui", "uplift");
    const { unmount } = render(<UiVariantAttribute>{null}</UiVariantAttribute>);
    expect(root.getAttribute("data-ui")).toBe("uplift");

    root.removeAttribute("data-ui");
    await flush();
    expect(root.getAttribute("data-ui")).toBe("uplift");

    root.setAttribute("data-ui", "something-else");
    await flush();
    expect(root.getAttribute("data-ui")).toBe("uplift");
    unmount();
  });

  it("never adds data-ui on a classic page, whatever the cookie says", async () => {
    setCookie("shorted-ui=uplift");
    const { unmount } = render(<UiVariantAttribute>{null}</UiVariantAttribute>);
    root.setAttribute("data-ui", "x");
    root.removeAttribute("data-ui");
    await flush();
    expect(root.hasAttribute("data-ui")).toBe(false);
    unmount();
  });

  it("never removes data-ui", async () => {
    setCookie("");
    root.setAttribute("data-ui", "uplift");
    const { unmount } = render(<UiVariantAttribute>{null}</UiVariantAttribute>);
    await flush();
    expect(root.getAttribute("data-ui")).toBe("uplift");
    unmount();
    expect(root.getAttribute("data-ui")).toBe("uplift");
  });

  // A wrapper in the layout, so <body> keeps its children and every useId its value.
  it("renders its children unchanged", () => {
    const { container } = render(
      <UiVariantAttribute>
        <p id="child">page</p>
      </UiVariantAttribute>,
    );
    expect(container.innerHTML).toBe('<p id="child">page</p>');
  });

  it("stops watching once unmounted", async () => {
    root.setAttribute("data-ui", "uplift");
    const { unmount } = render(<UiVariantAttribute>{null}</UiVariantAttribute>);
    unmount();
    root.removeAttribute("data-ui");
    await flush();
    expect(root.hasAttribute("data-ui")).toBe(false);
  });
});
