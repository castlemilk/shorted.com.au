# Shorted for Claude

[Shorted](https://shorted.com.au) publishes Australian market and
public-interest data. This plugin connects Claude to Shorted's read-only MCP
server so you can ask about ASX short positions, most-shorted rankings and
squeeze candidates, stock history, prices, fundamentals and ownership,
director trades, Australian housing and economic series, and the federal
Registers of Members' and Senators' Interests.

No account, API key or sign-in is needed.

## Install

Inside Claude Code:

```sh
/plugin marketplace add castlemilk/shorted.com.au
/plugin install shorted@shorted
```

In Claude on the web or desktop, add a custom connector with the URL
`https://api.shorted.com.au/mcp/public`.

Documentation: https://shorted.com.au/docs/mcp.md

## What it contains

- **MCP server** `shorted`: the hosted Shorted server at
  `https://api.shorted.com.au/mcp/public` over Streamable HTTP. Every tool is
  read-only. It also serves three guide resources, three briefing prompts and
  an interactive market overview for hosts that render MCP Apps.
- **Skill `shorted`**: which tools to use for which question, and how to read
  delayed short-interest data, units and sources correctly.

## What it sends and where

The plugin runs no hooks, scripts or local servers. Each tool call goes to
`api.shorted.com.au` with the arguments Claude chooses, such as an ASX code, a
suburb or a series key. No account data is sent because none is needed.
Shorted logs requests (including IP address) for rate limiting and security,
as described in its [privacy policy](https://shorted.com.au/privacy).

## Limits

- Short-interest data comes from ASIC with a four trading-day delay.
- Individual property listings, addresses and agents are never included.
- The tools cannot trade, move money or change anything in an account.
- Nothing returned is financial advice.

## Support

support@shorted.com.au

## License

MIT
