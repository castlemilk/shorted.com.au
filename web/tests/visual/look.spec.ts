import { test } from "@playwright/test";

// Temporary: the flow charts at several widths and after a few presses, to look at. Nothing is compared.
const DIR = "tests/visual/__screenshots__";
const PRESS: Record<string, [string, RegExp][]> = {
  ownership: [],
  register: [],
  accounts: [["loss", /^FY25$/]],
  levels: [["year", /^1Y$/]],
};
for (const [chart, presses] of Object.entries(PRESS)) {
  for (const width of [1280, 768, 390, 320]) {
    for (const look of ["light", "dark"]) {
      test(`Uplift/Flow look ${chart} ${width} ${look}`, async ({ browser }) => {
        test.setTimeout(90_000);
        const page = await browser.newPage({
          viewport: { width, height: width < 600 ? 800 : 900 },
          deviceScaleFactor: width < 600 ? 2 : 1,
          hasTouch: width < 600,
          baseURL: "http://localhost:6007",
        });
        await page.goto(`/iframe.html?id=uplift-flow-${chart}--${look}&viewMode=story`);
        await page.locator(".sh-flow").first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(2500);
        const shot = (name: string) => page.screenshot({ path: `${DIR}/look-${chart}-${width}-${look}-${name}.png`, fullPage: true });
        await shot("rest");
        const faults = await page.evaluate(() => {
          const out: string[] = [];
          if (document.documentElement.scrollWidth > window.innerWidth) out.push(`page is ${document.documentElement.scrollWidth} wide`);
          document.querySelectorAll<HTMLElement>(".sh-flow-part *, .sh-flow *").forEach((node) => {
            if (!node.textContent?.trim() || node.closest("svg, table, details:not([open]) > :not(summary)") || getComputedStyle(node).display === "inline") return;
            if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 3)
              out.push(`${node.tagName}.${node.className} ${node.scrollWidth}x${node.scrollHeight} in ${node.clientWidth}x${node.clientHeight}: ${node.textContent.slice(0, 40)}`);
          });
          return [...new Set(out)];
        });
        console.log(`LOOK ${chart} ${width} ${look}: ${faults.length ? faults.join(" | ") : "nothing past an edge"}`);
        for (const [name, button] of presses) {
          await page.getByRole("button", { name: button }).first().click({ timeout: 3000 }).catch(() => console.log(`LOOK ${chart} ${width} ${look}: no ${name}`));
          await page.waitForTimeout(900);
          await shot(name);
        }
        for (const summary of await page.locator(".sh-disc-sum").all()) await summary.click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(500);
        await shot("open");
        await page.close();
      });
    }
  }
  test(`Uplift/Flow fits ${chart}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1400, height: 1000 });
    await page.goto(`/iframe.html?id=uplift-flow-${chart}--fits&viewMode=story`);
    const phase = () => page.evaluate(() => (window as unknown as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }).__STORYBOOK_PREVIEW__?.currentRender?.phase);
    let at = await phase();
    for (let i = 0; i < 120 && !["completed", "finished", "errored", "aborted"].includes(at ?? ""); i++) {
      await page.waitForTimeout(1000);
      at = await phase();
    }
    const error = await page.locator("#error-message").textContent().catch(() => "");
    console.log(`FITS ${chart}: ${at} ${error?.slice(0, 1500) ?? ""}`);
  });
}
