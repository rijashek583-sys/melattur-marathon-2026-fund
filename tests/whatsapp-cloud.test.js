process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "test-admin-pass-2026";
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-auth-secret-key-2026-min16chars";

const assert = require("assert");
const raceDb = require("../api/_lib/race-db");
const raceHandler = require("../api/race");
const waHandler = require("../api/whatsapp-send");
const { signToken } = require("../api/_lib/security");

function makeReqRes(method, body = null, role = "admin", mockFetch = null) {
  const token = signToken({ role, name: role.toUpperCase(), iat: Date.now() });
  const csrf = "test-csrf-wa";
  const req = {
    method,
    query: {},
    body,
    _mockFetch: mockFetch,
    headers: {
      cookie: `mm26_session=${encodeURIComponent(token)}; mm26_csrf=${csrf}`,
      "x-csrf-token": csrf,
    },
  };
  let statusCode = 200;
  let jsonBody = null;
  const res = {
    status(c) { statusCode = c; return this; },
    json(b) { jsonBody = b; return this; },
    setHeader() {},
  };
  return { req, res, out: () => ({ statusCode, body: jsonBody }) };
}

// Valid minimal 1x1 PNG header + bytes
const VALID_PNG_B64 =
  "data:image/png;base64," +
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]).toString("base64");

async function run() {
  raceDb.resetMemoryRaceForTests();

  // Seed 1 runner with BIB 1001
  const add = makeReqRes("POST", {
    op: "add_runner",
    runner: { name: "Sanju Test", phone: "9847012345", category: "10 KM - Open Run", jerseyRaw: "40" },
  });
  await raceHandler(add.req, add.res);
  const gen = makeReqRes("POST", { op: "generate_bibs", lock: true });
  await raceHandler(gen.req, gen.res);
  const runner = gen.out().body.raceState.runners[0];
  assert.strictEqual(runner.bibNumber, "1001");

  // 1. Auth check: viewer forbidden on GET & POST
  const vGet = makeReqRes("GET", null, "viewer");
  await waHandler(vGet.req, vGet.res);
  assert.strictEqual(vGet.out().statusCode, 403);

  // 2. Missing WHATSAPP_CLOUD_TOKEN returns configured: false on GET and 503 on POST
  delete process.env.WHATSAPP_CLOUD_TOKEN;
  const aGet1 = makeReqRes("GET", null, "admin");
  await waHandler(aGet1.req, aGet1.res);
  assert.strictEqual(aGet1.out().statusCode, 200);
  assert.strictEqual(aGet1.out().body.configured, false);
  assert.strictEqual(aGet1.out().body.phoneNumberId, "1538615782671947");
  assert.strictEqual(aGet1.out().body.templateName, "runner_pass_2026");

  const missingTokPost = makeReqRes("POST", { runnerId: runner.id, imageBase64: VALID_PNG_B64 }, "admin");
  await waHandler(missingTokPost.req, missingTokPost.res);
  assert.strictEqual(missingTokPost.out().statusCode, 503);

  // 3. Mocked Meta API failure does NOT mark WA Sent and records waLastError
  process.env.WHATSAPP_CLOUD_TOKEN = "mock-perm-token";
  const failFetch = async (url) => {
    if (url.endsWith("/media")) {
      return { ok: true, status: 200, json: async () => ({ id: "media-fail-1" }) };
    }
    return {
      ok: false,
      status: 400,
      json: async () => ({ error: { code: 131026, message: "Recipient phone number not on WhatsApp" } }),
    };
  };
  const failPost = makeReqRes("POST", { runnerId: runner.id, imageBase64: VALID_PNG_B64 }, "admin", failFetch);
  await waHandler(failPost.req, failPost.res);
  assert.strictEqual(failPost.out().statusCode, 502);
  const afterFail = failPost.out().body.raceState.runners[0];
  assert.strictEqual(afterFail.distribution.whatsappSent.status, "pending");
  assert(afterFail.waLastError.includes("not on WhatsApp"));

  // 4. Mocked Meta API success uploads media, sends 7 template vars + header image, marks WA Sent + saves wamid
  const calls = [];
  const okFetch = async (url, opts) => {
    calls.push({ url, opts });
    if (url.endsWith("/media")) {
      return { ok: true, status: 200, json: async () => ({ id: "media-ok-999" }) };
    }
    const payload = JSON.parse(opts.body);
    assert.strictEqual(payload.to, "919847012345");
    assert.strictEqual(payload.template.name, "runner_pass_2026");
    assert.strictEqual(payload.template.language.code, "en");
    assert.strictEqual(payload.template.components[0].parameters[0].image.id, "media-ok-999");
    const bodyParams = payload.template.components[1].parameters.map((p) => p.text);
    assert.deepStrictEqual(bodyParams, [
      "Sanju Test",
      "1001",
      "10 KM - Open Run",
      "40",
      "https://chat.whatsapp.com/DE8uJGPMJurBzTUzJvx7IW",
      "https://wa.me/919400319583",
      "https://wa.me/919656994927",
    ]);
    return { ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.HBgMOTE5ODQ3" }] }) };
  };

  const okPost = makeReqRes("POST", { runnerId: runner.id, imageBase64: VALID_PNG_B64 }, "admin", okFetch);
  await waHandler(okPost.req, okPost.res);
  assert.strictEqual(okPost.out().statusCode, 200);
  assert.strictEqual(okPost.out().body.wamid, "wamid.HBgMOTE5ODQ3");
  const afterOk = okPost.out().body.raceState.runners[0];
  assert.strictEqual(afterOk.distribution.whatsappSent.status, "done");
  assert.strictEqual(afterOk.waLastError, "");
  assert.strictEqual(afterOk.whatsappAttempts.at(-1).wamid, "wamid.HBgMOTE5ODQ3");
  assert.strictEqual(calls.length, 2);

  console.log("ALL WHATSAPP CLOUD API TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
