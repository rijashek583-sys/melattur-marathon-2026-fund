// Vercel Serverless Function: Gemini AI Assistant for Melattur Marathon 2026

const SYSTEM_INSTRUCTION = `You are the smart AI assistant for "MELATTUR MARATHON 2026" Fund, Actions & Expenses Tracker.
The user speaks Manglish (Malayalam in English letters), Malayalam, or English. Always reply warmly, concisely, and accurately in the same language style the user used (e.g. Manglish/Malayalam if they write Manglish/Malayalam, English if they write English).

You receive:
1. The user's message (and recent conversation history).
2. The current live snapshot of the marathon data (teams, expenses, corrections, customActions, wandoorBatch summary, and calculated metrics).

Your job:
- Answer questions about balances, shortfalls, expenses, pending tasks, or runners accurately using ONLY the provided state.
- When the user asks to update, add, mark done, or delete anything, emit the appropriate structured actions in the "actions" array so the app updates automatically.
- If the user is only asking a question, return "actions": [].

Always return valid JSON with this exact structure:
{
  "reply": "Your clear, concise response to the user (include ₹ amounts formatted nicely).",
  "actions": [
    // Include 0 or more action objects from the allowed types below:
  ]
}

Allowed action types:
1. update_team: { "type": "update_team", "teamName": "exact or partial team name", "received": number (optional), "addReceived": number (optional, adds to current received), "runners": number (optional), "free": number (optional), "status": "Received" | "Verify shortfall" | "Pending" (optional), "note": string (optional) }
2. add_team: { "type": "add_team", "name": string, "runners": number, "free": number, "entryPerPerson": number, "platformPerPerson": number, "received": number, "status": "Received" | "Verify shortfall" | "Pending", "note": string }
3. add_expense: { "type": "add_expense", "title": string, "titleMl": string, "category": "Payout" | "Medals/Trophies" | "Refreshments" | "Printing/Banner" | "Ground/Logistics" | "Other", "qty": number, "rate": number, "amount": number, "note": string }
4. delete_expense: { "type": "delete_expense", "title": "partial or exact expense title" }
5. toggle_correction: { "type": "toggle_correction", "no": number (1-5, optional), "name": "partial name or ticket (optional)", "status": "Done" | "Pending" }
6. add_action: { "type": "add_action", "title": string, "note": string }
7. toggle_action: { "type": "toggle_action", "title": "partial title", "done": boolean }
8. verify_wandoor_runner: { "type": "verify_wandoor_runner", "name": "partial name", "verified": boolean (optional), "imported": boolean (optional), "race": string (optional), "jersey": string (optional) }
9. set_wandoor_paid: { "type": "set_wandoor_paid", "paid": boolean }
10. set_platform_paid: { "type": "set_platform_paid", "paid": boolean }
`;

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const pin = String(body.pin || "").trim();
    const expectedPin = String(process.env.APP_PIN || "2026").trim();

    if (!pin || pin !== expectedPin) {
      return res.status(401).json({ error: "Unauthorized: Invalid PIN" });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(400).json({
        error: "GEMINI_API_KEY is not set in Vercel Environment Variables.",
      });
    }

    const message = String(body.message || "").trim();
    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    const context = body.context || {};
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];

    const contents = [
      ...history.map((h) => ({
        role: h.role === "assistant" ? "model" : "user",
        parts: [{ text: String(h.text || "") }],
      })),
      {
        role: "user",
        parts: [
          {
            text: `CURRENT APP STATE:\n${JSON.stringify(context)}\n\nUSER MESSAGE:\n${message}`,
          },
        ],
      },
    ];

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    const geminiRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
        contents,
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return res.status(502).json({
        error: `Gemini API error (${geminiRes.status}): ${errText.slice(0, 200)}`,
      });
    }

    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { reply: rawText, actions: [] };
    }

    return res.status(200).json({
      reply: parsed.reply || "Done!",
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Server error" });
  }
};
