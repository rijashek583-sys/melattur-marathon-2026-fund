process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "test-admin-pass-2026";
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-auth-secret-key-2026-min16chars";

const assert = require("assert");
const Race = require("../lib/race");
const raceDb = require("../api/_lib/race-db");
const raceHandler = require("../api/race");
const { signToken } = require("../api/_lib/security");

function makeReqRes(method, query = {}, body = null, role = "admin") {
  const token = signToken({ role, name: role.toUpperCase(), iat: Date.now() });
  const csrf = "test-csrf-650";
  const req = {
    method,
    query,
    body,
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

function buildBatchRows(count, offset = 0, prefix = "M") {
  const cats = [
    "10 KM - Open Run",
    "5 KM – Men",
    "Women – 5 KM",
    "Kids – 5 KM",
    "Senior (45+)",
  ];
  const sizes = [22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48];
  const rows = [];
  for (let i = 0; i < count; i++) {
    const idx = offset + i + 1;
    // Intentionally share phone numbers every 5 runners, and give row 3 an invalid phone
    const phone = i === 2 ? "123" : `98470${String(10000 + Math.floor(idx / 5)).slice(-5)}`;
    rows.push({
      name: `${prefix} Runner ${idx}`,
      phone,
      category: cats[i % cats.length],
      jerseyRaw: String(sizes[i % sizes.length]),
      team: i % 10 === 0 ? "Melattur Club" : "",
      ticketId: `TKT-${prefix}-${idx}`,
      registrationId: `REG-${prefix}-${idx}`,
    });
  }
  return rows;
}

async function run() {
  // 1. Jersey size 22, 24, 26..48 & letter size flagging
  assert.deepStrictEqual(Race.NUMERIC_JERSEY_SIZES, [22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48]);
  assert.strictEqual(Race.parseNumericJersey("22").size, 22);
  assert.strictEqual(Race.parseNumericJersey("24").size, 24);
  assert.strictEqual(Race.parseNumericJersey("26").size, 26);
  assert.strictEqual(Race.parseNumericJersey("XL").flagged, true);

  // 2. Category normalization for master Excel aliases
  assert.strictEqual(Race.normalizeCategory("Women – 5 KM").canonical, "5 KM - Women");
  assert.strictEqual(Race.normalizeCategory("Kids – 5 KM").canonical, "Kids - 5 KM");
  assert.strictEqual(Race.normalizeCategory("Senior (45+)").canonical, "Veterans 45+");
  assert.strictEqual(Race.normalizeCategory("Unknown 21K").known, false);

  // 3. Unmapped category blocks import_batch AND unknown category blocks BIB generation until resolved
  raceDb.resetMemoryRaceForTests();
  {
    const badImp = makeReqRes("POST", {}, {
      op: "import_batch",
      filename: "bad_cat.xlsx",
      runners: [{ name: "Test Unknown", phone: "9847000001", category: "Mystery 15K", jerseyRaw: "40" }],
    });
    await raceHandler(badImp.req, badImp.res);
    assert.strictEqual(badImp.out().statusCode, 400);
    assert(badImp.out().body.error.includes("Import blocked"), "Should block import_batch on unmapped category");

    const addBad = makeReqRes("POST", {}, {
      op: "add_runner",
      runner: { name: "Test Unknown", phone: "9847000001", category: "Mystery 15K", jerseyRaw: "40" },
    });
    await raceHandler(addBad.req, addBad.res);
    assert.strictEqual(addBad.out().statusCode, 200);

    const gen = makeReqRes("POST", {}, { op: "generate_bibs", lock: true });
    await raceHandler(gen.req, gen.res);
    assert.strictEqual(gen.out().statusCode, 400);
    assert(gen.out().body.error.includes("blocked"), "Should block BIB generation on unknown category");
  }

  // 4. 610 master Excel + duplicate protection + lock BIBs + 40 Melattur Sanshou late import
  raceDb.resetMemoryRaceForTests();
  const batch610 = buildBatchRows(610, 0, "M610");
  // Inject 1 intra-file duplicate Ticket ID and 1 intra-file duplicate Reg ID
  batch610.push({ ...batch610[0], name: "Intra Dup Ticket", registrationId: "REG-UNIQUE-1" });
  batch610.push({ ...batch610[1], name: "Intra Dup Reg", ticketId: "TKT-UNIQUE-2" });

  let imp1 = makeReqRes("POST", {}, { op: "import_batch", filename: "master_610.xlsx", runners: batch610 });
  await raceHandler(imp1.req, imp1.res);
  assert.strictEqual(imp1.out().statusCode, 200);
  assert.strictEqual(imp1.out().body.raceState.runners.length, 610);
  assert.strictEqual(imp1.out().body.skippedDuplicatesCount, 2);

  // Verify shared phones and invalid phone row imported cleanly
  const r3 = imp1.out().body.raceState.runners[2];
  assert.strictEqual(r3.phone, "123");
  assert(r3.warnings.some((w) => w.includes("Invalid phone")));
  // Verify sizes 22 & 26 preserved
  assert.strictEqual(imp1.out().body.raceState.runners[0].jerseySize, 22);
  assert.strictEqual(imp1.out().body.raceState.runners[2].jerseySize, 26);

  // Generate & Lock BIBs for 610 runners
  const lock1 = makeReqRes("POST", {}, { op: "generate_bibs", lock: true });
  await raceHandler(lock1.req, lock1.res);
  assert.strictEqual(lock1.out().statusCode, 200);
  assert.strictEqual(lock1.out().body.raceState.settings.bibLocked, true);

  // Save a distribution status & QR token on runner #0 before second upload
  const firstRunner = lock1.out().body.raceState.runners[0];
  const dist1 = makeReqRes("POST", {}, { op: "update_distribution", runnerId: firstRunner.id, item: "jersey", status: "done" });
  await raceHandler(dist1.req, dist1.res);
  assert.strictEqual(dist1.out().statusCode, 200);

  // Import 40 Melattur Sanshou runners (plus 1 DB-duplicate Ticket ID that must be skipped without overwriting!)
  const batch40 = buildBatchRows(40, 0, "S40");
  batch40.push({
    name: "Overwrite Attempt",
    phone: "9999999999",
    category: "10 KM - Open Run",
    jerseyRaw: "44",
    ticketId: firstRunner.ticketId.toLowerCase(),
    registrationId: "REG-NEW-999",
  });
  const imp2 = makeReqRes("POST", {}, { op: "import_batch", filename: "sanshou_40.xlsx", runners: batch40 });
  await raceHandler(imp2.req, imp2.res);
  assert.strictEqual(imp2.out().statusCode, 200);
  assert.strictEqual(imp2.out().body.skippedDuplicatesCount, 1);

  const all650 = imp2.out().body.raceState.runners;
  assert.strictEqual(all650.length, 650);

  // Verify existing runner #0 kept exact BIB, QR token, name, and jersey=done
  const checkFirst = all650.find((r) => r.id === firstRunner.id);
  assert.strictEqual(checkFirst.name, firstRunner.name);
  assert.strictEqual(checkFirst.bibNumber, firstRunner.bibNumber);
  assert.strictEqual(checkFirst.qrToken, firstRunner.qrToken);
  assert.strictEqual(checkFirst.distribution.jersey.status, "done");

  // Verify ALL 650 BIB numbers are unique and within their category ranges
  const bibs = all650.map((r) => r.bibNumber);
  assert.strictEqual(new Set(bibs).size, 650, "All 650 BIBs must be unique");
  all650.forEach((r) => {
    const cfg = Race.getCategoryConfig(r.category);
    const n = parseInt(r.bibNumber, 10);
    assert(n >= cfg.start && n <= cfg.end, `BIB ${n} out of range for ${r.category}`);
  });

  // 5. Deleted BIB is never reused in same cycle
  const victim = all650.find((r) => r.category === "10 KM - Open Run");
  const victimBib = parseInt(victim.bibNumber, 10);
  const delR = makeReqRes("POST", {}, { op: "delete_runner", runnerId: victim.id });
  await raceHandler(delR.req, delR.res);
  assert.strictEqual(delR.out().statusCode, 200);

  const addLate = makeReqRes("POST", {}, { op: "add_runner", runner: { name: "Late Open", phone: "9847011111", category: "10 KM - Open Run", jerseyRaw: "38" } });
  await raceHandler(addLate.req, addLate.res);
  assert.strictEqual(addLate.out().statusCode, 200);
  const newRunner = addLate.out().body.raceState.runners.find((r) => r.name === "Late Open");
  assert(parseInt(newRunner.bibNumber, 10) !== victimBib, "Deleted BIB must never be reused");
  assert.strictEqual(parseInt(newRunner.bibNumber, 10), 1131, "Next Open Run BIB after 130 runners (1001..1130) must be 1131");

  // 6. Concurrent version conflict protection
  const staleVer = addLate.out().body.raceState.version - 1;
  const conflictReq = makeReqRes("POST", {}, {
    op: "add_runner",
    expectedVersion: staleVer,
    runner: { name: "Concurrent Runner", phone: "9847022222", category: "5 KM - Men", jerseyRaw: "40" },
  });
  await raceHandler(conflictReq.req, conflictReq.res);
  assert.strictEqual(conflictReq.out().statusCode, 409);

  // 7. Admin-only Backup & Restore + Auto-Backup on delete_batch
  const viewerBak = makeReqRes("GET", { backup: "1" }, null, "viewer");
  await raceHandler(viewerBak.req, viewerBak.res);
  assert.strictEqual(viewerBak.out().statusCode, 403);

  const adminBak = makeReqRes("GET", { backup: "1" }, null, "admin");
  await raceHandler(adminBak.req, adminBak.res);
  assert.strictEqual(adminBak.out().statusCode, 200);
  const savedBackup = adminBak.out().body.backup;
  assert.strictEqual(savedBackup.type, "mm26-race-backup");
  assert.strictEqual(savedBackup.raceState.runners.length, 650);

  // Delete 40-runner batch -> auto-backup created, 610 remain
  const sanshouBatchId = imp2.out().body.raceState.batches[0].id;
  const delBatch = makeReqRes("POST", {}, { op: "delete_batch", batchId: sanshouBatchId, confirm: true });
  await raceHandler(delBatch.req, delBatch.res);
  assert.strictEqual(delBatch.out().statusCode, 200);
  assert.strictEqual(delBatch.out().body.raceState.runners.length, 610);

  // Restore from auto-backup -> back to 650!
  const restoreAuto = makeReqRes("POST", {}, { op: "restore_race_backup", useAutoBackup: true });
  await raceHandler(restoreAuto.req, restoreAuto.res);
  assert.strictEqual(restoreAuto.out().statusCode, 200);
  assert.strictEqual(restoreAuto.out().body.raceState.runners.length, 650);

  // Invalid backup rejected
  const badRestore = makeReqRes("POST", {}, { op: "restore_race_backup", backup: { type: "wrong" } });
  await raceHandler(badRestore.req, badRestore.res);
  assert.strictEqual(badRestore.out().statusCode, 400);

  console.log("ALL 650-RUNNER RACE FIXES & BACKUP TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
