const Finance = require("../lib/finance");
const { requireAuth } = require("./_lib/security");
const db = require("./_lib/db");

function validateAmountPaise(rawPaise, rawRupees) {
  const paise = rawPaise !== undefined ? Math.trunc(Number(rawPaise)) : Finance.toPaise(rawRupees);
  if (!Number.isFinite(paise) || paise <= 0) return null;
  return paise;
}

module.exports = async (req, res) => {
  if (req.method === "GET") {
    const session = requireAuth(req, res, "viewer", false);
    if (!session) return;
    try {
      const ledger = await db.loadLedger();
      const auditLogs = await db.getImmutableAudits(100);
      const dashboard = Finance.computeDashboard(ledger);
      return res.status(200).json({
        ok: true,
        role: session.role,
        storageMode: db.getStorageMode(),
        ledger: { ...ledger, auditLogs },
        dashboard,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || "Failed to load ledger" });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  // Enforce Admin role + CSRF double-submit check on all mutations
  const session = requireAuth(req, res, "admin", true);
  if (!session) return;

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const op = String(body.op || "").trim();
    const expectedVersion = body.expectedVersion !== undefined ? Number(body.expectedVersion) : undefined;
    const ledger = await db.loadLedger();
    const now = new Date().toISOString();
    let auditEntry = null;

    if (op === "record_transaction") {
      const allowed = ["registration_income", "partial_payment", "refund", "correction"];
      const txType = String(body.type || "registration_income");
      if (!allowed.includes(txType)) {
        return res.status(400).json({ ok: false, error: "Invalid transaction type" });
      }
      const team = ledger.teams.find((t) => t.id === body.teamId);
      if (!team) return res.status(400).json({ ok: false, error: "Valid team is required" });

      const amountPaise = validateAmountPaise(body.amountPaise, body.amount);
      if (!amountPaise) return res.status(400).json({ ok: false, error: "Amount must be greater than zero" });

      const reference = String(body.reference || "").trim();
      if (reference && ledger.transactions.some((tx) => !tx.voided && tx.reference === reference)) {
        return res.status(409).json({ ok: false, error: `Duplicate transaction reference: ${reference}` });
      }

      const tx = {
        id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: txType,
        teamId: team.id,
        amountPaise,
        reference: reference || `TX-${Date.now()}`,
        paymentMethod: String(body.paymentMethod || "Bank / UPI").trim(),
        date: body.date ? String(body.date).trim() : null,
        description: String(body.description || `${team.name} ${txType}`).trim(),
        createdBy: session.name,
        createdAt: now,
        voided: false,
        editHistory: [],
      };
      ledger.transactions.unshift(tx);
      auditEntry = { action: "RECORD_TRANSACTION", entityType: "transaction", entityId: tx.id, details: { team: team.name, amountPaise, txType } };
    } else if (op === "void_transaction") {
      const tx = ledger.transactions.find((t) => t.id === body.id);
      if (!tx) return res.status(404).json({ ok: false, error: "Transaction not found" });
      if (tx.voided) return res.status(400).json({ ok: false, error: "Transaction already voided" });
      tx.voided = true;
      tx.editHistory = tx.editHistory || [];
      tx.editHistory.push({ action: "voided", reason: String(body.reason || "Voided by admin"), by: session.name, at: now });
      auditEntry = { action: "VOID_TRANSACTION", entityType: "transaction", entityId: tx.id, details: { reference: tx.reference } };
    } else if (op === "add_team") {
      const name = String(body.name || "").trim();
      const runners = Math.max(0, parseInt(body.runners, 10) || 0);
      const freeRunners = Math.max(0, Math.min(runners, parseInt(body.freeRunners, 10) || 0));
      if (!name || runners <= 0) return res.status(400).json({ ok: false, error: "Team name and runners > 0 required" });
      if (ledger.teams.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
        return res.status(409).json({ ok: false, error: "A team with this name already exists" });
      }
      const isOffline = Boolean(body.isOffline);
      const entryPerPersonPaise = body.entryPerPersonPaise !== undefined ? Math.max(0, Math.trunc(Number(body.entryPerPersonPaise) || 0)) : undefined;
      const team = {
        id: `team-${Date.now()}`,
        name,
        runners,
        freeRunners,
        isOffline,
        ...(entryPerPersonPaise !== undefined ? { entryPerPersonPaise } : {}),
        websiteStatus: isOffline ? "Offline Pending Entry" : "Entered",
        note: String(body.note || "").trim(),
      };
      ledger.teams.push(team);
      auditEntry = { action: "ADD_TEAM", entityType: "team", entityId: team.id, details: { name, runners, freeRunners, isOffline, entryPerPersonPaise } };
    } else if (op === "update_team") {
      const team = ledger.teams.find((t) => t.id === body.id);
      if (!team) return res.status(404).json({ ok: false, error: "Team not found" });
      if (body.name) team.name = String(body.name).trim();
      if (body.runners !== undefined) team.runners = Math.max(0, parseInt(body.runners, 10) || 0);
      if (body.freeRunners !== undefined) team.freeRunners = Math.max(0, Math.min(team.runners, parseInt(body.freeRunners, 10) || 0));
      if (body.isOffline !== undefined) team.isOffline = Boolean(body.isOffline);
      if (body.entryPerPersonPaise !== undefined) team.entryPerPersonPaise = Math.max(0, Math.trunc(Number(body.entryPerPersonPaise) || 0));
      if (body.websiteStatus) team.websiteStatus = String(body.websiteStatus).trim();
      if (body.note !== undefined) team.note = String(body.note).trim();
      auditEntry = { action: "UPDATE_TEAM", entityType: "team", entityId: team.id, details: { name: team.name, runners: team.runners, entryPerPersonPaise: team.entryPerPersonPaise, websiteStatus: team.websiteStatus } };
    } else if (op === "add_expense") {
      const title = String(body.title || "").trim();
      const amountPaise = validateAmountPaise(body.amountPaise, body.amount);
      if (!title || !amountPaise) return res.status(400).json({ ok: false, error: "Expense title and positive amount required" });
      const txRef = String(body.txRef || "").trim();
      if (txRef && ledger.expenses.some((e) => !e.voided && e.txRef === txRef)) {
        return res.status(409).json({ ok: false, error: `Duplicate expense reference: ${txRef}` });
      }
      const exp = {
        id: `exp-${Date.now()}`,
        title,
        category: String(body.category || "Other").trim(),
        amountPaise,
        date: body.date ? String(body.date).trim() : null,
        recipient: String(body.recipient || "").trim(),
        paymentMethod: String(body.paymentMethod || "Cash / Bank").trim(),
        description: String(body.description || "").trim(),
        receiptRef: String(body.receiptRef || "").trim(),
        txRef: txRef || `EXP-${Date.now()}`,
        voided: false,
        editHistory: [],
      };
      ledger.expenses.push(exp);
      ledger.transactions.unshift({
        id: `tx-${exp.id}`,
        type: "expense",
        teamId: null,
        amountPaise,
        reference: exp.txRef,
        paymentMethod: exp.paymentMethod,
        date: exp.date,
        description: `${exp.title}${exp.recipient ? " — " + exp.recipient : ""}`,
        createdBy: session.name,
        createdAt: now,
        voided: false,
        editHistory: [],
      });
      auditEntry = { action: "ADD_EXPENSE", entityType: "expense", entityId: exp.id, details: { title, amountPaise } };
    } else if (op === "edit_expense") {
      const exp = ledger.expenses.find((e) => e.id === body.id && !e.voided);
      if (!exp) return res.status(404).json({ ok: false, error: "Expense not found" });
      const amountPaise = validateAmountPaise(body.amountPaise, body.amount);
      if (!amountPaise) return res.status(400).json({ ok: false, error: "Positive amount required" });
      exp.editHistory = exp.editHistory || [];
      exp.editHistory.push({ prevTitle: exp.title, prevAmountPaise: exp.amountPaise, by: session.name, at: now });
      exp.title = String(body.title || exp.title).trim();
      exp.category = String(body.category || exp.category).trim();
      exp.amountPaise = amountPaise;
      exp.date = body.date ? String(body.date).trim() : null;
      exp.recipient = String(body.recipient ?? exp.recipient).trim();
      exp.paymentMethod = String(body.paymentMethod ?? exp.paymentMethod).trim();
      exp.description = String(body.description ?? exp.description).trim();
      exp.receiptRef = String(body.receiptRef ?? exp.receiptRef).trim();
      const linkedTx = ledger.transactions.find((t) => t.id === `tx-${exp.id}`);
      if (linkedTx) {
        linkedTx.amountPaise = amountPaise;
        linkedTx.description = `${exp.title}${exp.recipient ? " — " + exp.recipient : ""}`;
        linkedTx.date = exp.date;
      }
      auditEntry = { action: "EDIT_EXPENSE", entityType: "expense", entityId: exp.id, details: { title: exp.title, amountPaise } };
    } else if (op === "void_expense") {
      const exp = ledger.expenses.find((e) => e.id === body.id && !e.voided);
      if (!exp) return res.status(404).json({ ok: false, error: "Expense not found" });
      exp.voided = true;
      const linkedTx = ledger.transactions.find((t) => t.id === `tx-${exp.id}`);
      if (linkedTx) linkedTx.voided = true;
      auditEntry = { action: "VOID_EXPENSE", entityType: "expense", entityId: exp.id, details: { title: exp.title } };
    } else if (op === "record_platform_settlement") {
      const amountPaise = validateAmountPaise(body.amountPaise, body.amount);
      if (!amountPaise) return res.status(400).json({ ok: false, error: "Positive settlement amount required" });
      const reference = String(body.reference || "").trim();
      if (reference && ledger.platformSettlements.some((s) => !s.voided && s.reference === reference)) {
        return res.status(409).json({ ok: false, error: `Duplicate settlement reference: ${reference}` });
      }
      const dash = Finance.computeDashboard(ledger);
      if (amountPaise > dash.remainingPlatformFeePaise) {
        return res.status(400).json({ ok: false, error: `Amount exceeds remaining platform payable (${Finance.formatINR(dash.remainingPlatformFeePaise)})` });
      }
      const settle = {
        id: `plat-${Date.now()}`,
        amountPaise,
        reference: reference || `PLAT-${Date.now()}`,
        paymentMethod: String(body.paymentMethod || "Bank / UPI").trim(),
        date: body.date ? String(body.date).trim() : null,
        note: String(body.note || "Platform fee settlement").trim(),
        createdBy: session.name,
        createdAt: now,
        voided: false,
      };
      ledger.platformSettlements.push(settle);
      ledger.transactions.unshift({
        id: `tx-${settle.id}`,
        type: "platform_settlement",
        teamId: null,
        amountPaise,
        reference: settle.reference,
        paymentMethod: settle.paymentMethod,
        date: settle.date,
        description: settle.note,
        createdBy: session.name,
        createdAt: now,
        voided: false,
        editHistory: [],
      });
      auditEntry = { action: "PLATFORM_SETTLEMENT", entityType: "platform_settlement", entityId: settle.id, details: { amountPaise, reference: settle.reference } };
    } else if (op === "add_action") {
      const title = String(body.title || "").trim();
      if (!title) return res.status(400).json({ ok: false, error: "Title required" });
      const act = { id: `act-${Date.now()}`, title, note: String(body.note || "").trim(), done: false, createdAt: now };
      ledger.pendingActions.push(act);
      auditEntry = { action: "ADD_ACTION", entityType: "pending_action", entityId: act.id, details: { title } };
    } else if (op === "edit_action") {
      const act = ledger.pendingActions.find((a) => a.id === body.id);
      if (!act) return res.status(404).json({ ok: false, error: "Action not found" });
      if (body.title !== undefined) act.title = String(body.title).trim();
      if (body.note !== undefined) act.note = String(body.note).trim();
      if (body.done !== undefined) act.done = Boolean(body.done);
      auditEntry = { action: "UPDATE_ACTION", entityType: "pending_action", entityId: act.id, details: { title: act.title, done: act.done } };
    } else if (op === "toggle_correction") {
      const corr = ledger.corrections.find((c) => c.id === body.id || c.no === Number(body.no));
      if (!corr) return res.status(404).json({ ok: false, error: "Correction not found" });
      corr.status = corr.status === "Done" ? "Pending" : "Done";
      auditEntry = { action: "TOGGLE_CORRECTION", entityType: "correction", entityId: corr.id, details: { no: corr.no, status: corr.status } };
    } else if (op === "add_runner") {
      const name = String(body.name || "").trim();
      const team = ledger.teams.find((t) => t.id === body.teamId || t.name === body.teamName) || ledger.teams[11];
      if (!name || !team) return res.status(400).json({ ok: false, error: "Runner name and valid team required" });
      const runner = {
        id: `run-${Date.now()}`,
        name,
        teamName: team.name,
        race: String(body.race || "").trim(),
        jersey: String(body.jersey || "").trim(),
        phone: String(body.phone || "").trim(),
        paid: Boolean(body.paid),
        amountPaise: validateAmountPaise(body.amountPaise, body.amount) || (team.isOffline ? 30000 : 32832),
        createdAt: now,
      };
      ledger.addedRunners.push(runner);
      auditEntry = { action: "ADD_RUNNER", entityType: "runner", entityId: runner.id, details: { name, team: team.name } };
    } else if (op === "update_wandoor_runner") {
      const r = ledger.wandoorRoster.find((x) => x.id === body.id);
      if (!r) return res.status(404).json({ ok: false, error: "Runner not found" });
      if (body.verified !== undefined) r.verified = Boolean(body.verified);
      if (body.imported !== undefined) r.imported = Boolean(body.imported);
      if (body.race) r.race = String(body.race).trim();
      if (body.jersey) r.jersey = String(body.jersey).trim();
      if (body.phone !== undefined) r.phone = String(body.phone).trim();
      if (r.verified) r.flagged = false;
      auditEntry = { action: "UPDATE_WANDOOR_RUNNER", entityType: "wandoor_runner", entityId: r.id, details: { name: r.name, verified: r.verified, imported: r.imported } };
    } else if (op === "restore_backup") {
      if (!body.ledger || !Array.isArray(body.ledger.teams) || body.ledger.schemaVersion !== 3) {
        return res.status(400).json({ ok: false, error: "Invalid Pro Ledger v3 backup file" });
      }
      // Never allow backup restore to overwrite immutable auditLogs
      const cleanRestore = { ...body.ledger };
      delete cleanRestore.auditLogs;
      const saved = await db.saveLedgerWithVersion(cleanRestore, expectedVersion);
      await db.appendImmutableAudit({
        id: `aud-${Date.now()}`,
        actorRole: session.role,
        actorName: session.name,
        action: "RESTORE_BACKUP",
        entityType: "ledger",
        entityId: "prod_main",
        details: { version: saved.version },
        createdAt: now,
      });
      const auditLogs = await db.getImmutableAudits(100);
      const dashboard = Finance.computeDashboard(saved);
      return res.status(200).json({ ok: true, ledger: { ...saved, auditLogs }, dashboard });
    } else {
      return res.status(400).json({ ok: false, error: `Unknown operation: ${op}` });
    }

    const saved = await db.saveLedgerWithVersion(ledger, expectedVersion);
    if (auditEntry) {
      await db.appendImmutableAudit({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorRole: session.role,
        actorName: session.name,
        ...auditEntry,
        createdAt: now,
      });
    }
    const auditLogs = await db.getImmutableAudits(100);
    const dashboard = Finance.computeDashboard(saved);
    return res.status(200).json({ ok: true, ledger: { ...saved, auditLogs }, dashboard });
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({ ok: false, error: err.message || "Ledger update failed" });
  }
};
