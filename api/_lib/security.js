const crypto = require("crypto");

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 15 * 60;
const SESSION_COOKIE = "mm26_session";
const CSRF_COOKIE = "mm26_csrf";

// Fallback in-memory rate-limit map ONLY when Redis is unconfigured (e.g. local unit tests)
const memoryRateLimits = new Map();

function getRequiredSecrets() {
  const adminPassword = process.env.ADMIN_PASSWORD;
  const authSecret = process.env.AUTH_SECRET;
  const viewerPassword = process.env.VIEWER_PASSWORD || "";
  const volunteerPassword = process.env.VOLUNTEER_PASSWORD || "";
  const trackerPassword = process.env.TRACKER_PASSWORD || "melattur@run";

  if (!adminPassword || !authSecret || authSecret.length < 16) {
    return { ok: false, error: "Server misconfiguration: ADMIN_PASSWORD and AUTH_SECRET (>=16 chars) are required." };
  }
  return { ok: true, adminPassword, viewerPassword, volunteerPassword, trackerPassword, authSecret };
}

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  header.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  });
  return out;
}

function base64UrlEncode(strOrBuf) {
  return Buffer.from(strOrBuf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str) {
  const pad = 4 - (str.length % 4 || 4);
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(pad === 4 ? 0 : pad);
  return Buffer.from(b64, "base64").toString("utf8");
}

function signToken(payload, ttlSeconds = 24 * 3600) {
  const secrets = getRequiredSecrets();
  if (!secrets.ok) throw new Error(secrets.error);
  const body = {
    ...payload,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = base64UrlEncode(JSON.stringify(body));
  const sig = base64UrlEncode(
    crypto.createHmac("sha256", secrets.authSecret).update(encoded).digest()
  );
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  const secrets = getRequiredSecrets();
  if (!secrets.ok) return null;
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac("sha256", secrets.authSecret).update(encoded).digest()
  );
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(encoded));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function isHttpsRequest(req) {
  return req.headers["x-forwarded-proto"] === "https" || process.env.VERCEL === "1";
}

function setSessionCookies(req, res, sessionToken) {
  const csrfToken = crypto.randomBytes(24).toString("hex");
  const secureFlag = isHttpsRequest(req) ? "; Secure" : "";
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE}=${encodeURIComponent(sessionToken)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${secureFlag}`,
    `${CSRF_COOKIE}=${encodeURIComponent(csrfToken)}; SameSite=Strict; Path=/; Max-Age=86400${secureFlag}`,
  ]);
  return csrfToken;
}

function clearSessionCookies(req, res) {
  const secureFlag = isHttpsRequest(req) ? "; Secure" : "";
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureFlag}`,
    `${CSRF_COOKIE}=; SameSite=Strict; Path=/; Max-Age=0${secureFlag}`,
  ]);
}

function requireAuth(req, res, minRole = "viewer", requireCsrf = false) {
  const secrets = getRequiredSecrets();
  if (!secrets.ok) {
    res.status(500).json({ ok: false, error: secrets.error });
    return null;
  }

  const cookies = parseCookies(req);
  const sessionToken = cookies[SESSION_COOKIE] || "";
  const session = verifyToken(sessionToken);
  if (!session) {
    res.status(401).json({ ok: false, error: "Authentication required. Please sign in." });
    return null;
  }

  if (requireCsrf) {
    const csrfCookie = cookies[CSRF_COOKIE] || "";
    const csrfHeader = String(req.headers["x-csrf-token"] || "").trim();
    if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
      res.status(403).json({ ok: false, error: "CSRF validation failed." });
      return null;
    }
  }

  if (Array.isArray(minRole)) {
    if (!minRole.includes(session.role)) {
      res.status(403).json({ ok: false, error: "Forbidden: Insufficient permissions for this action." });
      return null;
    }
    return session;
  }

  if (minRole === "admin" && session.role !== "admin") {
    res.status(403).json({ ok: false, error: "Forbidden: Admin role required for this action." });
    return null;
  }
  if (minRole === "viewer" && !["admin", "viewer"].includes(session.role)) {
    res.status(403).json({ ok: false, error: "Forbidden: Finance access is restricted for volunteers." });
    return null;
  }
  return session;
}

function constantTimeMatch(a, b) {
  const bufA = Buffer.from(String(a || ""));
  const bufB = Buffer.from(String(b || ""));
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyCredential(credential) {
  const secrets = getRequiredSecrets();
  if (!secrets.ok) return { error: secrets.error };

  const input = String(credential || "").trim();
  if (!input) return null;

  if (constantTimeMatch(input, secrets.adminPassword)) {
    return { role: "admin", name: "Admin" };
  }
  if (secrets.viewerPassword && constantTimeMatch(input, secrets.viewerPassword)) {
    return { role: "viewer", name: "Viewer" };
  }
  if (secrets.volunteerPassword && constantTimeMatch(input, secrets.volunteerPassword)) {
    return { role: "volunteer", name: "Volunteer" };
  }
  if (secrets.trackerPassword && constantTimeMatch(input, secrets.trackerPassword)) {
    return { role: "tracker", name: "Race Tracker" };
  }
  return null;
}

async function checkRateLimit(ip, db) {
  const key = `mm26:ratelimit:${ip}`;
  if (db && db.hasRedis()) {
    const rec = await db.redisGet(key);
    if (!rec) return { blocked: false, remaining: MAX_LOGIN_ATTEMPTS };
    if (rec.lockedUntil && rec.lockedUntil > Date.now()) {
      return { blocked: true, retryAfterSeconds: Math.ceil((rec.lockedUntil - Date.now()) / 1000) };
    }
    return { blocked: false, remaining: Math.max(0, MAX_LOGIN_ATTEMPTS - (rec.attempts || 0)) };
  }

  const rec = memoryRateLimits.get(ip);
  if (!rec) return { blocked: false, remaining: MAX_LOGIN_ATTEMPTS };
  if (rec.lockedUntil && rec.lockedUntil > Date.now()) {
    return { blocked: true, retryAfterSeconds: Math.ceil((rec.lockedUntil - Date.now()) / 1000) };
  }
  if (rec.lockedUntil && rec.lockedUntil <= Date.now()) {
    memoryRateLimits.delete(ip);
    return { blocked: false, remaining: MAX_LOGIN_ATTEMPTS };
  }
  return { blocked: false, remaining: Math.max(0, MAX_LOGIN_ATTEMPTS - rec.attempts) };
}

async function recordFailedLogin(ip, db) {
  const key = `mm26:ratelimit:${ip}`;
  if (db && db.hasRedis()) {
    const rec = (await db.redisGet(key)) || { attempts: 0, lockedUntil: null };
    rec.attempts += 1;
    if (rec.attempts >= MAX_LOGIN_ATTEMPTS) {
      rec.lockedUntil = Date.now() + LOCKOUT_SECONDS * 1000;
    }
    await db.redisSetEx(key, LOCKOUT_SECONDS, rec);
    return rec;
  }

  const rec = memoryRateLimits.get(ip) || { attempts: 0, lockedUntil: null };
  rec.attempts += 1;
  if (rec.attempts >= MAX_LOGIN_ATTEMPTS) {
    rec.lockedUntil = Date.now() + LOCKOUT_SECONDS * 1000;
  }
  memoryRateLimits.set(ip, rec);
  return rec;
}

async function clearRateLimit(ip, db) {
  const key = `mm26:ratelimit:${ip}`;
  if (db && db.hasRedis()) {
    await db.redisDel(key);
  }
  memoryRateLimits.delete(ip);
}

module.exports = {
  getRequiredSecrets,
  signToken,
  verifyToken,
  setSessionCookies,
  clearSessionCookies,
  requireAuth,
  getClientIp,
  checkRateLimit,
  recordFailedLogin,
  clearRateLimit,
  verifyCredential,
  MAX_LOGIN_ATTEMPTS,
};
