// Serverless Function: Live Race Tracking (U-Turn & Finish Checkpoints)
// Uses isolated Redis Hash (mm26:track:v1) + revision counter (mm26:track:rev)
// so multiple volunteer phones can tap concurrently with zero 409 state-overwrite conflicts.
const db = require("./_lib/db");
const { requireAuth } = require("./_lib/security");

const IS_PREVIEW = process.env.VERCEL_ENV === "preview";
const TRACK_KEY = IS_PREVIEW ? "mm26:track:preview:v1" : "mm26:track:v1";
const TRACK_REV_KEY = IS_PREVIEW ? "mm26:track:preview:rev" : "mm26:track:rev";

const META_FIELD = "__meta__";

let memoryTrackMap = {};
let memoryTrackRev = 1;

function defaultMeta() {
  return { starts: { "10km": null, "5km": null }, stoppedAt: { "10km": null, "5km": null } };
}

function parseHashResult(raw) {
  const out = {};
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length - 1; i += 2) {
      const k = String(raw[i] || "");
      const v = raw[i + 1];
      if (!k) continue;
      try {
        out[k] = typeof v === "string" ? JSON.parse(v) : v;
      } catch {
        // ignore malformed field
      }
    }
    return out;
  }
  if (raw && typeof raw === "object") {
    Object.keys(raw).forEach((k) => {
      try {
        out[k] = typeof raw[k] === "string" ? JSON.parse(raw[k]) : raw[k];
      } catch {
        // ignore malformed field
      }
    });
  }
  return out;
}

async function getCurrentRev() {
  if (!db.hasRedis()) return memoryTrackRev;
  const res = await db.redisCmd(["GET", TRACK_REV_KEY]);
  const n = Number(res?.result);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

async function bumpRev() {
  if (!db.hasRedis()) {
    memoryTrackRev += 1;
    return memoryTrackRev;
  }
  const res = await db.redisCmd(["INCR", TRACK_REV_KEY]);
  return Number(res?.result) || 1;
}

async function getAllRecords() {
  if (!db.hasRedis()) {
    return JSON.parse(JSON.stringify(memoryTrackMap));
  }
  const res = await db.redisCmd(["HGETALL", TRACK_KEY]);
  return parseHashResult(res?.result);
}

async function getOneRecord(runnerId) {
  if (!db.hasRedis()) {
    return memoryTrackMap[runnerId] ? JSON.parse(JSON.stringify(memoryTrackMap[runnerId])) : null;
  }
  const res = await db.redisCmd(["HGET", TRACK_KEY, runnerId]);
  if (!res?.result) return null;
  try {
    return typeof res.result === "string" ? JSON.parse(res.result) : res.result;
  } catch {
    return null;
  }
}

async function saveOneRecord(runnerId, record) {
  const isEmptyRunner = runnerId !== META_FIELD && !record.uturn && !record.finish;
  if (!db.hasRedis()) {
    if (isEmptyRunner) {
      delete memoryTrackMap[runnerId];
    } else {
      memoryTrackMap[runnerId] = JSON.parse(JSON.stringify(record));
    }
    return;
  }
  if (isEmptyRunner) {
    await db.redisCmd(["HDEL", TRACK_KEY, runnerId]);
  } else {
    await db.redisCmd(["HSET", TRACK_KEY, runnerId, JSON.stringify(record)]);
  }
}

function resetMemoryTrackForTests() {
  memoryTrackMap = {};
  memoryTrackRev = 1;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    const session = requireAuth(req, res, ["admin", "viewer", "volunteer", "tracker"], false);
    if (!session) return;
    try {
      const rev = await getCurrentRev();
      const sinceRaw = req.query?.sinceRev;
      const sinceRev = sinceRaw !== undefined && sinceRaw !== "" ? Number(sinceRaw) : null;
      if (sinceRev !== null && Number.isFinite(sinceRev) && sinceRev === rev) {
        return res.status(200).json({ ok: true, unchanged: true, rev });
      }
      const rawRecords = await getAllRecords();
      const meta = rawRecords[META_FIELD] || defaultMeta();
      delete rawRecords[META_FIELD];
      return res.status(200).json({ ok: true, unchanged: false, rev, meta, records: rawRecords });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || "Failed to load tracking data" });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const session = requireAuth(req, res, ["admin", "volunteer", "tracker"], true);
  if (!session) return;

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const action = String(body.action || "mark").trim();

    if (action === "reset_all") {
      if (session.role !== "admin") {
        return res.status(403).json({ ok: false, error: "Only admin can reset all tracking data" });
      }
      if (!db.hasRedis()) {
        memoryTrackMap = {};
      } else {
        await db.redisCmd(["DEL", TRACK_KEY]);
      }
      const rev = await bumpRev();
      return res.status(200).json({ ok: true, rev, meta: defaultMeta(), records: {} });
    }

    if (action === "start_race" || action === "stop_race" || action === "reset_race") {
      const group = String(body.group || "all").trim();
      if (!["all", "10km", "5km"].includes(group)) {
        return res.status(400).json({ ok: false, error: "group must be 'all', '10km', or '5km'" });
      }
      if (session.role !== "admin") {
        return res.status(403).json({ ok: false, error: "Only admin can start, stop, or reset race timer" });
      }
      const targets = group === "all" ? ["10km", "5km"] : [group];
      const meta = (await getOneRecord(META_FIELD)) || defaultMeta();
      if (!meta.starts) meta.starts = { "10km": null, "5km": null };
      if (!meta.stoppedAt) meta.stoppedAt = { "10km": null, "5km": null };
      if (action === "start_race") {
        if (targets.some((g) => meta.starts[g])) {
          const rev = await getCurrentRev();
          return res.status(409).json({
            ok: false,
            duplicate: true,
            rev,
            meta,
            error: "Race already started",
          });
        }
        const nowIso = new Date().toISOString();
        targets.forEach((g) => {
          meta.starts[g] = nowIso;
          meta.stoppedAt[g] = null;
        });
      } else if (action === "stop_race") {
        if (targets.every((g) => !meta.starts[g])) {
          return res.status(400).json({ ok: false, error: "Race has not started yet" });
        }
        const nowIso = new Date().toISOString();
        targets.forEach((g) => {
          if (meta.starts[g] && !meta.stoppedAt[g]) meta.stoppedAt[g] = nowIso;
        });
      } else {
        targets.forEach((g) => {
          meta.starts[g] = null;
          meta.stoppedAt[g] = null;
        });
      }
      await saveOneRecord(META_FIELD, meta);
      const rev = await bumpRev();
      return res.status(200).json({ ok: true, rev, meta });
    }

    const runnerId = String(body.runnerId || "").trim();
    const bibNumber = String(body.bibNumber || "").trim();
    const point = String(body.point || "").trim();

    if (!runnerId) return res.status(400).json({ ok: false, error: "runnerId is required" });
    if (!["uturn", "finish"].includes(point)) {
      return res.status(400).json({ ok: false, error: "point must be 'uturn' or 'finish'" });
    }
    if (!["mark", "undo"].includes(action)) {
      return res.status(400).json({ ok: false, error: "action must be 'mark', 'undo', 'start_race', or 'reset_race'" });
    }

    const existing = (await getOneRecord(runnerId)) || {
      runnerId,
      bibNumber,
      uturn: null,
      finish: null,
    };
    if (bibNumber) existing.bibNumber = bibNumber;

    if (action === "mark") {
      if (existing[point]?.done) {
        const rev = await getCurrentRev();
        const label = point === "uturn" ? "U-Turn" : "Finish";
        return res.status(409).json({
          ok: false,
          duplicate: true,
          rev,
          record: existing,
          error: `${label} already marked by ${existing[point].by || "another volunteer"}`,
        });
      }
      const nowIso = new Date().toISOString();
      const clientMs = Date.parse(String(body.clientTime || ""));
      const clientAt = Number.isFinite(clientMs) ? new Date(clientMs).toISOString() : nowIso;
      existing[point] = {
        done: true,
        at: nowIso,
        clientAt,
        by: session.name || session.role,
        role: session.role,
      };
    } else {
      existing[point] = null;
    }

    await saveOneRecord(runnerId, existing);
    const rev = await bumpRev();
    return res.status(200).json({ ok: true, rev, record: existing });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Failed to save tracking update" });
  }
};

module.exports.resetMemoryTrackForTests = resetMemoryTrackForTests;
