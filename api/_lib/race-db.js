// Isolated Upstash Redis Adapter for BIB & Race Management
// Uses dedicated namespace mm26:bib:v1 (or mm26:bib:preview:v1 in Vercel Preview)
// Never touches production finance ledger (mm26:ledger:v3).
const db = require("./db");
const Race = require("../../lib/race");

const IS_PREVIEW = process.env.VERCEL_ENV === "preview";
const RACE_KEY = IS_PREVIEW ? "mm26:bib:preview:v1" : "mm26:bib:v1";
const RACE_AUDIT_KEY = IS_PREVIEW ? "mm26:bib:preview:audit:v1" : "mm26:bib:audit:v1";

const memoryRaceAudit = [];
let memoryRaceState = null;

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

async function loadRaceState() {
  if (!db.hasRedis()) {
    if (!memoryRaceState) memoryRaceState = createInitialRaceState();
    return JSON.parse(JSON.stringify(memoryRaceState));
  }
  const data = await db.redisGet(RACE_KEY);
  if (data && data.schemaVersion === 1) {
    if (typeof data.version !== "number") data.version = 1;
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
}

module.exports = {
  RACE_KEY,
  createInitialRaceState,
  loadRaceState,
  saveRaceStateWithVersion,
  appendRaceAudit,
  getRaceAudits,
  resetMemoryRaceForTests,
};
