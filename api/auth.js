const {
  getRequiredSecrets,
  signToken,
  setSessionCookies,
  clearSessionCookies,
  requireAuth,
  getClientIp,
  checkRateLimit,
  recordFailedLogin,
  clearRateLimit,
  verifyCredential,
  MAX_LOGIN_ATTEMPTS,
} = require("./_lib/security");
const db = require("./_lib/db");

module.exports = async (req, res) => {
  const secrets = getRequiredSecrets();
  if (!secrets.ok) {
    return res.status(500).json({ ok: false, error: secrets.error });
  }

  if (req.method === "GET") {
    const session = requireAuth(req, res, "viewer", false);
    if (!session) return;
    return res.status(200).json({
      ok: true,
      role: session.role,
      name: session.name,
      storageMode: db.getStorageMode(),
      expiresAt: new Date(session.exp * 1000).toISOString(),
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};

    if (body.action === "logout") {
      clearSessionCookies(req, res);
      return res.status(200).json({ ok: true });
    }

    const ip = getClientIp(req);
    const rate = await checkRateLimit(ip, db);
    if (rate.blocked) {
      return res.status(429).json({
        ok: false,
        error: `Too many failed login attempts. Try again in ${rate.retryAfterSeconds}s.`,
        retryAfterSeconds: rate.retryAfterSeconds,
      });
    }

    const credential = body.credential ?? body.pin ?? "";
    const matched = verifyCredential(credential);
    if (!matched) {
      const updated = await recordFailedLogin(ip, db);
      const remaining = Math.max(0, MAX_LOGIN_ATTEMPTS - updated.attempts);
      return res.status(401).json({
        ok: false,
        error: remaining > 0 ? `Invalid passcode (${remaining} attempts left)` : "Account temporarily locked for 15 minutes.",
      });
    }
    if (matched.error) {
      return res.status(500).json({ ok: false, error: matched.error });
    }
    const expectedRole = String(body.expectedRole || "").trim();
    if (expectedRole && matched.role !== expectedRole) {
      return res.status(401).json({
        ok: false,
        error: `This passcode does not match the selected role (${expectedRole}).`,
      });
    }

    await clearRateLimit(ip, db);
    const token = signToken({ role: matched.role, name: matched.name });
    const csrfToken = setSessionCookies(req, res, token);

    return res.status(200).json({
      ok: true,
      role: matched.role,
      name: matched.name,
      csrfToken,
      storageMode: db.getStorageMode(),
    });
  } catch {
    return res.status(400).json({ ok: false, error: "Invalid request payload" });
  }
};
