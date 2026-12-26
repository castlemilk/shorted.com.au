/** The ways in, each with the page that explains it. */
export const ROUTES_IN = [
  {
    title: "The API",
    href: "/docs/api",
    body: "Consult the endpoint documentation for available fields, authentication, rate limits and usage quotas.",
  },
  {
    title: "The MCP server",
    href: "/docs/mcp.md",
    body: "See the MCP guide for supported tools and authentication.",
  },
  {
    title: "Short position panel",
    href: "/docs/api/get--v1-panel",
    body: "GET /v1/panel provides metered access to short positions. Check the quota cost before requesting a range and check for a terminal error before using a streamed response.",
  },
  {
    title: "Dataset sources",
    href: "/data",
    body: "Browse the datasets and find their sources, suggested citations and API documentation.",
  },
  {
    title: "The feed",
    href: "/feed.xml",
    body: "RSS for the reports, the blog and the news desk, so a reader does not need to poll pages.",
  },
];
