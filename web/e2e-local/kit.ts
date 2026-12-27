import { test as base, expect, type Locator, type Page } from "@playwright/test";

/** scripts/local/ports.mjs has the same addresses. */
const shift = Number(process.env.SHORTED_LOCAL_SHIFT ?? 0);
export const SITE = `http://localhost:${3130 + shift}`;
const GATEWAY = `http://localhost:${9130 + shift}`;

export { expect };

interface Rule {
  match?: string;
  where?: "page" | "api";
  delayMs?: number;
  status?: number;
  answer?: "empty" | "hang";
  times?: number;
}

/** What the stack is set to. See scripts/local/conditions.mjs. */
export async function stack(change?: { conditions?: Rule[]; reset?: boolean }) {
  const response = await fetch(`${GATEWAY}/__local/state`, change && { method: "POST", body: JSON.stringify(change) });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as { data: string };
}
export const everyPage = async () =>
  ((await (await fetch(`${GATEWAY}/__local/pages`)).json()) as { pages: { address: string; knownStatus?: number; knownFaults: string[] }[] }).pages;

interface Faults {
  /** What went wrong so far: script errors, and the site's own requests that failed. */
  list: string[];
  /** For a test that makes something fail: leave these out. */
  allow(...expected: RegExp[]): void;
}

/**
 * The test with three things added. Nothing outside this machine is asked. A script error or a
 * failed request of the site's own fails the test, even when the page looks right. And `as`
 * says who opens the page: the redesign shows to `member`.
 */
export const test = base.extend<{ as: "member" | "free" | "visitor"; faults: Faults }>({
  as: ["member", { option: true }],
  context: async ({ context, as }, use) => {
    // scripts/playwright.mjs loads these files with tsx, which wraps every named function in this.
    await context.addInitScript("globalThis.__name ??= (value) => value");
    await context.route((url) => url.hostname !== "localhost", (route) => route.abort());
    if (as !== "visitor") {
      const page = await context.newPage();
      await page.goto(`${SITE}/__local/sign-in?as=${as}&to=/robots.txt`);
      expect(await context.cookies(), `the browser holds the sign-in of ${as}`).not.toEqual([]);
      await page.close();
    }
    await use(context);
  },
  faults: [
    async ({ page }, use) => {
      const list: string[] = [];
      const allowed: RegExp[] = [];
      page.on("pageerror", (error) => list.push(`script: ${error.message.slice(0, 300)}`));
      page.on("response", (response) => {
        const { hostname, port, pathname } = new URL(response.url());
        // The API says "there is none" with a 404 too: a company with no tax record, for one.
        const none = response.status() === 404 && /^\/shorts\.v1alpha1\./.test(pathname) && response.headers()["content-type"]?.startsWith("application/json");
        if (hostname === "localhost" && response.status() >= 400 && !none) {
          list.push(`${response.status()} ${port === String(9130 + shift) ? "API " : ""}${response.url().replace(SITE, "").replace(GATEWAY, "").slice(0, 160)}`);
        }
      });
      await use({ list, allow: (...more) => void allowed.push(...more) });
      expect(list.filter((line) => !allowed.some((pattern) => pattern.test(line))), "what went wrong while the page was used").toEqual([]);
    },
    { auto: true },
  ],
});

/** Opens a page and waits until it answers a press. */
export async function open(page: Page, address: string) {
  await page.goto(address);
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
}

/** Holds back every page the browser asks for next, by link or by address. Resolves when let go. */
export async function holdPages(page: Page, address: string) {
  let letGo: () => void = () => undefined;
  const gone = new Promise<void>((resolve) => { letGo = resolve; });
  await page.route(
    (url) => url.origin === SITE && url.pathname === address,
    async (route) => { await gone; await route.continue().catch(() => undefined); },
  );
  return letGo;
}

/** Any sign that something is on its way: what a person sees after a press on a slow page. */
export const busy = (page: Page) =>
  page.locator('[aria-busy="true"], .is-opening, [role="progressbar"], [role="status"]:text-matches("opening|loading", "i")').filter({ visible: true }).first();

/** A drawn line with a size, not a dash for "no data" or an empty box. */
export async function expectChart(chart: Locator, name: string) {
  await expect(chart, `${name}: the chart`).toBeVisible();
  await expect(chart.locator("path").first(), `${name}: the line of the chart`).toHaveAttribute("d", /^M.{20,}/);
  const box = await chart.boundingBox();
  expect(box?.width ?? 0, `${name}: how wide the chart is`).toBeGreaterThan(40);
  expect(box?.height ?? 0, `${name}: how tall the chart is`).toBeGreaterThan(14);
}

export const tooWide = (page: Page) =>
  page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
