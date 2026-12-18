// Unit tests for /api/track (Live Race Tracking: U-Turn & Finish)
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "test-admin-pass-2026";
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-auth-secret-key-2026-min16chars";

const assert = require("assert");
const trackHandler = require("../api/track");
const { signToken } = require("../api/_lib/security");

function makeReq(method, role, body = null, query = {}) {
  const token = signToken({ role, name: role === "volunteer" ? "vol-1" : role, iat: Date.now() });
  const csrf = "test-csrf-token-123";
  return {
    method,
    query,
    headers: {
      cookie: `mm26_session=${encodeURIComponent(token)}; mm26_csrf=${csrf}`,
      ...(method === "POST" ? { "x-csrf-token": csrf } : {}),
    },
    body,
  };
}

function makeRes() {
  const out = { statusCode: 200, headers: {}, body: null };
  return {
    setHeader(k, v) { out.headers[k] = v; },
    status(c) { out.statusCode = c; return this; },
    json(b) { out.body = b; return out; },
    _out: out,
  };
}

async function run() {
  trackHandler.resetMemoryTrackForTests();

  // 1. Initial GET returns rev=1 and empty records
  let res = makeRes();
  await trackHandler(makeReq("GET", "volunteer"), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.ok, true);
  assert.strictEqual(res._out.body.unchanged, false);
  const rev1 = res._out.body.rev;
  assert.strictEqual(rev1, 1);

  // 2. Conditional GET with sinceRev=1 returns unchanged=true
  res = makeRes();
  await trackHandler(makeReq("GET", "volunteer", null, { sinceRev: String(rev1) }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.unchanged, true);

  // 3. Viewer cannot POST
  res = makeRes();
  await trackHandler(makeReq("POST", "viewer", { runnerId: "r1", bibNumber: "1001", point: "uturn", action: "mark" }), res);
  assert.strictEqual(res._out.statusCode, 403);

  // 4. Volunteer marks U-Turn for runner r1
  res = makeRes();
  await trackHandler(makeReq("POST", "volunteer", { runnerId: "r1", bibNumber: "1001", point: "uturn", action: "mark" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.record.uturn.done, true);
  assert.strictEqual(res._out.body.rev, 2);

  // 5. Second volunteer trying to mark U-Turn for r1 gets 409 duplicate
  res = makeRes();
  await trackHandler(makeReq("POST", "volunteer", { runnerId: "r1", bibNumber: "1001", point: "uturn", action: "mark" }), res);
  assert.strictEqual(res._out.statusCode, 409);
  assert.strictEqual(res._out.body.duplicate, true);
  assert.strictEqual(res._out.body.record.uturn.done, true);

  // 6. Volunteer with stale sinceRev=1 gets updated records immediately
  res = makeRes();
  await trackHandler(makeReq("GET", "volunteer", null, { sinceRev: "1" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.unchanged, false);
  assert.strictEqual(res._out.body.rev, 2);
  assert.strictEqual(res._out.body.records.r1.uturn.done, true);

  // 7. Volunteer marks Finish for r1
  res = makeRes();
  await trackHandler(makeReq("POST", "volunteer", { runnerId: "r1", bibNumber: "1001", point: "finish", action: "mark" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.record.finish.done, true);
  assert.strictEqual(res._out.body.rev, 3);

  // 8. Volunteer/Tracker cannot start_race (403), Admin can start_race (200) & stop_race (200)
  res = makeRes();
  await trackHandler(makeReq("POST", "volunteer", { action: "start_race", group: "5km" }), res);
  assert.strictEqual(res._out.statusCode, 403);

  res = makeRes();
  await trackHandler(makeReq("POST", "tracker", { action: "start_race", group: "5km" }), res);
  assert.strictEqual(res._out.statusCode, 403);

  res = makeRes();
  await trackHandler(makeReq("POST", "admin", { action: "start_race", group: "5km" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.ok(res._out.body.meta.starts["5km"]);

  // 9. Duplicate start_race for 5km returns 409
  res = makeRes();
  await trackHandler(makeReq("POST", "admin", { action: "start_race", group: "5km" }), res);
  assert.strictEqual(res._out.statusCode, 409);

  // 10. Tracker cannot stop_race (403), Admin can stop_race (200) & reset_race (200)
  res = makeRes();
  await trackHandler(makeReq("POST", "tracker", { action: "stop_race", group: "5km" }), res);
  assert.strictEqual(res._out.statusCode, 403);

  res = makeRes();
  await trackHandler(makeReq("POST", "admin", { action: "stop_race", group: "5km" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.ok(res._out.body.meta.stoppedAt["5km"]);

  res = makeRes();
  await trackHandler(makeReq("POST", "volunteer", { action: "reset_race", group: "5km" }), res);
  assert.strictEqual(res._out.statusCode, 403);

  res = makeRes();
  await trackHandler(makeReq("POST", "admin", { action: "reset_race", group: "5km" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.meta.starts["5km"], null);

  // 11. Admin undoes U-Turn for r1
  res = makeRes();
  await trackHandler(makeReq("POST", "admin", { runnerId: "r1", bibNumber: "1001", point: "uturn", action: "undo" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.record.uturn, null);
  assert.strictEqual(res._out.body.record.finish.done, true);

  // 12. Volunteer cannot reset_all (403), Admin can reset_all (200)
  res = makeRes();
  await trackHandler(makeReq("POST", "volunteer", { action: "reset_all" }), res);
  assert.strictEqual(res._out.statusCode, 403);

  res = makeRes();
  await trackHandler(makeReq("POST", "admin", { action: "reset_all" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.deepStrictEqual(res._out.body.records, {});
  assert.strictEqual(res._out.body.meta.starts["10km"], null);
  assert.strictEqual(res._out.body.meta.starts["5km"], null);

  // 13. Tracker role can mark checkpoints (200) but cannot reset_all (403)
  res = makeRes();
  await trackHandler(makeReq("POST", "tracker", { runnerId: "r2", bibNumber: "1002", point: "uturn", action: "mark" }), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.record.uturn.done, true);

  res = makeRes();
  await trackHandler(makeReq("POST", "tracker", { action: "reset_all" }), res);
  assert.strictEqual(res._out.statusCode, 403);

  console.log("ALL LIVE RACE TRACKING TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
