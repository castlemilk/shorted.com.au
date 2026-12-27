// What can go wrong on the way, and how to ask for it while the stack runs.
//
// A rule: { match, where, delayMs, status, answer, times }
//   match    text to find in the address: "GetTopShorts", "/shorts/BHP", "" for everything
//   where    "page" (what the browser asks the site for) or "api" (what the site and browser ask
//            the API for); "api" when left out
//   delayMs  wait this long first
//   status   answer with this HTTP status instead of asking
//   answer   "empty": answer {} ; "hang": never answer
//   times    how many requests it applies to; every one when left out

let rules = [];
let seen = [];
const KEEP = 500;

export const conditions = {
  set(next) {
    for (const rule of next) {
      if (rule.status && !(rule.status >= 400 && rule.status < 600)) throw new Error("status is an error status, 400 to 599");
      if (rule.answer && !["empty", "hang"].includes(rule.answer)) throw new Error('answer is "empty" or "hang"');
      if (rule.where && !["page", "api"].includes(rule.where)) throw new Error('where is "page" or "api"');
    }
    rules = next.map((rule) => ({ where: "api", match: "", ...rule, left: rule.times ?? Infinity }));
    seen = [];
  },
  get: () => rules.map(({ left, ...rule }) => rule),
  /** The latest requests, so a test can say what was asked and how often. */
  seen: () => seen,

  /** Applies the rules to one request. True when it has been answered. */
  async apply(where, request, response) {
    const entry = { where, method: request.method, url: request.url, at: Date.now() };
    seen.push(entry);
    if (seen.length > KEEP) seen.shift();
    const rule = rules.find((r) => r.where === where && r.left > 0 && request.url.includes(r.match));
    if (!rule) return false;
    rule.left--;
    entry.rule = rule.answer ?? rule.status ?? `${rule.delayMs} ms`;
    if (rule.answer === "hang") return true;
    if (rule.delayMs) await new Promise((resolve) => setTimeout(resolve, rule.delayMs));
    if (response.destroyed) return true;
    if (rule.status) {
      response.writeHead(rule.status, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: rule.status === 404 ? "not_found" : "unavailable", message: "Asked to fail (scripts/local)" }));
      return true;
    }
    if (rule.answer === "empty") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
      return true;
    }
    return false;
  },
};
