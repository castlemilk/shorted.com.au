#!/usr/bin/env node
/**
 * Releases the shorted-web image to DeepHost, with no stored credential.
 *
 * Cuttlefish signs a five-minute identity token that says which repository, branch, workflow and job
 * this is. DeepHost's console checks it against the one job it lists for shorted-web and
 * gives back a five-minute token for one purpose: pushing that app's image, or deploying it.
 *
 *   check   finds out before the build whether DeepHost accepts this job
 *   flaggr  gives the site there $FLAGGR_API_KEY and $FLAGGR_SERVICE_ID, unless Flaggr already answers it
 *   push    pushes $DEEPHOST_IMAGE and writes `image=<repository>@sha256:…` to $GITHUB_OUTPUT
 *   deploy  deploys $DEEPHOST_IMAGE (a digest) and waits until the site serves $SHORTED_RELEASE_SHA
 *
 * DeepHost keeps the app's domains and settings. This identity can write those two and no others,
 * and can read none.
 */
import { spawn } from "node:child_process";
import { appendFile } from "node:fs/promises";

export const DEEPHOST_CONSOLE = "https://console.deephost.benebsworth.com";
export const DEEPHOST_REPOSITORY = "registry.apps.deephost.benebsworth.com/gamma-systems-pty-ltd/shorted-web";
const SITE = "https://gamma-systems-pty-ltd-shorted-web.apps.deephost.benebsworth.com";
const VERIFY_URL = `${SITE}/api/version`;
const FLAGGR_SETTINGS = ["FLAGGR_API_KEY", "FLAGGR_SERVICE_ID"];
const ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const TIMEOUT_MS = 30_000;

/** This job's identity, signed by Cuttlefish for DeepHost's console and nobody else. */
async function identityToken({ env, audience, fetchImpl }) {
  const url = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const token = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !token) {
    throw new Error("Cuttlefish gave this job no identity. It needs `id-token: write`, on a rig that keeps jobs apart.");
  }
  const res = await fetchImpl(`${url}${url.includes("?") ? "&" : "?"}audience=${encodeURIComponent(audience)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const { value } = res.ok ? await res.json().catch(() => ({})) : {};
  if (!value) throw new Error(`Cuttlefish did not sign this job's identity (${res.status})`);
  return value;
}

/** A five-minute DeepHost token for one purpose: "registry:push", "app:settings" or "image:deploy". */
export async function deephostToken(scope, { env = process.env, consoleUrl = DEEPHOST_CONSOLE, fetchImpl = fetch } = {}) {
  const assertion = await identityToken({ env, audience: consoleUrl, fetchImpl });
  const res = await fetchImpl(`${consoleUrl}/oauth/publisher/token`, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope,
      client_assertion_type: ASSERTION_TYPE,
      client_assertion: assertion,
    }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const { access_token: token } = res.ok ? await res.json().catch(() => ({})) : {};
  if (token) return token;
  if (res.status === 401 || res.status === 503) {
    throw new Error(
      `DeepHost does not accept this job (${res.status}). internal/console/publishers.json in castlemilk/deephost must list this repository, branch, workflow and job, and that version of the console must be live.`,
    );
  }
  throw new Error(`DeepHost gave no ${scope} token (${res.status})`);
}

/** Runs a command and resolves with its output. `input` goes to stdin, never into the arguments. */
function run(command, args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(output) : reject(new Error(`${command} ${args[0]} failed (${code})`))));
    child.stdin.end(input ?? "");
  });
}

/**
 * Pushes the image and returns it by digest. A token lasts five minutes and the upload can take
 * longer, so a failed push starts again with a new one. Layers that arrived are not sent twice.
 */
export async function pushImage(image, { attempts = 4, getToken = () => deephostToken("registry:push"), runImpl = run } = {}) {
  if (!image?.startsWith(`${DEEPHOST_REPOSITORY}:`)) throw new Error(`DEEPHOST_IMAGE must be a tag of ${DEEPHOST_REPOSITORY}`);
  const registry = DEEPHOST_REPOSITORY.split("/")[0];
  try {
    for (let attempt = 1; ; attempt += 1) {
      const token = await getToken();
      try {
        await runImpl("docker", ["login", registry, "-u", "deephost", "--password-stdin"], { input: token });
        const output = await runImpl("docker", ["push", image]);
        const digest = /digest: (sha256:[0-9a-f]{64})/.exec(output)?.[1];
        if (!digest) throw new Error("docker push named no digest");
        return `${DEEPHOST_REPOSITORY}@${digest}`;
      } catch (err) {
        if (attempt >= attempts) throw err;
        console.log(`Push ${attempt} of ${attempts} did not finish: ${err.message}. Trying again with a new token.`);
      }
    }
  } finally {
    await runImpl("docker", ["logout", registry]).catch(() => {});
  }
}

/**
 * Gives DeepHost the two settings the site needs to read its flags. A write restarts the version
 * that is running, so a site that Flaggr answers is left alone. Values never reach a log or an error.
 */
export async function setFlaggrSettings({
  env = process.env,
  consoleUrl = DEEPHOST_CONSOLE,
  siteUrl = SITE,
  fetchImpl = fetch,
  getToken = () => deephostToken("app:settings", { env, consoleUrl, fetchImpl }),
} = {}) {
  const missing = FLAGGR_SETTINGS.filter((name) => !env[name]?.trim());
  if (missing.length > 0) throw new Error(`${missing.join(" and ")} must be in Cuttlefish for DeepHost to read the feature flags`);

  const live = await fetchImpl(`${siteUrl}/api/flags`, { headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    .then((res) => (res.ok ? res.json() : {}))
    .catch(() => ({}));
  if (live.flaggr === "answered") return [];

  const token = await getToken();
  for (const name of FLAGGR_SETTINGS) {
    const res = await fetchImpl(`${consoleUrl}/api/app/environment`, {
      method: "PUT",
      redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name, value: env[name].trim() }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({}));
      throw new Error(`DeepHost did not take ${name} (${res.status}): ${error ?? "no reason given"}`);
    }
  }
  return FLAGGR_SETTINGS;
}

export async function deployDeepHostWeb({
  image,
  expectedCommit = "",
  consoleUrl = DEEPHOST_CONSOLE,
  verifyUrl = VERIFY_URL,
  timeoutMs = 180_000,
  pollIntervalMs = 5_000,
  fetchImpl = fetch,
  getToken = () => deephostToken("image:deploy", { consoleUrl, fetchImpl }),
  sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)),
  nowImpl = () => Date.now(),
}) {
  if (!image?.startsWith(`${DEEPHOST_REPOSITORY}@sha256:`)) throw new Error(`DEEPHOST_IMAGE must be a digest of ${DEEPHOST_REPOSITORY}`);

  // Domains and settings are left out, so DeepHost keeps the app's own.
  const res = await fetchImpl(`${consoleUrl}/api/deploy/image`, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await getToken()}` },
    body: JSON.stringify({ image, container_port: 8080, health_path: "/api/version" }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`DeepHost refused the image (${res.status}): ${text.slice(0, 300)}`);
  let releaseId = "";
  try {
    releaseId = JSON.parse(text).release_id || "";
  } catch {
    // Reported below.
  }
  if (!releaseId) throw new Error(`DeepHost named no release: ${text.slice(0, 200)}`);

  const deadline = nowImpl() + timeoutMs;
  const expectedPrefix = expectedCommit.slice(0, 7).toLowerCase();
  let lastObserved = "no response yet";
  while (nowImpl() < deadline) {
    try {
      const checkRes = await fetchImpl(verifyUrl, {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const liveRelease = checkRes.headers.get("x-dh-release") || "";
      const body = checkRes.ok ? await checkRes.json().catch(() => ({})) : {};
      const liveCommit = String(body.gitCommit || "").toLowerCase();
      if (checkRes.ok && (!liveRelease || liveRelease === releaseId) && liveCommit.startsWith(expectedPrefix)) {
        return { releaseId, image, liveRelease, liveCommit };
      }
      lastObserved = `status=${checkRes.status} release=${liveRelease || "-"} commit=${liveCommit || "-"}`;
    } catch (err) {
      lastObserved = err instanceof Error ? err.message : String(err);
    }
    await sleepImpl(pollIntervalMs);
  }
  throw new Error(`Timed out waiting for DeepHost release ${releaseId} (commit ${expectedPrefix || "any"}) at ${verifyUrl}; last=${lastObserved}`);
}

const commands = {
  async check() {
    await deephostToken("registry:push");
    console.log("DeepHost accepts this job.");
  },
  async flaggr() {
    const written = await setFlaggrSettings();
    console.log(written.length > 0 ? `Gave DeepHost ${written.join(" and ")}.` : "DeepHost can read Flaggr already, so its settings stay as they are.");
  },
  async push() {
    const image = await pushImage(process.env.DEEPHOST_IMAGE);
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `image=${image}\n`);
    console.log(`Pushed ${image}`);
  },
  async deploy() {
    const result = await deployDeepHostWeb({
      image: process.env.DEEPHOST_IMAGE,
      expectedCommit: process.env.SHORTED_RELEASE_SHA || "",
    });
    console.log(`✅ DeepHost release ${result.releaseId} live (${result.liveCommit})`);
  },
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const command = commands[process.argv[2]];
  if (!command) {
    console.error("Usage: deephost-deploy-web.mjs check|flaggr|push|deploy");
    process.exit(2);
  }
  command().catch((err) => {
    console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
