// Upstash Redis Database Adapter (Preserves existing production Redis database)
// Uses separate keys for Pro Ledger (mm26:ledger:v3) and Immutable Audit Logs (mm26:audit:v3)
// while keeping legacy key (mm26:tracker:v1) untouched.
const { migrateLegacyToPro } = require("../../lib/migration");

const LEGACY_REDIS_KEY = "mm26:tracker:v1";
const PRO_REDIS_KEY = "mm26:ledger:v3";
const AUDIT_LIST_KEY = "mm26:audit:v3";

const memoryAuditFallback = [];

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

function hasRedis() {
  return Boolean(getRedisConfig());
}

function getStorageMode() {
  return hasRedis() ? "upstash-redis" : "local-test-memory";
}

async function redisCmd(commandArray) {
  const redis = getRedisConfig();
  if (!redis) throw new Error("Upstash Redis is not configured");
  const r = await fetch(redis.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redis.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commandArray),
  });
  if (!r.ok) throw new Error(`Redis command error (${r.status})`);
  return r.json();
}

async function redisGet(key) {
  const redis = getRedisConfig();
  if (!redis) return null;
  const r = await fetch(`${redis.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${redis.token}` },
  });
  if (!r.ok) throw new Error(`Redis read error (${r.status})`);
  const json = await r.json();
  if (!json || !json.result) return null;
  return typeof json.result === "string" ? JSON.parse(json.result) : json.result;
}

async function redisSet(key, value) {
  return redisCmd(["SET", key, JSON.stringify(value)]);
}

async function redisSetEx(key, seconds, value) {
  return redisCmd(["SET", key, JSON.stringify(value), "EX", String(seconds)]);
}

async function redisDel(key) {
  return redisCmd(["DEL", key]);
}

async function appendImmutableAudit(entry) {
  if (!hasRedis()) {
    memoryAuditFallback.unshift(entry);
    return;
  }
  await redisCmd(["LPUSH", AUDIT_LIST_KEY, JSON.stringify(entry)]);
}

async function getImmutableAudits(limit = 100) {
  if (!hasRedis()) {
    return memoryAuditFallback.slice(0, limit);
  }
  const json = await redisCmd(["LRANGE", AUDIT_LIST_KEY, "0", String(limit - 1)]);
  const arr = Array.isArray(json?.result) ? json.result : [];
  return arr
    .map((item) => {
      try {
        return typeof item === "string" ? JSON.parse(item) : item;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

async function loadLedger() {
  if (hasRedis()) {
    const pro = await redisGet(PRO_REDIS_KEY);
    if (pro && pro.schemaVersion === 3) {
      if (typeof pro.version !== "number") pro.version = 1;
      if (!pro.groupOnlyMigrated) {
        pro.teams = (pro.teams || []).filter((t) => t.id !== "team-12" && !String(t.name || "").toLowerCase().includes("individual reg"));
        pro.transactions = (pro.transactions || []).filter((tx) => tx.teamId !== "team-12");
        pro.addedRunners = [];
        pro.groupOnlyMigrated = true;
        pro.version += 1;
        await redisSet(PRO_REDIS_KEY, pro);
        await appendImmutableAudit({
          id: `aud-${Date.now()}`,
          actorRole: "system",
          actorName: "migration",
          action: "REMOVE_INDIVIDUAL_REGISTRATIONS_GROUP_ONLY",
          entityType: "ledger",
          entityId: "prod_main",
          details: { removedTeamId: "team-12", remainingTeams: pro.teams.length },
          createdAt: new Date().toISOString(),
        });
      }
      return pro;
    }

    // Safe one-time migration from legacy v1/v2 key (legacy key is preserved untouched)
    const legacy = await redisGet(LEGACY_REDIS_KEY);
    const migrated = migrateLegacyToPro(legacy ? { data: legacy } : {});
    migrated.version = 1;
    await redisSet(PRO_REDIS_KEY, migrated);
    await appendImmutableAudit({
      id: `aud-${Date.now()}`,
      actorRole: "system",
      actorName: "migration",
      action: "MIGRATE_LEGACY_TO_PRO_V3",
      entityType: "ledger",
      entityId: "prod_main",
      details: { source: legacy ? "legacy_redis" : "reference_seed" },
      createdAt: new Date().toISOString(),
    });
    return migrated;
  }

  const fresh = migrateLegacyToPro({});
  fresh.version = 1;
  return fresh;
}

async function saveLedgerWithVersion(ledger, expectedVersion) {
  if (!hasRedis()) {
    ledger.version = (expectedVersion || 1) + 1;
    return ledger;
  }

  const current = await redisGet(PRO_REDIS_KEY);
  const currentVersion = current && typeof current.version === "number" ? current.version : 1;
  if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
    const err = new Error("Conflict: Ledger was updated by another session. Please refresh.");
    err.statusCode = 409;
    throw err;
  }

  // Strip any client-supplied auditLogs from the mutable ledger blob; audits live in AUDIT_LIST_KEY
  const cleanLedger = { ...ledger, version: currentVersion + 1 };
  delete cleanLedger.auditLogs;

  await redisSet(PRO_REDIS_KEY, cleanLedger);
  return cleanLedger;
}

module.exports = {
  hasRedis,
  getStorageMode,
  redisCmd,
  redisGet,
  redisSet,
  redisSetEx,
  redisDel,
  loadLedger,
  saveLedgerWithVersion,
  appendImmutableAudit,
  getImmutableAudits,
};
