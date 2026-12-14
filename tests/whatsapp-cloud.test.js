process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "test-admin-pass-2026";
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-auth-secret-key-2026-min16chars";

const assert = require("assert");
const raceDb = require("../api/_lib/race-db");
const raceHandler = require("../api/race");
const waHandler = require("../api/whatsapp-send");
const webhookHandler = require("../api/whatsapp-webhook");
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

  // 5. GET ?checkTemplate=1 returns both runner_pass_2026 and bib_kit_collection_2026 statuses
  const checkFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: [
        { name: "runner_pass_2026", language: "en", status: "APPROVED", category: "UTILITY" },
        { name: "bib_kit_collection_2026", language: "en", status: "PENDING", category: "UTILITY" },
      ],
    }),
  });
  const chkReq = makeReqRes("GET", null, "admin", checkFetch);
  chkReq.req.query = { checkTemplate: "1" };
  await waHandler(chkReq.req, chkReq.res);
  assert.strictEqual(chkReq.out().statusCode, 200);
  assert.strictEqual(chkReq.out().body.templates.runner_pass_2026.approved, true);
  assert.strictEqual(chkReq.out().body.templates.bib_kit_collection_2026.approved, false);
  assert.strictEqual(chkReq.out().body.templates.bib_kit_collection_2026.status, "PENDING");

  // 6. POST bib_kit_collection_2026 is blocked (400) when PENDING
  const pendingColPost = makeReqRes("POST", { runnerId: runner.id, template: "bib_kit_collection_2026" }, "admin", checkFetch);
  await waHandler(pendingColPost.req, pendingColPost.res);
  assert.strictEqual(pendingColPost.out().statusCode, 400);
  assert(pendingColPost.out().body.error.includes("PENDING"));

  // 7. POST bib_kit_collection_2026 succeeds (200) when APPROVED, text-only with 4 params, preserving runner_pass_2026
  const approvedColFetch = async (url, opts) => {
    if (url.includes("/message_templates")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            { name: "runner_pass_2026", language: "en", status: "APPROVED", category: "UTILITY" },
            { name: "bib_kit_collection_2026", language: "en", status: "APPROVED", category: "UTILITY" },
          ],
        }),
      };
    }
    const payload = JSON.parse(opts.body);
    assert.strictEqual(payload.to, "919847012345");
    assert.strictEqual(payload.template.name, "bib_kit_collection_2026");
    assert.strictEqual(payload.template.language.code, "en");
    assert.strictEqual(payload.template.components.length, 1);
    assert.deepStrictEqual(
      payload.template.components[0].parameters.map((p) => p.text),
      ["Sanju Test", "1001", "https://wa.me/919400319583", "https://wa.me/919656994927"]
    );
    return { ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.BIBCOL123" }] }) };
  };
  const okColPost = makeReqRes("POST", { runnerId: runner.id, template: "bib_kit_collection_2026" }, "admin", approvedColFetch);
  await waHandler(okColPost.req, okColPost.res);
  assert.strictEqual(okColPost.out().statusCode, 200);
  const afterBoth = okColPost.out().body.raceState.runners[0];
  assert.strictEqual(afterBoth.whatsappTemplates.runner_pass_2026.status, "sent");
  assert.strictEqual(afterBoth.whatsappTemplates.bib_kit_collection_2026.status, "sent");
  assert.strictEqual(afterBoth.whatsappTemplates.bib_kit_collection_2026.wamid, "wamid.BIBCOL123");

  // 8. Webhook GET verification & POST delivery status updates
  const whGetOk = makeReqRes("GET", null, "admin");
  whGetOk.req.query = { "hub.mode": "subscribe", "hub.verify_token": "mm26_wa_webhook_2026", "hub.challenge": "123456" };
  let sentChallenge = null;
  whGetOk.res.send = (v) => { sentChallenge = v; };
  await webhookHandler(whGetOk.req, whGetOk.res);
  assert.strictEqual(whGetOk.out().statusCode, 200);
  assert.strictEqual(sentChallenge, "123456");

  const whGetBad = makeReqRes("GET", null, "admin");
  whGetBad.req.query = { "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "123456" };
  await webhookHandler(whGetBad.req, whGetBad.res);
  assert.strictEqual(whGetBad.out().statusCode, 403);

  const whPost = makeReqRes("POST", {
    entry: [{
      changes: [{
        value: {
          statuses: [{ id: "wamid.BIBCOL123", status: "delivered", timestamp: "1797160000" }],
        },
      }],
    }],
  });
  await webhookHandler(whPost.req, whPost.res);
  assert.strictEqual(whPost.out().statusCode, 200);
  assert.strictEqual(whPost.out().body.updated, 1);
  const afterWh = await raceDb.loadRaceState();
  assert.strictEqual(afterWh.runners[0].whatsappDeliveryStatus, "delivered");
  assert.strictEqual(afterWh.runners[0].whatsappTemplates.bib_kit_collection_2026.deliveryStatus, "delivered");

  // 9. Webhook failure automatically unticks whatsapp2Sent and sets status="failed"
  const whFail = makeReqRes("POST", {
    entry: [{
      changes: [{
        value: {
          statuses: [{ id: "wamid.BIBCOL123", status: "failed", timestamp: "1797160100", errors: [{ title: "Spam Rate limit hit" }] }],
        },
      }],
    }],
  });
  await webhookHandler(whFail.req, whFail.res);
  assert.strictEqual(whFail.out().statusCode, 200);
  const afterFailWh = await raceDb.loadRaceState();
  assert.strictEqual(afterFailWh.runners[0].whatsappTemplates.bib_kit_collection_2026.status, "failed");
  assert.strictEqual(afterFailWh.runners[0].distribution.whatsapp2Sent.status, "pending");

  console.log("ALL WHATSAPP CLOUD API TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
