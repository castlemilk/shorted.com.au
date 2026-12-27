import "@testing-library/jest-dom";
import { waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { globSync } from "glob";
import { startTransition, type ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server.browser";
import { UpliftStockTabs } from "../stock/stock-tabs";

jest.mock("next/navigation", () => ({
  usePathname: () => "/shorts/BHP/company",
  useSelectedLayoutSegments: () => ["shorts", "BHP", "company"],
  useRouter: () => ({ prefetch: jest.fn() }),
}));

/** A part of the page as Next hands it over while its code is on the way: here in a moment. */
function late(part: ReactNode): ReactNode {
  const waiting: (() => void)[] = [];
  const chunk = { status: "pending", value: undefined as ReactNode, then: (f: () => void) => void waiting.push(f) };
  const arrive = () => {
    chunk.status = "fulfilled";
    chunk.value = part;
    waiting.splice(0).forEach((ready) => ready());
  };
  let asked = false;
  return {
    $$typeof: Symbol.for("react.lazy"),
    _payload: chunk,
    _init: () => {
      if (chunk.status === "fulfilled") return chunk.value;
      if (!asked) queueMicrotask(arrive);
      asked = true;
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- how React waits
      throw chunk;
    },
  } as unknown as ReactNode;
}

const page = (part: ReactNode) => <UpliftStockTabs stockCode="BHP">{part}</UpliftStockTabs>;

/** Takes over the served page as Next does, and says what React had to draw again. */
async function takeOver(box: HTMLElement, whole: ReactNode): Promise<string[]> {
  const redrawn: string[] = [];
  const taken = () => Object.keys(box.querySelector("section") ?? {}).some((key) => key.startsWith("__react"));
  startTransition(() => {
    hydrateRoot(box, whole, { onRecoverableError: (error) => redrawn.push(String(error)) });
  });
  await waitFor(() => expect(taken()).toBe(true), { timeout: 4000 });
  return redrawn;
}

test("a stock's inner page that arrives late is taken over as it stands, not drawn again", async () => {
  // React's own timing, which `act` would change.
  const scope = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  scope.IS_REACT_ACT_ENVIRONMENT = false;
  const part = <section>Company profile</section>;
  const box = document.createElement("div");
  box.innerHTML = renderToString(page(part));
  document.body.append(box);
  const served = box.querySelector("section");
  expect(await takeOver(box, page(late(part)))).toEqual([]);
  expect(box.querySelector("section")).toBe(served);
  expect(served).toHaveTextContent("Company profile");
});

test("no layout of the new look puts what Next gives it straight inside an element", () => {
  const files = globSync("src/app/uplift/**/layout.tsx");
  expect(files.length).toBeGreaterThan(8);
  const bare = files.filter((file) => {
    const [before, after] = readFileSync(file, "utf8").split("{children}");
    // The tag it stands right behind has to be a component's, open: <Slot>, or a frame of ours.
    return after !== undefined && !/<[A-Z][^<>]*[^/<>]>\s*$/.test(before!);
  });
  expect(bare).toEqual([]);
});
