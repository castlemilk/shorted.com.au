import { type Metadata } from "next";
import { PulseContent } from "./pulse-content";

// A placeholder for a feature that is not built (see pulse-content.tsx), so it
// is kept out of the index with its links still followed. The route stays so
// old links land on an honest page instead of a 404.
export const metadata: Metadata = {
  // No brand: the root layout's `%s | Shorted` template appends it.
  title: "Market Pulse",
  description: "Market Pulse is in development. It is not available yet and is not part of any plan.",
  robots: { index: false, follow: true },
};

export default function PulsePage() {
  return <PulseContent />;
}
