// What a signed-in member's account would hold: a made-up plan, an app asking for access and a
// chat with real shapes. sample-free has no plan.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const kept = join(dirname(fileURLToPath(import.meta.url)), "../../web/src/@/components/chat/__fixtures__/tool-results");
const tool = (toolName, args, name) => ({ toolName, arguments: JSON.stringify(args), result: readFileSync(join(kept, `${name}.json`), "utf8") });
const SCOPES = {
  "shorts:read": "Read ASX short-selling positions, stock details and market data", "housing:read": "Read Australian house prices, suburb statistics and price drops",
  "economy:read": "Read Australian economic series and state economic data", "politics:read": "Read federal politicians' declared registers of interests",
  "alerts:write": "Create, pause, resume and delete own short-interest alerts, and read their history; creating or resuming one needs Premium",
};
export const conversations = [["c1", "BHP short interest and what directors did", "BHP", 1, 6], ["c2", "Most shorted stocks this week", "", 26, 4], ["c3", "How does short interest relate to the cash rate?", "", 80, 2]].map(([id, title, contextStockCode, hours, messageCount]) => ({ id, title, contextStockCode, messageCount, createdAt: new Date(Date.now() - (hours + 1) * 36e5).toISOString(), updatedAt: new Date(Date.now() - hours * 36e5).toISOString() }));
const cite = (reference, url) => ({ sourceType: "asic", reference, url });
const says = (id, role, content, more = {}) => ({ id, role: role === "me" ? "MESSAGE_ROLE_USER" : "MESSAGE_ROLE_ASSISTANT", content, createdAt: new Date().toISOString(), ...more });
export const reply = {
  text: "BHP's reported short position is **1.61%** of shares on issue, up from 0.95% a year ago.\n\n- The rise came in two steps, in late October and in December.\n- Directors were net buyers over the same months.\n\n| Period | Short position |\n| --- | --- |\n| A year ago | 0.95% |\n| Today | 1.61% |\n\nThat is still low for a company of its size.",
  toolCalls: () => [tool("query_short_positions", { product_code: "BHP", period: "1y" }, "query_short_positions-bhp-1y"), tool("get_director_trades", { stock_code: "BHP" }, "get_director_trades-bhp")],
  citations: [cite("ASIC short position reports", "https://example.com/asic")],
};
const history = () => [
  says("m1", "me", "How heavily is BHP shorted, and have directors been buying?"),
  says("m2", "it", reply.text, { toolCalls: reply.toolCalls(), citations: reply.citations }),
  says("m3", "me", "Compare it with its peers, and show me the ten most shorted stocks."),
  says("m4", "it", "BHP sits below its peers. The ten most shorted stocks are in the table.", { toolCalls: [tool("get_peer_comparison", { stock_code: "BHP" }, "get_peer_comparison-bhp"), tool("get_top_shorts", { limit: 10 }, "get_top_shorts-10"), tool("get_stock_details", { product_code: "BHP" }, "get_stock_details-bhp")] }),
  says("m5", "me", "And the cash rate over the same time?"),
  says("m6", "it", "The cash rate and inflation, side by side:", { toolCalls: [tool("get_economic_series", { series: ["cash_rate", "cpi"] }, "get_economic_series-cash-rate-cpi")] }),
];
export function members(path, ask, headers) {
  if (path === "/oauth/consent/describe") {
    const wanted = String(ask.scope || "shorts:read housing:read economy:read politics:read").split(" ");
    return { issuer: "https://api.shorted.com.au", client_id: ask.client_id, client_name: "Claude", redirect_uri: ask.redirect_uri, scope: wanted.join(" "), scopes: wanted.map((scope) => ({ scope, description: SCOPES[scope] ?? scope })) };
  }
  if (path.endsWith("/GetMySubscription")) {
    const free = headers["x-user-id"] === "sample-free";
    return free ? { hasSubscription: false } : { hasSubscription: true, status: "SUBSCRIPTION_STATUS_ACTIVE", tier: "SUBSCRIPTION_TIER_PREMIUM", currentPeriodEnd: "2027-01-20T00:00:00Z", cancelAtPeriodEnd: false, stripeCustomerId: "sample" };
  }
  if (path.endsWith("/ListConversations")) return { conversations, totalCount: conversations.length };
  if (path.endsWith("/GetConversationHistory")) return { conversationId: ask.conversationId, title: conversations[0].title, contextStockCode: "BHP", messages: history() };
  return null;
}

const frame = (flag, value) => { const body = Buffer.from(JSON.stringify(value)); const head = Buffer.alloc(5); head[0] = flag; head.writeUInt32BE(body.length, 1); return Buffer.concat([head, body]); };
/** One answer, a few words at a time, in the chat service's own framing. */
export async function stream(r) {
  r.setHeader("content-type", "application/connect+json");
  r.write(frame(0, { conversationId: "c1" }));
  for (const word of reply.text.match(/.{1,14}/gs)) { r.write(frame(0, { chunk: word })); await new Promise((d) => setTimeout(d, 60)); }
  r.write(frame(0, { isComplete: true, toolCalls: reply.toolCalls(), citations: reply.citations }));
  r.end(frame(2, {}));
}
