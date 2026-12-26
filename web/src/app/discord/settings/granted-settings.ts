import { cookies } from "next/headers";

import { withTimeout } from "~/app/chart/[code]/image/chart-data";
import { discordData } from "~/@/lib/discord/data";
import { resolveSettings } from "~/@/lib/discord/settings";
import {
  SETTINGS_COOKIE,
  readSettingsGrant,
} from "~/@/lib/discord/settings-link";
import { firestoreSettingsStore } from "~/@/lib/discord/settings-store";

/** How long the page waits for the default stock's name before going without. */
const NAME_TIMEOUT_MS = 2500;

/** The settings the visitor's grant opens, or null when they hold no valid grant. */
export async function loadGrantedSettings() {
  const jar = await cookies();
  const grant = readSettingsGrant(jar.get(SETTINGS_COOKIE)?.value);
  if (!grant) return null;

  // Fresh: this page edits what is stored, so it never shows a minute-old copy.
  const stored = await firestoreSettingsStore.get(grant.scope, { fresh: true });
  const settings = resolveSettings(stored);
  const summary = settings.code
    ? await withTimeout(
        discordData.stockSummary(settings.code),
        NAME_TIMEOUT_MS,
        null,
      )
    : null;
  return { grant, stored, settings, summary };
}
