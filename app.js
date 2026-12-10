(function () {
  const STORAGE_KEY = "melattur_marathon_2026_v2";
  const CHAT_STORAGE_KEY = "mm26_chat_history_v1";

  let state = loadState();
  let activeTab = "fund";

  // DOM Elements
  const badgeFund = document.getElementById("badgeFund");
  const mBadgeFund = document.getElementById("mBadgeFund");
  const badgeActions = document.getElementById("badgeActions");
  const mBadgeActions = document.getElementById("mBadgeActions");
  const syncStatus = document.getElementById("syncStatus");

  // Section 1: Fund
  const fundKpiGrid = document.getElementById("fundKpiGrid");
  const teamSearch = document.getElementById("teamSearch");
  const teamStatusFilter = document.getElementById("teamStatusFilter");
  const btnAddTeam = document.getElementById("btnAddTeam");
  const teamsTableBody = document.getElementById("teamsTableBody");
  const teamsTableFoot = document.getElementById("teamsTableFoot");
  const teamsMobileList = document.getElementById("teamsMobileList");
  const settlementList = document.getElementById("settlementList");
  const chkPlatformPaid = document.getElementById("chkPlatformPaid");

  // Section 2: Actions
  const actionsSummaryStrip = document.getElementById("actionsSummaryStrip");
  const teamFollowupsList = document.getElementById("teamFollowupsList");
  const addedRunnersList = document.getElementById("addedRunnersList");
  const btnAddRunner = document.getElementById("btnAddRunner");
  const customActionsList = document.getElementById("customActionsList");
  const btnAddCustomAction = document.getElementById("btnAddCustomAction");
  const correctionsProgress = document.getElementById("correctionsProgress");
  const correctionsList = document.getElementById("correctionsList");
  const wandoorSearch = document.getElementById("wandoorSearch");
  const wandoorFilter = document.getElementById("wandoorFilter");
  const wandoorRaceFilter = document.getElementById("wandoorRaceFilter");
  const wandoorList = document.getElementById("wandoorList");

  // Section 3: Expenses
  const expenseKpiGrid = document.getElementById("expenseKpiGrid");
  const btnAddExpense = document.getElementById("btnAddExpense");
  const expensesTableBody = document.getElementById("expensesTableBody");
  const expensesTableFoot = document.getElementById("expensesTableFoot");
  const expensesMobileList = document.getElementById("expensesMobileList");

  // Modal & Toast
  const modalBackdrop = document.getElementById("modalBackdrop");
  const modalTitle = document.getElementById("modalTitle");
  const modalForm = document.getElementById("modalForm");
  const modalClose = document.getElementById("modalClose");
  const toastEl = document.getElementById("toast");

  function cloneInitial() {
    return JSON.parse(JSON.stringify(INITIAL_DATA));
  }

  function migrateState(target) {
    let changed = false;
    if (!target.meta) target.meta = {};
    if (!Array.isArray(target.customActions)) { target.customActions = []; changed = true; }
    if (!Array.isArray(target.addedRunners)) { target.addedRunners = []; changed = true; }

    target.teams.forEach((t) => {
      if (t.entryPerPerson === undefined) t.entryPerPerson = 300;
      if (t.platformPerPerson === undefined) t.platformPerPerson = 28.32;
    });
    target.expenses.forEach((e) => {
      if (e.qty === undefined) e.qty = 1;
      if (e.rate === undefined) e.rate = e.amount;
      if (!e.category) e.category = "Other";
    });

    const hasWandoorTeam = target.teams.some(
      (t) => t.id === "team-13" || t.name.toLowerCase().includes("wandoor runners")
    );
    if (!hasWandoorTeam) {
      target.teams.push({
        id: "team-13",
        name: "Wandoor Runners (Offline)",
        runners: 32,
        free: 0,
        entryPerPerson: 300,
        platformPerPerson: 0,
        expected: 9600,
        received: 9600,
        platformPayable: 0,
        status: "Received",
        note: "Offline batch • No platform fee",
      });
      target.meta.wandoorBatchPaid = false;
      changed = true;
    }

    const hasPoliceSep = target.teams.some(
      (t) => t.id === "team-14" || t.name.toLowerCase().includes("police – separate") || t.name.toLowerCase().includes("police separate")
    );
    if (!hasPoliceSep) {
      target.teams.push({
        id: "team-14",
        name: "Police – Separate (Offline)",
        runners: 8,
        free: 0,
        entryPerPerson: 300,
        platformPerPerson: 0,
        expected: 2400,
        received: 0,
        platformPayable: 0,
        status: "Pending",
        note: "8 Police separate from Perinthalmanna • No platform fee",
      });
      changed = true;
    }

    if (target.meta.wandoorBatchPaid) {
      target.meta.wandoorBatchPaid = false;
      changed = true;
    }

    if (!target.meta.migratedV3) {
      const krw = target.teams.find((t) => t.id === "team-4");
      if (krw && Number(krw.runners) === 0) {
        krw.runners = 20;
        krw.free = 0;
        krw.entryPerPerson = 300;
        krw.platformPerPerson = 28.32;
        krw.expected = 6566.4;
        krw.received = 6567;
        krw.platformPayable = 566.4;
        krw.status = "Received";
        krw.note = "";
        changed = true;
      }
      const pol = target.teams.find((t) => t.id === "team-6");
      if (pol && pol.note && pol.note.toLowerCase().includes("8 police")) {
        pol.note = "";
        changed = true;
      }
      target.meta.migratedV3 = true;
      changed = true;
    }

    return changed;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("melattur_marathon_2026_v1");
      if (!raw) return cloneInitial();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.teams) || !Array.isArray(parsed.corrections)) {
        return cloneInitial();
      }
      migrateState(parsed);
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
    if (typeof scheduleCloudSync === "function") {
      scheduleCloudSync();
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
    const pendingCustomActions = state.customActions.filter((a) => !a.done).length;
    const unimportedWandoor = state.wandoorBatch.runners.filter((r) => !r.imported).length;
    const flaggedUnverified = state.wandoorBatch.runners.filter((r) => r.flagged && !r.verified).length;
    const totalPendingActions = pendingTeamCount + pendingCorrections + pendingCustomActions + flaggedUnverified;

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
      pendingCustomActions,
      unimportedWandoor,
      flaggedUnverified,
      totalPendingActions,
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
    renderFundSection(m);
    renderActionsSection(m);
    renderExpensesSection(m);
  }

  function renderBadges(m) {
    badgeFund.textContent = m.pendingTeamCount;
    badgeFund.style.display = m.pendingTeamCount > 0 ? "inline-flex" : "none";

    if (mBadgeFund) {
      mBadgeFund.textContent = m.pendingTeamCount;
      mBadgeFund.style.display = m.pendingTeamCount > 0 ? "inline-flex" : "none";
    }

    badgeActions.textContent = m.totalPendingActions;
    badgeActions.style.display = m.totalPendingActions > 0 ? "inline-flex" : "none";

    mBadgeActions.textContent = m.totalPendingActions;
    mBadgeActions.style.display = m.totalPendingActions > 0 ? "inline-flex" : "none";
  }

  // SECTION 1: FUND CALCULATION
  function renderFundSection(m) {
    fundKpiGrid.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Original / Expected</div>
        <div class="kpi-ml">ആകെ പ്രതീക്ഷിക്കുന്ന തുക (${m.totalRunners} runners)</div>
        <div class="kpi-value">₹${fmt(m.totalExpected)}</div>
        <div class="kpi-sub">Shortfall: ₹${fmt(m.totalShortfall)}</div>
      </div>
      <div class="kpi-card emerald">
        <div class="kpi-label">Total Received</div>
        <div class="kpi-ml">ഇതുവരെ ലഭിച്ചത്</div>
        <div class="kpi-value">₹${fmt(m.totalReceived)}</div>
        <div class="kpi-sub">Across ${state.teams.length} teams</div>
      </div>
      <div class="kpi-card amber">
        <div class="kpi-label">Cash Balance</div>
        <div class="kpi-ml">ചെലവ് കഴിച്ച് കയ്യിലുള്ളത്</div>
        <div class="kpi-value">₹${fmt(m.currentCashBalance)}</div>
        <div class="kpi-sub">Expenses: −₹${fmtCompact(m.totalExpenses)}</div>
      </div>
      <div class="kpi-card rose">
        <div class="kpi-label">Final Net Balance</div>
        <div class="kpi-ml">പ്ലാറ്റ്‌ഫോം ഫീ കഴിച്ച് ബാക്കി</div>
        <div class="kpi-value">₹${fmt(m.finalBalance)}</div>
        <div class="kpi-sub">${state.meta.platformFeePaid ? "Platform fee paid" : `Platform due: −₹${fmt(m.platformDue)}`}</div>
      </div>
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
        const perPerson = (Number(t.entryPerPerson) || 0) + (Number(t.platformPerPerson) || 0);
        return `
          <tr>
            <td>
              <strong>${esc(t.name)}</strong>
              ${t.note ? `<span class="team-note-sub">${esc(t.note)}</span>` : ""}
            </td>
            <td class="num">${t.runners}</td>
            <td class="num">${t.free}</td>
            <td class="num">₹${fmtCompact(perPerson)}</td>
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

    teamsTableFoot.innerHTML = `
      <tr>
        <td>TOTAL (${state.teams.length} Teams)</td>
        <td class="num">${m.totalRunners}</td>
        <td class="num">${m.totalFree}</td>
        <td class="num">—</td>
        <td class="num">₹${fmt(m.totalExpected)}</td>
        <td class="num">₹${fmt(m.teamsReceived)}</td>
        <td class="num">₹${fmt(m.totalShortfall)}</td>
        <td class="num">₹${fmt(m.totalPlatformPayable)}</td>
        <td class="num">₹${fmt(m.totalNetFund)}</td>
        <td colspan="2"></td>
      </tr>
    `;

    teamsMobileList.innerHTML = filtered
      .map((t) => {
        const shortfall = t.expected - t.received;
        const net = t.received - t.platformPayable;
        const perPerson = (Number(t.entryPerPerson) || 0) + (Number(t.platformPerPerson) || 0);
        return `
          <div class="team-card">
            <div class="team-card-top">
              <div>
                <div class="team-card-title">${esc(t.name)}</div>
                <div class="ml-caption">${t.runners} runners${t.free ? ` (${t.free} free)` : ""} • ₹${fmtCompact(perPerson)}/person</div>
              </div>
              ${statusPill(t.status)}
            </div>
            <div class="team-card-metrics">
              <div class="metric-cell"><span>Original/Expected</span><strong>₹${fmtCompact(t.expected)}</strong></div>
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

    chkPlatformPaid.checked = !!state.meta.platformFeePaid;
    const totalPendingReceivables = Math.max(0, m.totalShortfall);
    const projectedFullBalance = m.finalBalance + totalPendingReceivables;

    settlementList.innerHTML = `
      <div class="settlement-row">
        <div class="settlement-label">
          Total Received
          <small>ഇതുവരെ ലഭിച്ച ആകെ തുക</small>
        </div>
        <div class="settlement-val">₹${fmt(m.totalReceived)}</div>
      </div>
      <div class="settlement-row">
        <div class="settlement-label">
          Total Marathon Expenses (${state.expenses.length} items)
          <small>ആകെ ചെലവുകൾ (Details in Tab 3)</small>
        </div>
        <div class="settlement-val" style="color: var(--rose);">− ₹${fmt(m.totalExpenses)}</div>
      </div>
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
          Final Net Balance
          <small>അന്തിമ ബാലൻസ്</small>
        </div>
        <div class="settlement-val">₹${fmt(m.finalBalance)}</div>
      </div>
      <div class="settlement-row warn">
        <div class="settlement-label">
          Total Pending Receivables
          <small>ടീമുകളിൽ നിന്ന് ഇനി ലഭിക്കാനുള്ള ആകെ തുക</small>
        </div>
        <div class="settlement-val">+ ₹${fmt(totalPendingReceivables)}</div>
      </div>
      <div class="settlement-row projected">
        <div class="settlement-label">
          Projected Full Balance (After All Receivables)
          <small>മുഴുവൻ തുകയും ലഭിച്ചാൽ പ്രതീക്ഷിക്കുന്ന ബാലൻസ്</small>
        </div>
        <div class="settlement-val" style="color: var(--blue);">₹${fmt(projectedFullBalance)}</div>
      </div>
    `;
  }

  // SECTION 2: PENDING ACTIONS
  function renderActionsSection(m) {
    actionsSummaryStrip.innerHTML = `
      <div class="total-box"><span>Team Dues</span><strong style="color:var(--rose);">${m.pendingTeamCount} Teams</strong></div>
      <div class="total-box"><span>PDF Corrections</span><strong>${m.pendingCorrections} / ${state.corrections.length} Left</strong></div>
      <div class="total-box"><span>Custom Tasks</span><strong>${m.pendingCustomActions} Pending</strong></div>
      <div class="total-box"><span>Wandoor Verify</span><strong style="color:var(--amber);">${m.flaggedUnverified} Flagged</strong></div>
      <div class="total-box"><span>Wandoor Import</span><strong>${m.unimportedWandoor} / 32 Left</strong></div>
    `;

    const dueTeams = state.teams.filter((t) => t.status !== "Received");
    if (dueTeams.length === 0) {
      teamFollowupsList.innerHTML = `<div class="muted">All team payments are marked Received! 🎉</div>`;
    } else {
      teamFollowupsList.innerHTML = dueTeams
        .map((t) => {
          const shortfall = t.expected - t.received;
          return `
          <div class="action-item" style="cursor:default;">
            <div>
              <div class="action-item-title">${esc(t.name)} — ${statusPill(t.status)}</div>
              <div class="action-item-sub">Shortfall / Pending: ₹${fmt(shortfall)} ${t.note ? `• ${esc(t.note)}` : ""}</div>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-edit-team="${t.id}">Update</button>
          </div>
        `;
        })
        .join("");
    }

    if (state.addedRunners.length === 0) {
      addedRunnersList.innerHTML = `<div class="muted">No new runners added yet. Ask AI Chat or click "+ Add Runner" to add people.</div>`;
    } else {
      addedRunnersList.innerHTML = state.addedRunners
        .map(
          (r) => `
        <div class="action-item" style="cursor:default;">
          <div>
            <div class="action-item-title">${esc(r.name)} <span class="pill ${r.paid ? "pill-emerald" : "pill-amber"}">${r.paid ? "Paid" : "Pending"} ₹${fmtCompact(r.amount)}</span></div>
            <div class="action-item-sub">${esc(r.teamName)}${r.race ? ` • ${esc(r.race)}` : ""}${r.jersey ? ` • Jersey: ${esc(r.jersey)}` : ""}${r.phone ? ` • ${esc(r.phone)}` : ""}${r.note ? ` • ${esc(r.note)}` : ""}</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-del-runner="${r.id}" title="Remove runner">✕</button>
        </div>
      `
        )
        .join("");
    }

    if (state.customActions.length === 0) {
      customActionsList.innerHTML = `<div class="muted">No custom tasks added yet. Click "+ Add Action" above to add any pending task.</div>`;
    } else {
      customActionsList.innerHTML = state.customActions
        .map(
          (a) => `
        <div class="action-item" style="cursor:default;${a.done ? "opacity:0.65;" : ""}">
          <div>
            <div class="action-item-title" style="${a.done ? "text-decoration:line-through;" : ""}">${esc(a.title)}</div>
            ${a.note ? `<div class="action-item-sub">${esc(a.note)}</div>` : ""}
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-sm ${a.done ? "btn-outline" : "btn-emerald"}" data-toggle-custom="${a.id}">
              ${a.done ? "Reopen" : "✓ Done"}
            </button>
            <button type="button" class="btn btn-outline btn-sm" data-del-custom="${a.id}">✕</button>
          </div>
        </div>
      `
        )
        .join("");
    }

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

    renderWandoor();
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

  // SECTION 3: MARATHON EXPENSES
  function renderExpensesSection(m) {
    expenseKpiGrid.innerHTML = `
      <div class="kpi-card emerald">
        <div class="kpi-label">Total Received</div>
        <div class="kpi-ml">ആകെ ലഭിച്ച ഫണ്ട്</div>
        <div class="kpi-value">₹${fmt(m.totalReceived)}</div>
        <div class="kpi-sub">Before expenses</div>
      </div>
      <div class="kpi-card rose">
        <div class="kpi-label">Total Expenses</div>
        <div class="kpi-ml">ആകെ മാരത്തോൺ ചെലവ് (${state.expenses.length})</div>
        <div class="kpi-value">₹${fmt(m.totalExpenses)}</div>
        <div class="kpi-sub">All recorded payouts</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Cash Balance</div>
        <div class="kpi-ml">ചെലവ് കഴിച്ച് കയ്യിലുള്ളത്</div>
        <div class="kpi-value">₹${fmt(m.currentCashBalance)}</div>
        <div class="kpi-sub">Received − Expenses</div>
      </div>
      <div class="kpi-card amber">
        <div class="kpi-label">Final Net Balance</div>
        <div class="kpi-ml">പ്ലാറ്റ്‌ഫോം ഫീ കഴിച്ച് ബാക്കി</div>
        <div class="kpi-value">₹${fmt(m.finalBalance)}</div>
        <div class="kpi-sub">${state.meta.platformFeePaid ? "Platform fee paid" : `Platform due: ₹${fmt(m.platformDue)}`}</div>
      </div>
    `;

    expensesTableBody.innerHTML = state.expenses
      .map(
        (e) => `
      <tr>
        <td>
          <strong>${esc(e.title)}</strong>
          ${e.titleMl || e.note ? `<span class="team-note-sub" style="color:var(--text-light);">${esc(e.titleMl || "")}${e.titleMl && e.note ? " • " : ""}${esc(e.note || "")}</span>` : ""}
        </td>
        <td><span class="pill pill-blue">${esc(e.category || "Other")}</span></td>
        <td class="num">${e.qty || 1}</td>
        <td class="num">₹${fmtCompact(e.rate ?? e.amount)}</td>
        <td class="num"><strong style="color:var(--rose);">₹${fmt(e.amount)}</strong></td>
        <td>${esc(e.date || "—")}</td>
        <td>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-outline btn-sm" data-edit-expense="${e.id}">Edit</button>
            <button type="button" class="btn btn-outline btn-sm" data-del-expense="${e.id}" title="Delete expense">✕</button>
          </div>
        </td>
      </tr>
    `
      )
      .join("");

    expensesTableFoot.innerHTML = `
      <tr>
        <td colspan="4">TOTAL MARATHON EXPENSES (${state.expenses.length} items)</td>
        <td class="num">₹${fmt(m.totalExpenses)}</td>
        <td colspan="2"></td>
      </tr>
    `;

    expensesMobileList.innerHTML = state.expenses
      .map(
        (e) => `
      <div class="team-card">
        <div class="team-card-top">
          <div>
            <div class="team-card-title">${esc(e.title)}</div>
            <div class="ml-caption">${esc(e.titleMl || "")} ${e.date ? `• ${esc(e.date)}` : ""}</div>
          </div>
          <span class="pill pill-blue">${esc(e.category || "Other")}</span>
        </div>
        <div class="team-card-metrics">
          <div class="metric-cell"><span>Qty × Rate</span><strong>${e.qty || 1} × ₹${fmtCompact(e.rate ?? e.amount)}</strong></div>
          <div class="metric-cell"><span>Total</span><strong style="color:var(--rose);">₹${fmt(e.amount)}</strong></div>
          <div class="metric-cell" style="display:flex;gap:6px;align-items:flex-end;justify-content:flex-end;">
            <button type="button" class="btn btn-outline btn-sm" data-edit-expense="${e.id}">Edit</button>
            <button type="button" class="btn btn-outline btn-sm" data-del-expense="${e.id}">✕</button>
          </div>
        </div>
        ${e.note ? `<div class="ml-caption">${esc(e.note)}</div>` : ""}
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

  // Fund Controls
  teamSearch.addEventListener("input", () => renderFundSection(computeMetrics()));
  teamStatusFilter.addEventListener("change", () => renderFundSection(computeMetrics()));
  btnAddTeam.addEventListener("click", () => openTeamModal(null));

  chkPlatformPaid.addEventListener("change", () => {
    state.meta.platformFeePaid = chkPlatformPaid.checked;
    saveState();
    renderAll();
    showToast(state.meta.platformFeePaid ? "Platform fee marked Paid" : "Platform fee marked Unpaid");
  });

  // Compact More Menu & Actions Sub-tabs
  const btnMoreMenu = document.getElementById("btnMoreMenu");
  const moreMenu = document.getElementById("moreMenu");
  if (btnMoreMenu && moreMenu) {
    btnMoreMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = moreMenu.hidden;
      moreMenu.hidden = !open;
      btnMoreMenu.setAttribute("aria-expanded", String(open));
    });
    moreMenu.addEventListener("click", () => {
      moreMenu.hidden = true;
      btnMoreMenu.setAttribute("aria-expanded", "false");
    });
    document.addEventListener("click", (e) => {
      if (!moreMenu.hidden && !e.target.closest(".more-menu-wrap")) {
        moreMenu.hidden = true;
        btnMoreMenu.setAttribute("aria-expanded", "false");
      }
    });
  }

  document.querySelectorAll(".subtab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.subtab;
      document.querySelectorAll(".subtab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".subtab-panel").forEach((p) => p.classList.toggle("active", p.id === `subtab-${target}`));
    });
  });

  // Delegated clicks for Edit Team / Expenses / Actions
  document.addEventListener("click", (e) => {
    const editTeamBtn = e.target.closest("[data-edit-team]");
    if (editTeamBtn) {
      const team = state.teams.find((t) => t.id === editTeamBtn.dataset.editTeam);
      if (team) openTeamModal(team);
      return;
    }

    const editExpBtn = e.target.closest("[data-edit-expense]");
    if (editExpBtn) {
      const exp = state.expenses.find((x) => x.id === editExpBtn.dataset.editExpense);
      if (exp) openExpenseModal(exp);
      return;
    }

    const delExpBtn = e.target.closest("[data-del-expense]");
    if (delExpBtn) {
      state.expenses = state.expenses.filter((x) => x.id !== delExpBtn.dataset.delExpense);
      saveState();
      renderAll();
      showToast("Expense removed");
      return;
    }

    const corrBtn = e.target.closest("[data-toggle-corr]");
    if (corrBtn) {
      const c = state.corrections.find((x) => x.id === corrBtn.dataset.toggleCorr);
      if (c) {
        c.status = c.status === "Done" ? "Pending" : "Done";
        saveState();
        renderAll();
        showToast(c.status === "Done" ? `Correction #${c.no} marked Done` : `Correction #${c.no} reopened`);
      }
      return;
    }

    const customToggle = e.target.closest("[data-toggle-custom]");
    if (customToggle) {
      const a = state.customActions.find((x) => x.id === customToggle.dataset.toggleCustom);
      if (a) {
        a.done = !a.done;
        saveState();
        renderAll();
      }
      return;
    }

    const customDel = e.target.closest("[data-del-custom]");
    if (customDel) {
      state.customActions = state.customActions.filter((x) => x.id !== customDel.dataset.delCustom);
      saveState();
      renderAll();
      showToast("Action removed");
      return;
    }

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

    const editRunnerBtn = e.target.closest("[data-edit-runner]");
    if (editRunnerBtn) {
      openEditRunnerModal(editRunnerBtn.dataset.editRunner);
      return;
    }

    const delAddedRunnerBtn = e.target.closest("[data-del-runner]");
    if (delAddedRunnerBtn) {
      const idx = state.addedRunners.findIndex((r) => r.id === delAddedRunnerBtn.dataset.delRunner);
      if (idx !== -1) {
        const rem = state.addedRunners[idx];
        state.addedRunners.splice(idx, 1);
        const team = state.teams.find((t) => t.name === rem.teamName);
        if (team && team.runners > 0) {
          team.runners = Math.max(0, team.runners - 1);
          const entry = team.entryPerPerson ?? 300;
          const plat = team.platformPerPerson ?? 28.32;
          const paidRunners = Math.max(0, team.runners - team.free);
          team.expected = +(paidRunners * (entry + plat)).toFixed(2);
          team.platformPayable = +(team.runners * plat).toFixed(2);
          if (rem.paid) {
            team.received = Math.max(0, +(team.received - (Number(rem.amount) || (entry + plat))).toFixed(2));
          }
          team.status = team.expected - team.received <= 0.5 ? "Received" : team.received > 0 ? "Verify shortfall" : "Pending";
        }
        saveState();
        renderAll();
        showToast(`Removed ${rem.name}`);
      }
    }
  });

  wandoorSearch.addEventListener("input", renderWandoor);
  wandoorFilter.addEventListener("change", renderWandoor);
  wandoorRaceFilter.addEventListener("change", renderWandoor);

  btnAddExpense.addEventListener("click", () => openExpenseModal(null));
  btnAddCustomAction.addEventListener("click", openAddCustomActionModal);
  btnAddRunner.addEventListener("click", openAddRunnerModal);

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

  function openTeamModal(team) {
    const isNew = !team;
    modalTitle.textContent = isNew ? "Add New Team / പുതിയ ടീം" : `Edit Team: ${team.name}`;
    const initRunners = isNew ? 1 : team.runners;
    const initFree = isNew ? 0 : team.free;
    const initEntry = isNew ? 300 : (team.entryPerPerson ?? 300);
    const initPlat = isNew ? 28.32 : (team.platformPerPerson ?? 28.32);
    const initExpected = isNew ? 328.32 : team.expected;
    const initReceived = isNew ? 0 : team.received;
    const initPlatPay = isNew ? 28.32 : team.platformPayable;

    modalForm.innerHTML = `
      <div class="field">
        <label>Team Name / ടീമിന്റെ പേര്</label>
        <input class="input" type="text" id="tName" value="${esc(isNew ? "" : team.name)}" placeholder="e.g., Malabar Runners" required />
      </div>
      <div class="field-grid-2">
        <div class="field">
          <label>Runners</label>
          <input class="input" type="number" min="0" id="tRunners" value="${initRunners}" required />
        </div>
        <div class="field">
          <label>Free Runners</label>
          <input class="input" type="number" min="0" id="tFree" value="${initFree}" required />
        </div>
      </div>
      <div class="field-grid-2">
        <div class="field">
          <label>Entry Fee / Person (₹)</label>
          <input class="input" type="number" step="0.01" min="0" id="tEntry" value="${initEntry}" required />
        </div>
        <div class="field">
          <label>Platform / Person (₹)</label>
          <input class="input" type="number" step="0.01" min="0" id="tPlatFee" value="${initPlat}" required />
        </div>
      </div>
      <label class="toggle-chip" style="justify-content:center;">
        <input type="checkbox" id="tAutoCalc" checked />
        <span>Auto-calculate Original Amount &amp; Platform Payable</span>
      </label>
      <div class="field-grid-2">
        <div class="field">
          <label>Original / Expected (₹)</label>
          <input class="input" type="number" step="0.01" id="tExpected" value="${initExpected}" required />
        </div>
        <div class="field">
          <label>Platform Payable (₹)</label>
          <input class="input" type="number" step="0.01" id="tPlatPay" value="${initPlatPay}" required />
        </div>
      </div>
      <div class="field-grid-2">
        <div class="field">
          <label>Received Amount (₹) / ലഭിച്ചത്</label>
          <input class="input" type="number" step="0.01" id="tReceived" value="${initReceived}" required />
        </div>
        <div class="field">
          <label>Status</label>
          <select class="select" id="tStatus">
            <option value="Received" ${!isNew && team.status === "Received" ? "selected" : ""}>Received</option>
            <option value="Verify shortfall" ${!isNew && team.status === "Verify shortfall" ? "selected" : ""}>Verify shortfall</option>
            <option value="Pending" ${isNew || team.status === "Pending" ? "selected" : ""}>Pending</option>
          </select>
        </div>
      </div>
      <div class="calc-preview" id="tCalcPreview"></div>
      <div class="field">
        <label>Note / കുറിപ്പ്</label>
        <input class="input" type="text" id="tNote" value="${esc(isNew ? "" : team.note || "")}" placeholder="Optional note..." />
      </div>
      <div class="modal-footer">
        ${!isNew ? `<button type="button" class="btn btn-outline" id="tDelete" style="color:var(--rose);margin-right:auto;">Delete</button>` : ""}
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isNew ? "Add Team" : "Save Changes"}</button>
      </div>
    `;
    modalBackdrop.hidden = false;

    const elRunners = document.getElementById("tRunners");
    const elFree = document.getElementById("tFree");
    const elEntry = document.getElementById("tEntry");
    const elPlatFee = document.getElementById("tPlatFee");
    const elAuto = document.getElementById("tAutoCalc");
    const elExpected = document.getElementById("tExpected");
    const elPlatPay = document.getElementById("tPlatPay");
    const elReceived = document.getElementById("tReceived");
    const elPreview = document.getElementById("tCalcPreview");

    function updateCalc(recalcTotals) {
      const runners = Math.max(0, parseInt(elRunners.value, 10) || 0);
      const free = Math.max(0, parseInt(elFree.value, 10) || 0);
      const entry = Math.max(0, parseFloat(elEntry.value) || 0);
      const platFee = Math.max(0, parseFloat(elPlatFee.value) || 0);
      const paidRunners = Math.max(0, runners - free);

      if (recalcTotals && elAuto.checked) {
        elExpected.value = +(paidRunners * (entry + platFee)).toFixed(2);
        elPlatPay.value = +(runners * platFee).toFixed(2);
      }
      const exp = parseFloat(elExpected.value) || 0;
      const rec = parseFloat(elReceived.value) || 0;
      const plat = parseFloat(elPlatPay.value) || 0;
      elPreview.innerHTML = `
        <div>Paid Runners: <strong>${paidRunners}</strong></div>
        <div>Per Person: <strong>₹${fmtCompact(entry + platFee)}</strong></div>
        <div>Shortfall: <strong style="color:${exp - rec > 1 ? "var(--rose)" : "var(--emerald)"}">₹${fmt(exp - rec)}</strong></div>
        <div>Net Fund: <strong>₹${fmt(rec - plat)}</strong></div>
      `;
    }

    [elRunners, elFree, elEntry, elPlatFee].forEach((el) =>
      el.addEventListener("input", () => updateCalc(true))
    );
    [elExpected, elPlatPay, elReceived].forEach((el) =>
      el.addEventListener("input", () => updateCalc(false))
    );
    elAuto.addEventListener("change", () => updateCalc(elAuto.checked));
    updateCalc(isNew);

    document.getElementById("mCancel").onclick = closeModal;
    if (!isNew) {
      document.getElementById("tDelete").onclick = () => {
        if (!confirm(`Delete team "${team.name}"?`)) return;
        state.teams = state.teams.filter((x) => x.id !== team.id);
        saveState();
        closeModal();
        renderAll();
        showToast("Team deleted");
      };
    }

    modalForm.onsubmit = (e) => {
      e.preventDefault();
      const obj = {
        id: isNew ? "team-" + Date.now() : team.id,
        name: document.getElementById("tName").value.trim(),
        runners: parseInt(elRunners.value, 10) || 0,
        free: parseInt(elFree.value, 10) || 0,
        entryPerPerson: parseFloat(elEntry.value) || 0,
        platformPerPerson: parseFloat(elPlatFee.value) || 0,
        expected: parseFloat(elExpected.value) || 0,
        received: parseFloat(elReceived.value) || 0,
        platformPayable: parseFloat(elPlatPay.value) || 0,
        status: document.getElementById("tStatus").value,
        note: document.getElementById("tNote").value.trim(),
      };
      if (!obj.name) return;
      if (isNew) state.teams.push(obj);
      else Object.assign(team, obj);
      saveState();
      closeModal();
      renderAll();
      showToast(isNew ? `Added ${obj.name}` : `Updated ${obj.name}`);
    };
  }

  function openExpenseModal(exp) {
    const isNew = !exp;
    modalTitle.textContent = isNew ? "Add Expense / പുതിയ ചെലവ്" : `Edit Expense: ${exp.title}`;
    const cats = ["Payout", "Medals/Trophies", "Refreshments", "Printing/Banner", "Ground/Logistics", "Other"];

    modalForm.innerHTML = `
      <div class="field">
        <label>Expense Title</label>
        <input class="input" type="text" id="eTitle" value="${esc(isNew ? "" : exp.title)}" placeholder="e.g., Water & Refreshments" required />
      </div>
      <div class="field-grid-2">
        <div class="field">
          <label>Malayalam Label (Optional)</label>
          <input class="input" type="text" id="eTitleMl" value="${esc(isNew ? "" : exp.titleMl || "")}" placeholder="e.g., വെള്ളം" />
        </div>
        <div class="field">
          <label>Category</label>
          <select class="select" id="eCategory">
            ${cats.map((c) => `<option value="${c}" ${!isNew && exp.category === c ? "selected" : ""}>${c}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="field-grid-2">
        <div class="field">
          <label>Qty (എണ്ണം)</label>
          <input class="input" type="number" min="1" step="1" id="eQty" value="${isNew ? 1 : (exp.qty || 1)}" required />
        </div>
        <div class="field">
          <label>Rate / Unit (₹)</label>
          <input class="input" type="number" min="0" step="0.01" id="eRate" value="${isNew ? "" : (exp.rate ?? exp.amount)}" placeholder="0.00" />
        </div>
      </div>
      <div class="field-grid-2">
        <div class="field">
          <label>Total Amount (₹) / ആകെ തുക</label>
          <input class="input" type="number" min="0" step="0.01" id="eAmount" value="${isNew ? "" : exp.amount}" required />
        </div>
        <div class="field">
          <label>Date</label>
          <input class="input" type="date" id="eDate" value="${esc(isNew ? new Date().toISOString().slice(0, 10) : exp.date || "")}" />
        </div>
      </div>
      <div class="field">
        <label>Note (Optional)</label>
        <input class="input" type="text" id="eNote" value="${esc(isNew ? "" : exp.note || "")}" placeholder="Optional note..." />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isNew ? "Add Expense" : "Save Expense"}</button>
      </div>
    `;
    modalBackdrop.hidden = false;

    const elQty = document.getElementById("eQty");
    const elRate = document.getElementById("eRate");
    const elAmount = document.getElementById("eAmount");

    function syncFromQtyRate() {
      const q = parseFloat(elQty.value) || 0;
      const r = parseFloat(elRate.value);
      if (!isNaN(r) && q > 0) {
        elAmount.value = +(q * r).toFixed(2);
      }
    }

    elQty.addEventListener("input", syncFromQtyRate);
    elRate.addEventListener("input", syncFromQtyRate);
    elAmount.addEventListener("input", () => {
      const q = parseFloat(elQty.value) || 1;
      const a = parseFloat(elAmount.value) || 0;
      if (q > 0) elRate.value = +(a / q).toFixed(2);
    });

    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = (e) => {
      e.preventDefault();
      const obj = {
        id: isNew ? "exp-" + Date.now() : exp.id,
        title: document.getElementById("eTitle").value.trim(),
        titleMl: document.getElementById("eTitleMl").value.trim(),
        category: document.getElementById("eCategory").value,
        qty: parseInt(elQty.value, 10) || 1,
        rate: parseFloat(elRate.value) || parseFloat(elAmount.value) || 0,
        amount: parseFloat(elAmount.value) || 0,
        date: document.getElementById("eDate").value,
        note: document.getElementById("eNote").value.trim(),
      };
      if (!obj.title || obj.amount <= 0) return;
      if (isNew) state.expenses.push(obj);
      else Object.assign(exp, obj);
      saveState();
      closeModal();
      renderAll();
      showToast(isNew ? "Expense added" : "Expense updated");
    };
  }

  function addRunnerRecord(payload) {
    const q = String(payload.teamName || "Individual Registration").toLowerCase();
    let team = state.teams.find((t) => t.name.toLowerCase().includes(q));
    if (!team) {
      team = state.teams.find((t) => t.id === "team-12") || state.teams[state.teams.length - 1];
    }
    const entry = team ? (team.entryPerPerson ?? 300) : 300;
    const plat = team ? (team.platformPerPerson ?? 28.32) : 28.32;
    const perPerson = entry + plat;
    const amt = payload.amount !== undefined && !isNaN(Number(payload.amount)) ? Number(payload.amount) : perPerson;
    const paid = Boolean(payload.paid);

    state.addedRunners.push({
      id: "run-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      name: String(payload.name || "New Runner").trim(),
      teamName: team ? team.name : String(payload.teamName || "Individual Registration – New"),
      race: String(payload.race || "").trim(),
      jersey: String(payload.jersey || "").trim(),
      phone: String(payload.phone || "").trim(),
      paid,
      amount: +amt.toFixed(2),
      note: String(payload.note || "").trim(),
      createdAt: new Date().toISOString(),
    });

    if (team) {
      team.runners = (Number(team.runners) || 0) + 1;
      const paidRunners = Math.max(0, team.runners - (Number(team.free) || 0));
      team.expected = +(paidRunners * perPerson).toFixed(2);
      team.platformPayable = +(team.runners * plat).toFixed(2);
      if (paid) {
        team.received = +(Number(team.received || 0) + amt).toFixed(2);
      }
      team.status = team.expected - team.received <= 0.5 ? "Received" : team.received > 0 ? "Verify shortfall" : "Pending";
    }
  }

  function openAddRunnerModal() {
    modalTitle.textContent = "Add New Runner / പുതിയ റണ്ണർ";
    modalForm.innerHTML = `
      <div class="field">
        <label>Runner Name / പേര്</label>
        <input class="input" type="text" id="nrName" placeholder="e.g., Rahul K" required />
      </div>
      <div class="field">
        <label>Team</label>
        <select class="select" id="nrTeam">
          ${state.teams.map((t) => `<option value="${esc(t.name)}" ${t.id === "team-12" ? "selected" : ""}>${esc(t.name)}</option>`).join("")}
        </select>
      </div>
      <div class="field-grid-2">
        <div class="field">
          <label>Race</label>
          <input class="input" type="text" id="nrRace" placeholder="e.g., 10 Km" />
        </div>
        <div class="field">
          <label>Jersey Size</label>
          <input class="input" type="text" id="nrJersey" placeholder="e.g., L (40)" />
        </div>
      </div>
      <div class="field-grid-2">
        <div class="field">
          <label>Phone</label>
          <input class="input" type="text" id="nrPhone" placeholder="Mobile number" />
        </div>
        <div class="field">
          <label>Amount (₹)</label>
          <input class="input" type="number" step="0.01" id="nrAmount" value="328.32" required />
        </div>
      </div>
      <label class="toggle-chip" style="justify-content:center;">
        <input type="checkbox" id="nrPaid" checked />
        <span>Payment Received / പണം ലഭിച്ചു</span>
      </label>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Add Runner</button>
      </div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = (e) => {
      e.preventDefault();
      addRunnerRecord({
        name: document.getElementById("nrName").value.trim(),
        teamName: document.getElementById("nrTeam").value,
        race: document.getElementById("nrRace").value.trim(),
        jersey: document.getElementById("nrJersey").value.trim(),
        phone: document.getElementById("nrPhone").value.trim(),
        amount: parseFloat(document.getElementById("nrAmount").value) || 328.32,
        paid: document.getElementById("nrPaid").checked,
      });
      saveState();
      closeModal();
      renderAll();
      showToast("Runner added & team fund updated!");
    };
  }

  function openAddCustomActionModal() {
    modalTitle.textContent = "Add Pending Action / പുതിയ ടാസ്ക്";
    modalForm.innerHTML = `
      <div class="field">
        <label>Task Title / ചെയ്യാനുള്ള കാര്യം</label>
        <input class="input" type="text" id="aTitle" placeholder="e.g., Confirm bib printing count" required />
      </div>
      <div class="field">
        <label>Details / Note (Optional)</label>
        <input class="input" type="text" id="aNote" placeholder="Optional details..." />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Add Action</button>
      </div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = (e) => {
      e.preventDefault();
      const title = document.getElementById("aTitle").value.trim();
      const note = document.getElementById("aNote").value.trim();
      if (!title) return;
      state.customActions.push({ id: "act-" + Date.now(), title, note, done: false });
      saveState();
      closeModal();
      renderAll();
      showToast("Action added");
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

  // Backup Export / Excel Export / Import / Reset
  function csvCell(val) {
    const s = String(val ?? "");
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function downloadUpdatedExcel() {
    const m = computeMetrics();
    const rows = [
      ["MELATTUR MARATHON 2026 | GROUP FUND", "", "", "", "", "", "", "", ""],
      ["", "", "", "", "", "", "", "", ""],
      ["Entry fee", state.meta.entryFee || 300, "Platform fee", state.meta.platformFee || 28.32, "", "", "", "", ""],
      ["", "", "", "", "", "", "", "", ""],
      ["Team", "Runners", "Free", "Expected fund", "Received fund", "Shortfall", "Platform payable", "Net fund", "Status"],
    ];

    state.teams.forEach((t) => {
      const shortfall = +(t.expected - t.received).toFixed(2);
      const net = +(t.received - t.platformPayable).toFixed(2);
      rows.push([
        t.name,
        t.runners,
        t.free,
        +Number(t.expected).toFixed(2),
        +Number(t.received).toFixed(2),
        shortfall,
        +Number(t.platformPayable).toFixed(2),
        net,
        t.status,
      ]);
    });

    rows.push([
      "TOTAL",
      m.totalRunners,
      m.totalFree,
      +m.totalExpected.toFixed(2),
      +m.teamsReceived.toFixed(2),
      +m.totalShortfall.toFixed(2),
      +m.totalPlatformPayable.toFixed(2),
      +m.totalNetFund.toFixed(2),
      "",
    ]);

    rows.push(["ACCOUNT SETTLEMENT", "", "", "", "", "", "", "", ""]);
    rows.push(["Total received", "", "", +m.totalReceived.toFixed(2), "", "", "", "", ""]);
    state.expenses.forEach((e) => {
      rows.push([e.title, "", "", +Number(e.amount).toFixed(2), "", "", "", "", e.category || ""]);
    });
    rows.push(["Current cash balance", "", "", +m.currentCashBalance.toFixed(2), "", "", "", "", ""]);
    rows.push(["Platform fee payable", "", "", +m.platformDue.toFixed(2), "", "", "", "", state.meta.platformFeePaid ? "Paid" : "Unpaid"]);
    rows.push(["Final balance", "", "", +m.finalBalance.toFixed(2), "", "", "", "", ""]);
    rows.push(["Alanallur pending", "", "", +m.alanallurPending.toFixed(2), "", "", "", "", ""]);
    rows.push(["Balance after Alanallur payment", "", "", +m.balanceAfterAlanallur.toFixed(2), "", "", "", "", ""]);
    if (m.wandoorProjAdd > 0) {
      rows.push(["Projected with Wandoor (32 x 300)", "", "", +m.projectedBalance.toFixed(2), "", "", "", "", ""]);
    }

    const csv = "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Melattur_Marathon_2026_Updated_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Updated Excel (CSV) downloaded!");
  }

  document.getElementById("btnExcel").addEventListener("click", downloadUpdatedExcel);

  function downloadUpdatedPdf() {
    const m = computeMetrics();
    const jspdfNS = window.jspdf;
    if (!jspdfNS || !jspdfNS.jsPDF) {
      window.print();
      return;
    }

    const doc = new jspdfNS.jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const today = new Date().toISOString().slice(0, 10);

    // Header
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, doc.internal.pageSize.getWidth(), 62, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(15);
    doc.setFont("helvetica", "bold");
    doc.text("MELATTUR MARATHON 2026", 32, 28);
    doc.setFontSize(9.5);
    doc.setFont("helvetica", "normal");
    doc.text(`Updated Fund, Expenses & Action Report  |  Generated: ${today}`, 32, 46);

    // 1. Teams Fund Table
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("1. Group Fund Calculation", 32, 84);

    const teamRows = state.teams.map((t) => [
      t.name,
      String(t.runners),
      String(t.free),
      fmt(t.expected),
      fmt(t.received),
      fmt(t.expected - t.received),
      fmt(t.platformPayable),
      fmt(t.received - t.platformPayable),
      t.status,
    ]);
    teamRows.push([
      "TOTAL",
      String(m.totalRunners),
      String(m.totalFree),
      fmt(m.totalExpected),
      fmt(m.teamsReceived),
      fmt(m.totalShortfall),
      fmt(m.totalPlatformPayable),
      fmt(m.totalNetFund),
      "",
    ]);

    doc.autoTable({
      startY: 92,
      margin: { left: 32, right: 32 },
      styles: { fontSize: 7.5, cellPadding: 4 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      head: [["Team", "Run", "Free", "Expected", "Received", "Shortfall", "Platform", "Net Fund", "Status"]],
      body: teamRows,
      didParseCell: (data) => {
        if (data.row.index === teamRows.length - 1) {
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.fillColor = [226, 232, 240];
        }
      },
    });

    // 2. Account Settlement
    let y = doc.lastAutoTable.finalY + 18;
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("2. Account Settlement Summary", 32, y);

    const settleRows = [
      ["Total Received", `Rs. ${fmt(m.totalReceived)}`],
      ["Total Marathon Expenses", `- Rs. ${fmt(m.totalExpenses)}`],
      ["Current Cash Balance", `Rs. ${fmt(m.currentCashBalance)}`],
      [`Platform Fee Payable (${state.meta.platformFeePaid ? "Paid" : "Unpaid"})`, `- Rs. ${fmt(m.platformDue)}`],
      ["Final Net Balance", `Rs. ${fmt(m.finalBalance)}`],
      ["Sanshou Alanallur Pending", `+ Rs. ${fmt(m.alanallurPending)}`],
      ["Balance After Alanallur", `Rs. ${fmt(m.balanceAfterAlanallur)}`],
    ];
    if (m.wandoorProjAdd > 0) {
      settleRows.push(["Projected With Wandoor (32 x 300)", `Rs. ${fmt(m.projectedBalance)}`]);
    }

    doc.autoTable({
      startY: y + 6,
      margin: { left: 32, right: 32 },
      styles: { fontSize: 8.5, cellPadding: 4 },
      headStyles: { fillColor: [37, 99, 235], textColor: 255 },
      head: [["Particulars", "Amount (INR)"]],
      body: settleRows,
    });

    // 3. Marathon Expenses
    y = doc.lastAutoTable.finalY + 18;
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("3. Marathon Expenses", 32, y);

    const expRows = state.expenses.map((e) => [
      e.title,
      e.category || "Other",
      String(e.qty || 1),
      fmt(e.rate ?? e.amount),
      fmt(e.amount),
      e.date || "-",
    ]);
    expRows.push(["TOTAL EXPENSES", "", "", "", fmt(m.totalExpenses), ""]);

    doc.autoTable({
      startY: y + 6,
      margin: { left: 32, right: 32 },
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [225, 29, 72], textColor: 255 },
      head: [["Expense", "Category", "Qty", "Rate", "Total (INR)", "Date"]],
      body: expRows,
      didParseCell: (data) => {
        if (data.row.index === expRows.length - 1) {
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.fillColor = [254, 226, 226];
        }
      },
    });

    // 4. Pending Actions & Corrections
    y = doc.lastAutoTable.finalY + 18;
    if (y > 720) {
      doc.addPage();
      y = 40;
    }
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("4. Pending Actions & Registration Corrections", 32, y);

    const actionRows = [];
    state.teams
      .filter((t) => t.status !== "Received")
      .forEach((t) => {
        actionRows.push(["Team Due", t.name, `Pending: Rs. ${fmt(t.expected - t.received)}`, t.status]);
      });
    state.corrections.forEach((c) => {
      actionRows.push([`Correction #${c.no}`, `${c.registeredName} (${c.ticketId})`, c.correction, c.status]);
    });
    state.customActions.forEach((a) => {
      actionRows.push(["Custom Task", a.title, a.note || "-", a.done ? "Done" : "Pending"]);
    });
    actionRows.push([
      "Wandoor Batch (32)",
      "32 x Rs. 300 = Rs. 9,600",
      `Verified: ${state.wandoorBatch.runners.filter((r) => r.verified).length}/32 | Imported: ${state.wandoorBatch.runners.filter((r) => r.imported).length}/32 (Verify: Mohanadas 21KM, Abid 27, Hadi 8-9Y)`,
      state.meta.wandoorBatchPaid ? "Paid" : "Payment Unconfirmed",
    ]);

    doc.autoTable({
      startY: y + 6,
      margin: { left: 32, right: 32 },
      styles: { fontSize: 7.5, cellPadding: 4 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      head: [["Type", "Item", "Details", "Status"]],
      body: actionRows,
    });

    doc.save(`Melattur_Marathon_2026_Report_${today}.pdf`);
    showToast("Updated PDF report downloaded!");
  }

  document.getElementById("btnPdf").addEventListener("click", downloadUpdatedPdf);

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

  // =========================================================
  // 4-DIGIT PIN LOCK & GEMINI AI CHAT ASSISTANT
  // =========================================================
  const PIN_SESSION_KEY = "mm26_unlocked_pin";
  const pinOverlay = document.getElementById("pinOverlay");
  const pinForm = document.getElementById("pinForm");
  const pinInput = document.getElementById("pinInput");
  const pinError = document.getElementById("pinError");
  const pinSubmitBtn = document.getElementById("pinSubmitBtn");
  const btnLock = document.getElementById("btnLock");

  const aiFab = document.getElementById("aiFab");
  const aiBackdrop = document.getElementById("aiBackdrop");
  const aiClose = document.getElementById("aiClose");
  const aiForm = document.getElementById("aiForm");
  const aiInput = document.getElementById("aiInput");
  const aiSendBtn = document.getElementById("aiSendBtn");
  const aiMessages = document.getElementById("aiMessages");
  const aiChips = document.getElementById("aiChips");
  const aiClearBtn = document.getElementById("aiClearBtn");

  let activePin = sessionStorage.getItem(PIN_SESSION_KEY) || "";
  let chatHistory = loadChatHistory();
  let undoSnapshot = null;
  let cloudSyncTimer = null;

  function loadChatHistory() {
    try {
      const raw = localStorage.getItem(CHAT_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveChatHistory() {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatHistory.slice(-40)));
    } catch {
      // ignore
    }
    scheduleCloudSync();
  }

  function setSyncBadge(text, cls) {
    if (!syncStatus) return;
    syncStatus.textContent = text;
    syncStatus.className = `pill ${cls}`;
  }

  async function syncToCloudNow() {
    if (!activePin || location.protocol === "file:") return;
    try {
      setSyncBadge("☁ Syncing...", "pill-amber");
      const res = await fetch("/api/state", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-app-pin": activePin,
        },
        body: JSON.stringify({ state, chatHistory: chatHistory.slice(-40) }),
      });
      const data = await res.json();
      if (res.ok && data.cloudEnabled) {
        setSyncBadge("☁ Cloud Saved", "pill-emerald");
      } else {
        setSyncBadge("☁ Local Only", "pill-blue");
      }
    } catch {
      setSyncBadge("☁ Offline", "pill-amber");
    }
  }

  function scheduleCloudSync() {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(syncToCloudNow, 500);
  }

  async function loadFromCloud() {
    if (!activePin || location.protocol === "file:") return;
    try {
      const res = await fetch("/api/state", {
        headers: { "x-app-pin": activePin },
      });
      if (!res.ok) return;
      const json = await res.json();
      if (!json.cloudEnabled) {
        setSyncBadge("☁ Local Only", "pill-blue");
        return;
      }
      setSyncBadge("☁ Cloud Synced", "pill-emerald");
      if (json.data && json.data.state && Array.isArray(json.data.state.teams)) {
        state = json.data.state;
        const migrated = migrateState(state);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        renderAll();
        if (migrated) scheduleCloudSync();
      }
      if (json.data && Array.isArray(json.data.chatHistory) && json.data.chatHistory.length > 0) {
        chatHistory = json.data.chatHistory;
        localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatHistory));
        renderChatHistory();
      }
    } catch {
      // keep local
    }
  }

  function renderChatHistory() {
    const welcomeHtml = `
      <div class="ai-msg assistant">
        <div class="ai-bubble">
          ഹലോ! ഞാൻ <strong>Melattur Marathon 2026 ChatGPT Assistant</strong> ആണ്.<br />
          നിങ്ങൾക്ക് ChatGPT പോലെ ഇവിടെ ടൈപ്പ് ചെയ്താൽ ഫണ്ട്, റണ്ണേഴ്‌സ്, ചെലവുകൾ, തിരുത്തലുകൾ എന്നിവ <strong>automatic ആയി അപ്ഡേറ്റ് &amp; സേവ്</strong> ആകും:<br />
          • <em>"Individual registration-ൽ 2 പേരെ ആഡ് ചെയ്യ്: Rahul (10KM, L), Ameen (5KM, M), paid ആണ്"</em><br />
          • <em>"Alanallur full paid akk"</em><br />
          • <em>"Waterinu 450 expense add cheyy"</em><br />
          • <em>"Ippo ethra cash balance und?"</em>
        </div>
      </div>
    `;
    aiMessages.innerHTML = welcomeHtml;
    chatHistory.forEach((m) => {
      appendChatMessage(m.role, m.text, m.appliedCount || 0, true);
    });
  }

  function initPinLock() {
    if (activePin) {
      pinOverlay.hidden = true;
      loadFromCloud();
    } else {
      pinOverlay.hidden = false;
    }
  }

  pinForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const entered = pinInput.value.trim();
    if (!entered) return;
    pinError.textContent = "";
    pinSubmitBtn.disabled = true;
    pinSubmitBtn.textContent = "Checking...";

    try {
      if (location.protocol === "file:") {
        if (entered === "2026") {
          activePin = entered;
          sessionStorage.setItem(PIN_SESSION_KEY, entered);
          pinOverlay.hidden = true;
          pinInput.value = "";
        } else {
          pinError.textContent = "Incorrect PIN (local default: 2026)";
        }
        return;
      }

      const res = await fetch("/api/verify-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: entered }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        pinError.textContent = data.error || "Incorrect PIN";
        return;
      }
      activePin = entered;
      sessionStorage.setItem(PIN_SESSION_KEY, entered);
      pinOverlay.hidden = true;
      pinInput.value = "";
      loadFromCloud();
      if (data.usingDefaultPin) {
        showToast("Unlocked (Set APP_PIN in Vercel for custom PIN)");
      }
    } catch {
      pinError.textContent = "Could not verify PIN. Check connection.";
    } finally {
      pinSubmitBtn.disabled = false;
      pinSubmitBtn.textContent = "Unlock / തുറക്കുക";
    }
  });

  btnLock.addEventListener("click", () => {
    activePin = "";
    sessionStorage.removeItem(PIN_SESSION_KEY);
    pinOverlay.hidden = false;
    pinInput.focus();
  });

  // AI Drawer open/close
  aiFab.addEventListener("click", () => {
    aiBackdrop.hidden = false;
    aiInput.focus();
  });
  aiClose.addEventListener("click", () => {
    aiBackdrop.hidden = true;
  });
  const aiBackBtn = document.getElementById("aiBackBtn");
  if (aiBackBtn) {
    aiBackBtn.addEventListener("click", () => {
      aiBackdrop.hidden = true;
    });
  }
  aiBackdrop.addEventListener("click", (e) => {
    if (e.target === aiBackdrop) aiBackdrop.hidden = true;
  });

  if (aiClearBtn) {
    aiClearBtn.addEventListener("click", () => {
      if (!confirm("Clear AI chat history?")) return;
      chatHistory = [];
      saveChatHistory();
      renderChatHistory();
      showToast("Chat history cleared");
    });
  }

  aiChips.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-prompt]");
    if (!chip) return;
    aiInput.value = chip.dataset.prompt;
    aiForm.requestSubmit();
  });

  function buildAiContext() {
    const m = computeMetrics();
    return {
      metrics: m,
      meta: state.meta,
      teams: state.teams.map((t) => ({
        name: t.name,
        runners: t.runners,
        free: t.free,
        expected: t.expected,
        received: t.received,
        platformPayable: t.platformPayable,
        status: t.status,
      })),
      expenses: state.expenses.map((e) => ({
        title: e.title,
        category: e.category,
        qty: e.qty,
        rate: e.rate,
        amount: e.amount,
      })),
      corrections: state.corrections.map((c) => ({
        no: c.no,
        registeredName: c.registeredName,
        correction: c.correction,
        status: c.status,
      })),
      customActions: state.customActions,
      addedRunners: state.addedRunners,
      wandoorBatch: {
        count: state.wandoorBatch.runners.length,
        amount: state.wandoorBatch.runners.length * state.wandoorBatch.feePerRunner,
        paid: state.meta.wandoorBatchPaid,
        runners: state.wandoorBatch.runners.map((r) => ({
          sourceNo: r.sourceNo,
          name: r.name,
          race: r.race,
          jersey: r.jersey,
          phone: r.phone,
          verified: r.verified,
          imported: r.imported,
          flagged: r.flagged,
          flagNote: r.flagNote,
        })),
      },
    };
  }

  function localFallbackReply(msg) {
    const q = msg.toLowerCase();
    const m = computeMetrics();
    const dueTeams = state.teams.filter((t) => t.status !== "Received");

    if (q.includes("due") || q.includes("shortfall") || q.includes("pending team") || q.includes("alanallur") || q.includes("sunrise")) {
      if (dueTeams.length === 0) return "എല്ലാ ടീമുകളും മുഴുവൻ തുകയും അടച്ചിട്ടുണ്ട് (0 team dues).";
      const lines = dueTeams.map(
        (t) => `• ${t.name}: ₹${fmt(t.expected - t.received)} (${t.status})${t.note ? " — " + t.note : ""}`
      );
      return `ഇനി ലഭിക്കാനുള്ള ${dueTeams.length} ടീം ഡ്യൂസ് ഇവയാണ്:\n${lines.join("\n")}`;
    }

    if (q.includes("platform")) {
      return `ഇപ്പോൾ നൽകാനുള്ള Platform Fee: ₹${fmt(m.platformDue)} (${state.meta.platformFeePaid ? "Paid" : "Unpaid"}).\nTotal Platform Payable (196 runners): ₹${fmt(m.totalPlatformPayable)}.`;
    }

    if (q.includes("cash") || q.includes("balance") || q.includes("kayyil") || q.includes("ethra")) {
      return `• Total Received: ₹${fmt(m.totalReceived)}\n• Total Expenses: ₹${fmt(m.totalExpenses)}\n• Current Cash Balance: ₹${fmt(m.currentCashBalance)}\n• Platform Fee Due: ₹${fmt(m.platformDue)}\n• Final Net Balance: ₹${fmt(m.finalBalance)}\n• Balance after Alanallur: ₹${fmt(m.balanceAfterAlanallur)}`;
    }

    if (q.includes("expense") || q.includes("chelav") || q.includes("mash") || q.includes("medal")) {
      const lines = state.expenses.map((e) => `• ${e.title}: ₹${fmt(e.amount)} (${e.category})`);
      return `ആകെ ചെലവ്: ₹${fmt(m.totalExpenses)}\n${lines.join("\n")}`;
    }

    if (q.includes("correction") || q.includes("thiruth") || q.includes("action") || q.includes("pending")) {
      const pendCorr = state.corrections.filter((c) => c.status !== "Done");
      return `• Team Dues: ${m.pendingTeamCount} teams\n• PDF Corrections Pending: ${pendCorr.length}/5\n• Custom Tasks Pending: ${m.pendingCustomActions}\n• Wandoor Runners Pending Import: ${m.unimportedWandoor}/32 (3 flagged to verify)`;
    }

    const matchedTeam = state.teams.find((t) => q.includes(t.name.toLowerCase().split(" ")[0]));
    if (matchedTeam) {
      return `${matchedTeam.name}: ${matchedTeam.runners} runners, Expected ₹${fmt(matchedTeam.expected)}, Received ₹${fmt(matchedTeam.received)}, Shortfall ₹${fmt(matchedTeam.expected - matchedTeam.received)}, Status: ${matchedTeam.status}.`;
    }

    const matchedRunner = state.wandoorBatch.runners.find((r) => q.includes(r.name.toLowerCase().split(" ")[0]));
    if (matchedRunner) {
      return `Wandoor Row #${matchedRunner.sourceNo}: ${matchedRunner.name} | Race: ${matchedRunner.race} | Jersey: ${matchedRunner.jersey} | Phone: ${matchedRunner.phone} | Verified: ${matchedRunner.verified ? "Yes" : "No"}`;
    }

    return null;
  }

  function applyAiActions(actions) {
    if (!Array.isArray(actions) || actions.length === 0) return 0;
    undoSnapshot = JSON.stringify(state);
    let applied = 0;

    actions.forEach((act) => {
      if (!act || !act.type) return;

      if (act.type === "update_team") {
        const q = String(act.teamName || "").toLowerCase();
        const team = state.teams.find((t) => t.name.toLowerCase().includes(q));
        if (team) {
          if (typeof act.runners === "number") team.runners = act.runners;
          if (typeof act.free === "number") team.free = act.free;
          if (typeof act.runners === "number" || typeof act.free === "number") {
            const paid = Math.max(0, team.runners - team.free);
            team.expected = +(paid * ((team.entryPerPerson ?? 300) + (team.platformPerPerson ?? 28.32))).toFixed(2);
            team.platformPayable = +(team.runners * (team.platformPerPerson ?? 28.32)).toFixed(2);
          }
          if (typeof act.received === "number") team.received = act.received;
          if (typeof act.addReceived === "number") team.received = +(team.received + act.addReceived).toFixed(2);
          if (act.status) team.status = act.status;
          if (typeof act.note === "string") team.note = act.note;
          applied += 1;
        }
      } else if (act.type === "add_team") {
        const runners = Number(act.runners) || 1;
        const free = Number(act.free) || 0;
        const entry = Number(act.entryPerPerson) || 300;
        const plat = act.platformPerPerson !== undefined ? Number(act.platformPerPerson) : 28.32;
        const paid = Math.max(0, runners - free);
        state.teams.push({
          id: "team-" + Date.now() + "-" + applied,
          name: String(act.name || "New Team"),
          runners,
          free,
          entryPerPerson: entry,
          platformPerPerson: plat,
          expected: +(paid * (entry + plat)).toFixed(2),
          received: Number(act.received) || 0,
          platformPayable: +(runners * plat).toFixed(2),
          status: act.status || "Pending",
          note: act.note || "",
        });
        applied += 1;
      } else if (act.type === "add_expense") {
        const qty = Number(act.qty) || 1;
        const amount = Number(act.amount) || (qty * (Number(act.rate) || 0));
        const rate = Number(act.rate) || (qty > 0 ? +(amount / qty).toFixed(2) : amount);
        if (amount > 0) {
          state.expenses.push({
            id: "exp-" + Date.now() + "-" + applied,
            title: String(act.title || "Expense"),
            titleMl: String(act.titleMl || ""),
            category: act.category || "Other",
            qty,
            rate,
            amount,
            date: new Date().toISOString().slice(0, 10),
            note: act.note || "",
          });
          applied += 1;
        }
      } else if (act.type === "delete_expense") {
        const q = String(act.title || "").toLowerCase();
        const before = state.expenses.length;
        state.expenses = state.expenses.filter((e) => !e.title.toLowerCase().includes(q));
        if (state.expenses.length !== before) applied += 1;
      } else if (act.type === "toggle_correction") {
        const corr = state.corrections.find(
          (c) =>
            (act.no && c.no === Number(act.no)) ||
            (act.name && c.registeredName.toLowerCase().includes(String(act.name).toLowerCase())) ||
            (act.name && c.correction.toLowerCase().includes(String(act.name).toLowerCase()))
        );
        if (corr) {
          corr.status = act.status === "Pending" ? "Pending" : "Done";
          applied += 1;
        }
      } else if (act.type === "add_action") {
        if (act.title) {
          state.customActions.push({
            id: "act-" + Date.now() + "-" + applied,
            title: String(act.title),
            note: String(act.note || ""),
            done: false,
          });
          applied += 1;
        }
      } else if (act.type === "toggle_action") {
        const q = String(act.title || "").toLowerCase();
        const item = state.customActions.find((a) => a.title.toLowerCase().includes(q));
        if (item) {
          item.done = typeof act.done === "boolean" ? act.done : !item.done;
          applied += 1;
        }
      } else if (act.type === "verify_wandoor_runner") {
        const q = String(act.name || "").toLowerCase();
        const runner = state.wandoorBatch.runners.find((r) => r.name.toLowerCase().includes(q));
        if (runner) {
          if (typeof act.verified === "boolean") runner.verified = act.verified;
          if (typeof act.imported === "boolean") runner.imported = act.imported;
          if (act.race) runner.race = act.race;
          if (act.jersey) runner.jersey = act.jersey;
          if (runner.verified) runner.flagged = false;
          applied += 1;
        }
      } else if (act.type === "set_wandoor_paid") {
        state.meta.wandoorBatchPaid = Boolean(act.paid);
        applied += 1;
      } else if (act.type === "set_platform_paid") {
        state.meta.platformFeePaid = Boolean(act.paid);
        applied += 1;
      } else if (act.type === "export_excel") {
        downloadUpdatedExcel();
        applied += 1;
      } else if (act.type === "export_pdf") {
        downloadUpdatedPdf();
        applied += 1;
      } else if (act.type === "add_runner") {
        addRunnerRecord(act);
        applied += 1;
      } else if (act.type === "delete_runner") {
        const q = String(act.name || "").toLowerCase();
        const idx = state.addedRunners.findIndex((r) => r.name.toLowerCase().includes(q));
        if (idx !== -1) {
          const rem = state.addedRunners[idx];
          state.addedRunners.splice(idx, 1);
          const team = state.teams.find((t) => t.name === rem.teamName);
          if (team && team.runners > 0) {
            team.runners = Math.max(0, team.runners - 1);
            const entry = team.entryPerPerson ?? 300;
            const plat = team.platformPerPerson ?? 28.32;
            const paidRunners = Math.max(0, team.runners - team.free);
            team.expected = +(paidRunners * (entry + plat)).toFixed(2);
            team.platformPayable = +(team.runners * plat).toFixed(2);
            if (rem.paid) {
              team.received = Math.max(0, +(team.received - (Number(rem.amount) || (entry + plat))).toFixed(2));
            }
            team.status = team.expected - team.received <= 0.5 ? "Received" : team.received > 0 ? "Verify shortfall" : "Pending";
          }
          applied += 1;
        }
      }
    });

    if (applied > 0) {
      saveState();
      renderAll();
    }
    return applied;
  }

  function appendChatMessage(role, text, appliedCount = 0, skipSave = false) {
    const wrap = document.createElement("div");
    wrap.className = `ai-msg ${role}`;
    const bubble = document.createElement("div");
    bubble.className = "ai-bubble";
    bubble.textContent = text;
    wrap.appendChild(bubble);

    if (role === "assistant" && appliedCount > 0) {
      const bar = document.createElement("div");
      bar.className = "ai-applied-bar";
      const appliedSpan = document.createElement("span");
      appliedSpan.className = "pill pill-emerald";
      appliedSpan.textContent = `✓ Applied ${appliedCount} update${appliedCount > 1 ? "s" : ""}`;
      bar.appendChild(appliedSpan);

      if (!skipSave) {
        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "btn btn-outline btn-sm";
        undoBtn.textContent = "↺ Undo";
        undoBtn.onclick = () => {
          if (!undoSnapshot) return;
          state = JSON.parse(undoSnapshot);
          undoSnapshot = null;
          saveState();
          renderAll();
          undoBtn.disabled = true;
          undoBtn.textContent = "Undone";
          showToast("Last AI change undone");
        };
        bar.appendChild(undoBtn);
      }
      wrap.appendChild(bar);
    }

    aiMessages.appendChild(wrap);
    aiMessages.scrollTop = aiMessages.scrollHeight;
    return wrap;
  }

  aiForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = aiInput.value.trim();
    if (!msg) return;

    appendChatMessage("user", msg);
    aiInput.value = "";
    aiSendBtn.disabled = true;
    aiSendBtn.textContent = "...";

    const typingEl = appendChatMessage("assistant", "Thinking...");

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: activePin || "2026",
          message: msg,
          history: chatHistory.slice(-10),
          context: buildAiContext(),
        }),
      });
      const data = await res.json();
      typingEl.remove();

      if (!res.ok) {
        const fallback = localFallbackReply(msg);
        if (fallback) {
          appendChatMessage("assistant", fallback);
          chatHistory.push({ role: "user", text: msg }, { role: "assistant", text: fallback, appliedCount: 0 });
          saveChatHistory();
        } else {
          appendChatMessage("assistant", `⚠ ${data.error || "AI request failed"}`);
        }
        return;
      }

      const appliedCount = applyAiActions(data.actions);
      const replyText = data.reply || "Done!";
      appendChatMessage("assistant", replyText, appliedCount);
      chatHistory.push({ role: "user", text: msg }, { role: "assistant", text: replyText, appliedCount });
      if (chatHistory.length > 40) chatHistory = chatHistory.slice(-40);
      saveChatHistory();
    } catch {
      typingEl.remove();
      appendChatMessage("assistant", "⚠ Network error. Make sure you are on the deployed Vercel URL.");
    } finally {
      aiSendBtn.disabled = false;
      aiSendBtn.textContent = "Send";
    }
  });

  renderChatHistory();
  initPinLock();
})();
