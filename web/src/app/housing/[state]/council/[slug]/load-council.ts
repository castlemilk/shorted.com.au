import { notFound, permanentRedirect } from "next/navigation";

import { SITE, councilChartGroups, councilKeyFacts, councilPath, kindNote } from "~/@/lib/housing/council-page";
import { STATE_NAMES, slugToState } from "~/@/lib/housing/states";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getCouncilProfile } from "~/app/actions/getHousing";
import { NotFoundError } from "~/app/actions/withRetry";

export async function load(state: string, slug: string) {
  const code = slugToState(state);
  if (!code) return { code: undefined, profile: undefined };
  try {
    const res = await getCouncilProfile(code, slug);
    return { code, profile: res?.profile };
  } catch (error) {
    if (error instanceof NotFoundError) return { code, profile: undefined, missing: true };
    throw error;
  }
}

/** What a council's page shows, its 404 or redirect, or null while its data cannot be read. */
export async function loadCouncil({ state, slug }: { state: string; slug: string }) {
  const { code, profile, missing } = await load(state, slug);
  if (!code || missing) notFound();
  if (!profile?.summary || !profile.council) {
    // A transient API failure: cache the shell for a minute only, so ISR retries soon.
    await bailOnEmptyRender();
    return null;
  }

  const s = profile.summary;
  const c = profile.council;
  // The API resolves /council/Sydney to sydney; serve one URL per council.
  if (s.slug && s.slug !== slug) permanentRedirect(councilPath(code, s.slug));
  // Repeated fields default to [] on the wire; guard anyway so a partial cached
  // entry degrades to missing sections rather than a crash.
  const suburbs = profile.suburbs ?? [];
  // A council with members whose member-suburb block failed to load is a
  // partial render: serve it, but do not let ISR pin it for a day.
  if (s.memberSuburbCount > 0 && suburbs.length === 0) await bailOnEmptyRender();
  const neighbours = profile.neighbours ?? [];
  const stateName = STATE_NAMES[code]!;
  const pageUrl = `${SITE}${councilPath(code, s.slug)}`;
  const note = kindNote(code, s.kind, s.displayName);
  const charts = councilChartGroups(profile.series ?? []);
  const facts = councilKeyFacts(s);
  const dominant = suburbs.filter((x) => x.dominant).length;

  return {
    code, profile, summary: s, council: c, suburbs, neighbours, stateName, pageUrl, note, charts, facts, dominant,
  };
}
