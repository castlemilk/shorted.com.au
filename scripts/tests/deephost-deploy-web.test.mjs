import assert from "node:assert/strict";
import { test } from "node:test";
import {
  collectRuntimeEnv,
  deployDeepHostWeb,
  syncDeepHostEnvVars,
} from "../deephost-deploy-web.mjs";

test("submits DeployImage preserving App env/domains and polls until release & commit match", async () => {
  const calls = [];
  let verifyCount = 0;
  let clock = 0;

  const result = await deployDeepHostWeb({
    controlPlaneUrl: "http://deephost-controlplane.deephost.svc.cluster.local:8080/",
    apiToken: "dh_secret_token",
    image: "registry.apps.deephost.benebsworth.com/gamma-systems-pty-ltd/shorted-web:abc123456",
    expectedCommit: "abc1234567890def",
    pollIntervalMs: 100,
    timeoutMs: 5000,
    nowImpl: () => clock,
    sleepImpl: async (ms) => {
      clock += ms;
    },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith("/deephost.v1.ControlPlaneService/DeployImage")) {
        assert.equal(init.headers.Authorization, "Bearer dh_secret_token");
        const body = JSON.parse(init.body);
        assert.deepEqual(body, {
          tenant: "gamma-systems-pty-ltd",
          name: "shorted-web",
          image: "registry.apps.deephost.benebsworth.com/gamma-systems-pty-ltd/shorted-web:abc123456",
          containerPort: 8080,
          healthPath: "/api/version",
          environment: "production",
        });
        assert.equal("domains" in body, false, "must omit domains to preserve App hostnames");
        assert.equal("envSecrets" in body, false, "must omit envSecrets to preserve K8s secret refs");
        return new Response(
          JSON.stringify({
            releaseId: "rel-image-new123",
            image: "registry.apps.deephost.benebsworth.com/gamma-systems-pty-ltd/shorted-web@sha256:deadbeef",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      verifyCount += 1;
      if (verifyCount === 1) {
        return new Response(JSON.stringify({ gitCommit: "old9999" }), {
          status: 200,
          headers: { "content-type": "application/json", "x-dh-release": "rel-image-old" },
        });
      }
      return new Response(JSON.stringify({ gitCommit: "abc1234" }), {
        status: 200,
        headers: { "content-type": "application/json", "x-dh-release": "rel-image-new123" },
      });
    },
  });

  assert.equal(result.releaseId, "rel-image-new123");
  assert.equal(result.verified, true);
  assert.equal(result.liveCommit, "abc1234");
  assert.equal(verifyCount, 2);
});

test("fails fast without leaking token when DeployImage returns HTTP 401", async () => {
  await assert.rejects(
    () =>
      deployDeepHostWeb({
        controlPlaneUrl: "http://deephost-controlplane.deephost.svc.cluster.local:8080",
        apiToken: "super_secret_token_xyz",
        image: "registry.apps.deephost.benebsworth.com/gamma-systems-pty-ltd/shorted-web:abc123456",
        fetchImpl: async () => new Response("unauthorized", { status: 401 }),
      }),
    (err) => {
      assert.match(err.message, /401/);
      assert.doesNotMatch(err.message, /super_secret_token_xyz/);
      return true;
    },
  );
});

test("collectRuntimeEnv picks only non-empty allowlisted keys", () => {
  const picked = collectRuntimeEnv({
    NEXTAUTH_SECRET: "auth-secret-1",
    FLAGGR_API_KEY: "flg_live_123",
    FLAGGR_SERVICE_ID: "service-1792895635757",
    SHORTED_SSR_BYPASS_SECRET: "   ",
    REVALIDATION_SECRET: "",
    UNRELATED_KEY: "ignored",
  });
  assert.deepEqual(picked, {
    NEXTAUTH_SECRET: "auth-secret-1",
    FLAGGR_API_KEY: "flg_live_123",
    FLAGGR_SERVICE_ID: "service-1792895635757",
  });
});

test("syncs non-empty runtimeEnv via SetAppEnvVar before DeployImage", async () => {
  const sequence = [];
  const result = await deployDeepHostWeb({
    controlPlaneUrl: "http://deephost-controlplane.deephost.svc.cluster.local:8080",
    apiToken: "dh_secret_token",
    image: "registry.apps.deephost.benebsworth.com/gamma-systems-pty-ltd/shorted-web:abc123456",
    verifyUrl: "",
    runtimeEnv: {
      NEXTAUTH_SECRET: "nextauth-val",
      FLAGGR_API_KEY: "flaggr-val",
      FLAGGR_SERVICE_ID: "service-1792895635757",
      EMPTY_IGNORED: "",
    },
    fetchImpl: async (url, init) => {
      const rpc = url.split("/").pop();
      const body = JSON.parse(init.body);
      sequence.push({ rpc, body });
      if (rpc === "SetAppEnvVar") {
        assert.equal(init.headers.Authorization, "Bearer dh_secret_token");
        assert.equal(body.tenant, "gamma-systems-pty-ltd");
        assert.equal(body.app, "shorted-web");
        assert.equal(body.environment, "production");
        return new Response(JSON.stringify({ variable: { name: body.name } }), { status: 200 });
      }
      return new Response(JSON.stringify({ releaseId: "rel-image-synced" }), { status: 200 });
    },
  });

  assert.deepEqual(
    sequence.map((s) => (s.rpc === "SetAppEnvVar" ? `SetAppEnvVar:${s.body.name}` : s.rpc)),
    [
      "SetAppEnvVar:NEXTAUTH_SECRET",
      "SetAppEnvVar:FLAGGR_API_KEY",
      "SetAppEnvVar:FLAGGR_SERVICE_ID",
      "DeployImage",
    ],
  );
  assert.deepEqual(result.syncedEnvKeys, [
    "NEXTAUTH_SECRET",
    "FLAGGR_API_KEY",
    "FLAGGR_SERVICE_ID",
  ]);
});

test("syncDeepHostEnvVars fails fast without leaking secret value or token", async () => {
  await assert.rejects(
    () =>
      syncDeepHostEnvVars({
        controlPlaneUrl: "http://deephost-controlplane.deephost.svc.cluster.local:8080",
        apiToken: "dh_tok_never_leak",
        envVars: { FLAGGR_API_KEY: "flg_secret_never_leak" },
        fetchImpl: async () => new Response("forbidden", { status: 403 }),
      }),
    (err) => {
      assert.match(err.message, /FLAGGR_API_KEY/);
      assert.match(err.message, /403/);
      assert.doesNotMatch(err.message, /dh_tok_never_leak/);
      assert.doesNotMatch(err.message, /flg_secret_never_leak/);
      return true;
    },
  );
});
