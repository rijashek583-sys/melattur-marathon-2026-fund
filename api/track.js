// Serverless Function: Live Race Tracking (U-Turn & Finish Checkpoints)
// Uses isolated Redis Hash (mm26:track:v1) + revision counter (mm26:track:rev)
// so multiple volunteer phones can tap concurrently with zero 409 state-overwrite conflicts.
const db = require("./_lib/db");
const { requireAuth } = require("./_lib/security");

const IS_PREVIEW = process.env.VERCEL_ENV === "preview";
const TRACK_KEY = IS_PREVIEW ? "mm26:track:preview:v1" : "mm26:track:v1";
const TRACK_REV_KEY = IS_PREVIEW ? "mm26:track:preview:rev" : "mm26:track:rev";

let memoryTrackMap = {};
let memoryTrackRev = 1;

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
  if (!db.hasRedis()) {
    if (!record.uturn && !record.finish) {
      delete memoryTrackMap[runnerId];
    } else {
      memoryTrackMap[runnerId] = JSON.parse(JSON.stringify(record));
    }
    return;
  }
  if (!record.uturn && !record.finish) {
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
    const session = requireAuth(req, res, ["admin", "viewer", "volunteer"], false);
    if (!session) return;
    try {
      const rev = await getCurrentRev();
      const sinceRaw = req.query?.sinceRev;
      const sinceRev = sinceRaw !== undefined && sinceRaw !== "" ? Number(sinceRaw) : null;
      if (sinceRev !== null && Number.isFinite(sinceRev) && sinceRev === rev) {
        return res.status(200).json({ ok: true, unchanged: true, rev });
      }
      const records = await getAllRecords();
      return res.status(200).json({ ok: true, unchanged: false, rev, records });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || "Failed to load tracking data" });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const session = requireAuth(req, res, ["admin", "volunteer"], true);
  if (!session) return;

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const runnerId = String(body.runnerId || "").trim();
    const bibNumber = String(body.bibNumber || "").trim();
    const point = String(body.point || "").trim();
    const action = String(body.action || "mark").trim();

    if (!runnerId) return res.status(400).json({ ok: false, error: "runnerId is required" });
    if (!["uturn", "finish"].includes(point)) {
      return res.status(400).json({ ok: false, error: "point must be 'uturn' or 'finish'" });
    }
    if (!["mark", "undo"].includes(action)) {
      return res.status(400).json({ ok: false, error: "action must be 'mark' or 'undo'" });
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
