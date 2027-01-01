import { NextResponse, type NextRequest } from "next/server";
import { setFavourite } from "~/app/actions/favourites";
import { auth } from "~/server/auth";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

/**
 * Adds or removes one of the member's favourite stocks: `{ code, on }`. An address of its own and
 * not a server action, because a browser can finish this request after the member has left the
 * page, and drops an action's.
 */
export async function PUT(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Sign in first" }, { ...NO_STORE, status: 401 });
  const body = (await request.json().catch(() => null)) as { code?: unknown; on?: unknown } | null;
  if (typeof body?.code !== "string" || typeof body.on !== "boolean")
    return NextResponse.json({ error: "Invalid request" }, { ...NO_STORE, status: 400 });
  const codes = await setFavourite(body.code, body.on);
  if (!codes) return NextResponse.json({ error: "Not saved" }, { ...NO_STORE, status: 503 });
  return NextResponse.json({ codes }, NO_STORE);
}
