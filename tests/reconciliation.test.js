const assert = require("assert");
const fs = require("fs");
const Finance = require("../lib/finance");
const { migrateLegacyToPro } = require("../lib/migration");

const backup = JSON.parse(fs.readFileSync("backups/prod-backup-pre-upgrade.json", "utf8"));
const ledger = migrateLegacyToPro(backup);
const dash = Finance.computeDashboard(ledger);

console.log({
  totalParticipants: dash.totalParticipants,
  onlineParticipants: dash.onlineParticipants,
  offlineParticipants: dash.offlineParticipants,
  totalReceived: Finance.formatINR(dash.totalReceivedPaise),
  totalExpenses: Finance.formatINR(dash.totalExpensesPaise),
  currentCashBalance: Finance.formatINR(dash.currentCashBalancePaise),
  platformFeePayable: Finance.formatINR(dash.remainingPlatformFeePaise),
  netAvailableFund: Finance.formatINR(dash.netAvailableFundPaise),
  pendingCollections: Finance.formatINR(dash.totalPendingCollectionsPaise),
  excessCollections: Finance.formatINR(dash.totalExcessPaise),
  openActions: dash.openActionsCount,
  wandoorRoster: ledger.wandoorRoster.length,
  addedRunners: ledger.addedRunners.length,
});

// Assert exact Group-Only Reconciliation Targets (in integer paise)
assert.strictEqual(dash.totalParticipants, 234);
assert.strictEqual(dash.completedEntries, 194);
assert.strictEqual(dash.pendingEntries, 40);
assert.strictEqual(dash.platformApplicableCount, 194);
assert.strictEqual(dash.platformExemptedCount, 40);
assert.strictEqual(dash.totalReceivedPaise, 7193496);      // ₹71,934.96
assert.strictEqual(dash.totalExpensesPaise, 2500000);      // ₹25,000.00
assert.strictEqual(dash.currentCashBalancePaise, 4693496); // ₹46,934.96
assert.strictEqual(dash.totalPlatformFeePaise, 549408);    // ₹5,494.08
assert.strictEqual(dash.netAvailableFundPaise, 4144088);   // ₹41,440.88

// Assert Knight Riders combined = 23 participants, ₹7,551.96
const kr = dash.teamRows.filter((t) => t.name.startsWith("Knight Riders"));
assert.strictEqual(kr.reduce((s, t) => s + t.runners, 0), 23);
assert.strictEqual(kr.reduce((s, t) => s + t.receivedPaise, 0), 755196);

// Assert Pending Collections: Sunrise ₹1,011.20, Alanallur ₹4.44, Police Offline ₹2,400.00
const sunrise = dash.teamRows.find((t) => t.id === "team-10");
const alanallur = dash.teamRows.find((t) => t.id === "team-11");
const policeOff = dash.teamRows.find((t) => t.id === "team-14");
assert.strictEqual(sunrise.pendingPaise, 101120);
assert.strictEqual(alanallur.pendingPaise, 444);
assert.strictEqual(policeOff.pendingPaise, 240000);

console.log("ALL RECONCILIATION ASSERTIONS PASSED!");
