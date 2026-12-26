import assert from "node:assert/strict";
import { test } from "node:test";
import { DEEPHOST_CONSOLE, DEEPHOST_REPOSITORY, deephostToken, deployDeepHostWeb, pushImage, setFlaggrSettings } from "../deephost-deploy-web.mjs";

const DIGEST = `sha256:${"a1".repeat(32)}`;
const JOB = {
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://ci.example/_apis/oidc/token?api-version=2.0",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token",
};
const json = (body, init) => new Response(JSON.stringify(body), init);

test("the job's identity is exchanged for a token with one purpose", async () => {
  const token = await deephostToken("registry:push", {
    env: JOB,
    fetchImpl: async (url, init) => {
      if (url.startsWith("https://ci.example/")) {
        assert.equal(url, `${JOB.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(DEEPHOST_CONSOLE)}`);
        assert.equal(init.headers.Authorization, "Bearer request-token");
        return json({ value: "signed-identity" });
      }
      assert.equal(url, `${DEEPHOST_CONSOLE}/oauth/publisher/token`);
      assert.equal(init.headers.Authorization, undefined);
      assert.deepEqual(Object.fromEntries(new URLSearchParams(init.body)), {
        grant_type: "client_credentials",
        scope: "registry:push",
        client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        client_assertion: "signed-identity",
      });
      return json({ access_token: "dhpub_x" });
    },
  });
  assert.equal(token, "dhpub_x");
});

test("a job with no identity stops before it asks DeepHost anything", async () => {
  await assert.rejects(deephostToken("registry:push", { env: {}, fetchImpl: () => assert.fail("no request") }), /id-token: write/);
});

test("a refusal says where to list the job, and leaks neither token", async () => {
  for (const status of [401, 503]) {
    await assert.rejects(
      deephostToken("image:deploy", {
        env: JOB,
        fetchImpl: async (url) => (url.startsWith("https://ci.example/") ? json({ value: "signed-identity" }) : json({ error: "invalid_client" }, { status })),
      }),
      (err) => {
        assert.match(err.message, /publishers\.json/);
        assert.doesNotMatch(err.message, /signed-identity|request-token/);
        return true;
      },
    );
  }
});

test("a push that outlives its token starts again with a new one, and signs out", async () => {
  const ran = [];
  let tokens = 0;
  const image = await pushImage(`${DEEPHOST_REPOSITORY}:abc123456`, {
    getToken: async () => `dhpub_${(tokens += 1)}`,
    runImpl: async (command, args, { input } = {}) => {
      ran.push(`${args[0]}${input ? `:${input}` : ""}`);
      assert.ok(!args.some((arg) => arg.includes("dhpub_")), "a token must not be an argument");
      if (args[0] !== "push") return "";
      if (tokens === 1) throw new Error("docker push failed (1)");
      return `abc123456: digest: ${DIGEST} size: 3456\n`;
    },
  });
  assert.equal(image, `${DEEPHOST_REPOSITORY}@${DIGEST}`);
  assert.deepEqual(ran, ["login:dhpub_1", "push", "login:dhpub_2", "push", "logout"]);
});

test("a push that keeps failing gives up and signs out", async () => {
  const ran = [];
  await assert.rejects(
    pushImage(`${DEEPHOST_REPOSITORY}:abc`, {
      attempts: 2,
      getToken: async () => "dhpub_x",
      runImpl: async (_command, args) => {
        ran.push(args[0]);
        if (args[0] === "push") throw new Error("docker push failed (1)");
        return "";
      },
    }),
    /docker push failed/,
  );
  assert.deepEqual(ran, ["login", "push", "login", "push", "logout"]);
});

/** DeepHost, with a site whose /api/flags says `flaggr`, and a console that answers a write with `status`. */
function settingsHost({ flaggr, status = 204 }) {
  const writes = [];
  const fetchImpl = async (url, init) => {
    if (url.endsWith("/api/flags")) return flaggr === undefined ? new Response("not found", { status: 404 }) : json({ on: [], flaggr });
    assert.equal(url, `${DEEPHOST_CONSOLE}/api/app/environment`);
    assert.equal(init.method, "PUT");
    assert.equal(init.headers.Authorization, "Bearer dhpub_settings");
    writes.push(JSON.parse(init.body));
    return status === 204 ? new Response(null, { status }) : json({ error: "kept in a Secret that an operator manages" }, { status });
  };
  return { writes, fetchImpl, getToken: async () => "dhpub_settings", env: { FLAGGR_API_KEY: "flg_secret\n", FLAGGR_SERVICE_ID: "service-1" } };
}

test("a site that cannot read Flaggr gets both settings, and nothing else", async () => {
  for (const flaggr of ["not set up", "no answer", undefined]) {
    const host = settingsHost({ flaggr });
    await setFlaggrSettings(host);
    assert.deepEqual(host.writes, [
      { name: "FLAGGR_API_KEY", value: "flg_secret" },
      { name: "FLAGGR_SERVICE_ID", value: "service-1" },
    ]);
  }
});

test("a site that Flaggr answers is not restarted", async () => {
  const host = settingsHost({ flaggr: "answered" });
  assert.deepEqual(await setFlaggrSettings({ ...host, getToken: () => assert.fail("no token") }), []);
  assert.deepEqual(host.writes, []);
});

test("a setting that is missing or refused stops the release, and no value is repeated", async () => {
  await assert.rejects(setFlaggrSettings({ ...settingsHost({ flaggr: "not set up" }), env: { FLAGGR_API_KEY: "flg_secret", FLAGGR_SERVICE_ID: " " } }), /^Error: FLAGGR_SERVICE_ID must be in Cuttlefish/);
  await assert.rejects(setFlaggrSettings(settingsHost({ flaggr: "not set up", status: 409 })), (err) => {
    assert.match(err.message, /FLAGGR_API_KEY \(409\): kept in a Secret/);
    assert.doesNotMatch(err.message, /flg_secret|dhpub_/);
    return true;
  });
});

test("only this app's repository is pushed or deployed, and only a digest is deployed", async () => {
  await assert.rejects(pushImage("registry.example/other:tag", { getToken: () => assert.fail("no token") }), /must be a tag/);
  for (const image of [undefined, `${DEEPHOST_REPOSITORY}:abc`, `registry.example/other@${DIGEST}`]) {
    await assert.rejects(deployDeepHostWeb({ image, getToken: () => assert.fail("no token") }), /must be a digest/);
  }
});

test("deploys the digest, sends no settings, and waits for the release and commit", async () => {
  let checks = 0;
  let clock = 0;
  const result = await deployDeepHostWeb({
    image: `${DEEPHOST_REPOSITORY}@${DIGEST}`,
    expectedCommit: "abc1234567890def",
    getToken: async () => "dhpub_deploy",
    pollIntervalMs: 100,
    timeoutMs: 5000,
    nowImpl: () => clock,
    sleepImpl: async (ms) => {
      clock += ms;
    },
    fetchImpl: async (url, init) => {
      if (url === `${DEEPHOST_CONSOLE}/api/deploy/image`) {
        assert.equal(init.headers.Authorization, "Bearer dhpub_deploy");
        // Anything more would change the app's domains or settings, or be refused.
        assert.deepEqual(JSON.parse(init.body), {
          image: `${DEEPHOST_REPOSITORY}@${DIGEST}`,
          container_port: 8080,
          health_path: "/api/version",
        });
        return json({ release_id: "rel-new" }, { status: 202 });
      }
      checks += 1;
      return checks === 1
        ? json({ gitCommit: "old9999" }, { headers: { "x-dh-release": "rel-old" } })
        : json({ gitCommit: "abc1234" }, { headers: { "x-dh-release": "rel-new" } });
    },
  });
  assert.equal(result.releaseId, "rel-new");
  assert.equal(result.liveCommit, "abc1234");
  assert.equal(checks, 2);
});

test("a refused image, a missing release and a version that never arrives all fail", async () => {
  const deploy = (response, extra = {}) =>
    deployDeepHostWeb({ image: `${DEEPHOST_REPOSITORY}@${DIGEST}`, getToken: async () => "dhpub_secret", fetchImpl: response, ...extra });
  await assert.rejects(
    deploy(async () => json({ error: "configure this app" }, { status: 403 })),
    (err) => /403.*configure this app/.test(err.message) && !err.message.includes("dhpub_secret"),
  );
  await assert.rejects(deploy(async () => new Response("<html>")), /named no release/);
  let clock = 0;
  await assert.rejects(
    deploy(async (url) => (url.endsWith("/api/deploy/image") ? json({ release_id: "rel-new" }) : json({ gitCommit: "old9999" })), {
      expectedCommit: "abc1234567890def",
      timeoutMs: 1000,
      pollIntervalMs: 500,
      nowImpl: () => clock,
      sleepImpl: async (ms) => {
        clock += ms;
      },
    }),
    /Timed out.*commit=old9999/,
  );
});
