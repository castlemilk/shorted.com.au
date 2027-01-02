// Photographs every page of the redesign in real browsers and writes down what is wrong with
// each: a horizontal overflow, a script error, a failed request, a broken picture.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac } from "node:crypto";
import http from "node:http";
const here = dirname(fileURLToPath(import.meta.url));
const need = createRequire(join(here, "../../web/package.json"));
export const { chromium, firefox, webkit } = need("playwright");
const { encode } = await import(join(here, "../../web/node_modules/next-auth/jwt.js"));

export const OUT = process.argv[2], SITE = process.env.LOOK_SITE ?? "http://localhost:3020", KEY = (path) => file(path);
export const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 }, small: { width: 360, height: 740 } };
export const file = (path) => (path === "/" ? "home" : path.slice(1).replace(/[^\w-]+/g, "_").slice(0, 60));

export async function open(browser, { size, theme, session, sharp = 1 }) {
  const context = await browser.newContext({
    viewport: SIZES[size], colorScheme: theme, deviceScaleFactor: sharp, bypassCSP: false,
    ...(size !== "desktop" && { isMobile: true, hasTouch: true }),
  });
  // Chromium drops a cookie sent as an extra header; on localhost it takes a secure one.
  // WebKit keeps no secure cookie on plain localhost, and does send one given as a header.
  // So a member's WebKit goes through a door on this machine that adds it (below).
  if (session && browser.browserType().name() !== "webkit") await context.addCookies([{ name: cookieName, value: session.slice(cookieName.length + 1), url: "https://localhost", httpOnly: true, secure: true, sameSite: "Lax" }, { name: "shorted_discord_settings", value: discord(), url: SITE }]);
  await context.addInitScript((t) => { try { localStorage.setItem("theme", t); } catch {} }, theme);
  // Only this machine. No analytics, no sign-in service, nothing leaves the container.
  // One exception: the companies' own logos, from the site's public picture store.
  const logo = (url) => url.hostname === "storage.googleapis.com" && url.pathname.startsWith("/shorted-company-logos-prod/");
  await context.route((url) => url.hostname !== "localhost" && !logo(url), (route) => route.abort());
  return context;
}

export function watch(page) {
  const seen = { errors: [], failed: [] };
  page.on("pageerror", (e) => seen.errors.push(String(e.message).slice(0, 220)));
  page.on("console", (m) => { if (m.type() === "error" && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) seen.errors.push(m.text().slice(0, 220)); });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith("http://localhost:3")) seen.failed.push(`${r.status()} ${r.url().slice(SITE.length, SITE.length + 90)}`); });
  return seen;
}

/** Scroll through, so lazy pictures and charts below the fold are there. */
export async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
  await page.evaluate(async () => {
    const step = innerHeight * 0.8;
    for (let y = 0; y < document.documentElement.scrollHeight && y < 30000; y += step) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 250));
  });
}

export const measure = (page) => page.evaluate((screen) => {
  const innerWidth = screen;
  const wide = document.documentElement.scrollWidth - innerWidth;
  const label = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(" ").slice(0, 2).join(".")}`;
  const past = wide > 0 ? [...document.querySelectorAll("body *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1; }).slice(0, 6).map(label) : [];
  // Text cut by its own box without an ellipsis, and text painted on text's own colour.
  const cut = [...document.querySelectorAll("h1,h2,h3,p,button,a,td,th,dt,dd,label")].filter((e) => {
    const s = getComputedStyle(e);
    return e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && s.overflowX === "hidden" && s.textOverflow !== "ellipsis" && !e.closest(".sh-visually-hidden,.sr-only") && s.clip === "auto";
  }).slice(0, 5).map((e) => `${label(e)} "${e.textContent.trim().slice(0, 40)}"`);
  const small = innerWidth < 500 ? [...document.querySelectorAll("main button, main a.sh-btn, main select, main input")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.height < 24 || b.width < 24) && !e.closest(".sh-visually-hidden,.sr-only"); }).slice(0, 5).map((e) => `${label(e)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`) : [];
  const broken = [...document.images].filter((i) => i.complete && i.src.startsWith(location.origin) && !i.naturalWidth && i.getClientRects().length).map((i) => i.src.slice(location.origin.length)).slice(0, 5);
  // Tables and rows that slide sideways inside their own box, by how much.
  const slid = [...document.querySelectorAll("main *")].filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX)).slice(0, 8).map((e) => `${label(e)} ${e.scrollWidth - e.clientWidth}px "${(e.closest("section")?.querySelector("h2,h3") ?? e).textContent.trim().slice(0, 40)}"`);
  return { slid, uplift: !!document.querySelector(".sh-root"), h1: document.querySelector("h1")?.textContent.trim().slice(0, 70) ?? "", height: document.documentElement.scrollHeight, wide, past, cut, small, broken };
}, page.viewportSize().width);

export const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// The link the bot would hand out, signed with this run's own throwaway secret.
function discord(kind = "user") {
  const key = createHmac("sha256", process.env.NEXTAUTH_SECRET).update("shorted:discord-settings:v1").digest();
  const body = Buffer.from(JSON.stringify({ s: kind, i: "200000000000000001", b: "200000000000000001", e: Math.floor(Date.now() / 1000) + 1500 })).toString("base64url");
  return `v1.${body}.${createHmac("sha256", key).update(`v1.${body}`).digest("base64url")}`;
}
const cookieName = "__Secure-next-auth.session-token";
const member = async (id, name) => `${cookieName}=${await encode({ secret: process.env.NEXTAUTH_SECRET, salt: cookieName, maxAge: 7200, token: { id, sub: id, name, email: `${id}@example.test`, emailVerified: true, isAdmin: false } })}`;
export const session = await member("sample-member", "Sam Sample"), free = await member("sample-free", "Fran Free");
