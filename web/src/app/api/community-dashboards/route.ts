import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { auth } from "@/auth";
import { adminDb } from "@/lib/firebase-admin-db";
import { querySnapshotReadCount, withFirestoreCost } from "@/lib/firestore-cost";
import {
  encodeShareableDashboard,
  parsePortableDashboard,
  type ImportedDashboardPayload,
} from "~/@/lib/dashboard-portability";
import {
  sanitizeAuthorAlias,
  sanitizeCommunityCategory,
  type PublishedCommunityDashboard,
} from "~/@/lib/community-dashboards";
import { type DashboardVariables, type WidgetConfig } from "~/@/types/dashboard";

const COLLECTION = "community_dashboards";
const MAX_PUBLIC_LIST = 24;

function serializeTimestamp(val: unknown): string {
  if (typeof val === "string") return val;
  if (val && typeof val === "object" && "toDate" in val && typeof (val as { toDate: unknown }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

export async function GET() {
  try {
    const snap = await withFirestoreCost(
      {
        feature: "community_dashboards",
        collection: COLLECTION,
        operation: "query_get",
        documentsRead: querySnapshotReadCount,
      },
      () =>
        adminDb
          .collection(COLLECTION)
          .orderBy("upvotes", "desc")
          .limit(MAX_PUBLIC_LIST)
          .get(),
    );

    const dashboards: PublishedCommunityDashboard[] = snap.docs
      .map((doc) => {
        const d = doc.data();
        const widgets = Array.isArray(d.widgets) ? (d.widgets as WidgetConfig[]) : [];
        const shareToken = typeof d.shareToken === "string" ? d.shareToken : "";
        if (!shareToken || widgets.length === 0) return null;
        return {
          id: doc.id,
          name: typeof d.name === "string" ? d.name : "Community Desk",
          description: typeof d.description === "string" ? d.description : "",
          category: sanitizeCommunityCategory(d.category),
          authorAlias:
            typeof d.authorAlias === "string" ? d.authorAlias : "Shorted Member",
          widgetCount: widgets.length,
          variables:
            d.variables && typeof d.variables === "object"
              ? (d.variables as DashboardVariables)
              : undefined,
          widgets,
          shareToken,
          upvotes: typeof d.upvotes === "number" ? d.upvotes : 0,
          clones: typeof d.clones === "number" ? d.clones : 0,
          publishedAt: serializeTimestamp(d.publishedAt),
        } as PublishedCommunityDashboard;
      })
      .filter((x): x is PublishedCommunityDashboard => x !== null);

    return NextResponse.json(
      { dashboards },
      {
        headers: {
          "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300",
        },
      },
    );
  } catch (err) {
    console.warn("[community-dashboards] GET fallback empty:", err);
    return NextResponse.json(
      { dashboards: [] },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
        },
      },
    );
  }
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Sign in to publish a dashboard to the community gallery." },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Dashboard payload required." }, { status: 400 });
  }

  const raw = body as Record<string, unknown>;
  let parsed: ImportedDashboardPayload;
  try {
    parsed = await parsePortableDashboard(
      JSON.stringify({
        schemaVersion: 2,
        name: raw.name,
        description: raw.description,
        variables: raw.variables,
        widgets: raw.widgets,
      }),
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Dashboard did not match the portable v2 contract.",
      },
      { status: 400 },
    );
  }

  const shareToken = encodeShareableDashboard({
    name: parsed.name,
    description: parsed.description,
    variables: parsed.variables,
    widgets: parsed.widgets,
  });
  if (!shareToken) {
    return NextResponse.json(
      { error: "Dashboard is too large to publish as a portable desk." },
      { status: 400 },
    );
  }

  const category = sanitizeCommunityCategory(raw.category);
  const authorAlias = sanitizeAuthorAlias(session.user.name);
  const docRef = adminDb.collection(COLLECTION).doc();

  await withFirestoreCost(
    {
      feature: "community_dashboards",
      collection: COLLECTION,
      operation: "set",
      documentsWritten: 1,
    },
    () =>
      docRef.set({
        name: parsed.name,
        description: parsed.description,
        category,
        authorAlias,
        authorId: session.user.id,
        variables: parsed.variables ?? {},
        widgets: parsed.widgets,
        shareToken,
        upvotes: 1,
        clones: 0,
        publishedAt: FieldValue.serverTimestamp(),
      }),
  );

  return NextResponse.json(
    {
      id: docRef.id,
      shareUrl: `/templates?share=${encodeURIComponent(shareToken)}`,
    },
    { status: 201 },
  );
}
