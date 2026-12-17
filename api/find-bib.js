// Public Serverless Function: Look up BIB number & Runner Pass by registered 10-digit phone number
// Never exposes phone numbers, DOBs, ticket IDs, or other runners' records.
const Race = require("../lib/race");
const raceDb = require("./_lib/race-db");

function last10Digits(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const phone10 = last10Digits(req.query?.phone);
  if (!phone10) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).json({ ok: false, error: "Valid 10-digit mobile number is required." });
  }

  try {
    const raceState = await raceDb.loadRaceState();
    const matches = (raceState.runners || []).filter((r) => {
      if (!r.bibNumber) return false;
      const p1 = last10Digits(r.phone);
      const p2 = last10Digits(r.altPhone);
      return p1 === phone10 || p2 === phone10;
    });

    res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");

    if (matches.length === 0) {
      return res.status(404).json({ ok: false, error: "No runner found for this mobile number." });
    }

    const eventInfo = raceState.settings?.eventInfo || Race.DEFAULT_EVENT_INFO;
    return res.status(200).json({
      ok: true,
      eventInfo,
      runners: matches.map((r) => ({
        bibNumber: r.bibNumber,
        name: r.name,
        category: r.category,
        jerseySize: r.jerseySize || null,
        team: r.team || "",
        qrToken: r.qrToken || "",
      })),
    });
  } catch (err) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ ok: false, error: err.message || "Lookup failed" });
  }
};
