#!/usr/bin/env node
/**
 * Submits a newly pushed shorted-web container image to DeepHost's ControlPlane
 * (`deephost.v1.ControlPlaneService/DeployImage`) and verifies the live release
 * serves the expected commit SHA on /api/version.
 *
 * Omitting domains, env, and envSecrets preserves the existing App's domains,
 * literal environment variables, and K8s Secret references (per DeepHost's
 * container-images contract).
 */

/**
 * Runtime environment variables synced from CI into DeepHost's write-only
 * `SetAppEnvVar` RPC before `DeployImage` runs, keeping DeepHost in lockstep
 * with `deploy-vercel-prod` so auth cookies, Flaggr server-side evaluation,
 * and SSR bypass headers never drift between origins.
 */
export const DEEPHOST_RUNTIME_ENV_KEYS = [
  "NEXTAUTH_SECRET",
  "NEXTAUTH_URL",
  "ADMIN_EMAILS",
  "FLAGGR_API_KEY",
  "FLAGGR_SERVICE_ID",
  "SHORTED_SSR_BYPASS_SECRET",
  "REVALIDATION_SECRET",
  "MARKET_DATA_API_URL",
  "NEXT_PUBLIC_MARKET_DATA_API_URL",
  "SHORTS_SERVICE_ENDPOINT",
  "NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT",
  "NEXT_PUBLIC_SHORTS_API_URL",
  "AUTH_GOOGLE_ID",
  "AUTH_GOOGLE_SECRET",
  "AUTH_FIREBASE_PROJECT_ID",
  "AUTH_FIREBASE_CLIENT_EMAIL",
  "INTERNAL_SERVICE_SECRET",
  "STRIPE_SECRET_KEY",
  "STRIPE_PUBLISHABLE_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_PRO_PRICE_ID",
  "STRIPE_API_ACCESS_PRICE_ID",
];

/**
 * Collects non-empty runtime env vars from `env` for the allowlisted keys.
 * Empty/whitespace-only entries are omitted so an unset CI secret never
 * overwrites an already-configured value in DeepHost.
 */
export function collectRuntimeEnv(env = process.env, keys = DEEPHOST_RUNTIME_ENV_KEYS) {
  const collected = {};
  for (const key of keys) {
    const raw = env[key];
    if (typeof raw === "string" && raw.trim() !== "") {
      collected[key] = raw;
    }
  }
  return collected;
}

/**
 * Syncs write-only runtime secrets/env vars into DeepHost's managed Secret and
 * App `envSecrets` refs via `ControlPlaneService/SetAppEnvVar`. Never logs or
 * includes secret values or API tokens in error messages.
 */
export async function syncDeepHostEnvVars({
  controlPlaneUrl,
  apiToken,
  tenant = "gamma-systems-pty-ltd",
  appName = "shorted-web",
  environment = "production",
  envVars = {},
  fetchImpl = fetch,
}) {
  if (!controlPlaneUrl) throw new Error("DEEPHOST_CP is required");
  if (!apiToken) throw new Error("DEEPHOST_API_TOKEN is required");

  const entries = Object.entries(envVars).filter(
    ([, value]) => typeof value === "string" && value.trim() !== "",
  );
  if (entries.length === 0) return { synced: [] };

  const endpoint = `${controlPlaneUrl.replace(/\/+$/, "")}/deephost.v1.ControlPlaneService/SetAppEnvVar`;
  const synced = [];
  for (const [name, value] of entries) {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiToken}`,
      },
      body: JSON.stringify({
        tenant,
        app: appName,
        name,
        value,
        environment,
      }),
    });
    if (!res.ok) {
      throw new Error(`DeepHost SetAppEnvVar failed for ${name} (${res.status})`);
    }
    synced.push(name);
  }
  return { synced };
}

export async function deployDeepHostWeb({
  controlPlaneUrl,
  apiToken,
  tenant = "gamma-systems-pty-ltd",
  appName = "shorted-web",
  image,
  containerPort = 8080,
  healthPath = "/api/version",
  environment = "production",
  runtimeEnv = {},
  verifyUrl = "https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com/api/version",
  expectedCommit = "",
  timeoutMs = 180_000,
  pollIntervalMs = 5_000,
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)),
  nowImpl = () => Date.now(),
}) {
  if (!controlPlaneUrl) throw new Error("DEEPHOST_CP is required");
  if (!apiToken) throw new Error("DEEPHOST_API_TOKEN is required");
  if (!image) throw new Error("DEEPHOST_IMAGE is required");

  const { synced: syncedEnvKeys } = await syncDeepHostEnvVars({
    controlPlaneUrl,
    apiToken,
    tenant,
    appName,
    environment,
    envVars: runtimeEnv,
    fetchImpl,
  });

  const endpoint = `${controlPlaneUrl.replace(/\/+$/, "")}/deephost.v1.ControlPlaneService/DeployImage`;
  const submitRes = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiToken}`,
    },
    body: JSON.stringify({
      tenant,
      name: appName,
      image,
      containerPort,
      healthPath,
      environment,
    }),
  });

  const submitText = await submitRes.text();
  if (!submitRes.ok) {
    throw new Error(`DeepHost DeployImage failed (${submitRes.status}): ${submitText.slice(0, 300)}`);
  }

  let submitted;
  try {
    submitted = JSON.parse(submitText);
  } catch {
    throw new Error(`DeepHost DeployImage returned non-JSON response: ${submitText.slice(0, 200)}`);
  }

  const releaseId = submitted.releaseId || submitted.release_id || "";
  const resolvedImage = submitted.image || image;
  if (!releaseId) {
    throw new Error(`DeepHost DeployImage response missing releaseId: ${submitText.slice(0, 200)}`);
  }

  if (!verifyUrl) {
    return { releaseId, image: resolvedImage, verified: false, syncedEnvKeys };
  }

  const deadline = nowImpl() + timeoutMs;
  const expectedPrefix = expectedCommit ? expectedCommit.slice(0, 7).toLowerCase() : "";
  let lastObserved = "no response yet";

  while (nowImpl() < deadline) {
    try {
      const checkRes = await fetchImpl(verifyUrl, {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      });
      const liveRelease = checkRes.headers.get("x-dh-release") || "";
      if (checkRes.ok) {
        const body = await checkRes.json().catch(() => ({}));
        const liveCommit = String(body.gitCommit || "").toLowerCase();
        const releaseMatches = !liveRelease || liveRelease === releaseId;
        const commitMatches = !expectedPrefix || liveCommit.startsWith(expectedPrefix);
        if (releaseMatches && commitMatches) {
          return {
            releaseId,
            image: resolvedImage,
            verified: true,
            liveRelease,
            liveCommit,
            syncedEnvKeys,
          };
        }
        lastObserved = `status=200 release=${liveRelease || "-"} commit=${liveCommit || "-"}`;
      } else {
        lastObserved = `status=${checkRes.status} release=${liveRelease || "-"}`;
      }
    } catch (err) {
      lastObserved = err instanceof Error ? err.message : String(err);
    }
    await sleepImpl(pollIntervalMs);
  }

  throw new Error(
    `Timed out waiting for DeepHost release ${releaseId} (commit ${expectedPrefix || "any"}) at ${verifyUrl}; last=${lastObserved}`,
  );
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const runtimeEnv = collectRuntimeEnv(process.env);
  deployDeepHostWeb({
    controlPlaneUrl: process.env.DEEPHOST_CP || "http://deephost-controlplane.deephost.svc.cluster.local:8080",
    apiToken: process.env.DEEPHOST_API_TOKEN || "",
    tenant: process.env.DEEPHOST_ORG || "gamma-systems-pty-ltd",
    appName: process.env.DEEPHOST_APP || "shorted-web",
    image: process.env.DEEPHOST_IMAGE || "",
    runtimeEnv,
    verifyUrl: process.env.DEEPHOST_VERIFY_URL || "https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com/api/version",
    expectedCommit: process.env.SHORTED_RELEASE_SHA || "",
  })
    .then((result) => {
      if (result.syncedEnvKeys?.length) {
        console.log(`🔐 Synced ${result.syncedEnvKeys.length} runtime env vars to DeepHost (${result.syncedEnvKeys.join(", ")})`);
      }
      console.log(`✅ DeepHost release ${result.releaseId} live (${result.liveCommit || result.image})`);
    })
    .catch((err) => {
      console.error(`❌ ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
