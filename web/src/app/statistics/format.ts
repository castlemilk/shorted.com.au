// "$28.4 billion" for the citable sentence; "$28.4B" for tiles/tables.
export function formatAudLong(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)} billion`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(0)} million`;
  return `$${Math.round(value).toLocaleString("en-AU")}`;
}

export function formatAudShort(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(0)}M`;
  return `$${Math.round(value).toLocaleString("en-AU")}`;
}
