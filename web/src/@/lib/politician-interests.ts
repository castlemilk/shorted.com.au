/**
 * The register-of-interests takedown switch, as the navigation sees it.
 *
 * POLITICIAN_INTERESTS_ENABLED is a takedown control, not a feature flag: it is
 * ON by default and exists so a contested surface can be withdrawn quickly.
 * §6.3 open item 2 recorded that flipping it left the nav entry pointing at a
 * page that now renders empty: an invitation to a reader, mid-takedown, to look
 * at a page about named individuals that we have deliberately emptied.
 *
 * Read from a NEXT_PUBLIC_ var because the headers are client components. It is
 * deliberately DEFAULT-ON and only an explicit falsey value hides the entry,
 * matching registerEnabled() in politicians.go exactly: a nav that hid itself
 * whenever an env var was merely unset would take the feature down on every
 * environment that had not been told about it.
 */
export function politicianInterestsEnabled(): boolean {
  switch ((process.env.NEXT_PUBLIC_POLITICIAN_INTERESTS_ENABLED ?? "").trim().toLowerCase()) {
    case "false":
    case "0":
    case "no":
    case "off":
      return false;
    default:
      return true;
  }
}
