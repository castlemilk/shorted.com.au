import { everyPage, expect, test, tooWide } from "./kit";

const PARTS = 6;

/** Things on a page that a person would trip on. */
const survey = () => {
  const seen = (e: Element) => {
    const box = e.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && getComputedStyle(e).visibility !== "hidden" && !e.closest(".sh-visually-hidden,.sr-only,[aria-hidden=true],[inert]");
  };
  const name = (e: Element) =>
    (e.getAttribute("aria-label") ?? (e as HTMLInputElement).labels?.[0]?.textContent ?? "") || (document.getElementById(e.getAttribute("aria-labelledby") ?? "")?.textContent ?? "") || (e.textContent ?? "").trim() || (e.getAttribute("title") ?? "") || (e.getAttribute("placeholder") ?? "") || (e.querySelector("img[alt],svg[aria-label]") ? "picture" : "");
  const controls = [...document.querySelectorAll("main button, main a[href], main select, main input:not([type=hidden])")].filter(seen);
  return {
    unnamed: controls.filter((e) => !name(e).trim()).slice(0, 3).map((e) => e.outerHTML.slice(0, 140)),
    words: (document.querySelector<HTMLElement>("main") ?? document.body).innerText.length,
    odd: /\bNaN\b|\bundefined\b|\[object Object\]|Invalid Date|\bInfinity\b/.exec(document.body.innerText)?.[0],
    broken: [...document.images].filter((i) => i.complete && i.src.startsWith(location.origin) && !i.naturalWidth && i.getClientRects().length > 0).slice(0, 3).map((i) => i.src),
  };
};

for (let part = 0; part < PARTS; part++) {
  test(`every page opens whole, part ${part + 1} of ${PARTS}`, async ({ page, faults }) => {
    test.setTimeout(240_000);
    const addresses = (await everyPage()).filter((_, i) => i % PARTS === part);
    expect(addresses.length).toBeGreaterThan(10);
    for (const { address, knownStatus, knownFaults } of addresses) {
      const before = faults.list.length;
      const answer = await page.goto(address, { waitUntil: "load" });
      if (knownStatus && answer?.status() === knownStatus) {
        // scripts/local/known.mjs says why.
        test.info().annotations.push({ type: "known", description: `${address}: ${knownStatus}` });
        faults.list.length = before;
        continue;
      }
      await page.waitForLoadState("networkidle", { timeout: 2_500 }).catch(() => undefined);
      // A frame for other sites is a chart and its labels, drawn in the browser; its link to us is 16 letters.
      const enough = address.startsWith("/embed/") ? 20 : 100;
      await expect.poll(async () => (await page.evaluate(survey)).words, { timeout: 5_000 }).toBeGreaterThan(enough).catch(() => undefined);
      const found = await page.evaluate(survey);
      expect.soft(answer?.status(), `${address}: the answer`).toBeLessThan(400);
      expect.soft(await tooWide(page), `${address}: wider than the screen, px`).toBeLessThanOrEqual(0);
      expect.soft(found.odd, `${address}: a figure that is not one`).toBeUndefined();
      expect.soft(found.unnamed, `${address}: controls with no name`).toEqual([]);
      expect.soft(found.broken, `${address}: pictures that did not load`).toEqual([]);
      expect.soft(found.words, `${address}: letters on the page`).toBeGreaterThan(enough);
      expect.soft(faults.list.slice(before).filter((fault) => !knownFaults.some((one) => fault.includes(one))), `${address}: what went wrong`).toEqual([]);
    }
    faults.list.length = 0;
  });
}
