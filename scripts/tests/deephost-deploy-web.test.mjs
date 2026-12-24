import assert from "node:assert/strict";
import { test } from "node:test";
import { deployDeepHostWeb } from "../deephost-deploy-web.mjs";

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
