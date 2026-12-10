// Safe, idempotent migration from legacy v1/v2 state to Pro Ledger v3 (integer paise)
const Finance = require("./finance");

function buildReferenceTeams() {
  return [
    { id: "team-1", name: "Trackfit Pandikkad", runners: 47, freeRunners: 1, isOffline: false, websiteStatus: "Entered", note: "Includes 1 free registration (platform fee ₹28.32 applies)" },
    { id: "team-2", name: "Trackfit Additional", runners: 3, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "Actual receipt ₹984.00 as reported" },
    { id: "team-3", name: "Team IKIGAI", runners: 23, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "" },
    { id: "team-4", name: "Knight Riders Wandoor", runners: 20, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "Online registration (23 total with Additional)" },
    { id: "team-5", name: "Knight Riders Additional", runners: 3, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "Combined with Knight Riders Wandoor = 23 runners, ₹7,551.96" },
    { id: "team-6", name: "Police Perinthalmanna", runners: 6, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "Separate from Police Offline 8" },
    { id: "team-7", name: "Pacers Pulamanthole", runners: 7, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "" },
    { id: "team-8", name: "Noor Striders", runners: 16, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "" },
    { id: "team-9", name: "Sanshou Karuvarakundu", runners: 17, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "" },
    { id: "team-10", name: "Sunrise Pookottumpadam", runners: 35, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "₹1,011.20 pending confirmation" },
    { id: "team-11", name: "Sanshou Alanallur", runners: 17, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "₹4.44 difference requiring verification" },
    { id: "team-12", name: "Individual Registrations", runners: 4, freeRunners: 0, isOffline: false, websiteStatus: "Entered", note: "Includes Individual Runner 1 & 2" },
    { id: "team-13", name: "Wandoor Offline", runners: 32, freeRunners: 0, isOffline: true, websiteStatus: "Offline Pending Entry", note: "32 participants × ₹300 (Platform fee ₹0)" },
    { id: "team-14", name: "Police Offline", runners: 8, freeRunners: 0, isOffline: true, websiteStatus: "Offline Pending Entry", paymentStatus: "Unconfirmed", note: "8 participants × ₹300, payment unconfirmed (Platform fee ₹0)" },
  ];
}

function buildReferenceTransactions() {
  const rec = [
    ["tx-init-team-1", "team-1", 1508800, "INIT-TF-01", "Trackfit Pandikkad initial collection"],
    ["tx-init-team-2", "team-2", 98400, "INIT-TF-02", "Trackfit Additional initial collection"],
    ["tx-init-team-3", "team-3", 755100, "INIT-IK-01", "Team IKIGAI initial collection"],
    ["tx-init-team-4", "team-4", 656700, "INIT-KR-01", "Knight Riders Wandoor initial collection (20 runners)"],
    ["tx-init-team-5", "team-5", 98496, "INIT-KR-02", "Knight Riders Additional initial collection (3 runners)"],
    ["tx-init-team-6", "team-6", 196900, "INIT-PP-01", "Police Perinthalmanna initial collection"],
    ["tx-init-team-7", "team-7", 229900, "INIT-PC-01", "Pacers Pulamanthole initial collection"],
    ["tx-init-team-8", "team-8", 525400, "INIT-NS-01", "Noor Striders initial collection"],
    ["tx-init-team-9", "team-9", 558100, "INIT-SK-01", "Sanshou Karuvarakundu initial collection"],
    ["tx-init-team-10", "team-10", 1048000, "INIT-SR-01", "Sunrise Pookottumpadam initial collection"],
    ["tx-init-team-11", "team-11", 557700, "INIT-SA-01", "Sanshou Alanallur collection (₹4.44 difference)"],
    ["tx-init-team-12", "team-12", 131328, "INIT-IND-01", "Individual Registrations (4 runners)"],
    ["tx-init-team-13", "team-13", 960000, "INIT-WND-OFF", "Wandoor Offline 32 participants collection"],
  ];

  return rec.map(([id, teamId, amountPaise, reference, description]) => ({
    id,
    type: "registration_income",
    teamId,
    amountPaise,
    reference,
    paymentMethod: teamId === "team-13" ? "Cash / Offline" : "Bank / UPI",
    date: null,
    description,
    createdBy: "migration",
    createdAt: "2026-12-10T00:00:00.000Z",
    voided: false,
    editHistory: [],
  }));
}

function buildReferenceExpenses() {
  return [
    {
      id: "exp-1",
      title: "Mash payment",
      category: "Payout",
      amountPaise: 1000000,
      date: null,
      recipient: "Mash",
      paymentMethod: "Cash / Bank",
      description: "Mash payment (preserved)",
      receiptRef: "",
      txRef: "EXP-MASH-01",
      voided: false,
      editHistory: [],
    },
    {
      id: "exp-2",
      title: "First medal payment",
      category: "Medals/Trophies",
      amountPaise: 500000,
      date: null,
      recipient: "Medal Vendor",
      paymentMethod: "Cash / Bank",
      description: "First medal payment (preserved)",
      receiptRef: "",
      txRef: "EXP-MEDAL-01",
      voided: false,
      editHistory: [],
    },
    {
      id: "exp-3",
      title: "Second medal payment",
      category: "Medals/Trophies",
      amountPaise: 1000000,
      date: null,
      recipient: "Medal Vendor",
      paymentMethod: "Cash / Offline",
      description: "₹9,600 from Wandoor Offline + ₹400 from existing marathon fund (not a personal contribution or additional expense)",
      receiptRef: "",
      txRef: "EXP-MEDAL-02",
      voided: false,
      editHistory: [],
    },
  ];
}

function buildReferenceCorrections(legacyCorrections) {
  const defaults = [
    { id: "corr-1", no: 1, ticketId: "TKT-22738-207-DN4AYL-#0021", orderId: "ORD-2026-678491", registeredName: "Shifana Fathima T", category: "Women - 5KM", correction: "Shifana Fathima T → Shifa Fathima T", status: "Pending" },
    { id: "corr-2", no: 2, ticketId: "TKT-22368-190-KBOPEG-#0021", orderId: "ORD-2026-447938", registeredName: "Mohandas K", category: "10 KM - Open Run", correction: "Mohandas K → Veterans 45+", status: "Pending" },
    { id: "corr-3", no: 3, ticketId: "TKT-23596-188-14N6JD-#0024", orderId: "ORD-2026-314989", registeredName: "Rony Jacob", category: "Kids - 5KM", correction: "Rony Jacob → Jacob Kuncheria; retain Men category", status: "Pending" },
    { id: "corr-4", no: 4, ticketId: "TKT-23540-190-2CDLW9-#0234", orderId: "ORD-2026-855136", registeredName: "Samad CK", category: "10 KM - Open Run", correction: "Samad CK jersey size XL → L", status: "Pending" },
    { id: "corr-5", no: 5, ticketId: "TKT-23625-189-B9YZYZ-#0157", orderId: "", registeredName: "Not available", category: "5KM - Men", correction: "Existing participant name correction → Abdul Salim", status: "Pending" },
  ];
  if (!Array.isArray(legacyCorrections)) return defaults;
  return defaults.map((def) => {
    const prev = legacyCorrections.find((c) => c.no === def.no || c.id === def.id);
    return prev && prev.status === "Done" ? { ...def, status: "Done" } : def;
  });
}

function migrateLegacyToPro(legacyWrapper) {
  const legacyState = legacyWrapper?.data?.state || legacyWrapper?.state || legacyWrapper || {};
  const existingLedger = legacyWrapper?.schemaVersion === 3 ? legacyWrapper : null;
  if (existingLedger) return existingLedger;

  const teams = buildReferenceTeams();
  const transactions = buildReferenceTransactions();
  const expenses = buildReferenceExpenses();
  const corrections = buildReferenceCorrections(legacyState.corrections);

  // Preserve valid custom actions & ensure the 40-participant offline reminder exists
  const legacyActions = Array.isArray(legacyState.customActions) ? legacyState.customActions : [];
  const pendingActions = [];
  const hasOffline40 = legacyActions.some((a) => String(a.title || "").includes("40 Participants"));
  if (!hasOffline40) {
    pendingActions.push({
      id: "act-offline-40",
      title: "Complete Offline Registrations — 40 Participants",
      note: "Wandoor Offline: 32 | Police Offline: 8 | Platform fee: ₹0 | Status: Pending",
      done: false,
      createdAt: "2026-12-10T00:00:00.000Z",
    });
  }
  legacyActions.forEach((a) => {
    if (!String(a.title || "").includes("40 Participants")) {
      pendingActions.push({
        id: a.id || `act-${Date.now()}`,
        title: String(a.title || ""),
        note: String(a.note || ""),
        done: Boolean(a.done),
        createdAt: a.createdAt || "2026-12-10T00:00:00.000Z",
      });
    }
  });

  // Preserve existing individual runner records & Wandoor 32 roster
  const addedRunners = Array.isArray(legacyState.addedRunners)
    ? legacyState.addedRunners.map((r) => ({
        ...r,
        amountPaise: Finance.toPaise(r.amount ?? 328.32),
      }))
    : [];

  const wandoorRoster = Array.isArray(legacyState.wandoorBatch?.runners)
    ? legacyState.wandoorBatch.runners
    : [];

  const auditLogs = [
    {
      id: "audit-mig-v3",
      actorRole: "system",
      actorName: "migration",
      action: "MIGRATE_TO_PRO_LEDGER_V3",
      entityType: "ledger",
      entityId: "prod_main",
      details: {
        reconciledTeams: teams.length,
        reconciledExpensesPaise: 2500000,
        preservedRunners: addedRunners.length,
        preservedWandoorRoster: wandoorRoster.length,
      },
      createdAt: new Date().toISOString(),
    },
  ];

  return {
    schemaVersion: 3,
    meta: {
      eventTitle: "MELATTUR MARATHON 2026",
      subtitle: "Financial Management & Reconciliation System",
    },
    teams,
    transactions,
    expenses,
    platformSettlements: [],
    pendingActions,
    corrections,
    addedRunners,
    wandoorRoster,
    auditLogs,
    chatHistory: Array.isArray(legacyWrapper?.data?.chatHistory) ? legacyWrapper.data.chatHistory : [],
  };
}

module.exports = {
  buildReferenceTeams,
  buildReferenceTransactions,
  buildReferenceExpenses,
  migrateLegacyToPro,
};
