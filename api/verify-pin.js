// Vercel Serverless Function: Verify 4-digit APP_PIN

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const pin = String(body.pin || "").trim();
    const expectedPin = String(process.env.APP_PIN || "2026").trim();

    if (!pin || pin !== expectedPin) {
      return res.status(401).json({ ok: false, error: "Incorrect PIN / തെറ്റായ PIN" });
    }

    return res.status(200).json({
      ok: true,
      usingDefaultPin: !process.env.APP_PIN,
      aiConfigured: Boolean(process.env.OPENAI_API_KEY),
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: "Invalid request" });
  }
};
