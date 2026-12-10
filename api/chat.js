// Vercel Serverless Function: Read-Only AI Financial Q&A Assistant
// Authenticated via HttpOnly session cookie + CSRF; cannot execute financial mutations.
const { requireAuth } = require("./_lib/security");

const OPENAI_MODELS = ["gpt-4o-mini", "gpt-4.1-mini"];
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];

const SYSTEM_INSTRUCTION = `You are the read-only financial Q&A assistant for "MELATTUR MARATHON 2026".
The user speaks Manglish, Malayalam, or English. Reply clearly and accurately using ONLY the provided CURRENT APP STATE.
You CANNOT modify financial records directly; if the user wants to record a payment, expense, or settlement, guide them to the corresponding form in the dashboard.
Always return valid JSON:
{
  "reply": "Your concise, accurate answer with ₹ amounts formatted to 2 decimal places."
}`;

async function callOpenAI(model, apiKey, messages) {
  return fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, temperature: 0.2, response_format: { type: "json_object" }, messages }),
  });
}

async function callGemini(model, apiKey, history, context, message) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const contents = [
    ...history.map((h) => ({ role: h.role === "assistant" ? "model" : "user", parts: [{ text: String(h.text || "") }] })),
    { role: "user", parts: [{ text: `CURRENT APP STATE:\n${JSON.stringify(context)}\n\nUSER MESSAGE:\n${message}` }] },
  ];
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
      contents,
      generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
    }),
  });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  // Require valid session cookie + CSRF token
  const session = requireAuth(req, res, "viewer", true);
  if (!session) return;

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const apiKey = process.env.OPENAI_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!apiKey && !geminiKey) {
      return res.status(503).json({ error: "AI service is not configured." });
    }

    const message = String(body.message || "").trim();
    if (!message) return res.status(400).json({ error: "Message is required" });

    const context = body.context || {};
    const history = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const messages = [
      { role: "system", content: SYSTEM_INSTRUCTION },
      ...history.map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", content: String(h.text || "") })),
      { role: "user", content: `CURRENT APP STATE:\n${JSON.stringify(context)}\n\nUSER MESSAGE:\n${message}` },
    ];

    if (apiKey) {
      for (const model of OPENAI_MODELS) {
        const r = await callOpenAI(model, apiKey, messages);
        if (r.ok) {
          const data = await r.json();
          const raw = data?.choices?.[0]?.message?.content || "{}";
          let parsed;
          try { parsed = JSON.parse(raw); } catch { parsed = { reply: raw }; }
          return res.status(200).json({ reply: parsed.reply || "Done.", actions: [], provider: "openai" });
        }
        if (![404, 429, 500, 503].includes(r.status)) break;
      }
    }

    if (geminiKey) {
      for (const gModel of GEMINI_MODELS) {
        const r = await callGemini(gModel, geminiKey, history, context, message);
        if (r.ok) {
          const data = await r.json();
          const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
          let parsed;
          try { parsed = JSON.parse(raw); } catch { parsed = { reply: raw }; }
          return res.status(200).json({ reply: parsed.reply || "Done.", actions: [], provider: "gemini" });
        }
        if (![404, 429, 500, 503].includes(r.status)) break;
      }
    }

    return res.status(502).json({ error: "AI service temporarily unavailable." });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Server error" });
  }
};
