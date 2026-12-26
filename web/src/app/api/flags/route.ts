import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { browserFlagKeys, browserFlagsOn } from "~/@/lib/flags/browser";
import { flaggrState } from "~/@/lib/flags/status";
import { visitorFrom } from "~/@/lib/flags/visitor";

export const dynamic = "force-dynamic";

/**
 * The browser flags that are on for this visitor, for `useFlag`. Never stored: it is one person's.
 * `flaggr` tells a flag that is off from a server that cannot read Flaggr: the release stops on
 * the second (scripts/vercel-release.mjs).
 */
export async function GET() {
  const keys = browserFlagKeys();
  const on = keys.length > 0 ? await browserFlagsOn(keys, visitorFrom((await auth())?.user)) : [];
  return NextResponse.json(
    { on, flaggr: await flaggrState() },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
