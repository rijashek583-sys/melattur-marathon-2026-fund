(function () {
  const STORAGE_KEY = "melattur_marathon_2026_v1";

  let state = loadState();
  let activeTab = "overview";

  // DOM Elements
  const kpiGrid = document.getElementById("kpiGrid");
  const settlementList = document.getElementById("settlementList");
  const chkPlatformPaid = document.getElementById("chkPlatformPaid");
  const chkIncludeWandoor = document.getElementById("chkIncludeWandoor");
  const btnToggleWandoorPaid = document.getElementById("btnToggleWandoorPaid");
  const wandoorMiniStats = document.getElementById("wandoorMiniStats");
  const urgentActionsList = document.getElementById("urgentActionsList");

  const teamSearch = document.getElementById("teamSearch");
  const teamStatusFilter = document.getElementById("teamStatusFilter");
  const teamTotalsStrip = document.getElementById("teamTotalsStrip");
  const teamsTableBody = document.getElementById("teamsTableBody");
  const teamsMobileList = document.getElementById("teamsMobileList");
  const expensesList = document.getElementById("expensesList");
  const btnAddExpense = document.getElementById("btnAddExpense");

  const correctionsProgress = document.getElementById("correctionsProgress");
  const correctionsList = document.getElementById("correctionsList");

  const wandoorSearch = document.getElementById("wandoorSearch");
  const wandoorFilter = document.getElementById("wandoorFilter");
  const wandoorRaceFilter = document.getElementById("wandoorRaceFilter");
  const wandoorList = document.getElementById("wandoorList");

  const badgeFunds = document.getElementById("badgeFunds");
  const badgeCorrections = document.getElementById("badgeCorrections");
  const badgeWandoor = document.getElementById("badgeWandoor");
  const mBadgeCorrections = document.getElementById("mBadgeCorrections");

  const modalBackdrop = document.getElementById("modalBackdrop");
  const modalTitle = document.getElementById("modalTitle");
  const modalForm = document.getElementById("modalForm");
  const modalClose = document.getElementById("modalClose");
  const toastEl = document.getElementById("toast");

  function cloneInitial() {
    return JSON.parse(JSON.stringify(INITIAL_DATA));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneInitial();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.teams) || !Array.isArray(parsed.corrections)) {
        return cloneInitial();
      }
      return parsed;
    } catch {
      return cloneInitial();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      showToast("Storage full — please export backup.");
    }
  }

  function fmt(num) {
    const val = Number(num) || 0;
    return val.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function fmtCompact(num) {
    const val = Number(num) || 0;
    const isWhole = Math.abs(val - Math.round(val)) < 0.005;
    return val.toLocaleString("en-IN", {
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: 2,
    });
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  function computeMetrics() {
    let totalRunners = 0;
    let totalFree = 0;
    let totalExpected = 0;
    let teamsReceived = 0;
    let totalPlatformPayable = 0;
    let pendingTeamCount = 0;

    state.teams.forEach((t) => {
      totalRunners += Number(t.runners) || 0;
      totalFree += Number(t.free) || 0;
      totalExpected += Number(t.expected) || 0;
      teamsReceived += Number(t.received) || 0;
      totalPlatformPayable += Number(t.platformPayable) || 0;
      if (t.status !== "Received") pendingTeamCount += 1;
    });

    const totalShortfall = totalExpected - teamsReceived;
    const totalNetFund = teamsReceived - totalPlatformPayable;

    const totalExpenses = state.expenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    const wandoorAmount = state.wandoorBatch.runners.length * state.wandoorBatch.feePerRunner;

    const totalReceived = teamsReceived + (state.meta.wandoorBatchPaid ? wandoorAmount : 0);
    const currentCashBalance = totalReceived - totalExpenses;
    const platformDue = state.meta.platformFeePaid ? 0 : totalPlatformPayable;
    const finalBalance = currentCashBalance - platformDue;

    const alanallur = state.teams.find((t) => t.id === "team-11");
    const alanallurPending = alanallur ? Math.max(0, alanallur.expected - alanallur.received) : 0;
    const balanceAfterAlanallur = finalBalance + alanallurPending;

    const wandoorProjAdd =
      !state.meta.wandoorBatchPaid && state.meta.includeWandoorInProjection ? wandoorAmount : 0;
    const projectedBalance = balanceAfterAlanallur + wandoorProjAdd;

    const pendingCorrections = state.corrections.filter((c) => c.status !== "Done").length;
    const unimportedWandoor = state.wandoorBatch.runners.filter((r) => !r.imported).length;
    const unverifiedWandoor = state.wandoorBatch.runners.filter((r) => !r.verified).length;
    const flaggedUnverified = state.wandoorBatch.runners.filter((r) => r.flagged && !r.verified).length;

    return {
      totalRunners,
      totalFree,
      totalExpected,
      teamsReceived,
      totalShortfall,
      totalPlatformPayable,
      totalNetFund,
      totalExpenses,
      wandoorAmount,
      totalReceived,
      currentCashBalance,
      platformDue,
      finalBalance,
      alanallurPending,
      balanceAfterAlanallur,
      wandoorProjAdd,
      projectedBalance,
      pendingTeamCount,
      pendingCorrections,
      unimportedWandoor,
      unverifiedWandoor,
      flaggedUnverified,
    };
  }

  function statusPill(status) {
    if (status === "Received") return `<span class="pill pill-emerald">Received</span>`;
    if (status === "Verify shortfall") return `<span class="pill pill-amber">Verify shortfall</span>`;
    return `<span class="pill pill-rose">${esc(status)}</span>`;
  }

  function renderAll() {
    const m = computeMetrics();
    renderBadges(m);
    renderOverview(m);
    renderFunds(m);
    renderCorrections();
    renderWandoor();
  }

  function renderBadges(m) {
    badgeFunds.textContent = m.pendingTeamCount;
    badgeFunds.style.display = m.pendingTeamCount > 0 ? "inline-flex" : "none";

    badgeCorrections.textContent = m.pendingCorrections;
    badgeCorrections.style.display = m.pendingCorrections > 0 ? "inline-flex" : "none";

    mBadgeCorrections.textContent = m.pendingCorrections;
    mBadgeCorrections.style.display = m.pendingCorrections > 0 ? "inline-flex" : "none";

    badgeWandoor.textContent = m.unimportedWandoor;
    badgeWandoor.style.display = m.unimportedWandoor > 0 ? "inline-flex" : "none";
  }

  function renderOverview(m) {
    const totalPendingActions = m.pendingCorrections + m.flaggedUnverified + m.pendingTeamCount;

    kpiGrid.innerHTML = `
      <div class="kpi-card emerald">
        <div class="kpi-label">Total Received</div>
        <div class="kpi-ml">ആകെ ലഭിച്ച തുക</div>
        <div class="kpi-value">₹${fmt(m.totalReceived)}</div>
        <div class="kpi-sub">Expected (196): ₹${fmt(m.totalExpected)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Cash Balance</div>
        <div class="kpi-ml">കയ്യിലുള്ള ബാക്കി</div>
        <div class="kpi-value">₹${fmt(m.currentCashBalance)}</div>
        <div class="kpi-sub">After ₹${fmtCompact(m.totalExpenses)} expenses</div>
      </div>
      <div class="kpi-card amber">
        <div class="kpi-label">Final Net Balance</div>
        <div class="kpi-ml">പ്ലാറ്റ്‌ഫോം ഫീ കഴിച്ച്</div>
        <div class="kpi-value">₹${fmt(m.finalBalance)}</div>
        <div class="kpi-sub">${state.meta.platformFeePaid ? "Platform fee paid" : `Platform due: ₹${fmt(m.platformDue)}`}</div>
      </div>
      <div class="kpi-card rose">
        <div class="kpi-label">Pending Actions</div>
        <div class="kpi-ml">ചെയ്യാനുള്ള കാര്യങ്ങൾ</div>
        <div class="kpi-value">${totalPendingActions}</div>
        <div class="kpi-sub">${m.pendingCorrections} fixes • ${m.pendingTeamCount} team dues • ${m.unimportedWandoor} Wandoor</div>
      </div>
    `;

    chkPlatformPaid.checked = !!state.meta.platformFeePaid;
    chkIncludeWandoor.checked = !!state.meta.includeWandoorInProjection;

    if (state.meta.wandoorBatchPaid) {
      btnToggleWandoorPaid.textContent = "✓ Paid (₹9,600)";
      btnToggleWandoorPaid.className = "btn btn-sm btn-emerald";
    } else {
      btnToggleWandoorPaid.textContent = "Mark Paid";
      btnToggleWandoorPaid.className = "btn btn-sm btn-primary";
    }

    const expenseRows = state.expenses
      .map(
        (e) => `
      <div class="settlement-row">
        <div class="settlement-label">
          ${esc(e.title)}
          <small>${esc(e.titleMl || "")}</small>
        </div>
        <div class="settlement-val" style="color: var(--rose);">− ₹${fmt(e.amount)}</div>
      </div>
    `
      )
      .join("");

    settlementList.innerHTML = `
      <div class="settlement-row">
        <div class="settlement-label">
          Total Received (Teams${state.meta.wandoorBatchPaid ? " + Wandoor" : ""})
          <small>ലഭിച്ച ആകെ തുക</small>
        </div>
        <div class="settlement-val">₹${fmt(m.totalReceived)}</div>
      </div>
      ${expenseRows}
      <div class="settlement-row highlight">
        <div class="settlement-label">
          Current Cash Balance
          <small>നിലവിലെ ക്യാഷ് ബാലൻസ്</small>
        </div>
        <div class="settlement-val">₹${fmt(m.currentCashBalance)}</div>
      </div>
      <div class="settlement-row">
        <div class="settlement-label">
          Platform Fee Payable
          <small>പ്ലാറ്റ്‌ഫോം ഫീ നൽകാനുള്ളത് ${state.meta.platformFeePaid ? "(Paid)" : "(Unpaid)"}</small>
        </div>
        <div class="settlement-val" style="color: var(--amber);">− ₹${fmt(m.platformDue)}</div>
      </div>
      <div class="settlement-row highlight">
        <div class="settlement-label">
          Final Balance
          <small>അന്തിമ ബാലൻസ്</small>
        </div>
        <div class="settlement-val">₹${fmt(m.finalBalance)}</div>
      </div>
      <div class="settlement-row warn">
        <div class="settlement-label">
          Sanshou Alanallur Pending
          <small>അലനല്ലൂർ ടീം നൽകാനുള്ളത് (17 runners)</small>
        </div>
        <div class="settlement-val">+ ₹${fmt(m.alanallurPending)}</div>
      </div>
      <div class="settlement-row projected">
        <div class="settlement-label">
          Balance After Alanallur${m.wandoorProjAdd > 0 ? " + Wandoor (₹9,600)" : ""}
          <small>പ്രതീക്ഷിക്കുന്ന ആകെ ബാലൻസ്</small>
        </div>
        <div class="settlement-val" style="color: var(--blue);">₹${fmt(m.projectedBalance)}</div>
      </div>
    `;

    const verifiedCount = state.wandoorBatch.runners.filter((r) => r.verified).length;
    const importedCount = state.wandoorBatch.runners.filter((r) => r.imported).length;
    wandoorMiniStats.innerHTML = `
      <div class="mini-stat"><strong>32</strong><span>Runners</span></div>
      <div class="mini-stat"><strong>${verifiedCount}/32</strong><span>Verified</span></div>
      <div class="mini-stat"><strong>${importedCount}/32</strong><span>Imported</span></div>
    `;

    const sunrise = state.teams.find((t) => t.id === "team-10");
    const sunriseShortfall = sunrise ? Math.max(0, sunrise.expected - sunrise.received) : 0;

    urgentActionsList.innerHTML = `
      <div class="action-item" data-goto="corrections">
        <div>
          <div class="action-item-title">Registration Corrections (${m.pendingCorrections} pending)</div>
          <div class="action-item-sub">രജിസ്ട്രേഷൻ തിരുത്തലുകൾ — Shifa, Mohandas, Jacob, Samad, Abdul Salim</div>
        </div>
        <span class="pill ${m.pendingCorrections === 0 ? "pill-emerald" : "pill-rose"}">${m.pendingCorrections === 0 ? "Done" : "Open →"}</span>
      </div>
      <div class="action-item" data-goto="wandoor" data-wandoor-filter="flagged">
        <div>
          <div class="action-item-title">Verify 3 Flagged Wandoor Runners</div>
          <div class="action-item-sub">Mohanadas M V (21 KM), Abid (size 27), Hadi O K (8-9 Years)</div>
        </div>
        <span class="pill ${m.flaggedUnverified === 0 ? "pill-emerald" : "pill-amber"}">${m.flaggedUnverified === 0 ? "Verified" : `${m.flaggedUnverified} Left →`}</span>
      </div>
      <div class="action-item" data-goto="funds">
        <div>
          <div class="action-item-title">Sanshou Alanallur Payment</div>
          <div class="action-item-sub">Pending: ₹${fmt(m.alanallurPending)} (17 runners)</div>
        </div>
        <span class="pill ${m.alanallurPending <= 0 ? "pill-emerald" : "pill-rose"}">${m.alanallurPending <= 0 ? "Paid" : "Pending →"}</span>
      </div>
      <div class="action-item" data-goto="funds">
        <div>
          <div class="action-item-title">Sunrise Pookottumpadam Shortfall</div>
          <div class="action-item-sub">Confirm ₹${fmt(sunriseShortfall)} shortfall (not in projected balance)</div>
        </div>
        <span class="pill ${sunrise && sunrise.status === "Received" ? "pill-emerald" : "pill-amber"}">${sunrise && sunrise.status === "Received" ? "Verified" : "Verify →"}</span>
      </div>
    `;
  }

  function renderFunds(m) {
    teamTotalsStrip.innerHTML = `
      <div class="total-box"><span>Total Runners</span><strong>${m.totalRunners} (${m.totalFree} Free)</strong></div>
      <div class="total-box"><span>Expected Fund</span><strong>₹${fmt(m.totalExpected)}</strong></div>
      <div class="total-box"><span>Teams Received</span><strong>₹${fmt(m.teamsReceived)}</strong></div>
      <div class="total-box"><span>Shortfall</span><strong style="color: var(--rose);">₹${fmt(m.totalShortfall)}</strong></div>
      <div class="total-box"><span>Platform Payable</span><strong>₹${fmt(m.totalPlatformPayable)}</strong></div>
    `;

    const q = teamSearch.value.trim().toLowerCase();
    const statusFilter = teamStatusFilter.value;

    const filtered = state.teams.filter((t) => {
      const matchQ = !q || t.name.toLowerCase().includes(q) || (t.note && t.note.toLowerCase().includes(q));
      const matchS = statusFilter === "all" || t.status === statusFilter;
      return matchQ && matchS;
    });

    teamsTableBody.innerHTML = filtered
      .map((t) => {
        const shortfall = t.expected - t.received;
        const net = t.received - t.platformPayable;
        return `
          <tr>
            <td>
              <strong>${esc(t.name)}</strong>
              ${t.note ? `<span class="team-note-sub">${esc(t.note)}</span>` : ""}
            </td>
            <td class="num">${t.runners}</td>
            <td class="num">${t.free}</td>
            <td class="num">₹${fmt(t.expected)}</td>
            <td class="num"><strong>₹${fmt(t.received)}</strong></td>
            <td class="num" style="color:${shortfall > 1 ? "var(--rose)" : "var(--text-muted)"}">₹${fmt(shortfall)}</td>
            <td class="num">₹${fmt(t.platformPayable)}</td>
            <td class="num">₹${fmt(net)}</td>
            <td>${statusPill(t.status)}</td>
            <td>
              <button type="button" class="btn btn-outline btn-sm" data-edit-team="${t.id}">Edit</button>
            </td>
          </tr>
        `;
      })
      .join("");

    teamsMobileList.innerHTML = filtered
      .map((t) => {
        const shortfall = t.expected - t.received;
        const net = t.received - t.platformPayable;
        return `
          <div class="team-card">
            <div class="team-card-top">
              <div>
                <div class="team-card-title">${esc(t.name)}</div>
                <div class="ml-caption">${t.runners} runners${t.free ? ` (${t.free} free)` : ""}</div>
              </div>
              ${statusPill(t.status)}
            </div>
            <div class="team-card-metrics">
              <div class="metric-cell"><span>Expected</span><strong>₹${fmtCompact(t.expected)}</strong></div>
              <div class="metric-cell"><span>Received</span><strong>₹${fmtCompact(t.received)}</strong></div>
              <div class="metric-cell"><span>Shortfall</span><strong style="color:${shortfall > 1 ? "var(--rose)" : "inherit"}">₹${fmtCompact(shortfall)}</strong></div>
              <div class="metric-cell"><span>Platform</span><strong>₹${fmtCompact(t.platformPayable)}</strong></div>
              <div class="metric-cell"><span>Net Fund</span><strong>₹${fmtCompact(net)}</strong></div>
              <div class="metric-cell" style="display:flex;align-items:flex-end;justify-content:flex-end;">
                <button type="button" class="btn btn-outline btn-sm" data-edit-team="${t.id}">Edit</button>
              </div>
            </div>
            ${t.note ? `<div class="ml-caption" style="color:var(--amber);">⚠ ${esc(t.note)}</div>` : ""}
          </div>
        `;
      })
      .join("");

    expensesList.innerHTML = state.expenses
      .map(
        (e) => `
        <div class="expense-row">
          <div>
            <strong>${esc(e.title)}</strong>
            <div class="ml-caption">${esc(e.titleMl || e.note || "")}</div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            <strong style="color:var(--rose);">₹${fmt(e.amount)}</strong>
            <button type="button" class="btn btn-outline btn-sm" data-del-expense="${e.id}" title="Delete expense">✕</button>
          </div>
        </div>
      `
      )
      .join("");
  }

  function renderCorrections() {
    const doneCount = state.corrections.filter((c) => c.status === "Done").length;
    correctionsProgress.textContent = `${doneCount} / ${state.corrections.length} Done`;

    correctionsList.innerHTML = state.corrections
      .map((c) => {
        const isDone = c.status === "Done";
        return `
          <div class="correction-card ${isDone ? "done" : ""}">
            <div class="correction-top">
              <div>
                <span class="pill ${isDone ? "pill-emerald" : "pill-rose"}">#${c.no} • ${isDone ? "Done / പൂർത്തിയായി" : "Pending / ബാക്കി"}</span>
                <div class="ticket-code" style="margin-top:6px;">${esc(c.ticketId)}</div>
                ${c.orderId ? `<div class="ml-caption">${esc(c.orderId)}</div>` : ""}
              </div>
              <button type="button" class="btn btn-sm ${isDone ? "btn-outline" : "btn-emerald"}" data-toggle-corr="${c.id}">
                ${isDone ? "Reopen" : "✓ Mark Done"}
              </button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.84rem;">
              <div><span class="ml-caption">Registered Name</span><br/><strong>${esc(c.registeredName)}</strong></div>
              <div><span class="ml-caption">Category</span><br/><strong>${esc(c.category)}</strong></div>
            </div>
            <div class="correction-box">
              Required: ${esc(c.correction)}
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderWandoor() {
    const q = wandoorSearch.value.trim().toLowerCase();
    const filter = wandoorFilter.value;
    const race = wandoorRaceFilter.value;

    const filtered = state.wandoorBatch.runners.filter((r) => {
      const matchQ =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.phone.includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.address.toLowerCase().includes(q) ||
        r.sourceNo.toLowerCase().includes(q);
      const matchRace = race === "all" || r.race === race;
      let matchFilter = true;
      if (filter === "flagged") matchFilter = !!r.flagged;
      else if (filter === "unverified") matchFilter = !r.verified;
      else if (filter === "unimported") matchFilter = !r.imported;
      else if (filter === "imported") matchFilter = !!r.imported;
      return matchQ && matchRace && matchFilter;
    });

    if (filtered.length === 0) {
      wandoorList.innerHTML = `<div class="card"><p class="muted">No runners match your current filter.</p></div>`;
      return;
    }

    wandoorList.innerHTML = filtered
      .map(
        (r) => `
      <div class="runner-card ${r.flagged ? "flagged" : ""}">
        <div class="runner-top">
          <div>
            <span class="pill pill-blue">Row #${esc(r.sourceNo)}</span>
            ${r.flagged ? `<span class="pill pill-amber">⚠ ${esc(r.flagNote)}</span>` : ""}
            <div class="runner-name" style="margin-top:6px;">${esc(r.name)}</div>
            <div class="ml-caption">${esc(r.address || "Address not listed")}</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-edit-runner="${r.id}">Edit</button>
        </div>
        <div class="runner-meta">
          <div><strong>Race:</strong> ${esc(r.race)}</div>
          <div><strong>Jersey:</strong> ${esc(r.jersey)}</div>
          <div><strong>DOB / Sex:</strong> ${esc(r.dob)} (${esc(r.sex)})</div>
          <div><strong>Phone:</strong> <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a></div>
          <div style="grid-column: 1 / -1; word-break: break-all;"><strong>Email:</strong> ${esc(r.email)}</div>
        </div>
        <div class="runner-actions">
          <button type="button" class="check-pill ${r.verified ? "checked" : ""}" data-toggle-verify="${r.id}">
            ${r.verified ? "✓ Verified" : "○ Verify"}
          </button>
          <button type="button" class="check-pill ${r.imported ? "checked" : ""}" data-toggle-import="${r.id}">
            ${r.imported ? "✓ Imported to Master" : "○ Mark Imported"}
          </button>
        </div>
      </div>
    `
      )
      .join("");
  }

  // Tab Switching
  function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabName}`);
    });
    document.querySelectorAll(".nav-tab, .mobile-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.querySelectorAll(".nav-tab, .mobile-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Overview Interactions
  chkPlatformPaid.addEventListener("change", () => {
    state.meta.platformFeePaid = chkPlatformPaid.checked;
    saveState();
    renderAll();
    showToast(state.meta.platformFeePaid ? "Platform fee marked Paid" : "Platform fee marked Unpaid");
  });

  chkIncludeWandoor.addEventListener("change", () => {
    state.meta.includeWandoorInProjection = chkIncludeWandoor.checked;
    saveState();
    renderAll();
  });

  btnToggleWandoorPaid.addEventListener("click", () => {
    state.meta.wandoorBatchPaid = !state.meta.wandoorBatchPaid;
    saveState();
    renderAll();
    showToast(state.meta.wandoorBatchPaid ? "Wandoor ₹9,600 added to Received!" : "Wandoor payment marked unconfirmed");
  });

  urgentActionsList.addEventListener("click", (e) => {
    const item = e.target.closest(".action-item");
    if (!item) return;
    const target = item.dataset.goto;
    if (item.dataset.wandoorFilter) {
      wandoorFilter.value = item.dataset.wandoorFilter;
    }
    switchTab(target);
    renderAll();
  });

  // Funds & Expenses Interactions
  teamSearch.addEventListener("input", () => renderFunds(computeMetrics()));
  teamStatusFilter.addEventListener("change", () => renderFunds(computeMetrics()));

  document.getElementById("tab-funds").addEventListener("click", (e) => {
    const editBtn = e.target.closest("[data-edit-team]");
    if (editBtn) {
      openEditTeamModal(editBtn.dataset.editTeam);
      return;
    }
    const delBtn = e.target.closest("[data-del-expense]");
    if (delBtn) {
      const id = delBtn.dataset.delExpense;
      state.expenses = state.expenses.filter((x) => x.id !== id);
      saveState();
      renderAll();
      showToast("Expense removed");
    }
  });

  btnAddExpense.addEventListener("click", openAddExpenseModal);

  // Corrections Interactions
  correctionsList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-toggle-corr]");
    if (!btn) return;
    const c = state.corrections.find((x) => x.id === btn.dataset.toggleCorr);
    if (!c) return;
    c.status = c.status === "Done" ? "Pending" : "Done";
    saveState();
    renderAll();
    showToast(c.status === "Done" ? `Correction #${c.no} marked Done` : `Correction #${c.no} reopened`);
  });

  // Wandoor Interactions
  wandoorSearch.addEventListener("input", renderWandoor);
  wandoorFilter.addEventListener("change", renderWandoor);
  wandoorRaceFilter.addEventListener("change", renderWandoor);

  wandoorList.addEventListener("click", (e) => {
    const vBtn = e.target.closest("[data-toggle-verify]");
    if (vBtn) {
      const r = state.wandoorBatch.runners.find((x) => x.id === vBtn.dataset.toggleVerify);
      if (r) {
        r.verified = !r.verified;
        saveState();
        renderAll();
      }
      return;
    }
    const iBtn = e.target.closest("[data-toggle-import]");
    if (iBtn) {
      const r = state.wandoorBatch.runners.find((x) => x.id === iBtn.dataset.toggleImport);
      if (r) {
        r.imported = !r.imported;
        saveState();
        renderAll();
      }
      return;
    }
    const editBtn = e.target.closest("[data-edit-runner]");
    if (editBtn) {
      openEditRunnerModal(editBtn.dataset.editRunner);
    }
  });

  // Modals
  function closeModal() {
    modalBackdrop.hidden = true;
    modalForm.innerHTML = "";
    modalForm.onsubmit = null;
  }

  modalClose.addEventListener("click", closeModal);
  modalBackdrop.addEventListener("click", (e) => {
    if (e.target === modalBackdrop) closeModal();
  });

  function openEditTeamModal(teamId) {
    const team = state.teams.find((t) => t.id === teamId);
    if (!team) return;
    modalTitle.textContent = `Update Team: ${team.name}`;
    modalForm.innerHTML = `
      <div class="field">
        <label>Expected Fund (₹)</label>
        <input class="input" type="number" step="0.01" id="fExpected" value="${team.expected}" required />
      </div>
      <div class="field">
        <label>Received Fund (₹) / ലഭിച്ച തുക</label>
        <input class="input" type="number" step="0.01" id="fReceived" value="${team.received}" required />
      </div>
      <div class="field">
        <label>Status</label>
        <select class="select" id="fStatus">
          <option value="Received" ${team.status === "Received" ? "selected" : ""}>Received</option>
          <option value="Verify shortfall" ${team.status === "Verify shortfall" ? "selected" : ""}>Verify shortfall</option>
          <option value="Pending" ${team.status === "Pending" ? "selected" : ""}>Pending</option>
        </select>
      </div>
      <div class="field">
        <label>Note / കുറിപ്പ്</label>
        <input class="input" type="text" id="fNote" value="${esc(team.note || "")}" placeholder="Optional note..." />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Changes</button>
      </div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = (e) => {
      e.preventDefault();
      team.expected = parseFloat(document.getElementById("fExpected").value) || 0;
      team.received = parseFloat(document.getElementById("fReceived").value) || 0;
      team.status = document.getElementById("fStatus").value;
      team.note = document.getElementById("fNote").value.trim();
      saveState();
      closeModal();
      renderAll();
      showToast(`Updated ${team.name}`);
    };
  }

  function openAddExpenseModal() {
    modalTitle.textContent = "Add Expense / പുതിയ ചെലവ്";
    modalForm.innerHTML = `
      <div class="field">
        <label>Expense Title (English)</label>
        <input class="input" type="text" id="eTitle" placeholder="e.g., Water & Refreshments" required />
      </div>
      <div class="field">
        <label>Malayalam Label (Optional)</label>
        <input class="input" type="text" id="eTitleMl" placeholder="e.g., വെള്ളം & ലഘുഭക്ഷണം" />
      </div>
      <div class="field">
        <label>Amount (₹)</label>
        <input class="input" type="number" step="0.01" id="eAmount" required />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Add Expense</button>
      </div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = (e) => {
      e.preventDefault();
      const title = document.getElementById("eTitle").value.trim();
      const titleMl = document.getElementById("eTitleMl").value.trim();
      const amount = parseFloat(document.getElementById("eAmount").value) || 0;
      if (!title || amount <= 0) return;
      state.expenses.push({
        id: "exp-" + Date.now(),
        title,
        titleMl,
        amount,
        date: new Date().toISOString().slice(0, 10),
        note: "",
      });
      saveState();
      closeModal();
      renderAll();
      showToast("Expense added");
    };
  }

  function openEditRunnerModal(runnerId) {
    const r = state.wandoorBatch.runners.find((x) => x.id === runnerId);
    if (!r) return;
    modalTitle.textContent = `Edit Runner #${r.sourceNo}: ${r.name}`;
    modalForm.innerHTML = `
      <div class="field">
        <label>Race Category</label>
        <input class="input" type="text" id="rRace" value="${esc(r.race)}" required />
      </div>
      <div class="field">
        <label>Jersey Size</label>
        <input class="input" type="text" id="rJersey" value="${esc(r.jersey)}" required />
      </div>
      <div class="field">
        <label>Phone</label>
        <input class="input" type="text" id="rPhone" value="${esc(r.phone)}" />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Runner</button>
      </div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = (e) => {
      e.preventDefault();
      r.race = document.getElementById("rRace").value.trim();
      r.jersey = document.getElementById("rJersey").value.trim();
      r.phone = document.getElementById("rPhone").value.trim();
      r.verified = true;
      r.flagged = false;
      saveState();
      closeModal();
      renderAll();
      showToast(`Updated & verified ${r.name}`);
    };
  }

  // Backup Export / Import / Reset
  document.getElementById("btnExport").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `melattur-marathon-2026-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Backup JSON downloaded");
  });

  document.getElementById("inputImport").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || !Array.isArray(parsed.teams) || !Array.isArray(parsed.corrections)) {
          throw new Error("Invalid backup file");
        }
        state = parsed;
        saveState();
        renderAll();
        showToast("Backup restored successfully!");
      } catch {
        showToast("Invalid backup JSON file");
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  });

  document.getElementById("btnReset").addEventListener("click", () => {
    if (!confirm("Reset all changes back to the original Excel & PDF data?")) return;
    state = cloneInitial();
    saveState();
    renderAll();
    showToast("Reset to original data");
  });

  // Initial Render
  renderAll();
})();
