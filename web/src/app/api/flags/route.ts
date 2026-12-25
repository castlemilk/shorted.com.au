import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { browserFlagKeys, browserFlagsOn } from "~/@/lib/flags/browser";
import { visitorFrom } from "~/@/lib/flags/visitor";

export const dynamic = "force-dynamic";

/** The browser flags that are on for this visitor, for `useFlag`. Never stored: it is one person's. */
export async function GET() {
  const keys = browserFlagKeys();
  const on = keys.length > 0 ? await browserFlagsOn(keys, visitorFrom((await auth())?.user)) : [];
  return NextResponse.json({ on }, { headers: { "Cache-Control": "private, no-store" } });
}
