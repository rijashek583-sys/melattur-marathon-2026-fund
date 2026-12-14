// Meta WhatsApp Cloud API Webhook Endpoint
// GET: Handles Meta webhook verification challenge (hub.verify_token + hub.challenge)
// POST: Updates per-runner Meta delivery status (sent / delivered / read / failed) matched by wamid.
const raceDb = require("./_lib/race-db");

const DEFAULT_VERIFY_TOKEN = "mm26_wa_webhook_2026";

function getVerifyToken() {
  return String(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || DEFAULT_VERIFY_TOKEN).trim();
}

module.exports = async (req, res) => {
  if (req.method === "GET") {
    const mode = String(req.query?.["hub.mode"] || "");
    const token = String(req.query?.["hub.verify_token"] || "");
    const challenge = String(req.query?.["hub.challenge"] || "");
    if (mode === "subscribe" && token && token === getVerifyToken()) {
      res.status(200);
      if (typeof res.send === "function") return res.send(challenge);
      return res.json({ ok: true, challenge });
    }
    return res.status(403).json({ ok: false, error: "Forbidden: Invalid webhook verify token" });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const entries = Array.isArray(body.entry) ? body.entry : [];
    const statusEvents = [];

    entries.forEach((entry) => {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      changes.forEach((ch) => {
        const statuses = Array.isArray(ch?.value?.statuses) ? ch.value.statuses : [];
        statuses.forEach((st) => {
          if (st?.id && st?.status) {
            statusEvents.push({
              wamid: String(st.id),
              status: String(st.status).toLowerCase(),
              error: st.errors?.[0]?.title || st.errors?.[0]?.message || "",
              at: st.timestamp ? new Date(Number(st.timestamp) * 1000).toISOString() : new Date().toISOString(),
            });
          }
        });
      });
    });

    if (statusEvents.length === 0) {
      return res.status(200).json({ ok: true, updated: 0 });
    }

    let updatedCount = 0;
    const applyUpdates = (state) => {
      updatedCount = 0;
      statusEvents.forEach((ev) => {
        const runner = (state.runners || []).find(
          (r) =>
            (r.whatsappAttempts || []).some((a) => a.wamid === ev.wamid) ||
            Object.values(r.whatsappTemplates || {}).some((t) => t?.wamid === ev.wamid)
        );
        if (!runner) return;

        runner.whatsappDeliveryStatus = ev.status;
        runner.whatsappDeliveryAt = ev.at;
        if (ev.error) runner.waLastError = ev.error.slice(0, 200);

        if (runner.whatsappTemplates) {
          Object.keys(runner.whatsappTemplates).forEach((tpl) => {
            if (runner.whatsappTemplates[tpl]?.wamid === ev.wamid) {
              runner.whatsappTemplates[tpl].deliveryStatus = ev.status;
              runner.whatsappTemplates[tpl].deliveryAt = ev.at;
              if (ev.error) runner.whatsappTemplates[tpl].deliveryError = ev.error.slice(0, 200);
              if (ev.status === "failed") {
                runner.whatsappTemplates[tpl].status = "failed";
                if (ev.error) runner.whatsappTemplates[tpl].error = ev.error.slice(0, 200);
                if (!runner.distribution) runner.distribution = {};
                if (tpl === "bib_kit_collection_2026") {
                  runner.distribution.whatsapp2Sent = { status: "pending", updatedAt: ev.at, updatedBy: "webhook" };
                } else {
                  runner.distribution.whatsappSent = { status: "pending", updatedAt: ev.at, updatedBy: "webhook" };
                }
              }
            }
          });
        }
        updatedCount += 1;
      });
      return updatedCount > 0;
    };

    let state = await raceDb.loadRaceState();
    if (applyUpdates(state)) {
      try {
        await raceDb.saveRaceStateWithVersion(state, state.version);
      } catch (err) {
        if (err.statusCode === 409) {
          state = await raceDb.loadRaceState();
          if (applyUpdates(state)) {
            await raceDb.saveRaceStateWithVersion(state, state.version);
          }
        } else {
          throw err;
        }
      }
    }

    return res.status(200).json({ ok: true, updated: updatedCount });
  } catch (err) {
    return res.status(200).json({ ok: false, error: err.message || "Webhook processing error" });
  }
};
