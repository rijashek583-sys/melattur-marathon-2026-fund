// Live Race Tracking UI (U-Turn & Finish Checkpoints)
// Multi-phone real-time sync via lightweight revision polling (/api/track?sinceRev=...)
(function () {
  const TRACK_POLL_MS = 1500;
  const PAGE_SIZE = 50;
  const QUEUE_KEY = "mm26_track_queue_v1";
  const STATION_KEY = "mm26_track_station_v1";

  let trackRev = 0;
  let trackMap = {};
  let pollTimer = null;
  let sectionActive = false;
  let trackPage = 1;
  let stationMode = localStorage.getItem(STATION_KEY) || "both";
  let pendingQueue = [];
  try {
    pendingQueue = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]") || [];
  } catch {
    pendingQueue = [];
  }

  function app() { return window.MarathonApp; }
  function raceUi() { return window.MarathonRaceUI; }
  function isViewer() { return app()?.getRole() === "viewer"; }

  function saveQueue() {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(pendingQueue)); } catch {}
    updateSyncPill();
  }

  function getRunners() {
    return (raceUi()?.getRunners?.() || []).filter((r) => r.bibNumber);
  }

  function fmtTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
  }

  function computeCategoryFinishRanks() {
    const byCat = {};
    const runners = getRunners();
    runners.forEach((r) => {
      const rec = trackMap[r.id];
      if (!rec?.finish?.done) return;
      const cat = r.category || "Uncategorized";
      if (!byCat[cat]) byCat[cat] = [];
      byCat[cat].push({ id: r.id, ts: Date.parse(rec.finish.at || rec.finish.clientAt || "") || 0 });
    });
    const ranks = {};
    Object.values(byCat).forEach((arr) => {
      arr.sort((a, b) => a.ts - b.ts);
      arr.forEach((item, idx) => { ranks[item.id] = idx + 1; });
    });
    return ranks;
  }

  function updateSyncPill(stateText) {
    const pill = document.getElementById("trackSyncPill");
    if (!pill) return;
    if (pendingQueue.length > 0) {
      pill.className = "pill pill-orange";
      pill.textContent = `⏳ Offline Queue: ${pendingQueue.length}`;
      return;
    }
    if (stateText === "error") {
      pill.className = "pill pill-red";
      pill.textContent = "⚠ Reconnecting...";
      return;
    }
    pill.className = "pill pill-green";
    pill.textContent = "● Live Sync (1.5s)";
  }

  async function fetchTrackState(forceFull = false) {
    try {
      const q = !forceFull && trackRev > 0 ? `?sinceRev=${encodeURIComponent(trackRev)}` : "";
      const res = await fetch(`/api/track${q}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Track sync failed");
      trackRev = data.rev || trackRev;
      if (!data.unchanged && data.records) {
        trackMap = data.records;
        renderTrackingSection();
      }
      updateSyncPill();
    } catch {
      updateSyncPill("error");
    }
  }

  async function sendTrackRequest(payload) {
    const csrfMatch = document.cookie.match(/(?:^|;\s*)mm26_csrf=([^;]+)/);
    const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : "";
    const res = await fetch("/api/track", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.duplicate && data.record) {
      trackMap[payload.runnerId] = data.record;
      if (data.rev) trackRev = data.rev;
      renderTrackingSection();
      throw Object.assign(new Error(data.error || "Already marked by another volunteer"), { duplicate: true });
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (data.record) trackMap[payload.runnerId] = data.record;
    if (data.rev) trackRev = data.rev;
    renderTrackingSection();
    return data;
  }

  async function flushOfflineQueue() {
    if (pendingQueue.length === 0) return;
    const remaining = [];
    for (let i = 0; i < pendingQueue.length; i++) {
      const item = pendingQueue[i];
      try {
        await sendTrackRequest(item);
      } catch (err) {
        if (err.duplicate) {
          app().showToast(`BIB ${item.bibNumber}: ${err.message}`);
        } else {
          remaining.push(...pendingQueue.slice(i));
          break;
        }
      }
    }
    pendingQueue = remaining;
    saveQueue();
  }

  async function markRunnerPoint(runner, point, action = "mark") {
    if (!runner || isViewer()) return;
    if (action === "undo") {
      const label = point === "uturn" ? "U-Turn" : "Finish";
      if (!confirm(`Undo ${label} for BIB ${runner.bibNumber} (${runner.name})?`)) return;
    }
    const payload = {
      runnerId: runner.id,
      bibNumber: String(runner.bibNumber),
      point,
      action,
      clientTime: new Date().toISOString(),
    };
    try {
      await sendTrackRequest(payload);
      const label = point === "uturn" ? "U-Turn" : "Finish";
      app().showToast(
        action === "mark"
          ? `✓ BIB ${runner.bibNumber} (${runner.name}) — ${label} Marked`
          : `↺ BIB ${runner.bibNumber} — ${label} Undone`
      );
    } catch (err) {
      if (err.duplicate) {
        app().showToast(`⚠ BIB ${runner.bibNumber}: ${err.message}`);
      } else {
        pendingQueue.push(payload);
        saveQueue();
        app().showToast(`Offline saved: BIB ${runner.bibNumber} (will auto-sync)`);
      }
    }
  }

  function renderQuickLookup() {
    const input = document.getElementById("trackQuickBib");
    const box = document.getElementById("trackQuickPreview");
    if (!input || !box) return;
    const raw = String(input.value || "").trim();
    if (!raw) {
      box.innerHTML = `<span class="muted">Enter BIB number above (e.g. 1024) for instant 1-tap marking.</span>`;
      return;
    }
    const runners = getRunners();
    const runner = runners.find((r) => String(r.bibNumber).toLowerCase() === raw.toLowerCase());
    if (!runner) {
      box.innerHTML = `<span style="color:var(--red);font-weight:600;">No runner found with BIB "${app().esc(raw)}"</span>`;
      return;
    }
    const rec = trackMap[runner.id] || {};
    const uDone = Boolean(rec.uturn?.done);
    const fDone = Boolean(rec.finish?.done);
    const readOnly = isViewer();

    const showUturn = stationMode === "both" || stationMode === "uturn";
    const showFinish = stationMode === "both" || stationMode === "finish";

    box.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
        <div>
          <strong style="font-size:1.05rem;">BIB ${app().esc(runner.bibNumber)} — ${app().esc(runner.name)}</strong>
          <div class="muted" style="font-size:0.82rem;margin-top:2px;">
            ${app().esc(runner.category || "—")}${runner.team ? ` • ${app().esc(runner.team)}` : ""}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:0.78rem;">
            <span class="pill ${uDone ? "pill-green" : ""}">U-Turn: ${uDone ? `✓ ${fmtTime(rec.uturn.at)} (${app().esc(rec.uturn.by)})` : "Pending"}</span>
            <span class="pill ${fDone ? "pill-green" : ""}">Finish: ${fDone ? `✓ ${fmtTime(rec.finish.at)} (${app().esc(rec.finish.by)})` : "Pending"}</span>
          </div>
        </div>
        ${!readOnly ? `
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${showUturn ? `<button type="button" class="btn ${uDone ? "btn-outline" : "btn-primary"}" id="btnQuickMarkUturn" ${uDone ? "disabled" : ""}>${uDone ? "✓ U-Turn Done" : "Mark U-Turn"}</button>` : ""}
          ${showFinish ? `<button type="button" class="btn ${fDone ? "btn-outline" : "btn-orange"}" id="btnQuickMarkFinish" ${fDone ? "disabled" : ""}>${fDone ? "✓ Finish Done" : "Mark Finish"}</button>` : ""}
        </div>` : ""}
      </div>
    `;

    document.getElementById("btnQuickMarkUturn")?.addEventListener("click", async () => {
      await markRunnerPoint(runner, "uturn", "mark");
      input.value = "";
      input.focus();
      renderQuickLookup();
    });
    document.getElementById("btnQuickMarkFinish")?.addEventListener("click", async () => {
      await markRunnerPoint(runner, "finish", "mark");
      input.value = "";
      input.focus();
      renderQuickLookup();
    });
  }

  function getFilteredTrackingRunners() {
    const runners = getRunners();
    const q = String(document.getElementById("trackSearch")?.value || "").trim().toLowerCase();
    const cat = document.getElementById("trackCatFilter")?.value || "all";
    const st = document.getElementById("trackStatusFilter")?.value || "all";

    return runners.filter((r) => {
      const rec = trackMap[r.id] || {};
      const uDone = Boolean(rec.uturn?.done);
      const fDone = Boolean(rec.finish?.done);
      if (cat !== "all" && r.category !== cat) return false;
      if (st === "uturn-pending" && uDone) return false;
      if (st === "uturn-done" && !uDone) return false;
      if (st === "finish-pending" && fDone) return false;
      if (st === "finished" && !fDone) return false;
      if (q) {
        const hay = `${r.bibNumber || ""} ${r.name || ""} ${r.team || ""} ${r.phone || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderTrackingSection() {
    const runners = getRunners();
    const uCount = runners.filter((r) => trackMap[r.id]?.uturn?.done).length;
    const fCount = runners.filter((r) => trackMap[r.id]?.finish?.done).length;
    const ranks = computeCategoryFinishRanks();

    const elTotal = document.getElementById("trackStatTotal");
    const elU = document.getElementById("trackStatUturn");
    const elF = document.getElementById("trackStatFinish");
    const elPend = document.getElementById("trackStatPending");
    if (elTotal) elTotal.textContent = String(runners.length);
    if (elU) elU.textContent = String(uCount);
    if (elF) elF.textContent = String(fCount);
    if (elPend) elPend.textContent = String(Math.max(0, runners.length - fCount));

    const badge = document.getElementById("navBadgeTracking");
    if (badge) badge.textContent = fCount > 0 ? String(fCount) : "";

    const catSel = document.getElementById("trackCatFilter");
    if (catSel && catSel.options.length <= 1 && runners.length > 0) {
      const cats = [...new Set(runners.map((r) => r.category).filter(Boolean))];
      catSel.innerHTML = `<option value="all">All Categories</option>` + cats.map((c) => `<option value="${app().esc(c)}">${app().esc(c)}</option>`).join("");
    }

    renderQuickLookup();

    const filtered = getFilteredTrackingRunners();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (trackPage > totalPages) trackPage = totalPages;
    const slice = filtered.slice((trackPage - 1) * PAGE_SIZE, trackPage * PAGE_SIZE);
    const readOnly = isViewer();
    const showU = stationMode === "both" || stationMode === "uturn";
    const showF = stationMode === "both" || stationMode === "finish";

    const tbody = document.getElementById("trackTableBody");
    if (tbody) {
      tbody.innerHTML = slice.length
        ? slice.map((r) => {
            const rec = trackMap[r.id] || {};
            const uDone = Boolean(rec.uturn?.done);
            const fDone = Boolean(rec.finish?.done);
            const rank = ranks[r.id];
            return `
              <tr>
                <td><span class="bib-badge assigned">${app().esc(r.bibNumber)}</span></td>
                <td>
                  <strong>${app().esc(r.name)}</strong>
                  ${r.team ? `<div class="muted" style="font-size:0.75rem;">${app().esc(r.team)}</div>` : ""}
                </td>
                <td>${app().esc(r.category || "—")}</td>
                <td>
                  ${uDone
                    ? `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <span class="pill pill-green">✓ ${fmtTime(rec.uturn.at)}</span>
                        <span class="muted" style="font-size:0.72rem;">${app().esc(rec.uturn.by || "")}</span>
                        ${!readOnly ? `<button type="button" class="btn btn-ghost btn-sm" style="padding:1px 6px;font-size:0.72rem;" data-track-undo="${r.id}" data-point="uturn" title="Undo U-Turn">↺</button>` : ""}
                      </div>`
                    : (!readOnly && showU
                        ? `<button type="button" class="btn btn-primary btn-sm" data-track-mark="${r.id}" data-point="uturn">Mark U-Turn</button>`
                        : `<span class="muted">Pending</span>`)
                  }
                </td>
                <td>
                  ${fDone
                    ? `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <span class="pill pill-green">${rank ? `#${rank} • ` : "✓ "}${fmtTime(rec.finish.at)}</span>
                        <span class="muted" style="font-size:0.72rem;">${app().esc(rec.finish.by || "")}</span>
                        ${!readOnly ? `<button type="button" class="btn btn-ghost btn-sm" style="padding:1px 6px;font-size:0.72rem;" data-track-undo="${r.id}" data-point="finish" title="Undo Finish">↺</button>` : ""}
                      </div>`
                    : (!readOnly && showF
                        ? `<button type="button" class="btn btn-orange btn-sm" data-track-mark="${r.id}" data-point="finish">Mark Finish</button>`
                        : `<span class="muted">Pending</span>`)
                  }
                </td>
              </tr>
            `;
          }).join("")
        : `<tr><td colspan="5" style="text-align:center;padding:24px;" class="muted">No matching runners found.</td></tr>`;
    }

    const mobileList = document.getElementById("trackMobileList");
    if (mobileList) {
      mobileList.innerHTML = slice.length
        ? slice.map((r) => {
            const rec = trackMap[r.id] || {};
            const uDone = Boolean(rec.uturn?.done);
            const fDone = Boolean(rec.finish?.done);
            const rank = ranks[r.id];
            return `
              <div class="card" style="padding:12px;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
                  <div>
                    <span class="bib-badge assigned">${app().esc(r.bibNumber)}</span>
                    <strong style="margin-left:6px;">${app().esc(r.name)}</strong>
                    <div class="muted" style="font-size:0.78rem;margin-top:3px;">${app().esc(r.category || "—")}${r.team ? ` • ${app().esc(r.team)}` : ""}</div>
                  </div>
                  ${rank ? `<span class="pill pill-green">#${rank}</span>` : ""}
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <div>
                    ${uDone
                      ? `<div class="pill pill-green" style="width:100%;justify-content:space-between;">
                          <span>✓ U-Turn ${fmtTime(rec.uturn.at)}</span>
                          ${!readOnly ? `<button type="button" class="btn btn-ghost btn-sm" style="padding:0 4px;" data-track-undo="${r.id}" data-point="uturn">↺</button>` : ""}
                        </div>`
                      : (!readOnly && showU
                          ? `<button type="button" class="btn btn-primary btn-sm" style="width:100%;" data-track-mark="${r.id}" data-point="uturn">Mark U-Turn</button>`
                          : `<span class="muted" style="font-size:0.8rem;">U-Turn: Pending</span>`)
                    }
                  </div>
                  <div>
                    ${fDone
                      ? `<div class="pill pill-green" style="width:100%;justify-content:space-between;">
                          <span>✓ Finish ${fmtTime(rec.finish.at)}</span>
                          ${!readOnly ? `<button type="button" class="btn btn-ghost btn-sm" style="padding:0 4px;" data-track-undo="${r.id}" data-point="finish">↺</button>` : ""}
                        </div>`
                      : (!readOnly && showF
                          ? `<button type="button" class="btn btn-orange btn-sm" style="width:100%;" data-track-mark="${r.id}" data-point="finish">Mark Finish</button>`
                          : `<span class="muted" style="font-size:0.8rem;">Finish: Pending</span>`)
                    }
                  </div>
                </div>
              </div>
            `;
          }).join("")
        : `<div class="card"><p class="muted">No matching runners found.</p></div>`;
    }

    const pag = document.getElementById("trackPagination");
    if (pag) {
      pag.innerHTML = `
        <span class="muted">Showing ${slice.length} of ${filtered.length} runners (Page ${trackPage} / ${totalPages})</span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-outline btn-sm" id="trackPrev" ${trackPage <= 1 ? "disabled" : ""}>Prev</button>
          <button type="button" class="btn btn-outline btn-sm" id="trackNext" ${trackPage >= totalPages ? "disabled" : ""}>Next</button>
        </div>
      `;
      document.getElementById("trackPrev")?.addEventListener("click", () => { if (trackPage > 1) { trackPage--; renderTrackingSection(); } });
      document.getElementById("trackNext")?.addEventListener("click", () => { if (trackPage < totalPages) { trackPage++; renderTrackingSection(); } });
    }
  }

  function exportTrackingCsv() {
    const runners = getRunners();
    const ranks = computeCategoryFinishRanks();
    const rows = [["BIB", "Name", "Category", "Team", "U-Turn Status", "U-Turn Time", "U-Turn By", "Finish Status", "Finish Time", "Finish By", "Category Rank"]];
    runners.forEach((r) => {
      const rec = trackMap[r.id] || {};
      rows.push([
        r.bibNumber || "",
        r.name || "",
        r.category || "",
        r.team || "",
        rec.uturn?.done ? "Done" : "Pending",
        rec.uturn?.at ? fmtTime(rec.uturn.at) : "",
        rec.uturn?.by || "",
        rec.finish?.done ? "Finished" : "Pending",
        rec.finish?.at ? fmtTime(rec.finish.at) : "",
        rec.finish?.by || "",
        ranks[r.id] ? `#${ranks[r.id]}` : "",
      ]);
    });
    const csv = rows.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Melattur_Marathon_2026_Live_Tracking_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function openQrScanner() {
    if (!("BarcodeDetector" in window)) {
      app().showToast("QR Camera Scanner not supported in this browser — use BIB number box.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const html = `
        <div style="text-align:center;">
          <video id="qrScanVideo" autoplay playsinline style="width:100%;max-height:280px;border-radius:10px;background:#000;"></video>
          <p class="muted" style="margin-top:8px;">Point camera at Runner Pass / BIB QR code</p>
          <div class="modal-footer"><button type="button" class="btn btn-outline" id="btnCloseQrScan">Close</button></div>
        </div>
      `;
      let active = true;
      const stopCam = () => {
        active = false;
        stream.getTracks().forEach((t) => t.stop());
      };
      app().openModal("Scan Runner QR", html, (e) => e.preventDefault());
      const vid = document.getElementById("qrScanVideo");
      vid.srcObject = stream;
      document.getElementById("btnCloseQrScan").onclick = () => { stopCam(); app().closeModal(); };
      document.getElementById("modalClose").addEventListener("click", stopCam, { once: true });

      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      const scanLoop = async () => {
        if (!active) return;
        try {
          const codes = await detector.detect(vid);
          if (codes.length > 0) {
            const raw = String(codes[0].rawValue || "");
            const m = raw.match(/[?&]t=([a-f0-9]+)/i);
            const token = m ? m[1] : raw.trim();
            const runner = getRunners().find((r) => r.qrToken === token || String(r.bibNumber) === token);
            if (runner) {
              stopCam();
              app().closeModal();
              const input = document.getElementById("trackQuickBib");
              if (input) input.value = String(runner.bibNumber);
              renderQuickLookup();
              app().showToast(`Scanned BIB ${runner.bibNumber} — ${runner.name}`);
              return;
            }
          }
        } catch {}
        if (active) requestAnimationFrame(scanLoop);
      };
      requestAnimationFrame(scanLoop);
    } catch {
      app().showToast("Camera permission denied or unavailable.");
    }
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => {
      if (!sectionActive || document.hidden) return;
      flushOfflineQueue().then(() => fetchTrackState(false));
    }, TRACK_POLL_MS);
  }

  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function bindEvents() {
    const stationSel = document.getElementById("trackStationMode");
    if (stationSel) {
      stationSel.value = stationMode;
      stationSel.addEventListener("change", () => {
        stationMode = stationSel.value;
        localStorage.setItem(STATION_KEY, stationMode);
        renderTrackingSection();
      });
    }
    document.getElementById("trackQuickBib")?.addEventListener("input", renderQuickLookup);
    document.getElementById("trackSearch")?.addEventListener("input", () => { trackPage = 1; renderTrackingSection(); });
    document.getElementById("trackCatFilter")?.addEventListener("change", () => { trackPage = 1; renderTrackingSection(); });
    document.getElementById("trackStatusFilter")?.addEventListener("change", () => { trackPage = 1; renderTrackingSection(); });
    document.getElementById("btnTrackExport")?.addEventListener("click", exportTrackingCsv);
    document.getElementById("btnTrackScanQr")?.addEventListener("click", openQrScanner);
    document.getElementById("btnTrackRefresh")?.addEventListener("click", () => fetchTrackState(true));

    document.getElementById("sec-race-tracking")?.addEventListener("click", async (e) => {
      const markBtn = e.target.closest("[data-track-mark]");
      if (markBtn) {
        const runner = getRunners().find((r) => r.id === markBtn.dataset.trackMark);
        await markRunnerPoint(runner, markBtn.dataset.point, "mark");
        return;
      }
      const undoBtn = e.target.closest("[data-track-undo]");
      if (undoBtn) {
        const runner = getRunners().find((r) => r.id === undoBtn.dataset.trackUndo);
        await markRunnerPoint(runner, undoBtn.dataset.point, "undo");
      }
    });

    window.addEventListener("online", () => { flushOfflineQueue().then(() => fetchTrackState(false)); });
  }

  async function load() {
    await fetchTrackState(true);
    renderTrackingSection();
  }

  function onSectionChange(sec) {
    sectionActive = sec === "race-tracking";
    if (sectionActive) {
      flushOfflineQueue().then(() => fetchTrackState(false));
      startPolling();
      renderTrackingSection();
    } else {
      stopPolling();
    }
  }

  bindEvents();
  window.MarathonTrackUI = { load, onSectionChange, render: renderTrackingSection };
})();
