// Opens every page as a visitor, a member and in the redesign, with no browser, and says what is
// broken or bare in the HTML the site sends. Fast, so it comes before the browser tests.
import { pages } from "./pages.mjs";
import { GATEWAY, SITE } from "./ports.mjs";

const AGENT = "Mozilla/5.0 (X11; Linux x86_64) shorted-local";
const BROKEN = [/something went wrong/i, /application error/i, /unhandled runtime error/i, /could(?: not|n[’']t) (?:be )?load(?:ed)?/i, /failed to (?:load|fetch)/i, /temporarily unavailable/i, /\bNaN\b/, /\bundefined\b/, /\[object Object\]/, /Invalid Date/, /\bInfinity\b/];
const BARE = [/no (?:data|results?|stocks|records|reports?|charts?|history)\b[^.]{0,40}(?:available|found|yet|to show)/i, /nothing (?:to show|here yet)/i, /not available (?:yet|right now)/i];

/** What a page must hold, whatever state the data is in: count, at least, and in which look. */
const within = (html, from, to) => html.slice(html.indexOf(from)).split(to)[0];
const charts = (html) => (html.match(/class="sh-spark-line"/g) ?? []).length;
const HOLDS = [
  { pages: /^\/$/, look: "new", what: "ranked stocks with a trend chart", count: (html) => charts(within(html, "sh-slist-rows", "</ol>")), least: 10 },
  { pages: /^\/top$/, look: "new", what: "ranked stocks with a trend chart", count: charts, least: 100 },
];
/** Known, and somebody's to fix. Said, not counted. Take a line out with its fix. */
const KNOWN = [
  { page: /^\/strategies\/[^/]+/, wrong: /temporarily unavailable/, why: "the build keeps these pages, and it is built with no API to ask, so the first visit gets the bare copy" },
];

export const textOf = (html) => html.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

async function opener(as) {
  let cookie = "";
  if (as) cookie = (await fetch(`${SITE}/__local/sign-in?as=${as}`, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];
  return async (address) => {
    const began = Date.now();
    const response = await fetch(SITE + address, { headers: { "user-agent": AGENT, accept: "text/html", cookie }, redirect: "follow", signal: AbortSignal.timeout(60_000) });
    return { status: response.status, html: await response.text(), took: Date.now() - began, look: /web-ui-uplift=true/.test(response.headers.get("x-flaggr-flags") ?? "") ? "new" : "old", at: response.url.replace(SITE, "") };
  };
}

const around = (text, found) => text.slice(Math.max(0, found.index - 50), found.index + found[0].length + 50).trim();

/** `rest`: parts of the addresses to keep to. True when nothing is broken. */
export async function check(rest = [], { say = console.log, at = 6 } = {}) {
  const state = await (await fetch(`${GATEWAY}/__local/state`)).json();
  let broken = 0;
  let bare = 0;
  let opened = 0;
  for (const as of ["", "member"]) {
    const open = await opener(as);
    const list = await pages(async (address) => (await open(address)).html);
    for (const problem of state.data === "empty" ? [] : list.problems) { broken++; say(`BROKEN  ${problem}`); }
    const left = list.pages.filter(({ address }) => rest.length === 0 || rest.some((part) => (part === "/" ? address === part : address.includes(part))));
    await Promise.all(Array.from({ length: at }, async () => {
      for (let page = left.shift(); page; page = left.shift()) {
        const who = as || "visitor";
        try {
          const answer = await open(page.address);
          const text = textOf(answer.html);
          opened++;
          let wrong = BROKEN.map((r) => r.exec(text)).find(Boolean);
          let empty = BARE.map((r) => r.exec(text)).find(Boolean);
          // With no data at all, "not found" and "unavailable" are the right answers. A crash is not.
          const honest = state.data === "empty" && (answer.status === 404 || /unavailable|load/i.test(wrong?.[0] ?? ""));
          if (honest) { empty ??= wrong ?? /[^]{0,40}/.exec(text); wrong = undefined; }
          const line = `${page.address.padEnd(44)} ${who}, ${answer.look} look`;
          const lacks = answer.status < 400 && ["usual", "late"].includes(state.data) && HOLDS.find((h) => h.pages.test(page.address) && h.look === answer.look && h.count(answer.html) < h.least);
          const known = wrong && KNOWN.find((k) => k.page.test(page.address) && k.wrong.test(wrong[0]));
          if (known) say(`known   ${line}: ${known.why}`);
          else if (lacks) { broken++; say(`BROKEN  ${line}: ${lacks.count(answer.html)} ${lacks.what}, not ${lacks.least}`); }
          else if (answer.status >= 400 && !honest) { broken++; say(`BROKEN  ${line}: answered ${answer.status}`); }
          else if (wrong) { broken++; say(`BROKEN  ${line}: "${around(text, wrong)}"`); }
          else if (empty) { bare++; say(`bare    ${line}: "${around(text, empty)}"`); }
          if (answer.took > 5000) say(`slow    ${line}: ${answer.took} ms`);
        } catch (error) { broken++; say(`BROKEN  ${page.address}: ${error.message}`); }
      }
    }));
  }
  say(`\n${opened} pages opened with data "${state.data}": ${broken} broken, ${bare} with a part that says it is bare.`);
  return broken === 0;
}
