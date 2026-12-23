/// <reference types="jest" />

import { render, screen } from "@testing-library/react";

import { Delta, deltaToneClass } from "../delta";

describe("Delta", () => {
  it("colours by the direction rule: short interest rising is a loss, a price rising is a gain", () => {
    expect(deltaToneClass("up", "short")).toBe("text-loss");
    expect(deltaToneClass("down", "short")).toBe("text-gain");
    expect(deltaToneClass("up", "price")).toBe("text-gain");
    expect(deltaToneClass("down", "price")).toBe("text-loss");
    expect(deltaToneClass("up", "none")).toBeUndefined();
    expect(deltaToneClass("flat", "short")).toBe("text-muted-foreground");
  });

  it("reads a change that rounds to zero as flat, and a missing one as n/a with its reason", () => {
    const { container, rerender } = render(<Delta value={0.004} />);
    expect(container.querySelector("[data-direction]")?.getAttribute("data-direction")).toBe("flat");
    expect(container.textContent).toContain("0.00 pp");
    expect(container.textContent).toContain("Unchanged");

    rerender(<Delta value={null} reason="No report a month ago" />);
    expect(screen.getByTitle("No report a month ago").textContent).toContain("n/a");
    expect(container.textContent).not.toContain("0");
  });
});
