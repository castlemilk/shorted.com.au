# Shorted MCP Server

> Served at `/docs/mcp.md`. This file is `public/docs/mcp-markdown.md` — a
> public file at `public/docs/mcp.md` would collide with the route and make
> Next.js refuse to build ("A conflicting public file and page file was found").
> Same arrangement as `/docs/api.md`.

Shorted exposes its data to MCP-capable clients — Claude, ChatGPT, Cursor, and
anything else speaking the Model Context Protocol — over streamable HTTP.

```
https://api.shorted.com.au/mcp
```

Protocol version **2026-07-28**, negotiating back through `2025-11-25`,
`2025-06-18`, `2025-03-26` and `2024-11-05`. No install step, no account, no
token — and if your client supports OAuth, adding the URL is the whole setup:
it will discover the flow, open a browser once, and come back authorised.

## What it covers

Thirty-two read-only data tools across five domains (the six alert tools below are
separate, behind their own scope):

- **Market and stocks** — ASIC short positions for ASX-listed securities,
  rankings, industry treemaps, squeeze candidates, price and short-interest
  history, director trades, peer comparison, search, a screener, per-stock news,
  and published weekly/monthly/yearly reports. Also five named stock-picking
  strategies (`list_strategies`, `get_strategy_picks`: Zanger Breakout, CAN
  SLIM, Minervini Trend Template, a crowded-short breakout and quality
  compounders, each stock scored pass/fail/unknown rule by rule; `sort_by`
  reorders the picks by growth, return on equity, margins, P/E or market cap
  without changing their rank) and company fundamentals
  (`get_stock_fundamentals`: statement lines per period with per-field
  provenance, quality ratios, and market cap, P/E and P/B at the latest close,
  in each company's reporting currency). Ratios that are not meaningful for
  banks and insurers, and P/E and P/B for non-AUD or currency-converted
  statements and CDI listings, are withheld, and the result says why.
  `get_stock_briefing` returns one stock's stock-picker ratings, its dividend
  history, company signals (collected by a language model from web search, with
  no source link) and the latest results filing Shorted has parsed.
- **Housing** — official ABS/RBA house-price series, per-suburb profiles with
  Census and electoral overlays, and derived price-drop aggregates.
- **Economy** — the ABS/RBA economic-series layer (CPI, labour, trade, state
  final demand, approvals, retail, population) and company-to-state exposure.
- **Politicians** — the federal Registers of Members' and Senators' Interests.
- **Ownership** — who holds an ASX stock (`get_stock_ownership`: its
  substantial holders from ASX notices, and the index ETFs and super fund
  options that hold it) and what one institution holds
  (`get_institution_holdings`). A sum of substantial holdings is what the
  notices disclose, not a share of the company, and a super fund disclosure is
  one investment option, not the whole fund.

Three **resources** carry the context the tools cannot: how to read a short
interest figure, what each domain covers and what is deliberately excluded, and
how access and limits work. Three **prompts** compose the tools into briefings:
`short_interest_briefing`, `suburb_housing_brief`, `market_wrap`.

The live catalog — every tool, its description, its domain, its JSON input
schema — is at
[`https://api.shorted.com.au/mcp/catalog.json`](https://api.shorted.com.au/mcp/catalog.json),
and is rendered at the end of this page. It is generated from the server's own
tool registry, so it cannot drift from what the server actually serves.

## Connecting

### Claude Code

```bash
claude mcp add --transport http shorted https://api.shorted.com.au/mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "shorted": {
      "type": "http",
      "url": "https://api.shorted.com.au/mcp"
    }
  }
}
```

### ChatGPT

In a Developer-mode connector, add a custom MCP server with the URL
`https://api.shorted.com.au/mcp`. Authentication **None** works; **OAuth** also
works and needs nothing configured — no client id, no secret, no URLs. The
connector registers itself.

### Any other client

Point it at `https://api.shorted.com.au/mcp` as a **streamable HTTP** (not SSE,
not stdio) MCP server. Authentication is optional. The endpoint is stateless: it
does not issue session IDs, so a client that load-balances requests across
connections works without affinity.

### Checking it by hand

The catalog is a plain GET and needs no MCP client:

```bash
curl -s https://api.shorted.com.au/mcp/catalog.json | head -40
```

The MCP endpoint itself is JSON-RPC over POST and answers in
`text/event-stream`, so pipe it to a reader that tolerates SSE rather than to a
JSON parser.

## Signing in (optional)

OAuth 2.1 **identifies you**, and raises your limits wherever per-caller quotas
are applied (see below — they are not, today). Today it lifts `get_strategy_picks`
from the top 10 of the ranking to up to 25 rows. It does not unlock tools: all
thirty work anonymously, and none is reserved for a paid plan. There is
nothing to configure — point a client at the URL and it does the rest:

1. It calls a tool, gets `401` with
   `WWW-Authenticate: Bearer resource_metadata="…"`, or reads the server card.
2. It fetches
   [`/.well-known/oauth-protected-resource/mcp`](https://api.shorted.com.au/.well-known/oauth-protected-resource/mcp)
   and then
   [`/.well-known/oauth-authorization-server`](https://api.shorted.com.au/.well-known/oauth-authorization-server).
3. It registers itself — either by RFC 7591 dynamic registration at
   `/oauth/register`, or by handing us its Client ID Metadata Document URL.
4. It opens `https://shorted.com.au/oauth/authorize` in a browser. You sign in
   and see which client is asking, where it will receive access, and what it
   will be able to read. Nothing is issued until you approve.
5. It exchanges the code at `/oauth/token` with PKCE (S256 only).

Scopes, all read-only: `shorts:read`, `housing:read`, `economy:read`,
`politics:read`. A request that names no scope is granted those four. The fifth,
`alerts:write`, is the one write scope and is never granted by default: a client
must ask for it by name (see "Your alerts" below). Access tokens last an hour;
refresh tokens rotate on every use, and reusing a rotated one revokes the whole
family.

## Your alerts (`alerts:write`)

Signed-in users can manage their own short-interest alerts from here. Alerts are
for **Premium** subscribers. The alert tools appear only for a connection whose
token carries `alerts:write`. Anonymous callers and read-only connections never see
them, and calling one by name without the scope fails.

How an anonymous or read-only client finds them: the list shows one extra tool,
`manage_my_alerts`. It takes no input and does nothing itself. Calling it starts
sign-in: the server answers with an authorization challenge (HTTP 401 for an
anonymous connection, 403 `insufficient_scope` for one that lacks the scope), and
your client opens the Shorted sign-in page. Once you approve `alerts:write`, the
six alert tools replace it.

- `list_my_alerts`: your alerts, newest first, with status and last delivery.
- `create_alert`: a stock or industry alert, emailed to your verified address. Needs
  an active Premium subscription, and at most 50 active alerts per account.
- `pause_alert` and `resume_alert`: pausing needs no subscription, so you can always
  stop one. Resuming needs Premium.
- `delete_alert`: removes an alert and its history. It cannot be undone.
- `list_my_alert_history`: the reports your alerts fired on, the stocks that moved,
  and whether the email was sent.

Every alert action applies the same rules as the alerts page on shorted.com.au: the
same validation, the same limit of 50 active alerts, and the same Premium rule for
creating and resuming. One difference: the page can save an alert before your email
is verified, but these tools refuse to create one without a verified address, because
an alert is only ever emailed to a verified address. Each action counts as one call
against your usage limit. You act only on your own alerts; the tools take no account
identifier.

## Access, limits and caveats

**Anonymous works.** No token is required.

**The limit in force today is at the edge.** The endpoint sits behind
Cloudflare, which applies a tier-blind per-IP ceiling — **60 requests per 10
seconds and 300 per minute** for anonymous MCP callers, counted per HTTP request
rather than per tool call. A normal agent turn is comfortably inside it; a tight
loop is not. On HTTP 429, honour `Retry-After`.

**Per-caller tier quotas are not currently applied.** When they are, they will
be the [API tier](https://shorted.com.au/pricing) numbers, counted **per tool
call** — the handshake, `tools/list`, `resources/list` and `prompts/list` free,
and a JSON-RPC batch charged for each call it carries. A batch may carry at most 20
tool calls; a larger one is refused with a 400 and none of its calls run:

| | Per minute | Per month |
|---|---|---|
| Anonymous (by IP) | 30 | 500 |
| Signed in, free | 60 | 1,000 |
| Signed in, Premium | 60 | 1,000 |
| Signed in, API Access | 120 | 10,000 |

`GET /mcp/catalog.json` reports which of these is true for the deployment you
are talking to (`authentication.rateLimits.enforced`); it is read from the
server's own configuration, so it cannot be stale. When a per-caller limit does
fire, the rejection is a JSON-RPC error whose `data` says which limit fired, its
ceiling, when it resets and where to raise it — the same facts are on the
response headers (`X-RateLimit-Detail`, `Retry-After`).

**Every result carries its data in both forms.** `structuredContent` holds the
result; the text content holds a one-line summary followed by the same result
as JSON, so a client that shows its model only the text still gets every row.
The two daily series are thinned by default and take `full_resolution=true` for
every session: `get_stock_prices` (open, high, low, close, adjusted close,
volume) and `get_stock_history` (short percent, short positions, shares on
issue).

**The data tools are read-only.** The only write capability is your own alerts,
behind `alerts:write` as described above.

**Short-interest data is T+4.** ASIC publishes with a four trading-day delay, so
the most recent figure any tool returns is already several days old. It is also
short *interest* — positioning — not short-sale flow.

**Some things are permanently absent.** Individual property listings, addresses
and agents are never republished (the crawl licence permits derived aggregates
only); the register of politicians' interests carries no amounts, quantities or
values; and parliamentary prose is reproduced verbatim or not at all, because
the source is CC BY-NC-ND. Read the `shorted://catalog/coverage` resource before
concluding a gap is a bug.

**Nothing here is financial advice.**

## Related

- [MCP server card (SEP-1649)](https://shorted.com.au/.well-known/mcp/server-card.json)
- [Tool catalog](https://api.shorted.com.au/mcp/catalog.json)
- [HTTP API reference](https://shorted.com.au/docs/api.md) — the same data,
  for whole-market pulls and non-MCP clients
- [OpenAPI 3.1 description](https://shorted.com.au/openapi.json)
- [Site overview for agents](https://shorted.com.au/llms.txt)
- [Glossary](https://shorted.com.au/glossary)

Questions: support@shorted.com.au


## Native views and mentions

In hosts supporting [OpenAI MCP extensions](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md),
`list_top_shorts` also opens the Market overview from the sidebar or as a chat tab.
It accepts an empty argument object and returns the same structured ranking as
ordinary MCP clients. The embedded view supports host themes, stock inspection,
and `/stocks/{code}` deep links.

`search_stock_mentions` searches companies/tickers for composer references. Each
`shorted://stocks/{code}` reference resolves to current reported stock data through
`resources/read`. An empty query is valid and returns no suggestions. Tool calls
and resource reads count towards the app-layer quota when it is enabled;
`initialize`, `tools/list`, `resources/list` and `prompts/list` remain free.

Administrators connect **separately** to `https://api.shorted.com.au/mcp/admin` for
job visibility, publishing, (with `users:read`) account and subscriber data, and
(with `crawl:authorize`) authorizing BrandBrain housing crawl rigs.
Request `jobs:read` for monitoring-only access.
The public server never advertises admin jobs or accepts admin tokens. Existing
admin connections must reconnect after deployment to approve the new read scope.
