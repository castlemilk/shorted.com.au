/**
 * Aggregator summaries (Google News especially) often carry literal HTML
 * entities and just restate the headline plus the outlet name — decode the
 * entities and drop summaries that add nothing over the headline.
 */
export function displaySummary(article: {
  headline: string;
  summary?: string;
}): string {
  if (!article.summary) return "";
  const decoded = article.summary
    .replace(/&nbsp;/g, " ")
    .replace(/&#0*39;|&apos;|&rsquo;|&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  const normalize = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const headline = normalize(article.headline);
  const summary = normalize(decoded);
  // "Headline  Outlet" style summaries: identical or barely longer than the
  // headline itself — noise, not a summary.
  if (headline && summary.startsWith(headline)) {
    const extra = summary.slice(headline.length).trim();
    if (extra.split(" ").filter(Boolean).length <= 4) return "";
  }
  return decoded;
}
