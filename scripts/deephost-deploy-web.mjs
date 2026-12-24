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

export async function deployDeepHostWeb({
  controlPlaneUrl,
  apiToken,
  tenant = "gamma-systems-pty-ltd",
  appName = "shorted-web",
  image,
  containerPort = 8080,
  healthPath = "/api/version",
  environment = "production",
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
    return { releaseId, image: resolvedImage, verified: false };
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
  deployDeepHostWeb({
    controlPlaneUrl: process.env.DEEPHOST_CP || "http://deephost-controlplane.deephost.svc.cluster.local:8080",
    apiToken: process.env.DEEPHOST_API_TOKEN || "",
    tenant: process.env.DEEPHOST_ORG || "gamma-systems-pty-ltd",
    appName: process.env.DEEPHOST_APP || "shorted-web",
    image: process.env.DEEPHOST_IMAGE || "",
    verifyUrl: process.env.DEEPHOST_VERIFY_URL || "https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com/api/version",
    expectedCommit: process.env.SHORTED_RELEASE_SHA || "",
  })
    .then((result) => {
      console.log(`✅ DeepHost release ${result.releaseId} live (${result.liveCommit || result.image})`);
    })
    .catch((err) => {
      console.error(`❌ ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
