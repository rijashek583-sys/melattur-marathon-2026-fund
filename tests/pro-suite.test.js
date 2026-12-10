const assert = require("assert");
const fs = require("fs");

// Set explicit test-only secrets before requiring handlers (production has NO defaults)
const TEST_ADMIN_PASS = "TestAdmin#9988";
const TEST_VIEWER_PASS = "TestViewer#7766";
const TEST_AUTH_SECRET = "test-hmac-secret-at-least-32-chars-long";

process.env.ADMIN_PASSWORD = TEST_ADMIN_PASS;
process.env.VIEWER_PASSWORD = TEST_VIEWER_PASS;
process.env.AUTH_SECRET = TEST_AUTH_SECRET;

const Finance = require("../lib/finance");
const { migrateLegacyToPro } = require("../lib/migration");
const Security = require("../api/_lib/security");
const authHandler = require("../api/auth");
const ledgerHandler = require("../api/ledger");
const legacyStateHandler = require("../api/state");
const legacyVerifyHandler = require("../api/verify-pin");

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
  return res;
}

function extractCookiesFromSetCookie(setCookieArr) {
  const list = Array.isArray(setCookieArr) ? setCookieArr : [setCookieArr];
  const pairs = [];
  let csrf = "";
  list.forEach((c) => {
    const first = String(c).split(";")[0];
    pairs.push(first);
    if (first.startsWith("mm26_csrf=")) csrf = decodeURIComponent(first.split("=")[1]);
  });
  return { cookieHeader: pairs.join("; "), csrf };
}

async function run() {
  // 1. Fail securely if ADMIN_PASSWORD or AUTH_SECRET is missing
  delete process.env.ADMIN_PASSWORD;
  const misconfRes = mockRes();
  await authHandler({ method: "POST", headers: {}, body: { credential: "2026" } }, misconfRes);
  assert.strictEqual(misconfRes.statusCode, 500);
  process.env.ADMIN_PASSWORD = TEST_ADMIN_PASS;

  // Rejects old hardcoded defaults "2026" and "viewer2026"
  const oldAdminRes = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.0.0.5" }, body: { credential: "2026" } }, oldAdminRes);
  assert.strictEqual(oldAdminRes.statusCode, 401);

  const oldViewerRes = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.0.0.6" }, body: { credential: "viewer2026" } }, oldViewerRes);
  assert.strictEqual(oldViewerRes.statusCode, 401);

  // 2. Standard, Free & Offline calculations (integer paise)
  const freeTeam = Finance.computeTeamBreakdown(
    { id: "t1", name: "FreeTest", runners: 10, freeRunners: 2, isOffline: false },
    [{ teamId: "t1", type: "registration_income", amountPaise: 8 * 32832 + 2 * 2832, voided: false }]
  );
  assert.strictEqual(freeTeam.paidRunners, 8);
  assert.strictEqual(freeTeam.expectedPaise, 8 * 32832 + 2 * 2832);
  assert.strictEqual(freeTeam.platformFeePaise, 10 * 2832);
  assert.strictEqual(freeTeam.pendingPaise, 0);

  const offTeam = Finance.computeTeamBreakdown(
    { id: "t2", name: "OffTest", runners: 8, freeRunners: 0, isOffline: true },
    []
  );
  assert.strictEqual(offTeam.expectedPaise, 8 * 30000);
  assert.strictEqual(offTeam.platformFeePaise, 0);
  assert.strictEqual(offTeam.pendingPaise, 240000);

  // 3. Isolated Migration & Backup Restoration Verification (without touching production)
  const backup = JSON.parse(fs.readFileSync("backups/prod-backup-pre-upgrade.json", "utf8"));
  const ledger = migrateLegacyToPro(backup);
  const d1 = Finance.computeDashboard(ledger);
  assert.strictEqual(d1.totalReceivedPaise, 7324824);
  assert.strictEqual(d1.totalExpensesPaise, 2500000);
  assert.strictEqual(d1.currentCashBalancePaise, 4824824);
  assert.strictEqual(d1.totalPlatformFeePaise, 560736);
  assert.strictEqual(d1.netAvailableFundPaise, 4264088);
  assert.strictEqual(d1.totalParticipants, 238);
  assert.strictEqual(d1.completedEntries, 198);
  assert.strictEqual(d1.pendingEntries, 40);

  // 4. HttpOnly, SameSite=Strict Cookie Auth + CSRF + RBAC
  const adminLoginRes = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.0.0.1" }, body: { credential: TEST_ADMIN_PASS } }, adminLoginRes);
  assert.strictEqual(adminLoginRes.statusCode, 200);
  assert.strictEqual(adminLoginRes.body.role, "admin");
  assert.strictEqual(adminLoginRes.body.token, undefined); // Never expose token in JSON
  const setCookie = adminLoginRes.headers["set-cookie"];
  assert.ok(setCookie.some((c) => c.includes("HttpOnly") && c.includes("SameSite=Strict")));
  const adminCookies = extractCookiesFromSetCookie(setCookie);

  // Missing CSRF header on POST /api/ledger -> 403 Forbidden
  const noCsrfRes = mockRes();
  await ledgerHandler({
    method: "POST",
    headers: { cookie: adminCookies.cookieHeader },
    body: { op: "add_action", title: "CSRF blocked" },
  }, noCsrfRes);
  assert.strictEqual(noCsrfRes.statusCode, 403);

  // Valid Admin + CSRF -> 200 OK & immutable audit log appended
  const okAdminRes = mockRes();
  await ledgerHandler({
    method: "POST",
    headers: { cookie: adminCookies.cookieHeader, "x-csrf-token": adminCookies.csrf },
    body: { op: "add_action", title: "Isolated test action" },
  }, okAdminRes);
  assert.strictEqual(okAdminRes.statusCode, 200);
  assert.ok(okAdminRes.body.ledger.auditLogs.length >= 1);

  // Backup restore cannot overwrite auditLogs
  const forgedBackup = { ...ledger, auditLogs: [] };
  const restoreRes = mockRes();
  await ledgerHandler({
    method: "POST",
    headers: { cookie: adminCookies.cookieHeader, "x-csrf-token": adminCookies.csrf },
    body: { op: "restore_backup", ledger: forgedBackup },
  }, restoreRes);
  assert.strictEqual(restoreRes.statusCode, 200);
  assert.ok(restoreRes.body.ledger.auditLogs.length >= 2); // Previous audit log preserved + RESTORE_BACKUP appended!

  // Viewer login + RBAC enforcement
  const viewerLoginRes = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.0.0.2" }, body: { credential: TEST_VIEWER_PASS } }, viewerLoginRes);
  assert.strictEqual(viewerLoginRes.statusCode, 200);
  assert.strictEqual(viewerLoginRes.body.role, "viewer");
  const viewerCookies = extractCookiesFromSetCookie(viewerLoginRes.headers["set-cookie"]);

  const viewerMutRes = mockRes();
  await ledgerHandler({
    method: "POST",
    headers: { cookie: viewerCookies.cookieHeader, "x-csrf-token": viewerCookies.csrf },
    body: { op: "add_action", title: "Should fail" },
  }, viewerMutRes);
  assert.strictEqual(viewerMutRes.statusCode, 403);

  // Legacy endpoints locked down (401 unauth, 410 Gone when auth)
  const legUnauth = mockRes();
  await legacyStateHandler({ method: "GET", headers: {} }, legUnauth);
  assert.strictEqual(legUnauth.statusCode, 401);

  const legAuth = mockRes();
  await legacyVerifyHandler({ method: "GET", headers: { cookie: adminCookies.cookieHeader } }, legAuth);
  assert.strictEqual(legAuth.statusCode, 410);

  // 5. Rate limiting after 5 failed attempts -> 429
  for (let i = 0; i < 5; i++) {
    const r = mockRes();
    await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.0.0.99" }, body: { credential: "wrong" } }, r);
    assert.strictEqual(r.statusCode, 401);
  }
  const lockedRes = mockRes();
  await authHandler({ method: "POST", headers: { "x-forwarded-for": "10.0.0.99" }, body: { credential: TEST_ADMIN_PASS } }, lockedRes);
  assert.strictEqual(lockedRes.statusCode, 429);

  console.log("ALL PRODUCTION-READINESS SECURITY & ISOLATED MIGRATION TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
