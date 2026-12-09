// Vercel Serverless Function: Cloud Sync for Melattur Marathon 2026 (Upstash Redis / Vercel KV REST)

const REDIS_KEY = "mm26:tracker:v1";

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

module.exports = async (req, res) => {
  const pin = String(req.headers["x-app-pin"] || "").trim();
  const expectedPin = String(process.env.APP_PIN || "2026").trim();

  if (!pin || pin !== expectedPin) {
    return res.status(401).json({ ok: false, error: "Unauthorized: Invalid PIN" });
  }

  const redis = getRedisConfig();
  if (!redis) {
    return res.status(200).json({ ok: true, cloudEnabled: false, data: null });
  }

  try {
    if (req.method === "GET") {
      const r = await fetch(`${redis.url}/get/${encodeURIComponent(REDIS_KEY)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
      });
      if (!r.ok) {
        return res.status(502).json({ ok: false, error: "Cloud read failed" });
      }
      const json = await r.json();
      let parsed = null;
      if (json && json.result) {
        try {
          parsed = typeof json.result === "string" ? JSON.parse(json.result) : json.result;
        } catch {
          parsed = null;
        }
      }
      return res.status(200).json({ ok: true, cloudEnabled: true, data: parsed });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const payload = JSON.stringify({
        state: body.state || null,
        chatHistory: Array.isArray(body.chatHistory) ? body.chatHistory : [],
        updatedAt: new Date().toISOString(),
      });

      const r = await fetch(`${redis.url}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${redis.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(["SET", REDIS_KEY, payload]),
      });

      if (!r.ok) {
        return res.status(502).json({ ok: false, error: "Cloud save failed" });
      }
      return res.status(200).json({ ok: true, cloudEnabled: true });
    }

    return res.status(405).json({ ok: false, error: "Method not allowed" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Server error" });
  }
};
