import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin-db";
import { withFirestoreCost } from "@/lib/firestore-cost";

const COLLECTION = "community_dashboards";
const DOC_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!DOC_ID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid dashboard ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const action =
    body && typeof body === "object"
      ? (body as Record<string, unknown>).action
      : null;

  if (action !== "upvote" && action !== "clone") {
    return NextResponse.json(
      { error: "Action must be 'upvote' or 'clone'." },
      { status: 400 },
    );
  }

  const field = action === "upvote" ? "upvotes" : "clones";
  const docRef = adminDb.collection(COLLECTION).doc(id);

  try {
    await withFirestoreCost(
      {
        feature: "community_dashboards",
        collection: COLLECTION,
        operation: "update",
        documentsWritten: 1,
      },
      () => docRef.update({ [field]: FieldValue.increment(1) }),
    );
    return NextResponse.json({ ok: true, action });
  } catch {
    return NextResponse.json({ error: "Dashboard not found." }, { status: 404 });
  }
}
