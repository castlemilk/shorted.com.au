// The two doors of the local stack.
//
//   The site (3130) stands where Cloudflare does, in front of Next: signs a member in and slows
//   or fails pages.
//   The gateway (9130) stands where api.shorted.com.au does. Plain edge reads run through the
//   real edge worker (services/edge-worker/worker.js); everything else goes straight to the API,
//   as the site's own server calls do. It also answers as Flaggr.
import http from "node:http";
import { conditions } from "./conditions.mjs";
import { inBrowser } from "./known.mjs";
import { COOKIE, MEMBERS, sessionCookie } from "./members.mjs";
import { pages } from "./pages.mjs";
import { GATEWAY, PORTS, SITE } from "./ports.mjs";

const LOOKS = ["member", "everyone", "off"];
let look = "member";

export function setLook(next) {
  if (!LOOKS.includes(next)) throw new Error(`--look is one of ${LOOKS.join(", ")}`);
  look = next;
}
export const currentLook = () => look;

/** While the site is built the API turns every request away, as it does the DeepHost image's. */
let building = false;
export const setBuilding = (now) => { building = now; };

const on = (key) => ({ key, type: "boolean", enabled: true, defaultValue: false, targeting: [{ conditions: [], value: true }], overrides: [] });
/** As production has it: the two switches on, the redesign on for the people in its rule. */
function flags() {
  const uplift = {
    ...on("web-ui-uplift"),
    enabled: look !== "off",
    targeting: [{ conditions: look === "member" ? [{ property: "email", operator: "equals", value: MEMBERS.member.email }] : [], value: true }],
  };
  return [uplift, on("politician-interests"), on("stock-verdict")];
}

const read = (request) => new Promise((resolve, reject) => {
  const parts = [];
  request.on("data", (part) => parts.push(part));
  request.on("end", () => resolve(Buffer.concat(parts)));
  request.on("error", reject);
});
const json = (response, body, status = 200) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body, null, 2));
};

/**
 * The copy is on http, and the site is built for https. A browser would refuse three things here
 * that it allows on shorted.com.au, so they are put right on the way through, in both directions:
 * cookies whose name asks for https, the page's own calls to the API, and the API's list of the
 * sites that may call it.
 */
const LIVE = "https://shorted.com.au";
const inward = ({ cookie, origin, ...headers }) => ({
  ...headers,
  ...(cookie && { cookie: cookie.replace(/(^|; ?)(next-auth\.session-token)/g, "$1__Secure-$2") }),
  ...(origin && { origin: origin === SITE ? LIVE : origin }),
});
const OUTWARD = {
  "set-cookie": (value) => value.replace(/^__(?:Secure|Host)-/, "").replace(/;\s*Secure/i, ""),
  "content-security-policy": (value) => value.replace(/connect-src /, `connect-src ${GATEWAY} `),
  "access-control-allow-origin": (value) => (value === LIVE ? SITE : value),
};
const outward = (name, value) => OUTWARD[name.toLowerCase()]?.(value) ?? value;

/** Passes a request on, and the answer back as it comes. */
function pass(request, response, port, body) {
  const onward = http.request({ host: "localhost", port, path: request.url, method: request.method, headers: inward(request.headers) }, (answer) => {
    response.writeHead(answer.statusCode, answer.rawHeaders.map((value, i, all) => (i % 2 ? outward(all[i - 1], value) : value)));
    answer.pipe(response);
  });
  onward.on("error", (error) => {
    if (response.headersSent) return response.destroy();
    json(response, { code: "unavailable", message: `nothing answers on ${port}: ${error.message}` }, 502);
  });
  response.on("close", () => onward.destroy());
  if (body) onward.end(body);
  else request.pipe(onward);
}

function edgeCache() {
  const kept = new Map();
  return {
    kept,
    async match(request) { const hit = kept.get(request.url ?? request); return hit?.until > Date.now() ? hit.response.clone() : undefined; },
    async put(request, response) {
      const age = /(?:s-maxage|max-age)=(\d+)/.exec(response.headers.get("cache-control") ?? "");
      kept.set(request.url ?? request, { response: response.clone(), until: Date.now() + Number(age?.[1] ?? 60) * 1000 });
    },
    async delete(request) { return kept.delete(request.url ?? request); },
  };
}
const cache = edgeCache();
let worker;
/** Forgets what the edge kept, for a change of data. */
export const clearEdge = async () => { cache.kept.clear(); (await import("../../../services/edge-worker/worker.js")).resetHotCacheForTests?.(); };

async function throughTheEdge(request, response, body) {
  globalThis.caches ??= { default: cache };
  worker ??= (await import("../../../services/edge-worker/worker.js")).default;
  const origin = `http://127.0.0.1:${PORTS.api}`;
  const later = [];
  const answer = await worker.fetch(
    new Request(`https://api.shorted.com.au${request.url}`, {
      method: request.method,
      headers: Object.fromEntries(Object.entries(inward(request.headers)).filter(([k]) => !["host", "connection", "content-length"].includes(k)).map(([k, v]) => [k, String(v)])),
      ...(body.length ? { body } : {}),
    }),
    { SHORTS_API_ORIGIN: origin, MARKET_DATA_ORIGIN: `http://127.0.0.1:${PORTS.market}`, CHAT_SERVICE_ORIGIN: GATEWAY,
      FLAGGR_API_URL: GATEWAY, FLAGGR_API_KEY: "local", FLAGGR_SERVICE_ID: "local", FLAGGR_ENVIRONMENT: "production" },
    { waitUntil: (work) => later.push(work), passThroughOnException() {} },
  );
  const headers = Object.fromEntries([...answer.headers].map(([name, value]) => [name, outward(name, value)]));
  delete headers["content-encoding"];
  delete headers["content-length"];
  response.writeHead(answer.status, headers);
  response.end(Buffer.from(await answer.arrayBuffer()));
  await Promise.allSettled(later);
}

export function openDoors({ secret, onData, onReset, info }) {
  const site = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, SITE);
      if (url.pathname === "/__local/sign-in") {
        const who = url.searchParams.get("as") ?? "member";
        const to = url.searchParams.get("to") ?? "/";
        const flags = "Path=/; HttpOnly; SameSite=Lax";
        response.writeHead(303, { location: to.startsWith("/") && !to.startsWith("//") ? to : "/", "set-cookie": outward("set-cookie", `${COOKIE}=${await sessionCookie(who, secret)}; ${flags}`) });
        return response.end();
      }
      if (url.pathname === "/__local/sign-out") {
        response.writeHead(303, { location: "/", "set-cookie": outward("set-cookie", `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`) });
        return response.end();
      }
      const asset = /^\/(_next\/static|assets|images|fonts|logos)\//.test(url.pathname);
      if (!asset && (await conditions.apply("page", request, response))) return;
      pass(request, response, PORTS.next);
    } catch (error) { json(response, { message: error.message }, 500); }
  });

  const gateway = http.createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, GATEWAY);
      if (pathname.startsWith("/__local/")) return await control(pathname, request, response, { onData, onReset, info });
      if (building) return json(response, { code: "permission_denied", message: "The API answers no build (scripts/local)" }, 403);
      if (pathname === "/api/sdk/v1/flags") return json(response, { flags: flags() });
      if (await conditions.apply("api", request, response)) return;
      // The chat needs a paid model, so it is not here: a member has no chats, and a question is not answered.
      if (pathname.startsWith("/chat.v1.")) return /\/List\w+$/.test(pathname) ? json(response, {}) : json(response, { code: "unavailable", message: "The local copy has no chat" }, 503);
      const body = await read(request);
      if (pathname.startsWith("/edge/v1/")) return await throughTheEdge(request, response, body);
      pass(request, response, pathname.startsWith("/marketdata.") ? PORTS.market : PORTS.api, body);
    } catch (error) {
      console.error(error);
      if (!response.headersSent) json(response, { code: "internal", message: error.message }, 500);
    }
  });
  return Promise.all([[site, PORTS.site], [gateway, PORTS.gateway]].map(([server, port]) =>
    new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", () => resolve(server)); })));
}

async function control(pathname, request, response, { onData, onReset, info }) {
  if (pathname === "/__local/pages") {
    const found = await pages(async (address) => (await fetch(SITE + address, { headers: { "user-agent": "Mozilla/5.0 shorted-local" } })).text());
    // The redesign is what the browser tests open: say what is known to be wrong on it.
    return json(response, { ...found, pages: found.pages.map((page) => ({ ...page, ...inBrowser(page.address) })) });
  }
  const body = request.method === "POST" ? JSON.parse((await read(request)).toString() || "{}") : null;
  if (body) {
    if (body.look) setLook(body.look);
    if (body.conditions) conditions.set(body.conditions);
    if (body.data) await onData(body.data);
    if (body.reset) await onReset();
  }
  return json(response, { ...info(), look, conditions: conditions.get(), ...(pathname.endsWith("/seen") ? { seen: conditions.seen() } : {}) });
}
