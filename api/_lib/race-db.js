// Isolated Upstash Redis Adapter for BIB & Race Management
// Uses dedicated namespace mm26:bib:v1 (or mm26:bib:preview:v1 in Vercel Preview)
// Never touches production finance ledger (mm26:ledger:v3).
const crypto = require("crypto");
const db = require("./db");
const Race = require("../../lib/race");

const IS_PREVIEW = process.env.VERCEL_ENV === "preview";
const RACE_KEY = IS_PREVIEW ? "mm26:bib:preview:v1" : "mm26:bib:v1";
const RACE_AUDIT_KEY = IS_PREVIEW ? "mm26:bib:preview:audit:v1" : "mm26:bib:audit:v1";
const RACE_AUTOBACKUP_KEY = IS_PREVIEW ? "mm26:bib:preview:autobackup:v1" : "mm26:bib:autobackup:v1";

const memoryRaceAudit = [];
let memoryRaceState = null;
let memoryAutoBackup = null;

function createInitialRaceState() {
  return {
    schemaVersion: 1,
    version: 1,
    batches: [],
    runners: [],
    settings: {
      bibLocked: false,
      nextBibNumber: 1,
      categoryOrder: [...Race.DEFAULT_CATEGORIES],
      waTemplate: Race.DEFAULT_WA_TEMPLATE,
    },
  };
}

function normalizeExistingCategories(raceState) {
  let changed = false;
  if (!raceState.settings) raceState.settings = createInitialRaceState().settings;

  const deduped = Race.deduplicateCategoryOrder(raceState.settings.categoryOrder);
  if (JSON.stringify(deduped) !== JSON.stringify(raceState.settings.categoryOrder)) {
    raceState.settings.categoryOrder = deduped;
    changed = true;
  }

  (raceState.runners || []).forEach((r) => {
    if (!r.qrToken) {
      r.qrToken = crypto.randomBytes(16).toString("hex");
      changed = true;
    }
    const norm = Race.normalizeCategory(r.category, deduped);
    if (norm.known && r.category !== norm.canonical) {
      r.category = norm.canonical;
      r.categoryFlagged = false;
      changed = true;
    } else if (!norm.known && !r.categoryFlagged) {
      r.categoryFlagged = true;
      r.warnings = r.warnings || [];
      if (!r.warnings.includes(norm.reason)) r.warnings.push(norm.reason);
      changed = true;
    }
  });

  return changed;
}

async function loadRaceState() {
  if (!db.hasRedis()) {
    if (!memoryRaceState) memoryRaceState = createInitialRaceState();
    const copy = JSON.parse(JSON.stringify(memoryRaceState));
    if (normalizeExistingCategories(copy)) {
      memoryRaceState = JSON.parse(JSON.stringify(copy));
    }
    return copy;
  }
  const data = await db.redisGet(RACE_KEY);
  if (data && data.schemaVersion === 1) {
    if (typeof data.version !== "number") data.version = 1;
    if (normalizeExistingCategories(data)) {
      await db.redisSet(RACE_KEY, data);
      await appendRaceAudit({
        id: `raud-${Date.now()}`,
        actorRole: "system",
        actorName: "migration",
        action: "NORMALIZE_DUPLICATE_CATEGORIES",
        entityType: "settings",
        entityId: "categories",
        details: { categoryOrder: data.settings.categoryOrder },
        createdAt: new Date().toISOString(),
      });
    }
    return data;
  }
  const init = createInitialRaceState();
  await db.redisSet(RACE_KEY, init);
  return init;
}

async function saveRaceStateWithVersion(raceState, expectedVersion) {
  if (!db.hasRedis()) {
    const curVer = memoryRaceState ? memoryRaceState.version : 1;
    if (expectedVersion !== undefined && expectedVersion !== curVer) {
      const err = new Error("Conflict: Race data was updated concurrently by another user. Please refresh.");
      err.statusCode = 409;
      throw err;
    }
    const next = { ...raceState, version: curVer + 1 };
    memoryRaceState = JSON.parse(JSON.stringify(next));
    return next;
  }

  const current = await db.redisGet(RACE_KEY);
  const currentVersion = current && typeof current.version === "number" ? current.version : 1;
  if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
    const err = new Error("Conflict: Race data was updated concurrently by another user. Please refresh.");
    err.statusCode = 409;
    throw err;
  }

  const clean = { ...raceState, version: currentVersion + 1 };
  await db.redisSet(RACE_KEY, clean);
  return clean;
}

async function appendRaceAudit(entry) {
  if (!db.hasRedis()) {
    memoryRaceAudit.unshift(entry);
    return;
  }
  await db.redisCmd(["LPUSH", RACE_AUDIT_KEY, JSON.stringify(entry)]);
}

async function getRaceAudits(limit = 100) {
  if (!db.hasRedis()) {
    return memoryRaceAudit.slice(0, limit);
  }
  const res = await db.redisCmd(["LRANGE", RACE_AUDIT_KEY, "0", String(limit - 1)]);
  const arr = Array.isArray(res?.result) ? res.result : [];
  return arr
    .map((x) => {
      try { return typeof x === "string" ? JSON.parse(x) : x; } catch { return null; }
    })
    .filter(Boolean);
}

function resetMemoryRaceForTests() {
  memoryRaceState = createInitialRaceState();
  memoryRaceAudit.length = 0;
  memoryAutoBackup = null;
}

async function saveAutoBackup(reason, raceState, auditLogs = []) {
  const snapshot = {
    type: "mm26-race-backup",
    schemaVersion: 1,
    reason,
    savedAt: new Date().toISOString(),
    raceState: JSON.parse(JSON.stringify(raceState)),
    auditLogs: Array.isArray(auditLogs) ? JSON.parse(JSON.stringify(auditLogs)) : [],
  };
  if (!db.hasRedis()) {
    memoryAutoBackup = snapshot;
    return snapshot;
  }
  await db.redisSet(RACE_AUTOBACKUP_KEY, snapshot);
  return snapshot;
}

async function getAutoBackup() {
  if (!db.hasRedis()) {
    return memoryAutoBackup ? JSON.parse(JSON.stringify(memoryAutoBackup)) : null;
  }
  return await db.redisGet(RACE_AUTOBACKUP_KEY);
}

async function restoreRaceBackup(backupRaceState, backupAuditLogs = [], expectedVersion) {
  const restored = await saveRaceStateWithVersion(backupRaceState, expectedVersion);
  if (Array.isArray(backupAuditLogs) && backupAuditLogs.length > 0) {
    if (!db.hasRedis()) {
      memoryRaceAudit.length = 0;
      backupAuditLogs.forEach((a) => memoryRaceAudit.push(a));
    } else {
      await db.redisCmd(["DEL", RACE_AUDIT_KEY]);
      // Push oldest-to-newest so LRANGE 0..N returns newest-first
      const ordered = [...backupAuditLogs].reverse();
      for (const item of ordered) {
        await db.redisCmd(["LPUSH", RACE_AUDIT_KEY, JSON.stringify(item)]);
      }
    }
  }
  return restored;
}

module.exports = {
  RACE_KEY,
  createInitialRaceState,
  loadRaceState,
  saveRaceStateWithVersion,
  appendRaceAudit,
  getRaceAudits,
  saveAutoBackup,
  getAutoBackup,
  restoreRaceBackup,
  resetMemoryRaceForTests,
};
