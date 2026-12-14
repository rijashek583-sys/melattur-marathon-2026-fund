// Admin-only Meta WhatsApp Cloud API Sender for Melattur Marathon 2026
// Supports:
//  1) runner_pass_2026 (Image Header + 7 body params)
//  2) bib_kit_collection_2026 (Text-only, no header + 4 body params)
// Enforces template APPROVED check for bib_kit_collection_2026, tracks per-template status,
// and marks WA Sent ONLY when Meta returns HTTP 200 with a wamid.
const Race = require("../lib/race");
const { requireAuth } = require("./_lib/security");
const raceDb = require("./_lib/race-db");

const DEFAULT_PHONE_NUMBER_ID = "1538615782671947";
const DEFAULT_WABA_ID = "4679278542390034";
const DEFAULT_TEMPLATE_NAME = "runner_pass_2026";
const DEFAULT_BIB_COLLECTION_TEMPLATE = "bib_kit_collection_2026";
const DEFAULT_TEMPLATE_LANG = "en";
const DEFAULT_COMMUNITY_LINK = "https://chat.whatsapp.com/DE8uJGPMJurBzTUzJvx7IW";
const DEFAULT_HELPDESK_1 = "https://wa.me/919400319583";
const DEFAULT_HELPDESK_2 = "https://wa.me/919656994927";
const GRAPH_VERSION = "v21.0";

function getConfig() {
  return {
    token: String(process.env.WHATSAPP_CLOUD_TOKEN || "").trim(),
    phoneNumberId: String(process.env.WHATSAPP_PHONE_NUMBER_ID || DEFAULT_PHONE_NUMBER_ID).trim(),
    wabaId: String(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || DEFAULT_WABA_ID).trim(),
    templateName: String(process.env.WHATSAPP_TEMPLATE_NAME || DEFAULT_TEMPLATE_NAME).trim(),
    bibCollectionTemplate: String(process.env.WHATSAPP_BIB_COLLECTION_TEMPLATE || DEFAULT_BIB_COLLECTION_TEMPLATE).trim(),
    templateLang: String(process.env.WHATSAPP_TEMPLATE_LANG || DEFAULT_TEMPLATE_LANG).trim(),
    communityLink: String(process.env.WHATSAPP_COMMUNITY_LINK || DEFAULT_COMMUNITY_LINK).trim(),
    helpdesk1: String(process.env.WHATSAPP_HELPDESK_1 || DEFAULT_HELPDESK_1).trim(),
    helpdesk2: String(process.env.WHATSAPP_HELPDESK_2 || DEFAULT_HELPDESK_2).trim(),
  };
}

function decodePngBase64(dataUrlOrB64) {
  const raw = String(dataUrlOrB64 || "").trim();
  const b64 = raw.replace(/^data:image\/png;base64,/i, "");
  if (!b64 || b64.length > 6 * 1024 * 1024) return null;
  const buf = Buffer.from(b64, "base64");
  if (buf.length < 16 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    return null;
  }
  return buf;
}

function formatTemplateMeta(tpl, fallbackLang) {
  if (!tpl) {
    return { status: "NOT_FOUND", label: "Not Found", approved: false, category: "", language: fallbackLang, rejectedReason: "" };
  }
  const st = String(tpl.status || "UNKNOWN").toUpperCase();
  const label = st === "APPROVED" ? "Active (Approved)" : st === "PENDING" ? "Reviewing (Pending)" : st;
  return {
    status: st,
    label,
    approved: st === "APPROVED",
    category: tpl.category || "",
    language: tpl.language || fallbackLang,
    rejectedReason: tpl.rejected_reason || "",
  };
}

async function fetchTemplateStatuses(cfg, fetchFn = fetch) {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${cfg.wabaId}/message_templates?limit=50`;
  const r = await fetchFn(url, { headers: { Authorization: `Bearer ${cfg.token}` } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw new Error(data?.error?.message || `Meta API error (${r.status})`);
  }
  const list = Array.isArray(data.data) ? data.data : [];
  const findTpl = (name) => list.find((t) => t.name === name && t.language === cfg.templateLang) || list.find((t) => t.name === name);

  return {
    [cfg.templateName]: formatTemplateMeta(findTpl(cfg.templateName), cfg.templateLang),
    [cfg.bibCollectionTemplate]: formatTemplateMeta(findTpl(cfg.bibCollectionTemplate), cfg.templateLang),
  };
}

async function uploadMediaToMeta(cfg, pngBuffer, filename, fetchFn = fetch) {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "image/png");
  form.append("file", new Blob([pngBuffer], { type: "image/png" }), filename);

  const res = await fetchFn(`https://graph.facebook.com/${GRAPH_VERSION}/${cfg.phoneNumberId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}` },
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    const errMsg = data?.error?.message || `Media upload failed (HTTP ${res.status})`;
    const err = new Error(errMsg);
    err.metaCode = data?.error?.code || res.status;
    throw err;
  }
  return data.id;
}

async function sendPassTemplateToMeta(cfg, toPhone, mediaId, runner, fetchFn = fetch) {
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: toPhone,
    type: "template",
    template: {
      name: cfg.templateName,
      language: { code: cfg.templateLang },
      components: [
        {
          type: "header",
          parameters: [{ type: "image", image: { id: mediaId } }],
        },
        {
          type: "body",
          parameters: [
            { type: "text", text: String(runner.name || "Runner").slice(0, 120) },
            { type: "text", text: String(runner.bibNumber || "") },
            { type: "text", text: String(runner.category || "Open") },
            { type: "text", text: String(runner.jerseySize || "Pending") },
            { type: "text", text: cfg.communityLink },
            { type: "text", text: cfg.helpdesk1 },
            { type: "text", text: cfg.helpdesk2 },
          ],
        },
      ],
    },
  };

  const res = await fetchFn(`https://graph.facebook.com/${GRAPH_VERSION}/${cfg.phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  const wamid = data?.messages?.[0]?.id;
  if (!res.ok || !wamid) {
    const errMsg = data?.error?.error_data?.details || data?.error?.message || `WhatsApp send failed (HTTP ${res.status})`;
    const err = new Error(errMsg);
    err.metaCode = data?.error?.code || res.status;
    throw err;
  }
  return wamid;
}

async function sendBibCollectionTemplateToMeta(cfg, toPhone, runner, fetchFn = fetch) {
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: toPhone,
    type: "template",
    template: {
      name: cfg.bibCollectionTemplate,
      language: { code: cfg.templateLang },
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: String(runner.name || "Runner").slice(0, 120) },
            { type: "text", text: String(runner.bibNumber || "") },
            { type: "text", text: cfg.helpdesk1 },
            { type: "text", text: cfg.helpdesk2 },
          ],
        },
      ],
    },
  };

  const res = await fetchFn(`https://graph.facebook.com/${GRAPH_VERSION}/${cfg.phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  const wamid = data?.messages?.[0]?.id;
  if (!res.ok || !wamid) {
    const errMsg = data?.error?.error_data?.details || data?.error?.message || `WhatsApp send failed (HTTP ${res.status})`;
    const err = new Error(errMsg);
    err.metaCode = data?.error?.code || res.status;
    throw err;
  }
  return wamid;
}

async function saveRunnerSendResult(runnerId, updateFn, expectedVersion) {
  let state = await raceDb.loadRaceState();
  const r = state.runners.find((x) => x.id === runnerId);
  if (!r) throw Object.assign(new Error("Runner not found"), { statusCode: 404 });
  updateFn(r);
  try {
    return await raceDb.saveRaceStateWithVersion(state, expectedVersion ?? state.version);
  } catch (err) {
    if (err.statusCode === 409) {
      state = await raceDb.loadRaceState();
      const latestR = state.runners.find((x) => x.id === runnerId);
      if (!latestR) throw Object.assign(new Error("Runner not found"), { statusCode: 404 });
      updateFn(latestR);
      return await raceDb.saveRaceStateWithVersion(state, state.version);
    }
    throw err;
  }
}

module.exports = async (req, res) => {
  const cfg = getConfig();

  if (req.method === "GET") {
    const session = requireAuth(req, res, ["admin"], false);
    if (!session) return;
    if (String(req.query?.checkTemplate || "") === "1") {
      if (!cfg.token) {
        return res.status(503).json({ ok: false, error: "WHATSAPP_CLOUD_TOKEN is not configured yet." });
      }
      try {
        const fetchFn = req._mockFetch || fetch;
        const templates = await fetchTemplateStatuses(cfg, fetchFn);
        const primary = templates[cfg.templateName];
        return res.status(200).json({
          ok: true,
          templates,
          status: primary.status,
          label: primary.label,
          category: primary.category,
          language: primary.language,
          rejectedReason: primary.rejectedReason,
        });
      } catch (err) {
        return res.status(502).json({ ok: false, error: err.message || "Could not check template status" });
      }
    }
    return res.status(200).json({
      ok: true,
      configured: Boolean(cfg.token && cfg.phoneNumberId),
      phoneNumberId: cfg.phoneNumberId,
      templateName: cfg.templateName,
      bibCollectionTemplate: cfg.bibCollectionTemplate,
      templateLang: cfg.templateLang,
      communityLink: cfg.communityLink,
      helpdesk1: cfg.helpdesk1,
      helpdesk2: cfg.helpdesk2,
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const session = requireAuth(req, res, ["admin"], true);
  if (!session) return;

  if (!cfg.token || !cfg.phoneNumberId) {
    return res.status(503).json({
      ok: false,
      error: "WHATSAPP_CLOUD_TOKEN is not configured in Vercel Environment Variables yet.",
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const runnerId = String(body.runnerId || "").trim();
    const requestedTpl = String(body.template || cfg.templateName).trim();
    const isBibCollection = requestedTpl === cfg.bibCollectionTemplate;
    const tplKey = isBibCollection ? cfg.bibCollectionTemplate : cfg.templateName;

    if (!runnerId) return res.status(400).json({ ok: false, error: "runnerId is required" });

    let pngBuf = null;
    if (!isBibCollection) {
      pngBuf = decodePngBase64(body.imageBase64);
      if (!pngBuf) return res.status(400).json({ ok: false, error: "Valid Runner Pass PNG image is required" });
    }

    const raceState = await raceDb.loadRaceState();
    const runner = raceState.runners.find((r) => r.id === runnerId);
    if (!runner) return res.status(404).json({ ok: false, error: "Runner not found" });
    if (!runner.bibNumber) return res.status(400).json({ ok: false, error: "Runner has no assigned BIB number" });

    const phoneRes = Race.normalizePhone(runner.phone);
    if (!phoneRes.valid || !phoneRes.normalized) {
      return res.status(400).json({ ok: false, error: `Invalid phone number: ${runner.phone || "Missing"}` });
    }

    const fetchFn = req._mockFetch || fetch;

    // Rule: For bib_kit_collection_2026, always verify it is APPROVED before sending
    if (isBibCollection) {
      const statuses = await fetchTemplateStatuses(cfg, fetchFn);
      const colInfo = statuses[cfg.bibCollectionTemplate];
      if (!colInfo || !colInfo.approved) {
        return res.status(400).json({
          ok: false,
          error: `Template ${cfg.bibCollectionTemplate} is ${colInfo?.status || "NOT_APPROVED"} — cannot send until APPROVED.`,
          templateStatus: colInfo?.status || "UNKNOWN",
        });
      }
    }

    const safeName = String(runner.name || "Runner").replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `Melattur_Marathon_2026_BIB_${runner.bibNumber}_${safeName}.png`;
    const now = new Date().toISOString();

    let mediaId = null;
    let wamid;
    try {
      if (isBibCollection) {
        wamid = await sendBibCollectionTemplateToMeta(cfg, phoneRes.normalized, runner, fetchFn);
      } else {
        mediaId = await uploadMediaToMeta(cfg, pngBuf, filename, fetchFn);
        wamid = await sendPassTemplateToMeta(cfg, phoneRes.normalized, mediaId, runner, fetchFn);
      }
    } catch (metaErr) {
      const errStr = String(metaErr.message || "Meta API send failed").slice(0, 200);
      const savedErrState = await saveRunnerSendResult(
        runner.id,
        (r) => {
          r.whatsappTemplates = r.whatsappTemplates || {};
          r.whatsappTemplates[tplKey] = {
            ...(r.whatsappTemplates[tplKey] || {}),
            status: "failed",
            error: errStr,
            at: now,
            by: session.name,
          };
          r.waLastError = `${tplKey}: ${errStr}`;
        },
        raceState.version
      ).catch(() => null);
      const savedErrRunner = savedErrState?.runners?.find((x) => x.id === runner.id) || null;
      return res.status(502).json({
        ok: false,
        template: tplKey,
        error: metaErr.message || "Meta WhatsApp API send failed",
        metaCode: metaErr.metaCode || null,
        runner: savedErrRunner,
        version: savedErrState?.version,
      });
    }

    const saved = await saveRunnerSendResult(
      runner.id,
      (r) => {
        if (!r.distribution) r.distribution = Race.createDefaultDistribution();
        if (isBibCollection) {
          r.distribution.whatsapp2Sent = { status: "done", updatedAt: now, updatedBy: session.name };
        } else {
          r.distribution.whatsappSent = { status: "done", updatedAt: now, updatedBy: session.name };
          r.needsResend = false;
        }
        r.whatsappTemplates = r.whatsappTemplates || {};
        r.whatsappTemplates[tplKey] = {
          status: "sent",
          wamid,
          ...(mediaId ? { mediaId } : {}),
          at: now,
          by: session.name,
          error: "",
        };
        r.whatsappAttempts = r.whatsappAttempts || [];
        r.whatsappAttempts.push({
          at: now,
          by: session.name,
          phone: phoneRes.normalized,
          method: "cloud_api",
          template: tplKey,
          wamid,
          ...(mediaId ? { mediaId } : {}),
        });
        r.waLastError = "";
      },
      raceState.version
    );

    await raceDb.appendRaceAudit({
      id: `raud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actorRole: session.role,
      actorName: session.name,
      action: "SEND_WHATSAPP_CLOUD_API",
      entityType: "runner",
      entityId: runner.id,
      details: { template: tplKey, bibNumber: runner.bibNumber, phone: phoneRes.normalized, wamid },
      createdAt: now,
    });

    const overview = Race.computeRaceOverview(saved);
    const updatedRunner = saved.runners.find((x) => x.id === runner.id) || null;
    return res.status(200).json({ ok: true, template: tplKey, wamid, mediaId, runner: updatedRunner, version: saved.version, overview });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message || "WhatsApp Cloud API error" });
  }
};
