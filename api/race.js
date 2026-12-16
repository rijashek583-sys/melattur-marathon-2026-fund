// Vercel Serverless Function: BIB & Race Management API
// Isolated namespace (mm26:bib:v1 / mm26:bib:preview:v1); never touches finance records.
const crypto = require("crypto");
const Race = require("../lib/race");
const { requireAuth } = require("./_lib/security");
const raceDb = require("./_lib/race-db");

function sanitizeRunnerInput(raw, existingIds = {}, configuredCategories = Race.DEFAULT_CATEGORIES) {
  const name = Race.sanitizeText(raw.name, 140);
  const phone = Race.sanitizeText(raw.phone, 30);
  const altPhone = Race.sanitizeText(raw.altPhone, 30);
  const dob = Race.parseDateValue(raw.dob);
  const gender = Race.sanitizeText(raw.gender, 20);
  const catNorm = Race.normalizeCategory(raw.category, configuredCategories);
  const category = catNorm.canonical || "Uncategorized";
  const team = Race.sanitizeText(raw.team, 120);
  const registrationId = Race.sanitizeText(raw.registrationId, 80);
  const ticketId = Race.sanitizeText(raw.ticketId, 80);
  const address = Race.sanitizeText(raw.address, 250);
  const place = Race.sanitizeText(raw.place, 100);
  const notes = Race.sanitizeText(raw.notes, 300);

  // Numeric jersey size validation (never guess letter sizes)
  let jerseyObj;
  if (typeof raw.jerseySize === "number" && Race.NUMERIC_JERSEY_SIZES.includes(raw.jerseySize)) {
    jerseyObj = { valid: true, size: raw.jerseySize, raw: String(raw.jerseySize), flagged: false, reason: "" };
  } else {
    jerseyObj = Race.parseNumericJersey(raw.jerseySize ?? raw.jerseyRaw ?? "");
  }

  const extraFields = {};
  if (raw.extraFields && typeof raw.extraFields === "object") {
    Object.keys(raw.extraFields).slice(0, 20).forEach((k) => {
      const safeKey = Race.sanitizeText(k, 60);
      if (safeKey && safeKey !== "__proto__" && safeKey !== "constructor" && safeKey !== "prototype") {
        extraFields[safeKey] = Race.sanitizeText(raw.extraFields[k], 200);
      }
    });
  }

  const warnings = [];
  if (catNorm.flagged) warnings.push(catNorm.reason);
  if (jerseyObj.flagged) warnings.push(jerseyObj.reason);
  const phoneCheck = Race.normalizePhone(phone);
  if (phone && !phoneCheck.valid) warnings.push(phoneCheck.reason);
  if (ticketId && existingIds.tickets?.has(ticketId)) warnings.push(`Duplicate Ticket ID: ${ticketId}`);
  if (registrationId && existingIds.regs?.has(registrationId)) warnings.push(`Duplicate Registration ID: ${registrationId}`);

  return {
    name,
    phone,
    altPhone,
    dob,
    gender,
    category,
    categoryRaw: catNorm.raw,
    categoryFlagged: catNorm.flagged,
    jerseySize: jerseyObj.size,
    jerseyRaw: jerseyObj.raw,
    jerseyFlagged: jerseyObj.flagged,
    team,
    registrationId,
    ticketId,
    address,
    place,
    notes,
    extraFields,
    warnings,
  };
}

function toVolunteerRunner(r) {
  return {
    id: r.id,
    bibNumber: r.bibNumber || null,
    name: r.name,
    category: r.category,
    jerseySize: r.jerseySize,
    jerseyFlagged: Boolean(r.jerseyFlagged),
    team: r.team,
    distribution: r.distribution,
  };
}

module.exports = async (req, res) => {
  if (req.method === "GET") {
    const session = requireAuth(req, res, ["admin", "viewer", "volunteer", "tracker"], false);
    if (!session) return;
    try {
      const raceState = await raceDb.loadRaceState();
      if (String(req.query?.backup || "") === "1") {
        if (session.role !== "admin") {
          return res.status(403).json({ ok: false, error: "Forbidden: Admin access required for full race backup." });
        }
        const auditLogs = await raceDb.getRaceAudits(1000);
        const autoBackup = await raceDb.getAutoBackup();
        return res.status(200).json({
          ok: true,
          backup: {
            type: "mm26-race-backup",
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            raceState,
            auditLogs,
          },
          hasAutoBackup: Boolean(autoBackup),
          autoBackupSavedAt: autoBackup?.savedAt || null,
        });
      }
      const overview = Race.computeRaceOverview(raceState);

      if (session.role === "volunteer" || session.role === "tracker") {
        return res.status(200).json({
          ok: true,
          role: session.role,
          version: raceState.version,
          overview: {
            totalRunners: overview.totalRunners,
            physicalBibDistributed: overview.physicalBibDistributed,
            jerseysDistributed: overview.jerseysDistributed,
            foodDistributed: overview.foodDistributed,
            medalsDistributed: overview.medalsDistributed,
            certificatesDistributed: overview.certificatesDistributed,
            fullyCompleted: overview.fullyCompleted,
            pendingDistributions: overview.pendingDistributions,
          },
          runners: raceState.runners.map(toVolunteerRunner),
        });
      }

      const auditLogs = await raceDb.getRaceAudits(100);
      return res.status(200).json({
        ok: true,
        role: session.role,
        raceState,
        overview,
        auditLogs,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || "Failed to load race data" });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const session = requireAuth(req, res, ["admin", "volunteer"], true);
  if (!session) return;

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const op = String(body.op || "").trim();
    const expectedVersion = body.expectedVersion !== undefined ? Number(body.expectedVersion) : undefined;

    // Volunteers can ONLY update kit distribution items (not whatsappSent, not edits/deletions)
    if (session.role === "volunteer" && op !== "update_distribution") {
      return res.status(403).json({ ok: false, error: "Forbidden: Volunteers can only update race kit distribution." });
    }

    const raceState = await raceDb.loadRaceState();
    const now = new Date().toISOString();
    let auditEntry = null;

    if (op === "update_distribution") {
      const runner = raceState.runners.find((r) => r.id === body.runnerId);
      if (!runner) return res.status(404).json({ ok: false, error: "Runner not found" });
      const itemKey = String(body.item || "").trim();
      const allowedVolunteer = ["physicalBib", "jersey", "food", "medal", "certificate"];
      const allowedAdmin = [...Race.DIST_KEYS, "whatsapp2Sent"];
      const allowed = session.role === "volunteer" ? allowedVolunteer : allowedAdmin;
      if (!allowed.includes(itemKey)) {
        return res.status(403).json({ ok: false, error: `Not authorized to update distribution item: ${itemKey}` });
      }
      if (itemKey === "medal" && (runner.noMedal || runner.distribution?.medal?.status === "na")) {
        return res.status(403).json({ ok: false, error: "Medal is permanently disabled (No Medal) for this runner." });
      }
      const nextStatus = String(body.status || "").trim();
      if (!["pending", "done", "na"].includes(nextStatus)) {
        return res.status(400).json({ ok: false, error: "Invalid distribution status" });
      }
      if (nextStatus === "na" && session.role !== "admin") {
        return res.status(403).json({ ok: false, error: "Only admin can mark items Not Applicable" });
      }
      if (!runner.distribution) runner.distribution = Race.createDefaultDistribution();
      runner.distribution[itemKey] = {
        status: nextStatus,
        updatedAt: now,
        updatedBy: session.name,
      };
      auditEntry = {
        action: "UPDATE_DISTRIBUTION",
        entityType: "runner",
        entityId: runner.id,
        details: { bibNumber: runner.bibNumber, item: itemKey, status: nextStatus },
      };
    } else if (op === "import_batch") {
      const filename = Race.sanitizeText(body.filename, 140);
      const sheetName = Race.sanitizeText(body.sheetName || "Sheet1", 80);
      const rows = Array.isArray(body.runners) ? body.runners : [];
      if (!filename || rows.length === 0) {
        return res.status(400).json({ ok: false, error: "Filename and at least one runner row required" });
      }
      if (rows.length > 2000) {
        return res.status(400).json({ ok: false, error: "Maximum 2,000 runners per import batch" });
      }

      const { cleanRows, duplicates } = Race.detectImportDuplicates(rows, raceState.runners);
      if (cleanRows.length === 0 && duplicates.length > 0) {
        return res.status(409).json({
          ok: false,
          error: `All ${duplicates.length} runner(s) have duplicate Ticket ID or Registration ID.`,
          duplicates,
        });
      }

      const existingTickets = new Set(raceState.runners.map((r) => String(r.ticketId || "").trim().toLowerCase()).filter(Boolean));
      const existingRegs = new Set(raceState.runners.map((r) => String(r.registrationId || "").trim().toLowerCase()).filter(Boolean));
      const batchId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const importedRunners = [];

      const unmappedCategoryRows = [];
      cleanRows.forEach(({ raw, sourceRow }, idx) => {
        const clean = sanitizeRunnerInput(raw, { tickets: existingTickets, regs: existingRegs }, raceState.settings.categoryOrder);
        if (!clean.name) return;
        if (clean.categoryFlagged || clean.category === "Uncategorized") {
          unmappedCategoryRows.push({ row: sourceRow, name: clean.name, category: clean.categoryRaw || "(empty)" });
          return;
        }
        if (clean.ticketId) existingTickets.add(clean.ticketId.toLowerCase());
        if (clean.registrationId) existingRegs.add(clean.registrationId.toLowerCase());

        let bibNumber = null;
        if (raceState.settings.bibLocked) {
          if (!raceState.settings.categoryNextBib) raceState.settings.categoryNextBib = {};
          const alloc = Race.allocateNextBibForCategory(
            clean.category,
            [...raceState.runners, ...importedRunners],
            raceState.settings.categoryNextBib
          );
          bibNumber = alloc.bibNumber;
          raceState.settings.categoryNextBib[alloc.catKey] = alloc.nextForCat;
        }

        importedRunners.push({
          id: `run-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          qrToken: crypto.randomBytes(16).toString("hex"),
          batchId,
          sourceRow,
          bibNumber,
          ...clean,
          distribution: Race.createDefaultDistribution(),
          whatsappAttempts: [],
          needsResend: false,
          createdAt: now,
          updatedAt: now,
        });
      });

      if (unmappedCategoryRows.length > 0) {
        const sample = unmappedCategoryRows.slice(0, 5).map((u) => `Row ${u.row} (${u.name}): "${u.category}"`).join(", ");
        return res.status(400).json({
          ok: false,
          error: `Import blocked: ${unmappedCategoryRows.length} runner(s) have unmapped/empty categories (${sample}). Please map the Ticket Type / Category column.`,
          unmappedCategoryRows,
        });
      }

      if (importedRunners.length === 0) {
        return res.status(400).json({ ok: false, error: "No valid runner rows with names found" });
      }

      raceState.batches.unshift({
        id: batchId,
        filename,
        sheetName,
        runnerCount: importedRunners.length,
        flaggedCount: importedRunners.filter((r) => r.jerseyFlagged || r.warnings.length > 0).length,
        skippedDuplicatesCount: duplicates.length,
        importedBy: session.name,
        importedAt: now,
      });
      raceState.runners.push(...importedRunners);

      auditEntry = {
        action: "IMPORT_EXCEL_BATCH",
        entityType: "batch",
        entityId: batchId,
        details: { filename, sheetName, count: importedRunners.length, skippedDuplicatesCount: duplicates.length },
      };
      req._importMeta = { skippedDuplicatesCount: duplicates.length, duplicates };
    } else if (op === "delete_batch") {
      if (body.confirm !== true) {
        return res.status(400).json({ ok: false, error: "Explicit confirmation required to delete Excel batch" });
      }
      const batch = raceState.batches.find((b) => b.id === body.batchId);
      if (!batch) return res.status(404).json({ ok: false, error: "Import batch not found" });

      const affected = raceState.runners.filter((r) => r.batchId === batch.id);
      const affectedBibCount = affected.filter((r) => r.bibNumber).length;

      await raceDb.saveAutoBackup("delete_batch", raceState, await raceDb.getRaceAudits(500));

      raceState.runners = raceState.runners.filter((r) => r.batchId !== batch.id);
      raceState.batches = raceState.batches.filter((b) => b.id !== batch.id);

      // Minimal audit entry without retaining deleted runner personal details (Section 5)
      auditEntry = {
        action: "DELETE_EXCEL_BATCH",
        entityType: "batch",
        entityId: batch.id,
        details: {
          filename: batch.filename,
          deletedRunnersCount: affected.length,
          deletedBibsCount: affectedBibCount,
        },
      };
    } else if (op === "reset_bib_cycle") {
      if (raceState.runners.length > 0) {
        return res.status(400).json({ ok: false, error: "Cannot reset BIB cycle while runners exist. Delete all batches first." });
      }
      if (body.confirm !== true) {
        return res.status(400).json({ ok: false, error: "Explicit confirmation required to reset BIB allocation cycle" });
      }
      await raceDb.saveAutoBackup("reset_bib_cycle", raceState, await raceDb.getRaceAudits(500));
      raceState.settings.bibLocked = false;
      raceState.settings.nextBibNumber = 1;
      raceState.settings.categoryNextBib = {};
      auditEntry = { action: "RESET_BIB_CYCLE", entityType: "settings", entityId: "bib", details: { nextBibNumber: 1 } };
    } else if (op === "generate_bibs") {
      if (raceState.settings.bibLocked) {
        return res.status(409).json({ ok: false, error: "BIB numbers are already locked and permanent." });
      }
      if (raceState.runners.length === 0) {
        return res.status(400).json({ ok: false, error: "No runners available to assign BIB numbers." });
      }
      const sortWithin = String(body.sortWithin || "source");
      const preview = Race.generateBibPreview(
        raceState.runners,
        raceState.settings.categoryOrder,
        1,
        sortWithin
      );
      if (preview.unmappedRunners && preview.unmappedRunners.length > 0) {
        return res.status(400).json({
          ok: false,
          error: `BIB generation blocked: ${preview.unmappedRunners.length} runner(s) have unknown/unmapped categories. Please map them before generating BIBs.`,
          unmappedRunners: preview.unmappedRunners,
        });
      }
      const map = new Map(preview.assignments.map((a) => [a.runnerId, a.bibNumber]));
      raceState.runners.forEach((r) => {
        if (map.has(r.id)) r.bibNumber = map.get(r.id);
      });
      raceState.settings.nextBibNumber = preview.nextBibNumber;
      raceState.settings.categoryNextBib = preview.categoryNextBib;
      if (body.lock === true) {
        raceState.settings.bibLocked = true;
      }
      auditEntry = {
        action: body.lock ? "LOCK_BIB_NUMBERS" : "GENERATE_BIB_PREVIEW",
        entityType: "bib_allocation",
        entityId: "all",
        details: { assignedCount: preview.assignments.length, locked: Boolean(body.lock), ranges: preview.ranges },
      };
    } else if (op === "add_runner") {
      const existingTickets = new Set(raceState.runners.map((r) => String(r.ticketId || "").trim().toLowerCase()).filter(Boolean));
      const existingRegs = new Set(raceState.runners.map((r) => String(r.registrationId || "").trim().toLowerCase()).filter(Boolean));
      const clean = sanitizeRunnerInput(body.runner || body, { tickets: existingTickets, regs: existingRegs }, raceState.settings.categoryOrder);
      if (!clean.name) return res.status(400).json({ ok: false, error: "Runner name is required" });
      if (clean.ticketId && existingTickets.has(clean.ticketId.toLowerCase())) {
        return res.status(409).json({ ok: false, error: `Duplicate Ticket ID: ${clean.ticketId}` });
      }
      if (clean.registrationId && existingRegs.has(clean.registrationId.toLowerCase())) {
        return res.status(409).json({ ok: false, error: `Duplicate Registration ID: ${clean.registrationId}` });
      }

      let bibNumber = null;
      if (raceState.settings.bibLocked) {
        if (!raceState.settings.categoryNextBib) raceState.settings.categoryNextBib = {};
        const alloc = Race.allocateNextBibForCategory(
          clean.category,
          raceState.runners,
          raceState.settings.categoryNextBib
        );
        bibNumber = alloc.bibNumber;
        raceState.settings.categoryNextBib[alloc.catKey] = alloc.nextForCat;
      }
      const runner = {
        id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        qrToken: crypto.randomBytes(16).toString("hex"),
        batchId: "manual",
        sourceRow: null,
        bibNumber,
        ...clean,
        distribution: Race.createDefaultDistribution(),
        whatsappAttempts: [],
        needsResend: false,
        createdAt: now,
        updatedAt: now,
      };
      raceState.runners.push(runner);
      auditEntry = { action: "ADD_RACE_RUNNER", entityType: "runner", entityId: runner.id, details: { bibNumber, category: runner.category } };
    } else if (op === "edit_runner") {
      const runner = raceState.runners.find((r) => r.id === body.runnerId);
      if (!runner) return res.status(404).json({ ok: false, error: "Runner not found" });

      const existingTickets = new Set(raceState.runners.filter((r) => r.id !== runner.id).map((r) => r.ticketId).filter(Boolean));
      const existingRegs = new Set(raceState.runners.filter((r) => r.id !== runner.id).map((r) => r.registrationId).filter(Boolean));
      const clean = sanitizeRunnerInput(body.runner || body, { tickets: existingTickets, regs: existingRegs }, raceState.settings.categoryOrder);
      if (!clean.name) return res.status(400).json({ ok: false, error: "Runner name is required" });
      if (clean.ticketId && existingTickets.has(clean.ticketId)) {
        return res.status(409).json({ ok: false, error: `Duplicate Ticket ID: ${clean.ticketId}` });
      }
      if (clean.registrationId && existingRegs.has(clean.registrationId)) {
        return res.status(409).json({ ok: false, error: `Duplicate Registration ID: ${clean.registrationId}` });
      }

      // Check if WhatsApp-relevant details changed after a previous send
      const waChanged =
        runner.name !== clean.name ||
        runner.phone !== clean.phone ||
        runner.category !== clean.category ||
        runner.jerseySize !== clean.jerseySize;

      // Never change finalized BIB number or immutable runner id!
      const preservedBib = runner.bibNumber;
      Object.assign(runner, clean, {
        id: runner.id,
        bibNumber: preservedBib,
        updatedAt: now,
      });
      if (waChanged && runner.distribution?.whatsappSent?.status === "done") {
        runner.needsResend = true;
      }
      auditEntry = { action: "EDIT_RACE_RUNNER", entityType: "runner", entityId: runner.id, details: { bibNumber: runner.bibNumber, waChanged } };
    } else if (op === "delete_runner") {
      const idx = raceState.runners.findIndex((r) => r.id === body.runnerId);
      if (idx === -1) return res.status(404).json({ ok: false, error: "Runner not found" });
      const removed = raceState.runners[idx];
      raceState.runners.splice(idx, 1);
      // Do NOT decrement nextBibNumber (never reuse deleted BIBs within same allocation cycle)
      auditEntry = { action: "DELETE_RACE_RUNNER", entityType: "runner", entityId: removed.id, details: { bibNumber: removed.bibNumber } };
    } else if (op === "log_whatsapp_attempt") {
      const ids = Array.isArray(body.runnerIds) ? body.runnerIds : [body.runnerId];
      const targets = raceState.runners.filter((r) => ids.includes(r.id));
      if (targets.length === 0) return res.status(404).json({ ok: false, error: "Runner(s) not found" });
      targets.forEach((r) => {
        if (!r.distribution) r.distribution = Race.createDefaultDistribution();
        r.distribution.whatsappSent = { status: "done", updatedAt: now, updatedBy: session.name };
        r.whatsappAttempts = r.whatsappAttempts || [];
        r.whatsappAttempts.push({ at: now, by: session.name, phone: r.phone });
        r.needsResend = false;
      });
      auditEntry = { action: "LOG_WHATSAPP_HANDOFF", entityType: "runner", entityId: targets.map((t) => t.id).join(","), details: { count: targets.length } };
    } else if (op === "update_race_settings") {
      if (Array.isArray(body.categoryOrder)) {
        raceState.settings.categoryOrder = body.categoryOrder.map((c) => Race.sanitizeText(c, 80)).filter(Boolean);
      }
      if (typeof body.waTemplate === "string" && body.waTemplate.trim()) {
        raceState.settings.waTemplate = body.waTemplate.slice(0, 2000);
      }
      auditEntry = { action: "UPDATE_RACE_SETTINGS", entityType: "settings", entityId: "race", details: {} };
    } else if (op === "restore_race_backup") {
      let backupObj = body.backup;
      if (body.useAutoBackup === true) {
        backupObj = await raceDb.getAutoBackup();
        if (!backupObj) return res.status(404).json({ ok: false, error: "No automatic backup available." });
      }
      if (
        !backupObj ||
        backupObj.type !== "mm26-race-backup" ||
        backupObj.schemaVersion !== 1 ||
        !backupObj.raceState ||
        !Array.isArray(backupObj.raceState.runners) ||
        !Array.isArray(backupObj.raceState.batches) ||
        !backupObj.raceState.settings
      ) {
        return res.status(400).json({ ok: false, error: "Invalid race backup file format." });
      }
      for (const r of backupObj.raceState.runners) {
        if (!r || !r.id || !r.name) {
          return res.status(400).json({ ok: false, error: "Corrupt runner record in backup file (missing id or name)." });
        }
      }
      await raceDb.saveAutoBackup("pre_restore", raceState, await raceDb.getRaceAudits(500));
      const restored = await raceDb.restoreRaceBackup(
        backupObj.raceState,
        Array.isArray(backupObj.auditLogs) ? backupObj.auditLogs : [],
        expectedVersion
      );
      await raceDb.appendRaceAudit({
        id: `raud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorRole: session.role,
        actorName: session.name,
        action: "RESTORE_RACE_BACKUP",
        entityType: "backup",
        entityId: "all",
        details: { restoredRunners: restored.runners.length, restoredBatches: restored.batches.length },
        createdAt: now,
      });
      const auditLogs = await raceDb.getRaceAudits(100);
      const overview = Race.computeRaceOverview(restored);
      return res.status(200).json({ ok: true, role: session.role, raceState: restored, overview, auditLogs });
    } else {
      return res.status(400).json({ ok: false, error: `Unknown race operation: ${op}` });
    }

    const saved = await raceDb.saveRaceStateWithVersion(raceState, expectedVersion);
    if (auditEntry) {
      await raceDb.appendRaceAudit({
        id: `raud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorRole: session.role,
        actorName: session.name,
        ...auditEntry,
        createdAt: now,
      });
    }

    if (session.role === "volunteer") {
      return res.status(200).json({
        ok: true,
        role: "volunteer",
        version: saved.version,
        runners: saved.runners.map(toVolunteerRunner),
      });
    }

    const auditLogs = await raceDb.getRaceAudits(100);
    const overview = Race.computeRaceOverview(saved);
    return res.status(200).json({
      ok: true,
      role: session.role,
      raceState: saved,
      overview,
      auditLogs,
      ...(req._importMeta || {}),
    });
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({ ok: false, error: err.message || "Race operation failed" });
  }
};
