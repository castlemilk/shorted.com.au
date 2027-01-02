import type { Locator } from "@playwright/test";

/**
 * The words in a part of a page that are not whole on the screen: cut by the box they are in,
 * shortened with dots, or past the side of the window. What scrolls is looked at as it stands.
 */
export const cutOff = (part: Locator) =>
  part.evaluate((root) => {
    const faults: string[] = [];
    /** Kept to one pixel, for those who hear the page. */
    const onlyHeard = (element: Element | null): boolean => {
      for (let box = element; box && box !== root; box = box.parentElement) {
        const { width, height } = box.getBoundingClientRect();
        if (width <= 1 && height <= 1 && getComputedStyle(box).position === "absolute") return true;
      }
      return false;
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const words = node.textContent!.trim();
      const holder = node.parentElement!;
      if (!words || !holder.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (holder.closest(".sh-visually-hidden, style, script, option")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const at = range.getBoundingClientRect();
      if (at.width === 0 || onlyHeard(holder)) continue;
      const say = (why: string) => faults.push(`“${words.slice(0, 60)}” ${why}`);
      if (at.left < -1 || at.right > document.documentElement.clientWidth + 1) {
        say("is past the side of the window");
        continue;
      }
      for (let box: Element | null = holder; box && box !== document.body; box = box.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(box);
        if (/auto|scroll/.test(overflowX + overflowY)) break;
        const edge = box.getBoundingClientRect();
        if (overflowX !== "visible" && (at.left < edge.left - 1 || at.right > edge.right + 1)) {
          say("is cut at the side");
          break;
        }
        if (overflowY !== "visible" && (at.top < edge.top - 3 || at.bottom > edge.bottom + 3)) {
          say("is cut above or below");
          break;
        }
      }
    }
    const ruler = document.createElement("canvas").getContext("2d")!;
    /** What a field or a menu says in it is not text on the page, so it is measured beside it. */
    const holds = (box: HTMLElement, words: string) => {
      const look = getComputedStyle(box);
      ruler.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
      return ruler.measureText(words).width <= box.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight) + 0.5;
    };
    for (const menu of root.querySelectorAll("select")) {
      if (!menu.checkVisibility()) continue;
      const { fontSize, lineHeight } = getComputedStyle(menu);
      if ([...menu.options].some(({ text }) => !holds(menu, text))) faults.push(`The menu ${menu.ariaLabel} is too narrow`);
      if (parseFloat(lineHeight) < parseFloat(fontSize) * 1.2) faults.push(`The menu ${menu.ariaLabel} cuts its letters below the line`);
    }
    for (const field of root.querySelectorAll("input")) {
      if (!field.placeholder || field.value || !field.checkVisibility()) continue;
      if (!holds(field, field.placeholder)) faults.push(`The field’s “${field.placeholder}” is cut`);
    }
    return faults;
  });

/** What looks like a button and holds a label. A row or a tile that can be pressed is not one. */
const BUTTONS =
  "button:not([role=switch], .sh-ex-row, .sh-ex-mark, .sh-al-quick button, .sh-al-group li .sh-al-link), a.sh-btn, a.sh-al-go, a.sh-al-plain, a.sh-find-openit, .sh-find-chip";

/**
 * The buttons in a part of a page that are not well made: a label that is off its middle, close
 * to an edge or on two lines, an icon beside it that hangs, or a height unlike its neighbour's.
 */
export const unevenButtons = (part: Locator) =>
  part.evaluate((root, buttons) => {
    const faults: string[] = [];
    type Box = { left: number; right: number; top: number; bottom: number };
    const middle = (box: Box) => (box.top + box.bottom) / 2;
    const solid: { name: string; at: DOMRect }[] = [];
    for (const button of root.querySelectorAll<HTMLElement>(buttons)) {
      if (!button.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const at = button.getBoundingClientRect();
      const look = getComputedStyle(button);
      const name = `“${(button.ariaLabel ?? button.textContent ?? "").trim().slice(0, 40)}”`;

      const words: Box[] = [];
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent!.trim() || node.parentElement!.closest(".sr-only, .sh-visually-hidden")) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        words.push(...[...range.getClientRects()].filter(({ width }) => width > 0));
      }
      const icons: Box[] = [...button.querySelectorAll("svg, kbd, .sh-al-spin")]
        .map((icon) => icon.getBoundingClientRect())
        .filter(({ width }) => width > 0);
      const all = [...words, ...icons];
      if (all.length === 0) continue;
      const left = Math.min(...all.map((box) => box.left)) - at.left;
      const right = at.right - Math.max(...all.map((box) => box.right));
      const above = Math.min(...all.map((box) => box.top)) - at.top;
      const below = at.bottom - Math.max(...all.map((box) => box.bottom));

      if (Math.abs(left - right) > 3) faults.push(`${name} is off its middle by ${Math.round(left - right)}px`);
      if (Math.abs(above - below) > 3) faults.push(`${name} sits ${Math.round(above - below)}px too ${above > below ? "low" : "high"}`);
      const lines = words.some((a) => words.some((b) => a.top >= b.bottom - 2));
      if (lines && button.textContent!.trim().length < 28) faults.push(`${name} is on two lines`);
      if (!lines && words[0] && icons.some((icon) => Math.abs(middle(icon) - middle(words[0]!)) > 2.5)) faults.push(`${name} has an icon out of line`);

      const clear = /^(transparent|rgba\(.*, 0\))$/;
      const filled = !clear.test(look.backgroundColor) || (parseFloat(look.borderTopWidth) > 0 && !clear.test(look.borderTopColor));
      if (!filled) continue;
      if (Math.min(left, right) < 7) faults.push(`${name} has ${Math.round(Math.min(left, right))}px beside its label`);
      solid.push({ name, at });
    }
    for (const a of solid) {
      for (const b of solid) {
        const beside = b.at.left >= a.at.right && b.at.left - a.at.right < 24 && b.at.top < a.at.bottom && a.at.top < b.at.bottom;
        if (beside && Math.abs(a.at.height - b.at.height) > 1) faults.push(`${a.name} and ${b.name} differ in height`);
      }
    }
    return faults;
  }, BUTTONS);

/** Widths that people have, beside the two that every test runs at. */
export const WIDTHS = { desktop: [1440, 1280, 1024], phone: [390, 360] };
