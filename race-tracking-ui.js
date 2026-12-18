// Live Race Tracking UI (Stopwatches, U-Turn & Finish Checkpoints, Auto Category Winners)
// Multi-phone real-time sync via lightweight revision polling (/api/track?sinceRev=...)
(function () {
  const TRACK_POLL_MS = 1500;
  const PAGE_SIZE = 50;
  const QUEUE_KEY = "mm26_track_queue_v1";
  const STATION_KEY = "mm26_track_station_v1";
  const WINNER_CATEGORIES = [
    "10 KM - Open Run",
    "5 KM - Men",
    "5 KM - Women & Kids",
    "Veterans 45+",
  ];

  function getWinnerGroup(category) {
    if (category === "5 KM - Women" || category === "Kids - 5 KM") return "5 KM - Women & Kids";
    return category || "Uncategorized";
  }

  let trackRev = 0;
  let trackMeta = { starts: { "10km": null, "5km": null } };
  let trackMap = {};
  let pollTimer = null;
  let clockTimer = null;
  let sectionActive = false;
  let trackPage = 1;
  let stationMode = localStorage.getItem(STATION_KEY) || "both";
  let pendingQueue = [];
  try {
    pendingQueue = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]") || [];
  } catch {
    pendingQueue = [];
  }

  function app() { return window.MM26App; }
  function raceUi() { return window.MarathonRaceUI; }
  function isViewer() { return app()?.getRole() === "viewer"; }
  function isAdmin() { return app()?.getRole() === "admin"; }

  function saveQueue() {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(pendingQueue)); } catch {}
    updateSyncPill();
  }

  function getRunners() {
    return (raceUi()?.getRunners?.() || []).filter((r) => r.bibNumber);
  }

  function getRaceGroup(category) {
    return String(category || "").includes("10") ? "10km" : "5km";
  }

  function getGroupStartIso(category) {
    const g = getRaceGroup(category);
    return trackMeta?.starts?.[g] || null;
  }

  function formatDurationMs(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return [hrs, mins, secs].map((n) => String(n).padStart(2, "0")).join(":");
  }

  function formatElapsed(startIso, eventIso) {
    if (!startIso || !eventIso) return "";
    const s = Date.parse(startIso);
    const e = Date.parse(eventIso);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return "";
    return formatDurationMs(e - s);
  }

  function fmtTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
  }

  function fmtPointTime(runner, pointObj) {
    if (!pointObj?.done) return "";
    const startIso = getGroupStartIso(runner?.category);
    const elapsed = formatElapsed(startIso, pointObj.at || pointObj.clientAt);
    return elapsed || fmtTime(pointObj.at);
  }

  function updateStopwatchDisplay() {
    const now = Date.now();
    const s10 = trackMeta?.starts?.["10km"];
    const e10 = trackMeta?.stoppedAt?.["10km"];
    const s5 = trackMeta?.starts?.["5km"];
    const e5 = trackMeta?.stoppedAt?.["5km"];

    const el10 = document.getElementById("trackTimer10km");
    const el5 = document.getElementById("trackTimer5km");
    if (el10) el10.textContent = s10 ? formatDurationMs((e10 ? Date.parse(e10) : now) - Date.parse(s10)) : "00:00:00";
    if (el5) el5.textContent = s5 ? formatDurationMs((e5 ? Date.parse(e5) : now) - Date.parse(s5)) : "00:00:00";

    const b10 = document.getElementById("btnStart10km");
    const st10 = document.getElementById("btnStop10km");
    const r10 = document.getElementById("btnReset10km");
    if (b10) {
      b10.disabled = Boolean(s10) || !isAdmin();
      b10.textContent = s10 ? (e10 ? "Stopped" : "Running") : "Start";
    }
    if (st10) st10.hidden = !s10 || Boolean(e10) || !isAdmin();
    if (r10) r10.hidden = !s10 || !isAdmin();

    const b5 = document.getElementById("btnStart5km");
    const st5 = document.getElementById("btnStop5km");
    const r5 = document.getElementById("btnReset5km");
    if (b5) {
      b5.disabled = Boolean(s5) || !isAdmin();
      b5.textContent = s5 ? (e5 ? "Stopped" : "Running") : "Start";
    }
    if (st5) st5.hidden = !s5 || Boolean(e5) || !isAdmin();
    if (r5) r5.hidden = !s5 || !isAdmin();
  }

  function computeCategoryStandings() {
    const byCat = {};
    WINNER_CATEGORIES.forEach((c) => { byCat[c] = []; });
    const runners = getRunners();
    runners.forEach((r) => {
      const rec = trackMap[r.id];
      if (!rec?.finish?.done) return;
      const cat = getWinnerGroup(r.category);
      if (!byCat[cat]) byCat[cat] = [];
      const finishTs = Date.parse(rec.finish.at || rec.finish.clientAt || "") || 0;
      const startIso = getGroupStartIso(r.category);
      const startTs = startIso ? Date.parse(startIso) : NaN;
      const elapsedMs = Number.isFinite(startTs) && finishTs >= startTs ? finishTs - startTs : finishTs;
      byCat[cat].push({
        runner: r,
        rec,
        sortKey: elapsedMs,
        timeLabel: fmtPointTime(r, rec.finish),
      });
    });
    const ranks = {};
    Object.keys(byCat).forEach((cat) => {
      byCat[cat].sort((a, b) => a.sortKey - b.sortKey);
      byCat[cat].forEach((item, idx) => { ranks[item.runner.id] = idx + 1; });
    });
    return { byCat, ranks };
  }

  function renderWinnersPanel(byCat) {
    const grid = document.getElementById("trackWinnersGrid");
    if (!grid) return;
    const rankLabels = ["🥇 1", "🥈 2", "🥉 3", "#4", "#5", "#6", "#7", "#8", "#9", "#10"];
    grid.innerHTML = WINNER_CATEGORIES.map((cat) => {
      const top10 = (byCat[cat] || []).slice(0, 10);
      const rows = rankLabels.map((label, i) => {
        const w = top10[i];
        if (!w) {
          return `<div style="display:flex;justify-content:space-between;font-size:0.78rem;color:#94A3B8;"><span>${label}</span><span>—</span></div>`;
        }
        return `
          <div style="display:flex;justify-content:space-between;gap:6px;font-size:0.78rem;align-items:center;">
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><strong>${label}</strong> • #${app().esc(w.runner.bibNumber)} ${app().esc(w.runner.name)}</span>
            <strong style="font-variant-numeric:tabular-nums;color:#0F172A;white-space:nowrap;">${app().esc(w.timeLabel)}</strong>
          </div>
        `;
      }).join("");
      return `
        <div style="padding:10px;border:1px solid var(--border);border-radius:8px;background:#FFFFFF;">
          <div style="font-size:0.8rem;font-weight:700;color:#0F172A;margin-bottom:6px;border-bottom:1px solid #F1F5F9;padding-bottom:4px;">${app().esc(cat)}</div>
          <div style="display:flex;flex-direction:column;gap:4px;">${rows}</div>
        </div>
      `;
    }).join("");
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
      if (!data.unchanged) {
        if (data.meta) trackMeta = data.meta;
        if (data.records) trackMap = data.records;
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
    if (res.status === 409 && data.duplicate) {
      if (data.record && payload.runnerId) trackMap[payload.runnerId] = data.record;
      if (data.meta) trackMeta = data.meta;
      if (data.rev) trackRev = data.rev;
      renderTrackingSection();
      throw Object.assign(new Error(data.error || "Already updated by another volunteer"), { duplicate: true });
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (data.record && payload.runnerId) trackMap[payload.runnerId] = data.record;
    if (data.meta) trackMeta = data.meta;
    if (data.rev) trackRev = data.rev;
    renderTrackingSection();
    return data;
  }

  async function handleRaceStart(group) {
    if (!isAdmin()) return;
    const label = group === "10km" ? "10 KM (Open Run)" : "5 KM (Men, Women & Kids, Veterans)";
    if (!confirm(`Start live stopwatch for ${label} now?`)) return;
    try {
      await sendTrackRequest({ action: "start_race", group });
      app().showToast(`⏱ ${label} started!`);
    } catch (err) {
      app().showToast(err.message || "Could not start race timer");
    }
  }

  async function handleRaceStop(group) {
    if (!isAdmin()) return;
    const label = group === "10km" ? "10 KM" : "5 KM";
    if (!confirm(`Stop ${label} stopwatch now?`)) return;
    try {
      await sendTrackRequest({ action: "stop_race", group });
      app().showToast(`⏹ ${label} timer stopped`);
    } catch (err) {
      app().showToast(err.message || "Could not stop timer");
    }
  }

  async function handleRaceReset(group) {
    if (!isAdmin()) return;
    const label = group === "10km" ? "10 KM" : "5 KM";
    if (!confirm(`Reset ${label} stopwatch back to 00:00:00?`)) return;
    try {
      await sendTrackRequest({ action: "reset_race", group });
      app().showToast(`↺ ${label} timer reset`);
    } catch (err) {
      app().showToast(err.message || "Could not reset timer");
    }
  }

  async function handleFullReset() {
    if (!isAdmin()) return;
    if (!confirm("Full Reset: Clear BOTH timers (10 KM & 5 KM) and ALL U-Turn / Finish records?")) return;
    try {
      const data = await sendTrackRequest({ action: "reset_all" });
      trackMap = data.records || {};
      trackMeta = data.meta || { starts: { "10km": null, "5km": null } };
      pendingQueue = [];
      saveQueue();
      renderTrackingSection();
      app().showToast("↺ Full race tracking reset to zero");
    } catch (err) {
      app().showToast(err.message || "Could not reset race tracking");
    }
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
            <span class="pill ${uDone ? "pill-green" : ""}">U-Turn: ${uDone ? `✓ ${fmtPointTime(runner, rec.uturn)} (${app().esc(rec.uturn.by)})` : "Pending"}</span>
            <span class="pill ${fDone ? "pill-green" : ""}">Finish: ${fDone ? `✓ ${fmtPointTime(runner, rec.finish)} (${app().esc(rec.finish.by)})` : "Pending"}</span>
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
    const team = document.getElementById("trackTeamFilter")?.value || "all";
    const st = document.getElementById("trackStatusFilter")?.value || "all";

    return runners.filter((r) => {
      const rec = trackMap[r.id] || {};
      const uDone = Boolean(rec.uturn?.done);
      const fDone = Boolean(rec.finish?.done);
      if (cat !== "all" && r.category !== cat) return false;
      if (team !== "all" && (r.team || "") !== team) return false;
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
    updateStopwatchDisplay();
    const runners = getRunners();
    const uCount = runners.filter((r) => trackMap[r.id]?.uturn?.done).length;
    const fCount = runners.filter((r) => trackMap[r.id]?.finish?.done).length;
    const { byCat, ranks } = computeCategoryStandings();

    renderWinnersPanel(byCat);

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
    const teamSel = document.getElementById("trackTeamFilter");
    if (teamSel && teamSel.options.length <= 1 && runners.length > 0) {
      const teams = [...new Set(runners.map((r) => r.team).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      teamSel.innerHTML = `<option value="all">All Teams</option>` + teams.map((t) => `<option value="${app().esc(t)}">${app().esc(t)}</option>`).join("");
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
                        <span class="pill pill-green">✓ ${fmtPointTime(r, rec.uturn)}</span>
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
                        <span class="pill pill-green">${rank ? `#${rank} • ` : "✓ "}${fmtPointTime(r, rec.finish)}</span>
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
                          <span>✓ U-Turn ${fmtPointTime(r, rec.uturn)}</span>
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
                          <span>✓ Finish ${fmtPointTime(r, rec.finish)}</span>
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
    const { ranks } = computeCategoryStandings();
    const rows = [["BIB", "Name", "Category", "Team", "U-Turn Status", "U-Turn Elapsed", "U-Turn By", "Finish Status", "Finish Elapsed", "Finish By", "Category Rank"]];
    runners.forEach((r) => {
      const rec = trackMap[r.id] || {};
      rows.push([
        r.bibNumber || "",
        r.name || "",
        r.category || "",
        r.team || "",
        rec.uturn?.done ? "Done" : "Pending",
        rec.uturn?.done ? fmtPointTime(r, rec.uturn) : "",
        rec.uturn?.by || "",
        rec.finish?.done ? "Finished" : "Pending",
        rec.finish?.done ? fmtPointTime(r, rec.finish) : "",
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

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => {
      if (!sectionActive || document.hidden) return;
      flushOfflineQueue().then(() => fetchTrackState(false));
    }, TRACK_POLL_MS);
    clockTimer = setInterval(() => {
      if (!sectionActive || document.hidden) return;
      updateStopwatchDisplay();
    }, 1000);
  }

  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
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
    document.getElementById("btnStart10km")?.addEventListener("click", () => handleRaceStart("10km"));
    document.getElementById("btnStop10km")?.addEventListener("click", () => handleRaceStop("10km"));
    document.getElementById("btnStart5km")?.addEventListener("click", () => handleRaceStart("5km"));
    document.getElementById("btnStop5km")?.addEventListener("click", () => handleRaceStop("5km"));
    document.getElementById("btnReset10km")?.addEventListener("click", () => handleRaceReset("10km"));
    document.getElementById("btnReset5km")?.addEventListener("click", () => handleRaceReset("5km"));
    document.getElementById("btnResetAllTrack")?.addEventListener("click", handleFullReset);

    document.getElementById("trackQuickBib")?.addEventListener("input", renderQuickLookup);
    document.getElementById("trackSearch")?.addEventListener("input", () => { trackPage = 1; renderTrackingSection(); });
    document.getElementById("trackCatFilter")?.addEventListener("change", () => { trackPage = 1; renderTrackingSection(); });
    document.getElementById("trackTeamFilter")?.addEventListener("change", () => { trackPage = 1; renderTrackingSection(); });
    document.getElementById("trackStatusFilter")?.addEventListener("change", () => { trackPage = 1; renderTrackingSection(); });
    document.getElementById("btnTrackExport")?.addEventListener("click", exportTrackingCsv);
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
