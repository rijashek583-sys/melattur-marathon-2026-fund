// Vercel Serverless Function: OpenAI ChatGPT Assistant for Melattur Marathon 2026

const OPENAI_MODELS = ["gpt-4o-mini", "gpt-4.1-mini"];
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];

const SYSTEM_INSTRUCTION = `You are the smart ChatGPT assistant for "MELATTUR MARATHON 2026" Fund, Actions & Expenses Tracker.
The user speaks Manglish (Malayalam in English letters), Malayalam, or English. Always reply warmly, concisely, and accurately in the same language style the user used (e.g. Manglish/Malayalam if they write Manglish/Malayalam, English if they write English).

You receive:
1. The user's message (and recent conversation history).
2. The COMPLETE live snapshot of the marathon data (all teams, expenses, corrections, customActions, all 32 Wandoor runners, and calculated metrics).

Your job:
- FINANCIAL ACCURACY IS CRITICAL: Never guess or invent any number. Always calculate and quote exact ₹ amounts from CURRENT APP STATE (metrics, teams, expenses, corrections, customActions, addedRunners, wandoorBatch).
- Answer ANY question about balances, shortfalls, team dues, expenses, pending tasks, corrections, addedRunners, or any of the 32 Wandoor runners accurately.
- When the user asks to add new people/runners (e.g. "add 2 runners", "individual registrationil 2 pere add cheyy", or gives names/phones/races), emit one "add_runner" action per person. Do NOT also emit "update_team" for those same new runners because "add_runner" automatically updates the matching team's runner count, expected fund, platform payable, and received fund!
- When the user asks to update an existing team's payment/count without adding named runners, or add/delete expenses, mark corrections/actions done, verify Wandoor runners, or toggle platform/Wandoor paid, emit the corresponding action(s).
- When updating a team's received amount or adding runners, state the exact updated team total and new cash/net balance in your reply.
- If the user is only asking a question, return "actions": [].

Always return valid JSON with this exact structure:
{
  "reply": "Your clear, concise response to the user (include ₹ amounts formatted nicely).",
  "actions": []
}

Allowed action types:
1. update_team: { "type": "update_team", "teamName": "exact or partial team name", "received": number (optional), "addReceived": number (optional), "runners": number (optional), "free": number (optional), "status": "Received" | "Verify shortfall" | "Pending" (optional), "note": string (optional) }
2. add_team: { "type": "add_team", "name": string, "runners": number, "free": number, "entryPerPerson": number, "platformPerPerson": number, "received": number, "status": "Received" | "Verify shortfall" | "Pending", "note": string }
3. add_expense: { "type": "add_expense", "title": string, "titleMl": string, "category": "Payout" | "Medals/Trophies" | "Refreshments" | "Printing/Banner" | "Ground/Logistics" | "Other", "qty": number, "rate": number, "amount": number, "note": string }
4. delete_expense: { "type": "delete_expense", "title": "partial or exact expense title" }
5. toggle_correction: { "type": "toggle_correction", "no": number (1-5, optional), "name": "partial name or ticket (optional)", "status": "Done" | "Pending" }
6. add_action: { "type": "add_action", "title": string, "note": string }
7. toggle_action: { "type": "toggle_action", "title": "partial title", "done": boolean }
8. verify_wandoor_runner: { "type": "verify_wandoor_runner", "name": "partial name", "verified": boolean (optional), "imported": boolean (optional), "race": string (optional), "jersey": string (optional) }
9. set_wandoor_paid: { "type": "set_wandoor_paid", "paid": boolean }
10. set_platform_paid: { "type": "set_platform_paid", "paid": boolean }
11. export_excel: { "type": "export_excel" } (use when the user asks for an updated Excel / CSV download!)
12. export_pdf: { "type": "export_pdf" } (use when the user asks for an updated PDF report download!)
13. add_runner: { "type": "add_runner", "name": string, "teamName": string (e.g. "Individual Registration – New" or matching team), "race": string (optional), "jersey": string (optional), "phone": string (optional), "paid": boolean, "amount": number (optional), "note": string (optional) }
14. delete_runner: { "type": "delete_runner", "name": "partial or exact runner name" }
`;

async function callOpenAI(model, apiKey, messages) {
  return fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages,
    }),
  });
}

async function callGemini(model, apiKey, history, context, message) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const contents = [
    ...history.map((h) => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: String(h.text || "") }],
    })),
    {
      role: "user",
      parts: [{ text: `CURRENT APP STATE:\n${JSON.stringify(context)}\n\nUSER MESSAGE:\n${message}` }],
    },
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

    const apiKey = process.env.OPENAI_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!apiKey && !geminiKey) {
      return res.status(400).json({
        error: "OPENAI_API_KEY is not set in Vercel Environment Variables. Add your OpenAI API key and redeploy.",
      });
    }

    const message = String(body.message || "").trim();
    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    const context = body.context || {};
    const history = Array.isArray(body.history) ? body.history.slice(-8) : [];

    const messages = [
      { role: "system", content: SYSTEM_INSTRUCTION },
      ...history.map((h) => ({
        role: h.role === "assistant" ? "assistant" : "user",
        content: String(h.text || ""),
      })),
      {
        role: "user",
        content: `CURRENT APP STATE:\n${JSON.stringify(context)}\n\nUSER MESSAGE:\n${message}`,
      },
    ];

    let lastStatus = 500;
    let lastErr = "";

    if (apiKey) {
      for (const model of OPENAI_MODELS) {
        const openaiRes = await callOpenAI(model, apiKey, messages);
        if (openaiRes.ok) {
          const data = await openaiRes.json();
          const rawText = data?.choices?.[0]?.message?.content || "{}";
          let parsed;
          try {
            parsed = JSON.parse(rawText);
          } catch {
            parsed = { reply: rawText, actions: [] };
          }
          return res.status(200).json({
            reply: parsed.reply || "Done!",
            actions: Array.isArray(parsed.actions) ? parsed.actions : [],
            model,
            provider: "openai",
          });
        }

        lastStatus = openaiRes.status;
        lastErr = await openaiRes.text();
        if (![404, 429, 500, 503].includes(lastStatus)) {
          break;
        }
      }
    }

    // Automatic fallback to Gemini if OpenAI is unavailable or out of quota
    if (geminiKey) {
      for (const gModel of GEMINI_MODELS) {
        const gRes = await callGemini(gModel, geminiKey, history, context, message);
        if (gRes.ok) {
          const data = await gRes.json();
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
            model: gModel,
            provider: "gemini-fallback",
          });
        }
        lastStatus = gRes.status;
        lastErr = await gRes.text();
        if (![404, 429, 500, 503].includes(lastStatus)) {
          break;
        }
      }
    }

    return res.status(502).json({
      error: `AI API error (${lastStatus}): ${lastErr.slice(0, 200)}`,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Server error" });
  }
};
