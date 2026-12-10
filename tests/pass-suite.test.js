const assert = require("assert");

process.env.ADMIN_PASSWORD = "TestAdmin#9988";
process.env.VIEWER_PASSWORD = "TestViewer#7766";
process.env.VOLUNTEER_PASSWORD = "TestVolunteer#5544";
process.env.AUTH_SECRET = "test-hmac-secret-at-least-32-chars-long";

const raceDb = require("../api/_lib/race-db");
const authHandler = require("../api/auth");
const raceHandler = require("../api/race");
const verifyHandler = require("../api/verify");

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

function getAuthHeaders(loginRes) {
  const list = loginRes.headers["set-cookie"] || [];
  const pairs = [];
  let csrf = "";
  list.forEach((c) => {
    const first = String(c).split(";")[0];
    pairs.push(first);
    if (first.startsWith("mm26_csrf=")) csrf = decodeURIComponent(first.split("=")[1]);
  });
  return { cookie: pairs.join("; "), "x-csrf-token": csrf };
}

async function run() {
  raceDb.resetMemoryRaceForTests();

  const adminLogin = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.2.0.1" }, body: { credential: process.env.ADMIN_PASSWORD } }, adminLogin);
  const adminHdr = getAuthHeaders(adminLogin);

  const volLogin = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.2.0.2" }, body: { credential: process.env.VOLUNTEER_PASSWORD } }, volLogin);
  const volHdr = getAuthHeaders(volLogin);

  // Import 3 trial runners: Sanju, Seebu, Sanu
  const imp = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: {
      op: "import_batch",
      filename: "trial_3_runners.xlsx",
      sheetName: "Runners",
      runners: [
        { name: "Sanju", phone: "9847000001", dob: "1994-01-10", category: "10 KM - Open Run", jerseySize: 40, team: "" },
        { name: "Seebu", phone: "9847000002", dob: "1992-05-12", category: "5 KM - Men", jerseySize: 42, team: "Trackfit Pandikkad" },
        { name: "Sanu", phone: "9847000003", dob: "1996-08-20", category: "5 KM - Women", jerseySize: 36, team: "Team IKIGAI" },
      ],
    },
  }, imp);
  assert.strictEqual(imp.statusCode, 200);

  // Lock BIBs
  const lock = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: { op: "generate_bibs", lock: true, sortWithin: "source", expectedVersion: imp.body.raceState.version },
  }, lock);
  assert.strictEqual(lock.statusCode, 200);

  const sanju = lock.body.raceState.runners.find((r) => r.name === "Sanju");
  const seebu = lock.body.raceState.runners.find((r) => r.name === "Seebu");
  const sanu = lock.body.raceState.runners.find((r) => r.name === "Sanu");
  assert.ok(sanju.qrToken && sanju.qrToken.length === 32);
  assert.strictEqual(sanju.bibNumber, "1001");
  assert.strictEqual(seebu.bibNumber, "2001");
  assert.strictEqual(sanu.bibNumber, "3001");

  // Edit Sanju -> qrToken and BIB must remain unchanged, and /api/verify must show latest name
  const edit = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: {
      op: "edit_runner",
      runnerId: sanju.id,
      expectedVersion: lock.body.raceState.version,
      runner: { name: "Sanju Melattur Long Name Test", phone: "9847000099", category: "10 KM - Open Run", jerseySize: 44, dob: "1994-01-10" },
    },
  }, edit);
  assert.strictEqual(edit.statusCode, 200);
  const editedSanju = edit.body.raceState.runners.find((r) => r.id === sanju.id);
  assert.strictEqual(editedSanju.qrToken, sanju.qrToken);
  assert.strictEqual(editedSanju.bibNumber, "1001");

  // Public /api/verify -> valid, latest name, NO phone/dob/address
  const pubVer = mockRes();
  await verifyHandler({ method: "GET", headers: {}, query: { t: sanju.qrToken } }, pubVer);
  assert.strictEqual(pubVer.statusCode, 200);
  assert.strictEqual(pubVer.body.valid, true);
  assert.strictEqual(pubVer.body.name, "Sanju Melattur Long Name Test");
  assert.strictEqual(pubVer.body.bibNumber, "1001");
  assert.strictEqual(pubVer.body.jerseySize, 44);
  assert.strictEqual(pubVer.body.phone, undefined);
  assert.strictEqual(pubVer.body.dob, undefined);
  assert.strictEqual(pubVer.body.canEditKit, undefined);

  // Volunteer /api/verify -> includes canEditKit & distribution
  const volVer = mockRes();
  await verifyHandler({ method: "GET", headers: { cookie: volHdr.cookie }, query: { t: sanju.qrToken } }, volVer);
  assert.strictEqual(volVer.statusCode, 200);
  assert.strictEqual(volVer.body.canEditKit, true);
  assert.strictEqual(volVer.body.role, "volunteer");
  assert.ok(volVer.body.distribution);

  // Delete Sanju -> qrToken immediately invalidated (404)
  const del = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: { op: "delete_runner", runnerId: sanju.id, expectedVersion: edit.body.raceState.version },
  }, del);
  assert.strictEqual(del.statusCode, 200);

  const revokedVer = mockRes();
  await verifyHandler({ method: "GET", headers: {}, query: { t: sanju.qrToken } }, revokedVer);
  assert.strictEqual(revokedVer.statusCode, 404);
  assert.strictEqual(revokedVer.body.valid, false);

  // Malformed token -> 400
  const badVer = mockRes();
  await verifyHandler({ method: "GET", headers: {}, query: { t: "bad!" } }, badVer);
  assert.strictEqual(badVer.statusCode, 400);

  console.log("ALL DIGITAL RUNNER PASS & QR VERIFICATION TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
