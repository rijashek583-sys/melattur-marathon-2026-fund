(function () {
  const F = window.MarathonFinance;
  const CHAT_KEY = "mm26_pro_chat_v1";

  let csrfToken = "";
  let role = "viewer";
  let storageMode = "—";
  let ledger = null;
  let dashboard = null;
  let chatHistory = loadLocalChat();
  let activeSection = "overview";

  const appLayout = document.getElementById("appLayout");
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebarBackdrop");
  const btnCollapseSidebar = document.getElementById("btnCollapseSidebar");
  const btnMobileMenu = document.getElementById("btnMobileMenu");
  const pageTitle = document.getElementById("pageTitle");
  const headerSyncPill = document.getElementById("headerSyncPill");
  const headerRolePill = document.getElementById("headerRolePill");
  const sidebarRoleChip = document.getElementById("sidebarRoleChip");
  const sidebarStorageChip = document.getElementById("sidebarStorageChip");
  const navBadgeReg = document.getElementById("navBadgeReg");
  const navBadgeAct = document.getElementById("navBadgeAct");

  const authOverlay = document.getElementById("authOverlay");
  const authForm = document.getElementById("authForm");
  const authRoleSelect = document.getElementById("authRoleSelect");
  const authInput = document.getElementById("authInput");
  const authError = document.getElementById("authError");
  const authSubmitBtn = document.getElementById("authSubmitBtn");
  const btnSignOut = document.getElementById("btnSignOut");

  const modalBackdrop = document.getElementById("modalBackdrop");
  const modalTitle = document.getElementById("modalTitle");
  const modalForm = document.getElementById("modalForm");
  const modalClose = document.getElementById("modalClose");
  const toastEl = document.getElementById("toast");

  function esc(s) {
    return String(s ?? "")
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

  function loadLocalChat() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CHAT_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLocalChat() {
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify(chatHistory.slice(-40)));
    } catch {
      // ignore
    }
  }

  function getCsrfFromCookie() {
    const match = document.cookie.match(/(?:^|;\s*)mm26_csrf=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : csrfToken;
  }

  async function apiFetch(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    if (method !== "GET" && method !== "HEAD") {
      const csrf = getCsrfFromCookie();
      if (csrf) headers["X-CSRF-Token"] = csrf;
    }
    const res = await fetch(url, { ...options, headers, credentials: "same-origin" });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      authOverlay.hidden = false;
      throw new Error(data.error || "Session expired. Please sign in.");
    }
    if (res.status === 409 && url === "/api/ledger") {
      await loadLedgerFromServer();
      throw new Error(data.error || "Concurrent update detected. Reloaded latest data.");
    }
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  async function mutateLedger(payload) {
    if (role !== "admin") {
      showToast("Read-only Viewer mode cannot modify records.");
      return null;
    }
    headerSyncPill.textContent = "Saving...";
    try {
      const data = await apiFetch("/api/ledger", {
        method: "POST",
        body: JSON.stringify({ ...payload, expectedVersion: ledger?.version }),
      });
      ledger = data.ledger;
      dashboard = data.dashboard;
      headerSyncPill.textContent = "Synced";
      renderAll();
      return data;
    } catch (err) {
      headerSyncPill.textContent = "Error";
      showToast(err.message);
      throw err;
    }
  }

  async function loadLedgerFromServer() {
    if (role === "volunteer" || role === "tracker") {
      applyRoleUI();
      headerSyncPill.textContent = "Synced";
      switchSection(role === "tracker" ? "race-tracking" : "race-directory");
      if (window.MarathonRaceUI) await window.MarathonRaceUI.load();
      if (window.MarathonTrackUI) await window.MarathonTrackUI.load();
      return;
    }
    headerSyncPill.textContent = "Loading...";
    const data = await apiFetch("/api/ledger");
    ledger = data.ledger;
    dashboard = data.dashboard;
    role = data.role || role;
    storageMode = data.storageMode || "unknown";
    applyRoleUI();
    headerSyncPill.textContent = "Synced";
    renderAll();
    if (window.MarathonRaceUI) await window.MarathonRaceUI.load();
    if (window.MarathonTrackUI) await window.MarathonTrackUI.load();
  }

  function applyRoleUI() {
    const isAdmin = role === "admin";
    const isVolunteer = role === "volunteer";
    const isTracker = role === "tracker";
    appLayout.classList.toggle("viewer-mode", role === "viewer");
    appLayout.classList.toggle("volunteer-mode", isVolunteer);
    appLayout.classList.toggle("tracker-mode", isTracker);
    headerRolePill.textContent = isAdmin ? "Admin" : isVolunteer ? "Volunteer" : isTracker ? "Race Tracker" : "Viewer (Read-Only)";
    sidebarRoleChip.textContent = `Role: ${isAdmin ? "Admin" : isVolunteer ? "Volunteer" : isTracker ? "Race Tracker" : "Read-Only Viewer"}`;
    sidebarStorageChip.textContent = `Storage: ${storageMode}`;
  }

  async function signOut() {
    csrfToken = "";
    try {
      await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "logout" }),
      });
    } catch {
      // ignore
    }
    authOverlay.hidden = false;
    authInput.value = "";
    authError.textContent = "";
  }

  btnSignOut.addEventListener("click", signOut);

  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const cred = authInput.value.trim();
    if (!cred) return;
    authError.textContent = "";
    authSubmitBtn.disabled = true;
    authSubmitBtn.textContent = "Signing in...";

    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ credential: cred, expectedRole: authRoleSelect?.value || "" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        authError.textContent = data.error || "Invalid passcode";
        return;
      }
      csrfToken = data.csrfToken || "";
      role = data.role;
      storageMode = data.storageMode || "unknown";
      authOverlay.hidden = true;
      await loadLedgerFromServer();
    } catch {
      authError.textContent = "Network error while signing in.";
    } finally {
      authSubmitBtn.disabled = false;
      authSubmitBtn.textContent = "Sign In";
    }
  });

  // Navigation & Sidebar
  const SECTION_TITLES = {
    overview: "Overview",
    registrations: "Registrations",
    transactions: "Transactions",
    expenses: "Expenses",
    settlement: "Platform Settlement",
    actions: "Pending Actions",
    reports: "Reports",
    settings: "Settings",
    "race-directory": "Runner Directory",
    "race-tracking": "Live Race Tracking",
  };

  function switchSection(sec) {
    activeSection = sec;
    pageTitle.textContent = SECTION_TITLES[sec] || "Dashboard";
    document.querySelectorAll(".section").forEach((el) => {
      el.classList.toggle("active", el.id === `sec-${sec}`);
    });
    document.querySelectorAll(".nav-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.section === sec);
    });
    sidebar.classList.remove("open");
    sidebarBackdrop.hidden = true;
    if (window.MarathonTrackUI) window.MarathonTrackUI.onSectionChange(sec);
  }

  document.getElementById("sideNav").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-section]");
    if (btn) switchSection(btn.dataset.section);
  });

  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-goto]");
    if (go) switchSection(go.dataset.goto);
  });

  btnCollapseSidebar.addEventListener("click", () => {
    appLayout.classList.toggle("collapsed");
  });

  btnMobileMenu.addEventListener("click", () => {
    sidebar.classList.add("open");
    sidebarBackdrop.hidden = false;
  });

  sidebarBackdrop.addEventListener("click", () => {
    sidebar.classList.remove("open");
    sidebarBackdrop.hidden = true;
  });

  // Render All Sections
  function renderAll() {
    if (!ledger || !dashboard) return;
    const d = dashboard;

    navBadgeReg.textContent = d.pendingTeamsCount;
    navBadgeReg.style.display = d.pendingTeamsCount > 0 ? "inline-flex" : "none";
    navBadgeAct.textContent = d.openActionsCount;
    navBadgeAct.style.display = d.openActionsCount > 0 ? "inline-flex" : "none";

    renderOverview(d);
    renderRegistrations(d);
    renderTransactions();
    renderExpenses(d);
    renderSettlement(d);
    renderActions();
    renderSettings();
    renderChatHistory();
  }

  function paymentPill(status) {
    if (status === "Received") return `<span class="pill pill-green">Received</span>`;
    if (status === "Excess Received") return `<span class="pill pill-orange">Excess</span>`;
    if (status === "Verify Difference") return `<span class="pill pill-amber">Verify Diff</span>`;
    return `<span class="pill pill-red">${esc(status)}</span>`;
  }

  function entryPill(status) {
    return status === "Entered"
      ? `<span class="pill pill-green">Entered</span>`
      : `<span class="pill pill-amber">${esc(status)}</span>`;
  }

  function classifyPending(t) {
    if (t.paymentStatus === "Unconfirmed") return "Unconfirmed Payment";
    if (t.pendingPaise > 5000) return "Confirmed Pending";
    if (t.pendingPaise > 0) return "Minor Reconciliation Diff";
    if (t.excessPaise > 0) return "Excess Received";
    return "Settled";
  }

  function renderOverview(d) {
    document.getElementById("overviewKpiGrid").innerHTML = `
      <div class="kpi accent-green"><div class="kpi-label">Total Fund Received</div><div class="kpi-val">${F.formatINR(d.totalReceivedPaise)}</div><div class="kpi-sub">Expected: ${F.formatINR(d.totalExpectedPaise)}</div></div>
      <div class="kpi accent-red"><div class="kpi-label">Total Expenses</div><div class="kpi-val">${F.formatINR(d.totalExpensesPaise)}</div><div class="kpi-sub">${ledger.expenses.filter((e) => !e.voided).length} active expenses</div></div>
      <div class="kpi accent-navy"><div class="kpi-label">Current Cash Balance</div><div class="kpi-val">${F.formatINR(d.currentCashBalancePaise)}</div><div class="kpi-sub">Received − Expenses − Settled</div></div>
      <div class="kpi accent-orange"><div class="kpi-label">Net Available Fund</div><div class="kpi-val">${F.formatINR(d.netAvailableFundPaise)}</div><div class="kpi-sub">After remaining platform fee</div></div>
      <div class="kpi"><div class="kpi-label">Total Platform Fee</div><div class="kpi-val">${F.formatINR(d.totalPlatformFeePaise)}</div><div class="kpi-sub">${d.platformOnlineParticipants} online + ${d.manualPlatformParticipants} manual • ${d.platformExemptedCount} exempt</div></div>
      <div class="kpi"><div class="kpi-label">Platform Fee Paid</div><div class="kpi-val">${F.formatINR(d.platformPaidPaise)}</div><div class="kpi-sub">Remaining: ${F.formatINR(d.remainingPlatformFeePaise)}</div></div>
      <div class="kpi accent-red"><div class="kpi-label">Pending Collections</div><div class="kpi-val">${F.formatINR(d.totalPendingCollectionsPaise)}</div><div class="kpi-sub">Excess (un-offset): ${F.formatINR(d.totalExcessPaise)}</div></div>
      <div class="kpi"><div class="kpi-label">Participants</div><div class="kpi-val">${d.totalParticipants}</div><div class="kpi-sub">Platform Online: ${d.platformOnlineParticipants} • Manual Platform: ${d.manualPlatformParticipants} • Offline: ${d.offlineParticipants}</div></div>
    `;

    const pendingTeams = d.teamRows.filter((t) => t.pendingPaise > 0 || t.excessPaise > 0);
    document.getElementById("overviewPendingList").innerHTML = pendingTeams.length
      ? pendingTeams
          .map(
            (t) => `
        <div class="list-row">
          <div>
            <div class="list-row-title">${esc(t.name)} <span class="pill" style="margin-left:6px;">${classifyPending(t)}</span></div>
            <div class="list-row-sub">${t.pendingPaise > 0 ? `Amount: ${F.formatINR(t.pendingPaise)}` : `Excess: ${F.formatINR(t.excessPaise)}`} ${t.note ? `• ${esc(t.note)}` : ""}</div>
          </div>
          ${paymentPill(t.paymentStatus)}
        </div>
      `
          )
          .join("")
      : `<p class="muted">No pending collections or variances.</p>`;

    const recentTx = ledger.transactions.slice(0, 6);
    document.getElementById("overviewRecentTx").innerHTML = recentTx
      .map(
        (tx) => `
      <div class="list-row">
        <div>
          <div class="list-row-title">${esc(tx.description)}</div>
          <div class="list-row-sub">${esc(tx.reference)} • ${esc(tx.type)} ${tx.date ? `• ${esc(tx.date)}` : ""}</div>
        </div>
        <strong style="color:${tx.type === "expense" || tx.type === "platform_settlement" || tx.type === "refund" ? "var(--red)" : "var(--green)"}">${F.formatINR(tx.amountPaise)}</strong>
      </div>
    `
      )
      .join("");
  }

  function renderRegistrations(d) {
    const q = document.getElementById("regSearch").value.trim().toLowerCase();
    const f = document.getElementById("regFilter").value;

    const rows = d.teamRows.filter((t) => {
      const matchQ = !q || t.name.toLowerCase().includes(q) || (t.note || "").toLowerCase().includes(q);
      let matchF = true;
      if (f === "pending") matchF = t.pendingPaise > 0;
      else if (f === "excess") matchF = t.excessPaise > 0;
      else if (f === "offline") matchF = t.isOffline;
      else if (f === "received") matchF = t.pendingPaise === 0 && t.excessPaise === 0;
      return matchQ && matchF;
    });

    document.getElementById("regTableBody").innerHTML = rows
      .map(
        (t) => `
      <tr>
        <td><strong>${esc(t.name)}</strong>${t.note ? `<div class="muted" style="font-size:0.72rem;">${esc(t.note)}</div>` : ""}</td>
        <td class="num">${t.runners}</td>
        <td class="num">${t.freeRunners}</td>
        <td class="num">${t.paidRunners}</td>
        <td class="num">${F.formatINR(t.expectedPaise)}</td>
        <td class="num"><strong>${F.formatINR(t.receivedPaise)}</strong></td>
        <td class="num" style="color:${t.pendingPaise > 0 ? "var(--red)" : "inherit"}">${F.formatINR(t.pendingPaise)}</td>
        <td class="num" style="color:${t.excessPaise > 0 ? "var(--orange)" : "inherit"}">${F.formatINR(t.excessPaise)}</td>
        <td class="num">${F.formatINR(t.platformFeePaise)}</td>
        <td class="num">${F.formatINR(t.netMarathonSharePaise)}</td>
        <td>${paymentPill(t.paymentStatus)}</td>
        <td>${entryPill(t.websiteStatus)}</td>
        <td class="admin-only">
          <div style="display:flex;gap:4px;">
            <button type="button" class="btn btn-outline btn-sm" data-pay-team="${t.id}">+ Pay</button>
            <button type="button" class="btn btn-outline btn-sm" data-edit-team="${t.id}">Edit</button>
          </div>
        </td>
      </tr>
    `
      )
      .join("");

    document.getElementById("regTableFoot").innerHTML = `
      <tr>
        <td>TOTAL (${d.teamRows.length} Teams)</td>
        <td class="num">${d.totalParticipants}</td>
        <td class="num">${d.teamRows.reduce((s, r) => s + r.freeRunners, 0)}</td>
        <td class="num">${d.teamRows.reduce((s, r) => s + r.paidRunners, 0)}</td>
        <td class="num">${F.formatINR(d.totalExpectedPaise)}</td>
        <td class="num">${F.formatINR(d.totalReceivedPaise)}</td>
        <td class="num">${F.formatINR(d.totalPendingCollectionsPaise)}</td>
        <td class="num">${F.formatINR(d.totalExcessPaise)}</td>
        <td class="num">${F.formatINR(d.totalPlatformFeePaise)}</td>
        <td class="num">${F.formatINR(d.totalReceivedPaise - d.totalPlatformFeePaise)}</td>
        <td colspan="3"></td>
      </tr>
    `;

    document.getElementById("regMobileList").innerHTML = rows
      .map(
        (t) => `
      <div class="card">
        <div class="card-head">
          <div>
            <strong>${esc(t.name)}</strong>
            <div class="muted">${t.runners} runners (${t.freeRunners} free) • ${t.isOffline ? "Offline" : "Online"}</div>
          </div>
          ${paymentPill(t.paymentStatus)}
        </div>
        <div class="field-grid-2" style="font-size:0.8rem;">
          <div>Expected: <strong>${F.formatINR(t.expectedPaise)}</strong></div>
          <div>Received: <strong>${F.formatINR(t.receivedPaise)}</strong></div>
          <div>Pending: <strong style="color:${t.pendingPaise > 0 ? "var(--red)" : "inherit"}">${F.formatINR(t.pendingPaise)}</strong></div>
          <div>Platform: <strong>${F.formatINR(t.platformFeePaise)}</strong></div>
        </div>
        <div class="admin-only" style="margin-top:10px;display:flex;gap:8px;">
          <button type="button" class="btn btn-primary btn-sm" data-pay-team="${t.id}">+ Record Payment</button>
          <button type="button" class="btn btn-outline btn-sm" data-edit-team="${t.id}">Edit</button>
        </div>
      </div>
    `
      )
      .join("");

    document.getElementById("addedRunnersCount").textContent = `${ledger.addedRunners.length}`;
    document.getElementById("addedRunnersList").innerHTML = ledger.addedRunners.length
      ? ledger.addedRunners
          .map(
            (r) => `
        <div class="list-row">
          <div>
            <div class="list-row-title">${esc(r.name)}</div>
            <div class="list-row-sub">${esc(r.teamName)} ${r.race ? `• ${esc(r.race)}` : ""} ${r.jersey ? `• ${esc(r.jersey)}` : ""}</div>
          </div>
          <span class="pill ${r.paid ? "pill-green" : "pill-amber"}">${r.paid ? "Paid" : "Pending"}</span>
        </div>
      `
          )
          .join("")
      : `<p class="muted">No additional individual runners added.</p>`;

    const wq = document.getElementById("wandoorSearch").value.trim().toLowerCase();
    const wList = ledger.wandoorRoster.filter(
      (r) => !wq || r.name.toLowerCase().includes(wq) || (r.phone || "").includes(wq)
    );
    document.getElementById("wandoorRosterList").innerHTML = wList
      .map(
        (r) => `
      <div class="list-row">
        <div>
          <div class="list-row-title">#${esc(r.sourceNo)} ${esc(r.name)}</div>
          <div class="list-row-sub">${esc(r.race)} • Jersey: ${esc(r.jersey)} • ${esc(r.phone)}</div>
        </div>
        ${r.flagged ? `<span class="pill pill-amber">${esc(r.flagNote)}</span>` : `<span class="pill">${r.verified ? "Verified" : "Pending"}</span>`}
      </div>
    `
      )
      .join("");
  }

  function renderTransactions() {
    const q = document.getElementById("txSearch").value.trim().toLowerCase();
    const typeF = document.getElementById("txTypeFilter").value;

    const txns = ledger.transactions.filter((tx) => {
      const matchType = typeF === "all" || tx.type === typeF;
      const matchQ =
        !q ||
        (tx.reference || "").toLowerCase().includes(q) ||
        (tx.description || "").toLowerCase().includes(q) ||
        (tx.paymentMethod || "").toLowerCase().includes(q);
      return matchType && matchQ;
    });

    document.getElementById("txTableBody").innerHTML = txns
      .map(
        (tx) => `
      <tr style="${tx.voided ? "opacity:0.5;text-decoration:line-through;" : ""}">
        <td><code>${esc(tx.reference)}</code></td>
        <td><span class="pill">${esc(tx.type)}</span></td>
        <td>${esc(tx.description)}</td>
        <td>${esc(tx.paymentMethod || "—")}</td>
        <td>${esc(tx.date || "—")}</td>
        <td class="num"><strong>${F.formatINR(tx.amountPaise)}</strong></td>
        <td>${tx.voided ? `<span class="pill pill-red">Voided</span>` : `<span class="pill pill-green">Posted</span>`}</td>
        <td class="admin-only">
          ${!tx.voided ? `<button type="button" class="btn btn-outline btn-sm" data-void-tx="${tx.id}">Void</button>` : ""}
        </td>
      </tr>
    `
      )
      .join("");

    document.getElementById("txMobileList").innerHTML = txns
      .map(
        (tx) => `
      <div class="card" style="${tx.voided ? "opacity:0.55;" : ""}">
        <div class="card-head">
          <div>
            <strong>${esc(tx.description)}</strong>
            <div class="muted">${esc(tx.reference)} • ${esc(tx.type)}</div>
          </div>
          <strong>${F.formatINR(tx.amountPaise)}</strong>
        </div>
        <div class="muted">${esc(tx.paymentMethod || "—")} ${tx.date ? `• ${esc(tx.date)}` : ""}</div>
      </div>
    `
      )
      .join("");
  }

  function renderExpenses(d) {
    document.getElementById("expenseKpiGrid").innerHTML = `
      <div class="kpi accent-green"><div class="kpi-label">Total Received</div><div class="kpi-val">${F.formatINR(d.totalReceivedPaise)}</div></div>
      <div class="kpi accent-red"><div class="kpi-label">Total Expenses</div><div class="kpi-val">${F.formatINR(d.totalExpensesPaise)}</div></div>
      <div class="kpi accent-navy"><div class="kpi-label">Current Cash Balance</div><div class="kpi-val">${F.formatINR(d.currentCashBalancePaise)}</div></div>
    `;

    const activeExp = ledger.expenses.filter((e) => !e.voided);
    document.getElementById("expTableBody").innerHTML = activeExp
      .map(
        (e) => `
      <tr>
        <td><strong>${esc(e.title)}</strong>${e.description ? `<div class="muted" style="font-size:0.74rem;white-space:normal;">${esc(e.description)}</div>` : ""}</td>
        <td><span class="pill">${esc(e.category)}</span></td>
        <td>${esc(e.recipient || "—")}</td>
        <td>${esc(e.paymentMethod || "—")}</td>
        <td>${esc(e.date || "—")}</td>
        <td><code>${esc(e.txRef || "—")}</code></td>
        <td class="num"><strong style="color:var(--red);">${F.formatINR(e.amountPaise)}</strong></td>
        <td class="admin-only">
          <div style="display:flex;gap:4px;">
            <button type="button" class="btn btn-outline btn-sm" data-edit-exp="${e.id}">Edit</button>
            <button type="button" class="btn btn-outline btn-sm" data-void-exp="${e.id}">Void</button>
          </div>
        </td>
      </tr>
    `
      )
      .join("");

    document.getElementById("expTableFoot").innerHTML = `
      <tr>
        <td colspan="6">TOTAL EXPENSES (${activeExp.length})</td>
        <td class="num">${F.formatINR(d.totalExpensesPaise)}</td>
        <td class="admin-only"></td>
      </tr>
    `;

    document.getElementById("expMobileList").innerHTML = activeExp
      .map(
        (e) => `
      <div class="card">
        <div class="card-head">
          <div><strong>${esc(e.title)}</strong><div class="muted">${esc(e.category)} • ${esc(e.recipient || "—")}</div></div>
          <strong style="color:var(--red);">${F.formatINR(e.amountPaise)}</strong>
        </div>
        ${e.description ? `<p class="muted">${esc(e.description)}</p>` : ""}
        <div class="admin-only" style="margin-top:8px;display:flex;gap:8px;">
          <button type="button" class="btn btn-outline btn-sm" data-edit-exp="${e.id}">Edit</button>
          <button type="button" class="btn btn-outline btn-sm" data-void-exp="${e.id}">Void</button>
        </div>
      </div>
    `
      )
      .join("");
  }

  function renderSettlement(d) {
    document.getElementById("settlementKpiGrid").innerHTML = `
      <div class="kpi accent-navy"><div class="kpi-label">Applicable Participants</div><div class="kpi-val">${d.platformApplicableCount}</div><div class="kpi-sub">Fee/participant: ₹28.32</div></div>
      <div class="kpi"><div class="kpi-label">Total Platform Fee</div><div class="kpi-val">${F.formatINR(d.totalPlatformFeePaise)}</div><div class="kpi-sub">${d.platformExemptedCount} offline exempt</div></div>
      <div class="kpi accent-green"><div class="kpi-label">Already Paid</div><div class="kpi-val">${F.formatINR(d.platformPaidPaise)}</div></div>
      <div class="kpi accent-orange"><div class="kpi-label">Remaining Payable</div><div class="kpi-val">${F.formatINR(d.remainingPlatformFeePaise)}</div></div>
    `;

    const active = ledger.platformSettlements.filter((s) => !s.voided);
    document.getElementById("settlementHistoryList").innerHTML = active.length
      ? active
          .map(
            (s) => `
        <div class="list-row">
          <div>
            <div class="list-row-title">${esc(s.note)} (${esc(s.reference)})</div>
            <div class="list-row-sub">${esc(s.paymentMethod)} ${s.date ? `• ${esc(s.date)}` : ""}</div>
          </div>
          <strong>${F.formatINR(s.amountPaise)}</strong>
        </div>
      `
          )
          .join("")
      : `<p class="muted">No platform settlements recorded yet. Remaining payable: ${F.formatINR(d.remainingPlatformFeePaise)}</p>`;
  }

  function renderActions() {
    const openAct = ledger.pendingActions.filter((a) => !a.done).length;
    document.getElementById("actionsCountLabel").textContent = `${openAct} open / ${ledger.pendingActions.length} total`;
    document.getElementById("pendingActionsList").innerHTML = ledger.pendingActions
      .map(
        (a) => `
      <div class="list-row" style="${a.done ? "opacity:0.6;" : ""}">
        <div>
          <div class="list-row-title" style="${a.done ? "text-decoration:line-through;" : ""}">${esc(a.title)}</div>
          ${a.note ? `<div class="list-row-sub">${esc(a.note)}</div>` : ""}
        </div>
        <div class="admin-only" style="display:flex;gap:6px;">
          <button type="button" class="btn btn-outline btn-sm" data-edit-act="${a.id}">Edit</button>
          <button type="button" class="btn btn-primary btn-sm" data-toggle-act="${a.id}">${a.done ? "Reopen" : "Done"}</button>
        </div>
      </div>
    `
      )
      .join("");

    const doneCorr = ledger.corrections.filter((c) => c.status === "Done").length;
    document.getElementById("correctionsCountLabel").textContent = `${doneCorr} / ${ledger.corrections.length} Done`;
    document.getElementById("correctionsList").innerHTML = ledger.corrections
      .map(
        (c) => `
      <div class="list-row" style="${c.status === "Done" ? "opacity:0.6;" : ""}">
        <div>
          <div class="list-row-title">#${c.no} • ${esc(c.correction)}</div>
          <div class="list-row-sub">${esc(c.ticketId)} • ${esc(c.category)}</div>
        </div>
        <button type="button" class="btn btn-sm ${c.status === "Done" ? "btn-outline" : "btn-orange"} admin-only" data-toggle-corr="${c.id}">
          ${c.status === "Done" ? "Reopen" : "Mark Done"}
        </button>
      </div>
    `
      )
      .join("");
  }

  function renderSettings() {
    document.getElementById("settingsInfoList").innerHTML = `
      <div class="list-row"><span>Authenticated Role</span><strong>${role === "admin" ? "Admin (Full Access)" : "Viewer (Read-Only)"}</strong></div>
      <div class="list-row"><span>Active Database</span><strong>${esc(storageMode)}</strong></div>
      <div class="list-row"><span>Monetary Precision</span><strong>Integer Paise (Zero Float Drift)</strong></div>
      <div class="list-row"><span>Schema Version</span><strong>v${ledger.schemaVersion}</strong></div>
    `;

    document.getElementById("auditLogsList").innerHTML = (ledger.auditLogs || [])
      .slice(0, 40)
      .map(
        (log) => `
      <div class="list-row">
        <div>
          <div class="list-row-title">${esc(log.action)} (${esc(log.actorRole)})</div>
          <div class="list-row-sub">${esc(log.entityType)} ${log.entityId ? `• ${esc(log.entityId)}` : ""} • ${esc(log.createdAt)}</div>
        </div>
      </div>
    `
      )
      .join("");
  }

  // Filters & Event Listeners
  document.getElementById("regSearch").addEventListener("input", () => renderRegistrations(dashboard));
  document.getElementById("regFilter").addEventListener("change", () => renderRegistrations(dashboard));
  document.getElementById("wandoorSearch").addEventListener("input", () => renderRegistrations(dashboard));
  document.getElementById("txSearch").addEventListener("input", renderTransactions);
  document.getElementById("txTypeFilter").addEventListener("change", renderTransactions);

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

  document.getElementById("btnQuickPersonal")?.addEventListener("click", () => {
    const existing = ledger.teams.find((t) => t.name.toLowerCase() === "personal entry");
    const curCount = existing ? existing.runners : 0;
    const defaultRate = existing && existing.entryPerPersonPaise ? (existing.entryPerPersonPaise / 100).toFixed(2) : "328.32";
    modalTitle.textContent = "Add Personal Entries";
    modalForm.innerHTML = `
      <p class="muted" style="margin:0 0 8px;">${existing ? `Current Personal Entry count: <strong>${curCount}</strong>` : "Creates a Personal Entry group automatically."}</p>
      <div class="field-grid-2">
        <div class="field"><label>New Runners to Add</label><input class="input" type="number" min="1" id="qpCount" value="1" required /></div>
        <div class="field"><label>Fee per Person (₹)</label><input class="input" type="number" step="0.01" min="0" id="qpRate" value="${defaultRate}" required /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Amount Received Now (₹, optional)</label><input class="input" type="number" step="0.01" min="0" id="qpPaid" value="0" /></div>
        <div class="field"><label>Payment Method</label><select class="select" id="qpMethod"><option>Cash / UPI</option><option>Cash</option><option>Bank / UPI</option></select></div>
      </div>
      <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="qpNoPlat" ${!existing || existing.isOffline ? "checked" : ""} /> No Platform Fee Payable (₹0 platform fee)</label>
      <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-orange">Add Personal Entry</button></div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = async (e) => {
      e.preventDefault();
      const addCount = Math.max(1, parseInt(document.getElementById("qpCount").value, 10) || 1);
      const ratePaise = F.toPaise(document.getElementById("qpRate").value);
      const paidPaise = F.toPaise(document.getElementById("qpPaid").value);
      const isOffline = document.getElementById("qpNoPlat").checked;
      const nextCount = curCount + addCount;
      const note = `${nextCount} personal entries @ ₹${(ratePaise / 100).toFixed(2)}/person${isOffline ? " (no platform fee payable)" : ""}`;

      let teamId = existing?.id;
      if (existing) {
        await mutateLedger({
          op: "update_team",
          id: existing.id,
          runners: nextCount,
          isOffline,
          entryPerPersonPaise: ratePaise,
          note,
        });
      } else {
        const res = await mutateLedger({
          op: "add_team",
          name: "Personal Entry",
          runners: nextCount,
          freeRunners: 0,
          isOffline,
          entryPerPersonPaise: ratePaise,
          note,
        });
        teamId = res.ledger.teams.find((t) => t.name === "Personal Entry")?.id;
      }

      if (paidPaise > 0 && teamId) {
        await mutateLedger({
          op: "record_transaction",
          type: "partial_payment",
          teamId,
          amountPaise: paidPaise,
          reference: `PERSONAL-${Date.now()}`,
          paymentMethod: document.getElementById("qpMethod").value,
          description: `Personal entry payment (${addCount} runner${addCount > 1 ? "s" : ""})`,
        });
      }

      closeModal();
      showToast(`Added ${addCount} Personal ${addCount > 1 ? "Entries" : "Entry"} (Total: ${nextCount})`);
    };
  });

  document.getElementById("btnAddTeam").addEventListener("click", () => {
    modalTitle.textContent = "Add Team";
    modalForm.innerHTML = `
      <div class="field"><label>Team Name</label><input class="input" id="mName" required /></div>
      <div class="field-grid-2">
        <div class="field"><label>Runners</label><input class="input" type="number" min="1" id="mRun" value="1" required /></div>
        <div class="field"><label>Free Runners</label><input class="input" type="number" min="0" id="mFree" value="0" required /></div>
      </div>
      <div class="field"><label>Entry Fee per Person (₹)</label><input class="input" type="number" step="0.01" min="0" id="mRate" value="300.00" required /></div>
      <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="mOff" /> Offline Registration (Platform Fee ₹0)</label>
      <div class="field"><label>Note</label><input class="input" id="mNote" /></div>
      <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-primary">Add Team</button></div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = async (e) => {
      e.preventDefault();
      await mutateLedger({
        op: "add_team",
        name: document.getElementById("mName").value.trim(),
        runners: Number(document.getElementById("mRun").value),
        freeRunners: Number(document.getElementById("mFree").value),
        entryPerPersonPaise: F.toPaise(document.getElementById("mRate").value),
        isOffline: document.getElementById("mOff").checked,
        note: document.getElementById("mNote").value.trim(),
      });
      closeModal();
      showToast("Team added");
    };
  });

  document.getElementById("btnAddRunner").addEventListener("click", () => {
    modalTitle.textContent = "Add Individual Runner";
    modalForm.innerHTML = `
      <div class="field"><label>Runner Name</label><input class="input" id="rName" required /></div>
      <div class="field"><label>Team</label><select class="select" id="rTeam">${ledger.teams.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></div>
      <div class="field-grid-2">
        <div class="field"><label>Race</label><input class="input" id="rRace" placeholder="5 Km / 10 Km" /></div>
        <div class="field"><label>Jersey</label><input class="input" id="rJersey" placeholder="L (40)" /></div>
      </div>
      <div class="field"><label>Phone</label><input class="input" id="rPhone" /></div>
      <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="rPaid" checked /> Payment Received</label>
      <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-primary">Add Runner</button></div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = async (e) => {
      e.preventDefault();
      await mutateLedger({
        op: "add_runner",
        name: document.getElementById("rName").value.trim(),
        teamId: document.getElementById("rTeam").value,
        race: document.getElementById("rRace").value.trim(),
        jersey: document.getElementById("rJersey").value.trim(),
        phone: document.getElementById("rPhone").value.trim(),
        paid: document.getElementById("rPaid").checked,
      });
      closeModal();
      showToast("Runner added");
    };
  });

  function openTxModal(preselectTeamId = null) {
    modalTitle.textContent = "Record Financial Transaction";
    modalForm.innerHTML = `
      <div class="field"><label>Type</label>
        <select class="select" id="txType">
          <option value="registration_income">Registration Income</option>
          <option value="partial_payment">Partial Payment</option>
          <option value="correction">Financial Correction</option>
          <option value="refund">Refund</option>
        </select>
      </div>
      <div class="field"><label>Team</label>
        <select class="select" id="txTeam">${ledger.teams.map((t) => `<option value="${t.id}" ${t.id === preselectTeamId ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Amount (₹)</label><input class="input" type="number" step="0.01" min="0.01" id="txAmt" required /></div>
        <div class="field"><label>Reference ID (Unique)</label><input class="input" id="txRef" placeholder="e.g. UPI-12345" /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Payment Method</label><input class="input" id="txMethod" value="Bank / UPI" /></div>
        <div class="field"><label>Date (Optional)</label><input class="input" type="date" id="txDate" /></div>
      </div>
      <div class="field"><label>Description</label><input class="input" id="txDesc" required /></div>
      <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-primary">Post Transaction</button></div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = async (e) => {
      e.preventDefault();
      await mutateLedger({
        op: "record_transaction",
        type: document.getElementById("txType").value,
        teamId: document.getElementById("txTeam").value,
        amount: parseFloat(document.getElementById("txAmt").value),
        reference: document.getElementById("txRef").value.trim(),
        paymentMethod: document.getElementById("txMethod").value.trim(),
        date: document.getElementById("txDate").value || null,
        description: document.getElementById("txDesc").value.trim(),
      });
      closeModal();
      showToast("Transaction recorded");
    };
  }

  document.getElementById("btnRecordTx").addEventListener("click", () => openTxModal(null));

  function openExpenseModal(exp = null) {
    const isEdit = Boolean(exp);
    modalTitle.textContent = isEdit ? `Edit Expense: ${exp.title}` : "Add Expense";
    modalForm.innerHTML = `
      <div class="field"><label>Title</label><input class="input" id="eTitle" value="${esc(isEdit ? exp.title : "")}" required /></div>
      <div class="field-grid-2">
        <div class="field"><label>Category</label><input class="input" id="eCat" value="${esc(isEdit ? exp.category : "Medals/Trophies")}" required /></div>
        <div class="field"><label>Amount (₹)</label><input class="input" type="number" step="0.01" min="0.01" id="eAmt" value="${isEdit ? (exp.amountPaise / 100).toFixed(2) : ""}" required /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Recipient</label><input class="input" id="eRec" value="${esc(isEdit ? exp.recipient : "")}" /></div>
        <div class="field"><label>Payment Method</label><input class="input" id="eMethod" value="${esc(isEdit ? exp.paymentMethod : "Cash / Bank")}" /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Date (Optional)</label><input class="input" type="date" id="eDate" value="${esc(isEdit && exp.date ? exp.date : "")}" /></div>
        <div class="field"><label>Tx / Receipt Ref</label><input class="input" id="eRef" value="${esc(isEdit ? exp.txRef : "")}" /></div>
      </div>
      <div class="field"><label>Description</label><input class="input" id="eDesc" value="${esc(isEdit ? exp.description : "")}" /></div>
      <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-primary">${isEdit ? "Save Changes" : "Add Expense"}</button></div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = async (e) => {
      e.preventDefault();
      await mutateLedger({
        op: isEdit ? "edit_expense" : "add_expense",
        id: isEdit ? exp.id : undefined,
        title: document.getElementById("eTitle").value.trim(),
        category: document.getElementById("eCat").value.trim(),
        amount: parseFloat(document.getElementById("eAmt").value),
        recipient: document.getElementById("eRec").value.trim(),
        paymentMethod: document.getElementById("eMethod").value.trim(),
        date: document.getElementById("eDate").value || null,
        txRef: document.getElementById("eRef").value.trim(),
        description: document.getElementById("eDesc").value.trim(),
      });
      closeModal();
      showToast(isEdit ? "Expense updated" : "Expense added");
    };
  }

  document.getElementById("btnAddExpense").addEventListener("click", () => openExpenseModal(null));

  document.getElementById("btnRecordSettlement").addEventListener("click", () => {
    modalTitle.textContent = "Record Platform Settlement";
    modalForm.innerHTML = `
      <div class="field"><label>Remaining Payable</label><input class="input" value="${F.formatINR(dashboard.remainingPlatformFeePaise)}" disabled /></div>
      <div class="field-grid-2">
        <div class="field"><label>Settlement Amount (₹)</label><input class="input" type="number" step="0.01" min="0.01" id="sAmt" value="${(dashboard.remainingPlatformFeePaise / 100).toFixed(2)}" required /></div>
        <div class="field"><label>Reference ID</label><input class="input" id="sRef" placeholder="PLAT-001" required /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Payment Method</label><input class="input" id="sMethod" value="Bank / UPI" /></div>
        <div class="field"><label>Date (Optional)</label><input class="input" type="date" id="sDate" /></div>
      </div>
      <div class="field"><label>Note</label><input class="input" id="sNote" value="Platform fee settlement" /></div>
      <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-primary">Record Settlement</button></div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = async (e) => {
      e.preventDefault();
      await mutateLedger({
        op: "record_platform_settlement",
        amount: parseFloat(document.getElementById("sAmt").value),
        reference: document.getElementById("sRef").value.trim(),
        paymentMethod: document.getElementById("sMethod").value.trim(),
        date: document.getElementById("sDate").value || null,
        note: document.getElementById("sNote").value.trim(),
      });
      closeModal();
      showToast("Platform settlement recorded");
    };
  });

  document.getElementById("btnAddAction").addEventListener("click", () => {
    modalTitle.textContent = "Add Reminder";
    modalForm.innerHTML = `
      <div class="field"><label>Title</label><input class="input" id="aTitle" required /></div>
      <div class="field"><label>Details</label><input class="input" id="aNote" /></div>
      <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-primary">Add Reminder</button></div>
    `;
    modalBackdrop.hidden = false;
    document.getElementById("mCancel").onclick = closeModal;
    modalForm.onsubmit = async (e) => {
      e.preventDefault();
      await mutateLedger({
        op: "add_action",
        title: document.getElementById("aTitle").value.trim(),
        note: document.getElementById("aNote").value.trim(),
      });
      closeModal();
      showToast("Reminder added");
    };
  });

  // Delegated row actions
  document.addEventListener("click", async (e) => {
    const payBtn = e.target.closest("[data-pay-team]");
    if (payBtn) { openTxModal(payBtn.dataset.payTeam); return; }

    const editTeamBtn = e.target.closest("[data-edit-team]");
    if (editTeamBtn) {
      const team = ledger.teams.find((t) => t.id === editTeamBtn.dataset.editTeam);
      if (!team) return;
      modalTitle.textContent = `Edit Team: ${team.name}`;
      modalForm.innerHTML = `
        <div class="field"><label>Team Name</label><input class="input" id="etName" value="${esc(team.name)}" required /></div>
        <div class="field-grid-2">
          <div class="field"><label>Runners</label><input class="input" type="number" min="0" id="etRun" value="${team.runners}" required /></div>
          <div class="field"><label>Free Runners</label><input class="input" type="number" min="0" id="etFree" value="${team.freeRunners || 0}" required /></div>
        </div>
        <div class="field-grid-2">
          <div class="field"><label>Fee per Person (₹)</label><input class="input" type="number" step="0.01" min="0" id="etRate" value="${((team.entryPerPersonPaise ?? 30000) / 100).toFixed(2)}" required /></div>
          <div class="field"><label>Website Entry Status</label>
            <select class="select" id="etWeb">
              <option value="Entered" ${team.websiteStatus === "Entered" ? "selected" : ""}>Entered</option>
              <option value="Offline Pending Entry" ${team.websiteStatus === "Offline Pending Entry" ? "selected" : ""}>Offline Pending Entry</option>
            </select>
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="etOff" ${team.isOffline ? "checked" : ""} /> Offline / Exempt (Platform Fee ₹0)</label>
        <div class="field"><label>Note</label><input class="input" id="etNote" value="${esc(team.note || "")}" /></div>
        <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>
      `;
      modalBackdrop.hidden = false;
      document.getElementById("mCancel").onclick = closeModal;
      modalForm.onsubmit = async (ev) => {
        ev.preventDefault();
        await mutateLedger({
          op: "update_team",
          id: team.id,
          name: document.getElementById("etName").value.trim(),
          runners: Number(document.getElementById("etRun").value),
          freeRunners: Number(document.getElementById("etFree").value),
          entryPerPersonPaise: F.toPaise(document.getElementById("etRate").value),
          isOffline: document.getElementById("etOff").checked,
          websiteStatus: document.getElementById("etWeb").value,
          note: document.getElementById("etNote").value.trim(),
        });
        closeModal();
        showToast("Team updated");
      };
      return;
    }

    const editExpBtn = e.target.closest("[data-edit-exp]");
    if (editExpBtn) {
      const exp = ledger.expenses.find((x) => x.id === editExpBtn.dataset.editExp);
      if (exp) openExpenseModal(exp);
      return;
    }

    const voidExpBtn = e.target.closest("[data-void-exp]");
    if (voidExpBtn) {
      if (confirm("Void this expense? (Preserved in audit trail)")) {
        await mutateLedger({ op: "void_expense", id: voidExpBtn.dataset.voidExp });
        showToast("Expense voided");
      }
      return;
    }

    const voidTxBtn = e.target.closest("[data-void-tx]");
    if (voidTxBtn) {
      if (confirm("Void this transaction? (Preserved in audit trail)")) {
        await mutateLedger({ op: "void_transaction", id: voidTxBtn.dataset.voidTx });
        showToast("Transaction voided");
      }
      return;
    }

    const toggleAct = e.target.closest("[data-toggle-act]");
    if (toggleAct) {
      const act = ledger.pendingActions.find((a) => a.id === toggleAct.dataset.toggleAct);
      if (act) await mutateLedger({ op: "edit_action", id: act.id, done: !act.done });
      return;
    }

    const editAct = e.target.closest("[data-edit-act]");
    if (editAct) {
      const act = ledger.pendingActions.find((a) => a.id === editAct.dataset.editAct);
      if (!act) return;
      modalTitle.textContent = "Edit Reminder";
      modalForm.innerHTML = `
        <div class="field"><label>Title</label><input class="input" id="eaTitle" value="${esc(act.title)}" required /></div>
        <div class="field"><label>Details</label><input class="input" id="eaNote" value="${esc(act.note || "")}" /></div>
        <div class="modal-footer"><button type="button" class="btn btn-outline" id="mCancel">Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>
      `;
      modalBackdrop.hidden = false;
      document.getElementById("mCancel").onclick = closeModal;
      modalForm.onsubmit = async (ev) => {
        ev.preventDefault();
        await mutateLedger({ op: "edit_action", id: act.id, title: document.getElementById("eaTitle").value.trim(), note: document.getElementById("eaNote").value.trim() });
        closeModal();
      };
      return;
    }

    const toggleCorr = e.target.closest("[data-toggle-corr]");
    if (toggleCorr) {
      await mutateLedger({ op: "toggle_correction", id: toggleCorr.dataset.toggleCorr });
      return;
    }

    const repBtn = e.target.closest("[data-report]");
    if (repBtn) {
      generateReport(repBtn.dataset.report);
    }
  });

  // Reports Generator (All 7 Reports)
  function createPdfDoc(title) {
    const jspdfNS = window.jspdf;
    if (!jspdfNS || !jspdfNS.jsPDF) {
      window.print();
      return null;
    }
    const doc = new jspdfNS.jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    doc.setFillColor(13, 27, 62);
    doc.rect(0, 0, doc.internal.pageSize.getWidth(), 56, "F");
    doc.setFillColor(249, 115, 22);
    doc.rect(0, 56, doc.internal.pageSize.getWidth(), 3, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("MELATTUR MARATHON 2026", 32, 26);
    doc.setFontSize(9.5);
    doc.setFont("helvetica", "normal");
    doc.text(`${title}  |  Generated: ${new Date().toISOString().slice(0, 10)}`, 32, 43);
    doc.setTextColor(15, 23, 42);
    return doc;
  }

  function generateReport(kind) {
    if (!ledger || !dashboard) return;
    const d = dashboard;
    const today = new Date().toISOString().slice(0, 10);

    if (kind === "backup-json") {
      const blob = new Blob([JSON.stringify(ledger, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Melattur_Marathon_2026_Backup_${today}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("JSON backup downloaded");
      return;
    }

    if (kind === "ledger-excel") {
      const csvCell = (v) => (/[",\n\r]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
      const rows = [
        ["MELATTUR MARATHON 2026 — REGISTRATION LEDGER"],
        ["Team", "Runners", "Free", "Paid", "Offline", "Expected (INR)", "Received (INR)", "Pending (INR)", "Excess (INR)", "Platform Fee (INR)", "Net Share (INR)", "Payment Status", "Website Status"],
        ...d.teamRows.map((t) => [
          t.name, t.runners, t.freeRunners, t.paidRunners, t.isOffline ? "Yes" : "No",
          F.formatPlainINR(t.expectedPaise), F.formatPlainINR(t.receivedPaise), F.formatPlainINR(t.pendingPaise),
          F.formatPlainINR(t.excessPaise), F.formatPlainINR(t.platformFeePaise), F.formatPlainINR(t.netMarathonSharePaise),
          t.paymentStatus, t.websiteStatus,
        ]),
        ["TOTAL", d.totalParticipants, d.teamRows.reduce((s, r) => s + r.freeRunners, 0), d.teamRows.reduce((s, r) => s + r.paidRunners, 0), d.offlineParticipants,
          F.formatPlainINR(d.totalExpectedPaise), F.formatPlainINR(d.totalReceivedPaise), F.formatPlainINR(d.totalPendingCollectionsPaise),
          F.formatPlainINR(d.totalExcessPaise), F.formatPlainINR(d.totalPlatformFeePaise), F.formatPlainINR(d.totalReceivedPaise - d.totalPlatformFeePaise), "", ""],
      ];
      const csv = "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Melattur_Marathon_2026_Ledger_${today}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Excel ledger downloaded");
      return;
    }

    if (kind === "complete-pdf") {
      const doc = createPdfDoc("Complete Financial Report");
      if (!doc) return;
      doc.autoTable({
        startY: 74,
        margin: { left: 32, right: 32 },
        headStyles: { fillColor: [13, 27, 62] },
        styles: { fontSize: 8.5 },
        head: [["Metric", "Value"]],
        body: [
          ["Total Fund Received", `Rs. ${F.formatPlainINR(d.totalReceivedPaise)}`],
          ["Total Expenses", `Rs. ${F.formatPlainINR(d.totalExpensesPaise)}`],
          ["Current Cash Balance", `Rs. ${F.formatPlainINR(d.currentCashBalancePaise)}`],
          ["Total Platform Fee (${d.platformApplicableCount} x 28.32)", `Rs. ${F.formatPlainINR(d.totalPlatformFeePaise)}`],
          ["Platform Fee Paid", `Rs. ${F.formatPlainINR(d.platformPaidPaise)}`],
          ["Remaining Platform Fee", `Rs. ${F.formatPlainINR(d.remainingPlatformFeePaise)}`],
          ["Net Available Marathon Fund", `Rs. ${F.formatPlainINR(d.netAvailableFundPaise)}`],
          ["Pending Collections", `Rs. ${F.formatPlainINR(d.totalPendingCollectionsPaise)}`],
          ["Participants (Total / Platform Online / Manual Platform / Offline)", `${d.totalParticipants} / ${d.platformOnlineParticipants} / ${d.manualPlatformParticipants} / ${d.offlineParticipants}`],
        ],
      });
      doc.autoTable({
        startY: doc.lastAutoTable.finalY + 14,
        margin: { left: 32, right: 32 },
        headStyles: { fillColor: [13, 27, 62] },
        styles: { fontSize: 7 },
        head: [["Team", "Run", "Free", "Expected", "Received", "Pending", "Platform", "Status"]],
        body: d.teamRows.map((t) => [t.name, t.runners, t.freeRunners, F.formatPlainINR(t.expectedPaise), F.formatPlainINR(t.receivedPaise), F.formatPlainINR(t.pendingPaise), F.formatPlainINR(t.platformFeePaise), t.paymentStatus]),
      });
      doc.save(`Melattur_Marathon_2026_Complete_Report_${today}.pdf`);
      showToast("Complete PDF downloaded");
      return;
    }

    if (kind === "income-expense-pdf") {
      const doc = createPdfDoc("Income & Expense Statement");
      if (!doc) return;
      doc.autoTable({
        startY: 74,
        margin: { left: 32, right: 32 },
        headStyles: { fillColor: [13, 27, 62] },
        styles: { fontSize: 8.5 },
        head: [["Expense", "Category", "Recipient", "Date", "Amount (INR)"]],
        body: [
          ...ledger.expenses.filter((e) => !e.voided).map((e) => [e.title, e.category, e.recipient || "-", e.date || "-", F.formatPlainINR(e.amountPaise)]),
          ["TOTAL EXPENSES", "", "", "", F.formatPlainINR(d.totalExpensesPaise)],
          ["TOTAL INCOME RECEIVED", "", "", "", F.formatPlainINR(d.totalReceivedPaise)],
          ["CURRENT CASH BALANCE", "", "", "", F.formatPlainINR(d.currentCashBalancePaise)],
        ],
      });
      doc.save(`Melattur_Marathon_2026_Income_Expense_${today}.pdf`);
      showToast("Income & Expense PDF downloaded");
      return;
    }

    if (kind === "pending-pdf") {
      const doc = createPdfDoc("Pending Payment Report");
      if (!doc) return;
      doc.autoTable({
        startY: 74,
        margin: { left: 32, right: 32 },
        headStyles: { fillColor: [249, 115, 22] },
        styles: { fontSize: 8.5 },
        head: [["Team", "Expected (INR)", "Received (INR)", "Pending (INR)", "Status", "Note"]],
        body: d.teamRows.filter((t) => t.pendingPaise > 0).map((t) => [t.name, F.formatPlainINR(t.expectedPaise), F.formatPlainINR(t.receivedPaise), F.formatPlainINR(t.pendingPaise), t.paymentStatus, t.note || "-"]),
      });
      doc.save(`Melattur_Marathon_2026_Pending_Payments_${today}.pdf`);
      showToast("Pending Payment PDF downloaded");
      return;
    }

    if (kind === "settlement-pdf") {
      const doc = createPdfDoc("Platform Settlement Report");
      if (!doc) return;
      doc.autoTable({
        startY: 74,
        margin: { left: 32, right: 32 },
        headStyles: { fillColor: [13, 27, 62] },
        styles: { fontSize: 8.5 },
        head: [["Particulars", "Value"]],
        body: [
          ["Applicable Participants", String(d.platformApplicableCount)],
          ["Offline Exempt Participants", String(d.platformExemptedCount)],
          ["Fee per Participant", "Rs. 28.32"],
          ["Total Platform Fee", `Rs. ${F.formatPlainINR(d.totalPlatformFeePaise)}`],
          ["Already Paid", `Rs. ${F.formatPlainINR(d.platformPaidPaise)}`],
          ["Remaining Payable", `Rs. ${F.formatPlainINR(d.remainingPlatformFeePaise)}`],
        ],
      });
      doc.save(`Melattur_Marathon_2026_Platform_Settlement_${today}.pdf`);
      showToast("Platform Settlement PDF downloaded");
      return;
    }

    if (kind === "actions-pdf") {
      const doc = createPdfDoc("Pending Actions Report");
      if (!doc) return;
      doc.autoTable({
        startY: 74,
        margin: { left: 32, right: 32 },
        headStyles: { fillColor: [13, 27, 62] },
        styles: { fontSize: 8 },
        head: [["Type", "Item", "Details", "Status"]],
        body: [
          ...ledger.pendingActions.map((a) => ["Reminder", a.title, a.note || "-", a.done ? "Done" : "Pending"]),
          ...ledger.corrections.map((c) => [`Correction #${c.no}`, c.ticketId, c.correction, c.status]),
        ],
      });
      doc.save(`Melattur_Marathon_2026_Pending_Actions_${today}.pdf`);
      showToast("Pending Actions PDF downloaded");
    }
  }

  // Restore JSON Backup
  document.getElementById("inputRestoreBackup").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result);
        await mutateLedger({ op: "restore_backup", ledger: parsed });
        showToast("Backup restored");
      } catch (err) {
        showToast(err.message || "Invalid backup file");
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  });

  // AI Assistant Drawer
  const aiFab = document.getElementById("aiFab");
  const aiBackdrop = document.getElementById("aiBackdrop");
  const aiBackBtn = document.getElementById("aiBackBtn");
  const aiClearBtn = document.getElementById("aiClearBtn");
  const aiMessages = document.getElementById("aiMessages");
  const aiForm = document.getElementById("aiForm");
  const aiInput = document.getElementById("aiInput");
  const aiSendBtn = document.getElementById("aiSendBtn");

  aiFab.addEventListener("click", () => { aiBackdrop.hidden = false; aiInput.focus(); });
  aiBackBtn.addEventListener("click", () => { aiBackdrop.hidden = true; });
  aiBackdrop.addEventListener("click", (e) => { if (e.target === aiBackdrop) aiBackdrop.hidden = true; });

  aiClearBtn.addEventListener("click", () => {
    chatHistory = [];
    saveLocalChat();
    renderChatHistory();
  });

  function renderChatHistory() {
    aiMessages.innerHTML = `<div class="ai-msg assistant"><div class="ai-bubble">Ask about current balances, shortfalls, expenses, platform fees, or pending actions.</div></div>`;
    chatHistory.forEach((m) => {
      const wrap = document.createElement("div");
      wrap.className = `ai-msg ${m.role}`;
      const b = document.createElement("div");
      b.className = "ai-bubble";
      b.textContent = m.text;
      wrap.appendChild(b);
      aiMessages.appendChild(wrap);
    });
    aiMessages.scrollTop = aiMessages.scrollHeight;
  }

  aiForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = aiInput.value.trim();
    if (!msg || !ledger) return;
    chatHistory.push({ role: "user", text: msg });
    saveLocalChat();
    renderChatHistory();
    aiInput.value = "";
    aiSendBtn.disabled = true;

    try {
      const data = await apiFetch("/api/chat", {
        method: "POST",
        body: JSON.stringify({
          message: msg,
          history: chatHistory.slice(-8),
          context: { dashboard, teams: dashboard.teamRows, expenses: ledger.expenses, pendingActions: ledger.pendingActions, corrections: ledger.corrections },
        }),
      });
      chatHistory.push({ role: "assistant", text: data.reply || "Done." });
      saveLocalChat();
      renderChatHistory();
    } catch (err) {
      chatHistory.push({ role: "assistant", text: `Error: ${err.message}` });
      saveLocalChat();
      renderChatHistory();
    } finally {
      aiSendBtn.disabled = false;
    }
  });

  // Expose shared bridge for race-ui.js
  window.MM26App = {
    apiFetch,
    showToast,
    esc,
    openModal: (title, html, onSubmit) => {
      modalTitle.textContent = title;
      modalForm.innerHTML = html;
      modalBackdrop.hidden = false;
      modalForm.onsubmit = onSubmit;
    },
    closeModal,
    getRole: () => role,
  };

  // Boot via HttpOnly session cookie check
  (async function boot() {
    try {
      const check = await fetch("/api/auth", { credentials: "same-origin" });
      if (check.ok) {
        const info = await check.json();
        role = info.role;
        storageMode = info.storageMode;
        authOverlay.hidden = true;
        await loadLedgerFromServer();
      } else {
        authOverlay.hidden = false;
      }
    } catch {
      authOverlay.hidden = false;
    }
  })();
})();
