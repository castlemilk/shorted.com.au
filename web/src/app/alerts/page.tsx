import { AlertsContent } from "./alerts-content";
import { loadIndustryNames } from "./industry-names";

// Industry names change at most daily; query-string prefills (?industry=,
// ?stock=, ?threshold=, etc.) are read in the client inside AlertsContent so
// the shell stays statically cacheable (ISR) instead of rendering dynamically
// on every request (~1,400/day).
export const revalidate = 21600;

export { metadata } from "./metadata";

export default async function AlertsPage() {
  const industryNames = await loadIndustryNames();

  return <AlertsContent industryNames={industryNames} />;
}
