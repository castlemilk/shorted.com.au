"use server";

import { SHORTS_API_URL } from "./config";
import { requireAdmin } from "~/server/admin";

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ?? "dev-internal-secret";

export interface CreateBroadcastDraftInput {
  type: "weekly_report" | "monthly_report" | "news_digest";
  subject: string;
  htmlBody: string;
  textBody: string;
  sourceRef: string;
}

export interface CreateBroadcastDraftResult {
  ok: boolean;
  id?: string;
  status?: string;
  existed?: boolean;
  error?: string;
}

/**
 * Admin-only server action: stages a broadcast as a `draft` in Postgres so it
 * can be previewed, test-sent with real signed unsubscribe tokens, and
 * explicitly approved before any subscriber is emailed. Never sends emails.
 */
export async function createBroadcastDraft(
  input: CreateBroadcastDraftInput,
): Promise<CreateBroadcastDraftResult> {
  await requireAdmin();

  try {
    const response = await fetch(`${SHORTS_API_URL}/api/admin/broadcasts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${INTERNAL_SECRET}`,
        "x-internal-secret": INTERNAL_SECRET,
        "User-Agent": "Mozilla/5.0 (compatible; ShortedAdmin)",
      },
      body: JSON.stringify(input),
      cache: "no-store",
    });

    if (!response.ok) {
      const text = await response.text();
      return { ok: false, error: text || `HTTP ${response.status}` };
    }

    const data = (await response.json()) as {
      id?: string;
      status?: string;
      existed?: boolean;
    };

    if (!data.id) {
      return { ok: false, error: "Backend did not return a draft ID." };
    }

    return {
      ok: true,
      id: data.id,
      status: data.status ?? "draft",
      existed: Boolean(data.existed),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
