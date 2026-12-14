// Public + Role-Aware QR Verification Endpoint
// Public visitors see ONLY safe runner pass info (no phone, DOB, address, or finance data).
// Authenticated Admins/Volunteers also see and can update the race kit distribution checklist.
const Race = require("../lib/race");
const raceDb = require("./_lib/race-db");
const { verifyToken } = require("./_lib/security");

function getSessionFromCookie(req) {
  const header = req.headers.cookie || "";
  const match = header.match(/(?:^|;\s*)mm26_session=([^;]+)/);
  if (!match) return null;
  try {
    return verifyToken(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ valid: false, error: "Method not allowed" });
  }

  try {
    const token = String(req.query?.t || "").trim();
    if (!token || !/^[a-f0-9]{16,64}$/i.test(token)) {
      return res.status(400).json({ valid: false, error: "Invalid verification token." });
    }

    const raceState = await raceDb.loadRaceState();
    const runner = (raceState.runners || []).find((r) => r.qrToken === token);
    if (!runner || !runner.bibNumber) {
      return res.status(404).json({ valid: false, error: "Pass not found or revoked." });
    }

    const payload = {
      valid: true,
      bibNumber: runner.bibNumber,
      name: runner.name,
      category: runner.category,
      jerseySize: runner.jerseySize || null,
      team: runner.team || "",
      event: raceState.settings?.eventInfo || Race.DEFAULT_EVENT_INFO,
    };

    const session = getSessionFromCookie(req);
    if (session && (session.role === "admin" || session.role === "volunteer")) {
      payload.canEditKit = true;
      payload.role = session.role;
      payload.runnerId = runner.id;
      payload.version = raceState.version;
      payload.distribution = runner.distribution || Race.createDefaultDistribution();
      res.setHeader("Cache-Control", "no-store");
    } else {
      res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
    }

    return res.status(200).json(payload);
  } catch (err) {
    return res.status(500).json({ valid: false, error: err.message || "Verification failed" });
  }
};
