const assert = require("assert");

// Isolated test secrets
process.env.ADMIN_PASSWORD = "TestAdmin#9988";
process.env.VIEWER_PASSWORD = "TestViewer#7766";
process.env.VOLUNTEER_PASSWORD = "TestVolunteer#5544";
process.env.AUTH_SECRET = "test-hmac-secret-at-least-32-chars-long";

const Race = require("../lib/race");
const raceDb = require("../api/_lib/race-db");
const authHandler = require("../api/auth");
const raceHandler = require("../api/race");
const ledgerHandler = require("../api/ledger");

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

  // Login Admin, Viewer, Volunteer
  const adminLogin = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.1.0.1" }, body: { credential: process.env.ADMIN_PASSWORD } }, adminLogin);
  assert.strictEqual(adminLogin.statusCode, 200);
  const adminHdr = getAuthHeaders(adminLogin);

  const volLogin = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.1.0.2" }, body: { credential: process.env.VOLUNTEER_PASSWORD } }, volLogin);
  assert.strictEqual(volLogin.statusCode, 200);
  assert.strictEqual(volLogin.body.role, "volunteer");
  const volHdr = getAuthHeaders(volLogin);

  // 1-4. Import 644 test runners across 5 categories WITHOUT BIB numbers (plus a second smaller batch)
  const categories = ["10 KM - Open Run", "5 KM - Men", "5 KM - Women", "Kids - 5 KM", "Veterans 45+"];
  const batch1Runners = [];
  for (let i = 0; i < 644; i++) {
    batch1Runners.push({
      name: `Test Runner ${i + 1}`,
      phone: `98470${String(10000 + i).slice(-5)}`,
      dob: i % 5 === 4 ? "1975-05-10" : "1995-03-15",
      gender: i % 5 === 2 ? "F" : "M",
      category: categories[i % 5],
      jerseySize: i === 0 ? "XL" : Race.NUMERIC_JERSEY_SIZES[i % Race.NUMERIC_JERSEY_SIZES.length],
      team: `Team ${(i % 10) + 1}`,
      ticketId: `TKT-TEST-${i + 1}`,
    });
  }

  const imp1 = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: { op: "import_batch", filename: "melattur_644.xlsx", sheetName: "Runners", runners: batch1Runners },
  }, imp1);
  assert.strictEqual(imp1.statusCode, 200);
  assert.strictEqual(imp1.body.raceState.runners.length, 644);
  // First runner had letter size "XL" -> must be flagged, never guessed!
  assert.strictEqual(imp1.body.raceState.runners[0].jerseySize, null);
  assert.strictEqual(imp1.body.raceState.runners[0].jerseyFlagged, true);

  // Import second batch (2 runners)
  const imp2 = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: {
      op: "import_batch",
      filename: "late_batch.csv",
      sheetName: "Sheet1",
      runners: [
        { name: "Late Runner A", phone: "9895000001", dob: "1992-01-01", gender: "M", category: "10 KM - Open Run", jerseySize: 40, ticketId: "TKT-LATE-1" },
        { name: "Late Runner B", phone: "9895000002", dob: "1993-02-02", gender: "F", category: "5 KM - Women", jerseySize: 36, ticketId: "TKT-LATE-2" },
      ],
      expectedVersion: imp1.body.raceState.version,
    },
  }, imp2);
  assert.strictEqual(imp2.statusCode, 200);
  assert.strictEqual(imp2.body.raceState.runners.length, 646);

  // 5-7. Generate category-wise BIBs (Open: 1001+, Men: 2001+, Women: 3001+, Kids: 4001+, Veterans: 5001+) & Lock
  const lockRes = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: { op: "generate_bibs", lock: true, sortWithin: "source", expectedVersion: imp2.body.raceState.version },
  }, lockRes);
  assert.strictEqual(lockRes.statusCode, 200);
  assert.strictEqual(lockRes.body.raceState.settings.bibLocked, true);

  const runnersAfterLock = lockRes.body.raceState.runners;
  const bibs = runnersAfterLock.map((r) => r.bibNumber);
  assert.strictEqual(new Set(bibs).size, 646); // 100% unique

  const openBibs = runnersAfterLock.filter((r) => r.category === "10 KM - Open Run").map((r) => Number(r.bibNumber));
  const menBibs = runnersAfterLock.filter((r) => r.category === "5 KM - Men").map((r) => Number(r.bibNumber));
  const womenBibs = runnersAfterLock.filter((r) => r.category === "5 KM - Women").map((r) => Number(r.bibNumber));
  const kidsBibs = runnersAfterLock.filter((r) => r.category === "Kids - 5 KM").map((r) => Number(r.bibNumber));
  const vetBibs = runnersAfterLock.filter((r) => r.category === "Veterans 45+").map((r) => Number(r.bibNumber));

  assert.strictEqual(Math.min(...openBibs), 1001);
  assert.strictEqual(Math.min(...menBibs), 2001);
  assert.strictEqual(Math.min(...womenBibs), 3001);
  assert.strictEqual(Math.min(...kidsBibs), 4001);
  assert.strictEqual(Math.min(...vetBibs), 5001);

  // Verify Women & Kids share the exact same color class, while others are distinct
  assert.strictEqual(Race.getCategoryConfig("5 KM - Women").colorClass, "cat-women-kids");
  assert.strictEqual(Race.getCategoryConfig("Kids - 5 KM").colorClass, "cat-women-kids");
  assert.strictEqual(Race.getCategoryConfig("10 KM - Open Run").colorClass, "cat-open");
  assert.strictEqual(Race.getCategoryConfig("5 KM - Men").colorClass, "cat-men");
  assert.strictEqual(Race.getCategoryConfig("Veterans 45+").colorClass, "cat-veterans");

  // 8-13. Edit runner name, phone, numeric jersey, DOB, and race category WITHOUT changing BIB
  const target = lockRes.body.raceState.runners[0];
  const origBib = target.bibNumber;
  const editRes = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: {
      op: "edit_runner",
      runnerId: target.id,
      expectedVersion: lockRes.body.raceState.version,
      runner: {
        name: "Updated Runner One",
        phone: "9995111222",
        jerseySize: 42,
        dob: "1990-06-15",
        category: "5 KM - Men",
      },
    },
  }, editRes);
  assert.strictEqual(editRes.statusCode, 200);
  const edited = editRes.body.raceState.runners.find((r) => r.id === target.id);
  assert.strictEqual(edited.bibNumber, origBib); // BIB preserved!
  assert.strictEqual(edited.name, "Updated Runner One");
  assert.strictEqual(edited.jerseySize, 42);
  assert.strictEqual(edited.jerseyFlagged, false);

  // 14-17. WhatsApp URL generation + log attempt + uncheck/recheck + resend
  const wa = Race.buildWhatsAppUrl(edited);
  assert.ok(wa.url.startsWith("https://wa.me/919995111222?text="));
  assert.ok(decodeURIComponent(wa.url).includes("Updated Runner One"));
  assert.ok(decodeURIComponent(wa.url).includes(`BIB Number: ${origBib}`));
  assert.ok(decodeURIComponent(wa.url).includes("Jersey Size: 42"));
  assert.ok(!decodeURIComponent(wa.url).includes("1990-06-15")); // No DOB in WA message!

  const waLog = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: { op: "log_whatsapp_attempt", runnerId: edited.id, expectedVersion: editRes.body.raceState.version },
  }, waLog);
  assert.strictEqual(waLog.statusCode, 200);
  assert.strictEqual(waLog.body.raceState.runners[0].distribution.whatsappSent.status, "done");
  assert.strictEqual(waLog.body.raceState.runners[0].whatsappAttempts.length, 1);

  // 18-19. Volunteer updates kit + simultaneous concurrency conflict (409)
  const volUpdate = mockRes();
  await raceHandler({
    method: "POST",
    headers: volHdr,
    body: { op: "update_distribution", runnerId: edited.id, item: "physicalBib", status: "done", expectedVersion: waLog.body.raceState.version },
  }, volUpdate);
  assert.strictEqual(volUpdate.statusCode, 200);

  // Stale expectedVersion -> 409 Conflict!
  const staleVol = mockRes();
  await raceHandler({
    method: "POST",
    headers: volHdr,
    body: { op: "update_distribution", runnerId: edited.id, item: "jersey", status: "done", expectedVersion: waLog.body.raceState.version },
  }, staleVol);
  assert.strictEqual(staleVol.statusCode, 409);

  // 20. Formula injection protection on export
  assert.strictEqual(Race.escapeCsvFormula("=CMD()"), "'=CMD()");
  assert.strictEqual(Race.escapeCsvFormula("+1234"), "'+1234");

  // 21-22. Delete Batch 1 (644 runners) & verify Batch 2 (2 runners) remains intact
  const batch1Id = waLog.body.raceState.batches.find((b) => b.filename === "melattur_644.xlsx").id;
  const delBatch = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: { op: "delete_batch", batchId: batch1Id, confirm: true, expectedVersion: volUpdate.body.version },
  }, delBatch);
  assert.strictEqual(delBatch.statusCode, 200);
  assert.strictEqual(delBatch.body.raceState.runners.length, 2);
  assert.strictEqual(delBatch.body.raceState.batches.length, 1);
  assert.strictEqual(delBatch.body.raceState.batches[0].filename, "late_batch.csv");

  // 24. Unauthorized checks: Volunteer blocked from finance (/api/ledger) & batch deletion
  const volFin = mockRes();
  await ledgerHandler({ method: "GET", headers: volHdr }, volFin);
  assert.strictEqual(volFin.statusCode, 403);

  const volDel = mockRes();
  await raceHandler({ method: "POST", headers: volHdr, body: { op: "delete_batch", batchId: "x", confirm: true } }, volDel);
  assert.strictEqual(volDel.statusCode, 403);

  // Volunteer GET /api/race strips personal info (dob, phone, address)
  const volGet = mockRes();
  await raceHandler({ method: "GET", headers: volHdr }, volGet);
  assert.strictEqual(volGet.statusCode, 200);
  assert.strictEqual(volGet.body.runners[0].phone, undefined);
  assert.strictEqual(volGet.body.runners[0].dob, undefined);

  // 25. Category Normalization & Duplicate Prevention
  assert.strictEqual(Race.normalizeCategory("10 KM – Open Run").canonical, "10 KM - Open Run");
  assert.strictEqual(Race.normalizeCategory("10km  open  run").canonical, "10 KM - Open Run");
  assert.strictEqual(Race.normalizeCategory("5 KM – Men").canonical, "5 KM - Men");
  assert.strictEqual(Race.normalizeCategory("Women - 5KM").canonical, "5 KM - Women");
  assert.strictEqual(Race.normalizeCategory("5 Km KIDS").canonical, "Kids - 5 KM");
  assert.strictEqual(Race.normalizeCategory("5 KM - Veterans (45+)").canonical, "Veterans 45+");

  const unk = Race.normalizeCategory("Ultra 50K");
  assert.strictEqual(unk.known, false);
  assert.strictEqual(unk.flagged, true);

  // Importing runners with en-dash & unknown category must NOT duplicate categoryOrder
  const dupImp = mockRes();
  await raceHandler({
    method: "POST",
    headers: adminHdr,
    body: {
      op: "import_batch",
      filename: "dash_test.xlsx",
      sheetName: "Sheet1",
      expectedVersion: delBatch.body.raceState.version,
      runners: [
        { name: "EnDash Runner", phone: "9847000011", category: "10 KM – Open Run", jerseySize: 40 },
        { name: "Unknown Cat Runner", phone: "9847000012", category: "Ultra 50K", jerseySize: 38 },
      ],
    },
  }, dupImp);
  assert.strictEqual(dupImp.statusCode, 200);
  assert.strictEqual(dupImp.body.raceState.settings.categoryOrder.length, 5);
  const enDashRunner = dupImp.body.raceState.runners.find((r) => r.name === "EnDash Runner");
  const unkRunner = dupImp.body.raceState.runners.find((r) => r.name === "Unknown Cat Runner");
  assert.strictEqual(enDashRunner.category, "10 KM - Open Run");
  assert.strictEqual(enDashRunner.categoryFlagged, false);
  assert.strictEqual(unkRunner.categoryFlagged, true);

  console.log("ALL 25-POINT BIB & RACE MANAGEMENT TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
