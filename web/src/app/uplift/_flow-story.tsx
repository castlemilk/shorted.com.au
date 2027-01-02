import { SessionProvider } from "next-auth/react";
import type { ReactNode } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import { figures, settled } from "./_story-frame";

/** What the stories of the flow charts share: the page around one, and the check that its words fit. */
export const FlowPage = ({ children }: { children: ReactNode }) => (
  <SessionProvider session={null} refetchOnWindowFocus={false}>
    <div className={figures.variable}>
      <UpliftLayout>
        <RedrawnLayout>
          <main id="content" className="sh-page sh-page--flat">
            {children}
          </main>
        </RedrawnLayout>
      </UpliftLayout>
    </div>
  </SessionProvider>
);

/** Set before the theme provider mounts, and put back after. */
export const inDark = () => {
  localStorage.setItem("theme", "dark");
  return () => localStorage.removeItem("theme");
};

export const chartIn = (element: HTMLElement) => within(within(element).getByRole("group", { name: /^Flow chart/ }));

/** Chooses each name in turn, then leaves the chart as a picture wants it. */
export async function follow(element: HTMLElement, names: readonly RegExp[]) {
  for (const name of names) await userEvent.click(chartIn(element).getAllByRole("button", { name })[0]!);
  // Nothing under the pointer, and nothing held by the keys.
  await userEvent.unhover(element);
  (element.ownerDocument.activeElement as HTMLElement | null)?.blur();
  await settled(element.ownerDocument);
}

/** The words alone: a box also holds the marks of its colours, which are no taller than a hair at times. */
function textsIn(part: HTMLElement): Text[] {
  const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  return texts;
}
function rectsOf(text: Text, from = 0, to = text.length): DOMRect[] {
  const range = document.createRange();
  range.setStart(text, from);
  range.setEnd(text, to);
  return Array.from(range.getClientRects());
}

/** What is wrong with the words of a chart: broken in two, past an edge, off the middle of a button, or wider than the page. */
function misfits(room: HTMLElement): string[] {
  const at = `in ${Math.round(room.clientWidth)}px`;
  const found = room.scrollWidth > room.clientWidth + 1 ? [`The chart runs over its room ${at}`] : [];
  for (const part of room.querySelectorAll<HTMLElement>("button, a.sh-btn, .sh-flow-box, .sh-flow-mark")) {
    const edge = part.getBoundingClientRect();
    const words = textsIn(part)
      .flatMap((text) => rectsOf(text))
      .filter(({ width, height }) => width > 0 && height > 0);
    if (!words.length || edge.width === 0) continue;
    const name = `"${part.textContent}" ${at}`;
    const [left, right] = [Math.min(...words.map((word) => word.left)), Math.max(...words.map((word) => word.right))];
    const [top, bottom] = [Math.min(...words.map((word) => word.top)), Math.max(...words.map((word) => word.bottom))];
    if (left < edge.left - 0.5 || right > edge.right + 0.5 || top < edge.top - 0.5 || bottom > edge.bottom + 0.5) found.push(`${name} is cut`);
    else if (part.scrollWidth > part.clientWidth + 1) found.push(`${name} runs over`);
    // A box holds its words at its top, and a button in its middle.
    else if (!part.matches(".sh-flow-mark, .sh-flow-box:not(.is-line)") && Math.abs(top + bottom - edge.top - edge.bottom) > 3) found.push(`${name} is off its middle`);
  }
  for (const row of room.querySelectorAll<HTMLElement>(".sh-flow-side li")) if (row.scrollWidth > row.clientWidth + 1) found.push(`"${row.textContent}" runs over ${at}`);
  for (const part of room.querySelectorAll<HTMLElement>(".sh-flow-side :is(a, h3, p, li), .sh-flow-name")) {
    for (const text of textsIn(part)) {
      for (const word of text.data.matchAll(/[\p{L}\d]+/gu)) {
        const from = word.index ?? 0;
        if (new Set(rectsOf(text, from, from + word[0].length).map(({ top }) => Math.round(top))).size > 1) found.push(`"${word[0]}" is broken in two ${at}`);
      }
    }
  }
  return [...new Set(found)];
}

/** The widths a chart has on phones from 320px, on a tablet, and on a desktop. */
const WIDTHS = [288, 328, 358, 398, 736, 900, 1232];

/** Checks the words at every width: as the chart opens, and after each press. A press that is not there at a width is passed over. */
export async function fitsEverywhere(canvas: HTMLElement, presses: readonly RegExp[]) {
  await settled(canvas.ownerDocument);
  const room = canvas.querySelector<HTMLElement>("[data-room]")!;
  for (const width of WIDTHS) {
    room.style.width = `${width}px`;
    // The chart draws again once it has seen its new width.
    await new Promise((resolve) => setTimeout(resolve, 120));
    await waitFor(() => expect(misfits(room)).toEqual([]));
    for (const name of presses) {
      const [button] = within(room).queryAllByRole("button", { name });
      if (!button) continue;
      await userEvent.click(button);
      await waitFor(() => expect(misfits(room)).toEqual([]));
    }
  }
}
export const Room = ({ children }: { children: ReactNode }) => <div data-room>{children}</div>;
