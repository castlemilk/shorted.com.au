// Runtime Flaggr feature-flag evaluation for automated newsroom runs.
//
// Lets operators toggle the daily automated newsroom ON/OFF, switch between
// auto-publish and draft-review mode, and disable AI artwork generation in
// Flaggr without redeploying Terraform or pushing code.
//
// Protocol mirrors services/edge-worker/prewarm.js:
//   POST ${FLAGGR_API_URL}/api/flags/evaluate
//   Authorization: Bearer ${FLAGGR_API_KEY}
//   { flagKey, serviceId, environment, defaultValue, context: { targetingKey } }

export const FLAGGR_DEFAULT_API_URL = "https://flaggr.dev";
export const NEWSROOM_DAILY_ENABLED_FLAG = "newsroom-daily-enabled";
export const NEWSROOM_DAILY_AUTO_PUBLISH_FLAG = "newsroom-daily-auto-publish";
export const NEWSROOM_DAILY_WITH_IMAGES_FLAG = "newsroom-daily-with-images";

export interface FlagEvalResult {
  value: boolean;
  source: "flaggr" | "fallback";
  reason?: string;
}

export interface NewsroomDailyFlagResolution {
  enabled: boolean;
  autoPublish: boolean;
  withImages: boolean;
  sources: {
    enabled: "flaggr" | "fallback";
    autoPublish: "flaggr" | "fallback";
    withImages: "flaggr" | "fallback";
  };
}

export function isFlaggrConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    typeof env.FLAGGR_API_KEY === "string" &&
    env.FLAGGR_API_KEY.trim().length > 0 &&
    typeof env.FLAGGR_SERVICE_ID === "string" &&
    env.FLAGGR_SERVICE_ID.trim().length > 0
  );
}

/**
 * Evaluate a single boolean flag from Flaggr.
 * Returns `fallback` when Flaggr is not configured or unreachable.
 */
export async function evaluateFlaggrBoolean(
  flagKey: string,
  fallback: boolean,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<FlagEvalResult> {
  if (!isFlaggrConfigured(env)) {
    return { value: fallback, source: "fallback", reason: "unconfigured" };
  }

  const apiKey = env.FLAGGR_API_KEY!.trim();
  const serviceId = env.FLAGGR_SERVICE_ID!.trim();
  const environment = (env.FLAGGR_ENVIRONMENT ?? "production").trim() || "production";
  const apiUrl = (env.FLAGGR_API_URL ?? FLAGGR_DEFAULT_API_URL)
    .trim()
    .replace(/\/+$/, "");

  try {
    const resp = await fetchImpl(`${apiUrl}/api/flags/evaluate`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        flagKey,
        serviceId,
        environment,
        defaultValue: fallback,
        context: { targetingKey: "newsroom-daily" },
      }),
      signal:
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(3_000)
          : undefined,
    });
    if (!resp.ok) {
      return { value: fallback, source: "fallback", reason: `http_${resp.status}` };
    }
    const data = (await resp.json()) as { value?: unknown; reason?: string };
    if (data && typeof data.value === "boolean") {
      return { value: data.value, source: "flaggr", reason: data.reason };
    }
    return { value: fallback, source: "fallback", reason: "invalid_payload" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { value: fallback, source: "fallback", reason: `error:${msg.slice(0, 80)}` };
  }
}

/**
 * Resolve runtime switches for `newsroom-daily`.
 *
 * - Local CLI runs (no FLAGGR_API_KEY/FLAGGR_SERVICE_ID): enabled=true and
 *   CLI options (`autoPublish`, `withImages`) apply verbatim.
 * - Cloud Run / Flaggr-configured runs:
 *   - `newsroom-daily-enabled` defaults fail-closed (`false`) so an unreachable
 *     Flaggr endpoint never spends LLM/image budget unexpectedly.
 *   - `newsroom-daily-auto-publish` falls back to `cliOpts.autoPublish` (which
 *     is `false` on the scheduled job, keeping draft-only as the safe fallback).
 *   - `newsroom-daily-with-images` falls back to `cliOpts.withImages`.
 */
export async function resolveNewsroomDailyFlags(
  cliOpts: { autoPublish: boolean; withImages: boolean },
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<NewsroomDailyFlagResolution> {
  if (!isFlaggrConfigured(env)) {
    return {
      enabled: true,
      autoPublish: cliOpts.autoPublish,
      withImages: cliOpts.withImages,
      sources: {
        enabled: "fallback",
        autoPublish: "fallback",
        withImages: "fallback",
      },
    };
  }

  const [enabled, autoPublish, withImages] = await Promise.all([
    evaluateFlaggrBoolean(NEWSROOM_DAILY_ENABLED_FLAG, false, env, fetchImpl),
    evaluateFlaggrBoolean(NEWSROOM_DAILY_AUTO_PUBLISH_FLAG, cliOpts.autoPublish, env, fetchImpl),
    evaluateFlaggrBoolean(NEWSROOM_DAILY_WITH_IMAGES_FLAG, cliOpts.withImages, env, fetchImpl),
  ]);

  return {
    enabled: enabled.value,
    autoPublish: autoPublish.value,
    withImages: withImages.value,
    sources: {
      enabled: enabled.source,
      autoPublish: autoPublish.source,
      withImages: withImages.source,
    },
  };
}
