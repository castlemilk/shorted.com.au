import type { Locator } from "@playwright/test";

/**
 * The words in a part of a page that are not whole on the screen: cut by the box they are in,
 * shortened with dots, or past the side of the window. What scrolls is looked at as it stands.
 */
export const cutOff = (part: Locator) =>
  part.evaluate((root) => {
    const faults: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const words = node.textContent!.trim();
      const holder = node.parentElement!;
      if (!words || !holder.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (holder.closest(".sh-visually-hidden, style, script, option")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const at = range.getBoundingClientRect();
      if (at.width === 0) continue;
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
    for (const menu of root.querySelectorAll("select")) {
      if (menu.checkVisibility() && menu.scrollWidth > menu.clientWidth + 1) faults.push(`The menu ${menu.ariaLabel} is too narrow`);
    }
    return faults;
  });

/** Widths that people have, beside the two that every test runs at. */
export const WIDTHS = { desktop: [1440, 1280, 1024], phone: [390, 360] };
