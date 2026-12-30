// src/pages holds one page, the one for an outage. For a site with such a folder Next types these
// hooks as possibly null, since they are in a page of that folder. Every component here is drawn by
// src/app, where they never are.
import "next/navigation";

declare module "next/navigation" {
  export function useSearchParams(): import("next/navigation").ReadonlyURLSearchParams;
  export function usePathname(): string;
  export function useSelectedLayoutSegments(): string[];
  export function useParams<
    T extends Record<string, string | string[]> = Record<string, string | string[]>,
  >(): T;
}
