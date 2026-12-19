(function () {
  const R = window.MarathonRace;
  let raceState = null;
  let overview = null;
  let volunteerVersion = 1;
  let volunteerRunners = [];
  let dirPage = 1;
  const PAGE_SIZE = 50;

  let pendingWorkbook = null;
  let pendingRawRows = [];
  let pendingHeaders = [];

  function app() {
    return window.MM26App;
  }

  function isStrippedRole() {
    return app().getRole() === "tracker";
  }

  function canEditDirectory() {
    return ["admin", "volunteer"].includes(app().getRole());
  }

  function isAdmin() {
    return app().getRole() === "admin";
  }

  async function load() {
    const data = await app().apiFetch("/api/race");
    if (data.role === "tracker") {
      volunteerVersion = data.version;
      volunteerRunners = data.runners || [];
      overview = data.overview;
      renderDirectoryPage();
      return;
    }
    raceState = data.raceState;
    overview = data.overview;
    renderDirectoryPage();
  }

  async function mutateRace(payload) {
    const expectedVersion = isStrippedRole() ? volunteerVersion : raceState?.version;
    try {
      const data = await app().apiFetch("/api/race", {
        method: "POST",
        body: JSON.stringify({ ...payload, expectedVersion }),
      });
      if (data.role === "tracker") {
        volunteerVersion = data.version;
        volunteerRunners = data.runners || [];
        overview = {
          ...overview,
          physicalBibDistributed: volunteerRunners.filter((r) => r.distribution?.physicalBib?.status === "done").length,
          jerseysDistributed: volunteerRunners.filter((r) => r.distribution?.jersey?.status === "done").length,
          foodDistributed: volunteerRunners.filter((r) => r.distribution?.food?.status === "done").length,
          medalsDistributed: volunteerRunners.filter((r) => r.distribution?.medal?.status === "done").length,
          certificatesDistributed: volunteerRunners.filter((r) => r.distribution?.certificate?.status === "done").length,
        };
        renderDirectoryPage();
        return data;
      }
      raceState = data.raceState;
      overview = data.overview;
      renderDirectoryPage();
      return data;
    } catch (err) {
      if (String(err.message || "").includes("Conflict")) {
        await load();
      }
      app().showToast(err.message || "Save failed");
      throw err;
    }
  }

  function getRunnersList() {
    return isStrippedRole() ? volunteerRunners : (raceState?.runners || []);
  }

  function getFilteredRunners() {
    const runners = getRunnersList();
    const q = (document.getElementById("dirSearch").value || "").trim().toLowerCase();
    const cat = document.getElementById("dirCatFilter").value;
    const jer = document.getElementById("dirJerseyFilter").value;
    const team = document.getElementById("dirTeamFilter")?.value || "all";
    const st = document.getElementById("dirStatusFilter").value;
    const sortBy = document.getElementById("dirSortFilter")?.value || "default";

    const filtered = runners.filter((r) => {
      const matchQ =
        !q ||
        (r.bibNumber || "").toLowerCase().includes(q) ||
        (r.name || "").toLowerCase().includes(q) ||
        (r.phone || "").toLowerCase().includes(q) ||
        (r.ticketId || "").toLowerCase().includes(q);
      const matchCat = cat === "all" || r.category === cat;
      const matchJer = jer === "all" || (jer === "unmapped" ? !r.jerseySize : String(r.jerseySize) === jer);
      const matchTeam = team === "all" || r.team === team;
      const comp = R.computeRunnerCompletion(r);
      let matchSt = true;
      const isWa1Done = r.distribution?.whatsappSent?.status === "done" || r.whatsappTemplates?.runner_pass_2026?.status === "sent";
      const isWa2Done = r.distribution?.whatsapp2Sent?.status === "done" || r.whatsappTemplates?.bib_kit_collection_2026?.status === "sent";
      const isWaFailed =
        r.whatsappDeliveryStatus === "failed" ||
        r.whatsappTemplates?.runner_pass_2026?.status === "failed" ||
        r.whatsappTemplates?.runner_pass_2026?.deliveryStatus === "failed" ||
        r.whatsappTemplates?.bib_kit_collection_2026?.status === "failed" ||
        r.whatsappTemplates?.bib_kit_collection_2026?.deliveryStatus === "failed";
      if (st === "flagged") matchSt = Boolean(r.jerseyFlagged || r.categoryFlagged || (r.warnings && r.warnings.length > 0));
      else if (st === "wa-sent") matchSt = isWa1Done;
      else if (st === "wa-pending") matchSt = !isWa1Done;
      else if (st === "wa2-sent") matchSt = isWa2Done;
      else if (st === "wa2-pending") matchSt = !isWa2Done;
      else if (st === "wa-failed") matchSt = isWaFailed;
      else if (st === "complete") matchSt = comp.isComplete;
      else if (st === "pending") matchSt = !comp.isComplete;
      else if (st === "tomorrow-pickup") matchSt = r.distribution?.tomorrowPickup?.status === "done";
      return matchQ && matchCat && matchJer && matchTeam && matchSt;
    });

    if (sortBy === "newest") {
      return [...filtered].reverse().sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    }
    if (sortBy === "bib-asc") {
      return [...filtered].sort((a, b) => (parseInt(a.bibNumber, 10) || 999999) - (parseInt(b.bibNumber, 10) || 999999));
    }
    if (sortBy === "name-asc") {
      return [...filtered].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    }
    return filtered;
  }

  function renderDirectoryPage() {
    const runners = getRunnersList();
    const o = overview || R.computeRaceOverview({ runners, settings: raceState?.settings });

    const navBadge = document.getElementById("navBadgeRunners");
    if (navBadge) {
      navBadge.textContent = runners.length;
      navBadge.style.display = runners.length > 0 ? "inline-flex" : "none";
    }

    document.getElementById("dirTotalBadge").textContent = `${runners.length} Runners`;
    const bibBadge = document.getElementById("dirBibStateBadge");
    if (raceState?.settings?.bibLocked) {
      bibBadge.textContent = "BIB Locked";
      bibBadge.className = "pill pill-green";
    } else {
      bibBadge.textContent = "BIB Unlocked";
      bibBadge.className = "pill pill-amber";
    }

    const oneClickBtn = document.getElementById("btnOneClickBib");
    if (oneClickBtn) {
      if (raceState?.settings?.bibLocked && runners.length === 0) {
        oneClickBtn.textContent = "Reset BIB to 001";
        oneClickBtn.disabled = false;
      } else if (raceState?.settings?.bibLocked) {
        oneClickBtn.textContent = "BIB Locked";
        oneClickBtn.disabled = true;
      } else {
        oneClickBtn.textContent = "Generate BIB";
        oneClickBtn.disabled = runners.length === 0;
      }
    }

    // Compact Summary Counters
    const apiSentCount = runners.filter((r) => (r.whatsappAttempts || []).some((a) => a.method === "cloud_api")).length;
    const wa2SentCount = runners.filter((r) => r.distribution?.whatsapp2Sent?.status === "done" || r.whatsappTemplates?.bib_kit_collection_2026?.status === "sent").length;
    const tomorrowCount = runners.filter((r) => r.distribution?.tomorrowPickup?.status === "done").length;
    document.getElementById("dirCompactStats").innerHTML = `
      <div class="cstat"><span>Total</span><strong>${o.totalRunners}</strong></div>
      <div class="cstat"><span>BIB Assigned</span><strong>${o.bibAssigned ?? runners.filter((r) => r.bibNumber).length}</strong></div>
      ${!isStrippedRole() ? `<div class="cstat done"><span>WA Sent</span><strong>${o.whatsappSent ?? 0}</strong></div>` : ""}
      ${!isStrippedRole() ? `<div class="cstat done"><span>API Sent</span><strong>${apiSentCount}</strong></div>` : ""}
      ${!isStrippedRole() ? `<div class="cstat done"><span>WA 2 Sent</span><strong>${wa2SentCount}</strong></div>` : ""}
      <div class="cstat done"><span>BIB Collected</span><strong>${o.physicalBibDistributed}</strong></div>
      <div class="cstat done"><span>Jersey</span><strong>${o.jerseysDistributed}</strong></div>
      <div class="cstat done"><span>Food</span><strong>${o.foodDistributed}</strong></div>
      <div class="cstat done"><span>Medal</span><strong>${o.medalsDistributed}</strong></div>
      <div class="cstat done"><span>Certificate</span><strong>${o.certificatesDistributed}</strong></div>
      <div class="cstat pending"><span>Tomorrow</span><strong>${tomorrowCount}</strong></div>
    `;

    // Populate Filter Dropdowns
    const cats = [...new Set(runners.map((r) => r.category).filter(Boolean))];
    const catSel = document.getElementById("dirCatFilter");
    const prevCat = catSel.value;
    catSel.innerHTML = `<option value="all">All Categories</option>` + cats.map((c) => `<option value="${app().esc(c)}">${app().esc(c)}</option>`).join("");
    if (cats.includes(prevCat)) catSel.value = prevCat;

    const jerSel = document.getElementById("dirJerseyFilter");
    const prevJer = jerSel.value;
    jerSel.innerHTML = `<option value="all">All Jerseys</option><option value="unmapped">Unmapped</option>` + R.NUMERIC_JERSEY_SIZES.map((s) => `<option value="${s}">Size ${s}</option>`).join("");
    if (prevJer) jerSel.value = prevJer;

    const teamSel = document.getElementById("dirTeamFilter");
    if (teamSel) {
      const teams = [...new Set(runners.map((r) => r.team).filter(Boolean))].sort();
      const prevTeam = teamSel.value;
      teamSel.innerHTML = `<option value="all">All Teams</option>` + teams.map((t) => `<option value="${app().esc(t)}">${app().esc(t)}</option>`).join("");
      if (teams.includes(prevTeam)) teamSel.value = prevTeam;
    }

    renderUploadedFiles();
    renderTableAndCards();
  }

  function renderUploadedFiles() {
    if (!raceState) return;
    const batches = raceState.batches || [];
    document.getElementById("uploadedFilesCount").textContent = String(batches.length);
    const list = document.getElementById("excelBatchesList");
    if (batches.length === 0) {
      list.innerHTML = `<p class="muted">No Excel files uploaded yet.</p>`;
      return;
    }
    list.innerHTML = batches
      .map((b) => {
        const currentCount = raceState.runners.filter((r) => r.batchId === b.id).length;
        return `
        <div class="list-row">
          <div>
            <div class="list-row-title">${app().esc(b.filename)} <span class="pill">${app().esc(b.sheetName)}</span></div>
            <div class="list-row-sub">Runners: ${currentCount} • Uploaded: ${b.importedAt.slice(0, 10)}</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" style="color:var(--red);" data-del-batch="${b.id}">Delete</button>
        </div>
      `;
      })
      .join("");
  }

  function isNoMedal(runner) {
    return Boolean(runner?.noMedal) || runner?.distribution?.medal?.status === "na";
  }

  function renderCheckCell(runner, itemKey, disabled = false) {
    if (itemKey === "medal" && isNoMedal(runner)) {
      return `<span title="No Medal" aria-label="No Medal" style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:4px;background:#fee2e2;color:#dc2626;font-weight:700;font-size:0.8rem;cursor:not-allowed;border:1px solid #fecaca;">✕</span>`;
    }
    const st = runner.distribution?.[itemKey]?.status || "pending";
    const checked = st === "done";
    return `<input type="checkbox" class="dist-check" data-dist-check="${runner.id}" data-dist-item="${itemKey}" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""} aria-label="${itemKey}" />`;
  }

  function renderTableAndCards() {
    const filtered = getFilteredRunners();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (dirPage > totalPages) dirPage = totalPages;
    const slice = filtered.slice((dirPage - 1) * PAGE_SIZE, dirPage * PAGE_SIZE);
    const readOnlyViewer = app().getRole() === "viewer";

    document.getElementById("dirTableBody").innerHTML = slice.length
      ? slice
          .map((r) => {
            const flagText = [
              r.jerseyFlagged ? `Jersey: ${r.jerseyRaw || "Missing"}` : "",
              r.categoryFlagged ? `Unknown Cat: ${r.categoryRaw || r.category}` : "",
              r.waLastError && r.distribution?.whatsappSent?.status !== "done" ? `WA: ${r.waLastError}` : "",
            ]
              .filter(Boolean)
              .join(" • ");
            const waAttempted = (r.whatsappAttempts || []).some((a) => (a.template || "runner_pass_2026") === "runner_pass_2026");
            const wa2Attempted = r.whatsappTemplates?.bib_kit_collection_2026?.status === "sent" || (r.whatsappAttempts || []).some((a) => a.template === "bib_kit_collection_2026");
            const wa2Checked = r.distribution?.whatsapp2Sent?.status === "done" || r.whatsappTemplates?.bib_kit_collection_2026?.status === "sent";
            const fmtDeliv = (label, st, err) => {
              if (st === "read") return `<span class="pill pill-green" style="margin-left:4px;font-size:0.68rem;">${label}: ✓✓ Read</span>`;
              if (st === "delivered") return `<span class="pill pill-green" style="margin-left:4px;font-size:0.68rem;">${label}: ✓✓ Delivered</span>`;
              if (st === "failed") return `<span class="pill pill-red" style="margin-left:4px;font-size:0.68rem;" title="${app().esc(err || "")}">${label}: ✕ Failed</span>`;
              return "";
            };
            const pDeliv = r.whatsappTemplates?.runner_pass_2026?.deliveryStatus || (!r.whatsappTemplates?.bib_kit_collection_2026 ? r.whatsappDeliveryStatus : "");
            const cDeliv = r.whatsappTemplates?.bib_kit_collection_2026?.deliveryStatus || "";
            const delivBadge = [
              fmtDeliv("WA", pDeliv, r.whatsappTemplates?.runner_pass_2026?.deliveryError),
              fmtDeliv("WA 2", cDeliv, r.whatsappTemplates?.bib_kit_collection_2026?.deliveryError),
            ].filter(Boolean).join("");
            const catCfg = R.getCategoryConfig(r.category);
            return `
          <tr>
            <td><span class="bib-badge ${r.bibNumber ? `assigned ${catCfg.colorClass}` : ""}">${app().esc(r.bibNumber || "—")}</span></td>
            <td>
              ${canEditDirectory() ? `<button type="button" class="runner-link-btn" data-edit-race-runner="${r.id}">${app().esc(r.name)}</button>` : `<strong>${app().esc(r.name)}</strong>`}
              ${isNoMedal(r) ? `<span class="pill pill-red" style="margin-left:4px;">No Medal</span>` : ""}
              ${r.needsResend ? `<span class="pill pill-red" style="margin-left:4px;">Resend</span>` : ""}
              ${delivBadge}
              ${flagText ? `<div class="muted" style="color:var(--red);font-size:0.7rem;">⚠ ${app().esc(flagText)}</div>` : ""}
            </td>
            <td><span class="cat-pill ${catCfg.colorClass}">${app().esc(r.category || "—")}</span></td>
            <td class="num"><strong>${r.jerseySize || "—"}</strong></td>
            <td class="ctr">
              <div style="display:inline-flex;align-items:center;gap:4px;">
                ${renderCheckCell(r, "whatsappSent", !canEditDirectory())}
                ${isAdmin() ? `<button type="button" class="btn btn-outline btn-sm" style="padding:2px 6px;font-size:0.72rem;" data-wa-runner="${r.id}" title="Send Runner Pass (${(r.whatsappAttempts || []).length} attempts)">${waAttempted ? "Resend" : "WA"}</button>` : ""}
              </div>
            </td>
            <td class="ctr race-staff-only">
              <div style="display:inline-flex;align-items:center;gap:4px;">
                <input type="checkbox" class="dist-check" data-dist-check="${r.id}" data-dist-item="whatsapp2Sent" ${wa2Checked ? "checked" : ""} ${!canEditDirectory() ? "disabled" : ""} aria-label="whatsapp2Sent" />
                ${isAdmin() ? `<button type="button" class="btn btn-outline btn-sm" style="padding:2px 6px;font-size:0.72rem;" data-kitmsg-runner="${r.id}" title="Send BIB Collection Notice (bib_kit_collection_2026)">${wa2Attempted ? "Resend" : "WA 2"}</button>` : ""}
              </div>
            </td>
            <td class="ctr">${renderCheckCell(r, "physicalBib", readOnlyViewer)}</td>
            <td class="ctr">${renderCheckCell(r, "jersey", readOnlyViewer)}</td>
            <td class="ctr">${renderCheckCell(r, "food", readOnlyViewer)}</td>
            <td class="ctr">${renderCheckCell(r, "medal", readOnlyViewer)}</td>
            <td class="ctr">${renderCheckCell(r, "certificate", readOnlyViewer)}</td>
            <td class="ctr">${renderCheckCell(r, "tomorrowPickup", readOnlyViewer)}</td>
            <td class="admin-or-volunteer">
              <div style="display:flex;gap:4px;">
                <button type="button" class="btn btn-orange btn-sm" data-pass-runner="${r.id}" ${!r.bibNumber ? "disabled title='Assign BIB first'" : "title='Preview / Send Digital Runner Pass'"}>Pass</button>
                <button type="button" class="btn btn-outline btn-sm" data-edit-race-runner="${r.id}">Edit</button>
                <button type="button" class="btn btn-outline btn-sm" style="color:var(--red);" data-del-race-runner="${r.id}">✕</button>
              </div>
            </td>
          </tr>
        `;
          })
          .join("")
      : `<tr><td colspan="13" style="text-align:center;padding:24px;" class="muted">No runners found. Click "Upload Excel" or "+ Add Runner" to get started.</td></tr>`;

    const KIT_LABELS = [
      ...(isStrippedRole() ? [] : [["whatsappSent", "WA Sent"], ["whatsapp2Sent", "WA 2 Sent"]]),
      ["physicalBib", "BIB Collected"],
      ["jersey", "Jersey"],
      ["food", "Food"],
      ["medal", "Medal"],
      ["certificate", "Certificate"],
      ["tomorrowPickup", "Tomorrow Pickup"],
    ];

    document.getElementById("dirMobileList").innerHTML = slice.length
      ? slice
          .map(
            (r) => {
              const catCfg = R.getCategoryConfig(r.category);
              return `
        <div class="card">
          <div class="card-head" style="margin-bottom:6px;">
            <div>
              <span class="bib-badge ${r.bibNumber ? `assigned ${catCfg.colorClass}` : ""}">${app().esc(r.bibNumber || "—")}</span>
              <strong style="margin-left:6px;">${app().esc(r.name)}</strong>
              ${isNoMedal(r) ? `<span class="pill pill-red" style="margin-left:4px;">No Medal</span>` : ""}
              <div class="muted" style="margin-top:4px;"><span class="cat-pill ${catCfg.colorClass}">${app().esc(r.category)}</span> • Jersey: <strong>${r.jerseySize || "Unmapped"}</strong></div>
            </div>
            ${canEditDirectory() ? `<div style="display:flex;gap:4px;"><button type="button" class="btn btn-orange btn-sm" data-pass-runner="${r.id}" ${!r.bibNumber ? "disabled" : ""}>Pass</button>${isAdmin() ? `<button type="button" class="btn btn-outline btn-sm" data-wa-runner="${r.id}">WA</button>` : ""}<button type="button" class="btn btn-outline btn-sm" data-edit-race-runner="${r.id}">Edit</button></div>` : ""}
          </div>
          <div class="mobile-kit-grid">
            ${KIT_LABELS.map(([k, lbl]) => {
              if (k === "medal" && isNoMedal(r)) {
                return `
                <div class="mobile-check-tile" style="background:#fef2f2;border-color:#fecaca;color:#dc2626;cursor:not-allowed;" title="No Medal">
                  <span style="font-weight:700;">✕</span>
                  <span>No Medal</span>
                </div>
              `;
              }
              const done = r.distribution?.[k]?.status === "done";
              return `
                <label class="mobile-check-tile ${done ? "done" : ""}">
                  <input type="checkbox" data-dist-check="${r.id}" data-dist-item="${k}" ${done ? "checked" : ""} ${readOnlyViewer ? "disabled" : ""} />
                  <span>${lbl}</span>
                </label>
              `;
            }).join("")}
          </div>
        </div>
      `;
            }
          )
          .join("")
      : `<div class="card"><p class="muted">No matching runners found.</p></div>`;

    document.getElementById("dirPagination").innerHTML = `
      <span class="muted">Showing ${slice.length} of ${filtered.length} runners (Page ${dirPage} / ${totalPages})</span>
      <div style="display:flex;gap:6px;">
        <button type="button" class="btn btn-outline btn-sm" id="dirPrev" ${dirPage <= 1 ? "disabled" : ""}>Prev</button>
        <button type="button" class="btn btn-outline btn-sm" id="dirNext" ${dirPage >= totalPages ? "disabled" : ""}>Next</button>
      </div>
    `;
    document.getElementById("dirPrev").onclick = () => { if (dirPage > 1) { dirPage--; renderTableAndCards(); } };
    document.getElementById("dirNext").onclick = () => { if (dirPage < totalPages) { dirPage++; renderTableAndCards(); } };
  }

  // EXCEL UPLOAD MODAL
  const MAPPABLE_FIELDS = [
    ["name", "Full Name *", ["name", "full name", "runner name", "participant"]],
    ["phone", "Mobile Number", ["phone", "mobile", "contact", "whatsapp"]],
    ["altPhone", "Alt Mobile", ["alt", "alternative", "secondary phone", "parent's phone", "parent phone"]],
    ["dob", "Date of Birth", ["dob", "birth", "date of birth"]],
    ["age", "Age", ["age"]],
    ["gender", "Gender", ["gender", "sex"]],
    ["category", "Race Category *", ["ticket type", "race category", "category", "race", "event"]],
    ["jerseyRaw", "Jersey Size (Numeric 22-48)", ["jersey", "tshirt", "t-shirt", "size"]],
    ["team", "Team / Club", ["team", "club", "group"]],
    ["registrationId", "Registration ID", ["reg id", "registration id", "reg no"]],
    ["ticketId", "Ticket ID", ["ticket id", "ticket no", "order id", "order", "ticket"]],
    ["address", "Address", ["address"]],
    ["place", "Place / City", ["place", "city", "town"]],
    ["notes", "Notes", ["note", "remark", "comment"]],
  ];

  function autoDetectColumn(headers, keywords) {
    const lower = headers.map((h) => String(h || "").toLowerCase().trim());
    for (const kw of keywords) {
      const exactIdx = lower.findIndex((h) => h === kw);
      if (exactIdx !== -1) return headers[exactIdx];
    }
    for (const kw of keywords) {
      const idx = lower.findIndex((h) => h.includes(kw));
      if (idx !== -1) return headers[idx];
    }
    return "";
  }

  function openExcelUploadModal() {
    const html = `
      <div class="dropzone" id="modalExcelDrop" tabindex="0">
        <p style="margin:0;"><strong>Drag &amp; drop .xlsx, .xls, or .csv</strong> or click to browse</p>
        <input type="file" id="modalExcelInput" accept=".xlsx,.xls,.csv" hidden />
      </div>
      <div id="modalExcelStage" hidden></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
      </div>
    `;
    app().openModal("Upload Runner Excel / CSV", html, (e) => e.preventDefault());
    document.getElementById("mCancel").onclick = () => app().closeModal();

    const dz = document.getElementById("modalExcelDrop");
    const fi = document.getElementById("modalExcelInput");
    dz.onclick = () => fi.click();
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("dragover"); };
    dz.ondragleave = () => dz.classList.remove("dragover");
    dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove("dragover"); if (e.dataTransfer.files[0]) parseExcelInModal(e.dataTransfer.files[0]); };
    fi.onchange = () => { if (fi.files[0]) parseExcelInModal(fi.files[0]); };
  }

  function parseExcelInModal(file) {
    if (typeof XLSX === "undefined") { app().showToast("Excel parser loading..."); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const wb = XLSX.read(new Uint8Array(ev.target.result), { type: "array", raw: true });
        pendingWorkbook = { file, wb };
        renderModalSheetPreview(wb.SheetNames[0]);
      } catch {
        app().showToast("Invalid Excel/CSV file");
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function renderModalSheetPreview(sheetName) {
    const { file, wb } = pendingWorkbook;
    const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: "" });
    const nonEmpty = matrix.filter((row) => row.some((c) => String(c ?? "").trim() !== ""));
    if (nonEmpty.length < 2) { app().showToast("No data rows in worksheet."); return; }

    pendingHeaders = nonEmpty[0].map((h, i) => String(h || `Column_${i + 1}`).trim());
    pendingRawRows = nonEmpty.slice(1).map((arr) => {
      const obj = {};
      pendingHeaders.forEach((h, i) => { obj[h] = arr[i] ?? ""; });
      return obj;
    });

    const autoMap = {};
    MAPPABLE_FIELDS.forEach(([key, , kws]) => {
      const g = autoDetectColumn(pendingHeaders, kws);
      if (g) autoMap[key] = g;
    });
    const needsManual = !autoMap.name || !autoMap.category;

    const stage = document.getElementById("modalExcelStage");
    stage.hidden = false;
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;">
        <strong>${app().esc(file.name)} (${pendingRawRows.length} rows)</strong>
        ${wb.SheetNames.length > 1 ? `<select id="mSheetSel" class="select input-sm">${wb.SheetNames.map((s) => `<option value="${app().esc(s)}" ${s === sheetName ? "selected" : ""}>${app().esc(s)}</option>`).join("")}</select>` : ""}
      </div>
      <div style="margin-bottom:8px;">
        <button type="button" class="btn btn-outline btn-sm" id="btnToggleMapFields">${needsManual ? "Hide Column Mapping" : "Review / Edit Column Mapping"}</button>
      </div>
      <div id="mMappingBox" class="field-grid-2" ${needsManual ? "" : "hidden"} style="margin-bottom:10px;">
        ${MAPPABLE_FIELDS.map(([key, label]) => `
          <div class="field">
            <label>${label}</label>
            <select class="select input-sm modal-map-sel" data-map-key="${key}">
              <option value="">— Skip —</option>
              ${pendingHeaders.map((h) => `<option value="${app().esc(h)}" ${autoMap[key] === h ? "selected" : ""}>${app().esc(h)}</option>`).join("")}
            </select>
          </div>
        `).join("")}
      </div>
      <div class="muted" style="margin-bottom:8px;">Preview: ${pendingRawRows.slice(0, 3).map((r) => app().esc(r[autoMap.name || pendingHeaders[0]])).join(", ")}${pendingRawRows.length > 3 ? "..." : ""}</div>
      <div id="mImportDupWarn" class="warn-banner" hidden style="margin-bottom:10px;padding:10px;border-radius:8px;background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;font-size:0.8rem;"></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-primary" id="btnDoModalImport">Import ${pendingRawRows.length} Runners</button>
      </div>
    `;

    function getCurrentMappingAndRows() {
      const mapping = {};
      document.querySelectorAll(".modal-map-sel").forEach((sel) => { if (sel.value) mapping[sel.dataset.mapKey] = sel.value; });
      const mappedCols = new Set(Object.values(mapping));
      const mapped = pendingRawRows.map((row) => {
        const out = { extraFields: {} };
        Object.entries(mapping).forEach(([k, col]) => { out[k] = row[col]; });
        pendingHeaders.forEach((h) => { if (!mappedCols.has(h) && String(row[h] ?? "").trim() !== "") out.extraFields[h] = row[h]; });
        return out;
      });
      return { mapping, mapped };
    }

    function refreshDuplicatePreview() {
      const warnBox = document.getElementById("mImportDupWarn");
      const btn = document.getElementById("btnDoModalImport");
      if (!warnBox || !btn) return;
      const { mapping, mapped } = getCurrentMappingAndRows();
      const { cleanRows, duplicates } = R.detectImportDuplicates(mapped, raceState?.runners || []);
      const unmappedCats = [];
      if (!mapping.category) {
        unmappedCats.push("Race Category / Ticket Type column is not mapped.");
      } else {
        const seenBad = new Set();
        cleanRows.forEach(({ raw, sourceRow }) => {
          const norm = R.normalizeCategory(raw.category);
          if (!norm.known && !seenBad.has(norm.raw || "(empty)")) {
            seenBad.add(norm.raw || "(empty)");
            unmappedCats.push(`Row ${sourceRow}: "${norm.raw || "(empty)"}"`);
          }
        });
      }

      const msgs = [];
      if (unmappedCats.length > 0) {
        msgs.push(`<strong>⚠ Unmapped Category Detected (import blocked until mapped):</strong><ul style="margin:4px 0 0 16px;padding:0;max-height:90px;overflow-y:auto;">${unmappedCats.slice(0, 10).map((m) => `<li>${app().esc(m)}</li>`).join("")}</ul>`);
      }
      if (duplicates.length > 0) {
        msgs.push(`<strong>⚠ ${duplicates.length} Duplicate Registration(s) Detected (will be skipped, existing data preserved):</strong><ul style="margin:4px 0 0 16px;padding:0;max-height:110px;overflow-y:auto;">${duplicates.slice(0, 15).map((d) => `<li>Row ${d.rowIndex}: <strong>${app().esc(d.name)}</strong> — ${app().esc(d.reasons.join("; "))}</li>`).join("")}${duplicates.length > 15 ? `<li>...and ${duplicates.length - 15} more</li>` : ""}</ul>`);
      }

      if (msgs.length > 0) {
        warnBox.hidden = false;
        warnBox.innerHTML = msgs.join("<hr style='margin:8px 0;border:0;border-top:1px solid #FECACA;' />");
      } else {
        warnBox.hidden = true;
        warnBox.innerHTML = "";
      }
      btn.textContent = cleanRows.length > 0
        ? `Import ${cleanRows.length} New Runner(s)${duplicates.length ? ` (Skip ${duplicates.length} Dup)` : ""}`
        : `No New Runners to Import`;
      btn.disabled = cleanRows.length === 0 || unmappedCats.length > 0;
    }

    document.getElementById("mSheetSel")?.addEventListener("change", (e) => renderModalSheetPreview(e.target.value));
    document.querySelectorAll(".modal-map-sel").forEach((sel) => sel.addEventListener("change", refreshDuplicatePreview));
    refreshDuplicatePreview();

    document.getElementById("btnToggleMapFields").onclick = () => {
      const box = document.getElementById("mMappingBox");
      box.hidden = !box.hidden;
    };
    document.getElementById("btnDoModalImport").onclick = async () => {
      const { mapping, mapped } = getCurrentMappingAndRows();
      if (!mapping.name) { app().showToast("Please map Full Name column."); return; }
      if (!mapping.category) { app().showToast("Please map Race Category / Ticket Type column."); return; }
      const res = await mutateRace({ op: "import_batch", filename: file.name, sheetName, runners: mapped });
      pendingWorkbook = null;
      app().closeModal();
      const skipped = res?.skippedDuplicatesCount || 0;
      app().showToast(skipped > 0 ? `Imported new runners (${skipped} duplicate(s) skipped)` : `Imported ${mapped.length} runners`);
    };
  }

  // ONE-CLICK BIB GENERATION MODAL
  function openOneClickBibModal() {
    const runners = raceState?.runners || [];
    if (raceState?.settings?.bibLocked && runners.length === 0) {
      if (confirm("Reset BIB allocation cycle? Category counters will restart (1001 / 2001 / 3001 / 4001 / 5001). Warning: Previously distributed BIBs may conflict if reused.")) {
        mutateRace({ op: "reset_bib_cycle", confirm: true }).then(() => app().showToast("BIB allocation cycle reset"));
      }
      return;
    }

    const preview = R.generateBibPreview(runners, raceState.settings.categoryOrder, 1, "source");
    const hasUnmapped = preview.unmappedRunners && preview.unmappedRunners.length > 0;
    const html = `
      ${hasUnmapped ? `
        <div style="padding:10px;border-radius:8px;background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;font-size:0.82rem;margin-bottom:10px;">
          <strong>⚠ BIB Generation Blocked — ${preview.unmappedRunners.length} runner(s) have unknown/unmapped categories:</strong>
          <ul style="margin:4px 0 0 16px;padding:0;max-height:110px;overflow-y:auto;">
            ${preview.unmappedRunners.slice(0, 12).map((u) => `<li><strong>${app().esc(u.name)}</strong>: "${app().esc(u.categoryRaw || u.category)}"</li>`).join("")}
            ${preview.unmappedRunners.length > 12 ? `<li>...and ${preview.unmappedRunners.length - 12} more</li>` : ""}
          </ul>
          <div style="margin-top:4px;">Please edit these runners to a valid category before generating BIB numbers.</div>
        </div>
      ` : ""}
      <p class="muted" style="margin:0;">Category-wise BIB ranges (Open: 1001+, Men: 2001+, Women: 3001+, Kids: 4001+, Veterans: 5001+):</p>
      <div class="list-stack">
        ${preview.ranges.map((rng) => `
          <div class="list-row">
            <span><span class="cat-pill ${rng.colorClass}">${app().esc(rng.category)}</span> (${rng.count})</span>
            <strong>BIB ${rng.startBib} – ${rng.endBib}</strong>
          </div>
        `).join("")}
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="mCancel">Cancel</button>
        ${hasUnmapped ? "" : `<button type="submit" class="btn btn-orange">Confirm &amp; Lock BIBs</button>`}
      </div>
    `;
    app().openModal(`Generate & Lock BIBs (${runners.length} Runners)`, html, async (e) => {
      e.preventDefault();
      if (hasUnmapped) return;
      await mutateRace({ op: "generate_bibs", lock: true, sortWithin: "source" });
      app().closeModal();
      app().showToast("BIB numbers generated & locked!");
    });
    document.getElementById("mCancel").onclick = () => app().closeModal();
  }

  // RIGHT-SIDE RUNNER DETAILS DRAWER
  function openRunnerDrawer(runner = null) {
    const isEdit = Boolean(runner);
    let dirty = false;
    const backdrop = document.getElementById("runnerDrawerBackdrop");
    const form = document.getElementById("runnerDrawerForm");
    document.getElementById("drawerTitle").textContent = isEdit ? runner.name : "Add New Runner";
    document.getElementById("drawerSubtitle").textContent = isEdit ? `BIB: ${runner.bibNumber || "Unassigned"} • ID: ${runner.id}` : "New participant";

    const extraKeys = isEdit && runner.extraFields ? Object.keys(runner.extraFields) : [];
    const cats = raceState?.settings?.categoryOrder || R.DEFAULT_CATEGORIES;
    const waDisabled = isEdit && !runner.bibNumber;

    form.innerHTML = `
      ${isEdit && runner.bibNumber ? `<div class="list-row"><span>Locked BIB Number</span><span class="bib-badge assigned">${app().esc(runner.bibNumber)}</span></div>` : ""}
      ${isEdit ? `<div style="display:flex;gap:8px;align-items:center;"><button type="button" class="btn btn-orange btn-sm" id="drWaBtn" ${waDisabled ? "disabled" : ""}>Send / Resend WhatsApp</button>${runner.needsResend ? `<span class="pill pill-red">Updated – Resend Required</span>` : ""}</div>` : ""}
      <div class="field"><label>Full Name *</label><input class="input" id="drName" value="${app().esc(isEdit ? runner.name : "")}" required /></div>
      <div class="field-grid-2">
        <div class="field"><label>Mobile Number</label><input class="input" id="drPhone" value="${app().esc(isEdit ? runner.phone : "")}" /></div>
        <div class="field"><label>Alt Mobile</label><input class="input" id="drAltPhone" value="${app().esc(isEdit ? runner.altPhone : "")}" /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>DOB (Age 20 Dec 2026: <span id="drAge">${isEdit ? (R.calculateAgeOnEventDate(runner.dob) ?? "—") : "—"}</span>)</label><input class="input" type="date" id="drDob" value="${app().esc(isEdit ? runner.dob : "")}" /></div>
        <div class="field"><label>Gender</label>
          <select class="select" id="drGender">
            <option value="">Select</option>
            <option value="M" ${isEdit && runner.gender === "M" ? "selected" : ""}>Male (M)</option>
            <option value="F" ${isEdit && runner.gender === "F" ? "selected" : ""}>Female (F)</option>
          </select>
        </div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Race Category</label>
          <select class="select" id="drCat">
            ${cats.map((c) => `<option value="${app().esc(c)}" ${isEdit && runner.category === c ? "selected" : ""}>${app().esc(c)}</option>`).join("")}
            ${isEdit && !cats.includes(runner.category) ? `<option value="${app().esc(runner.category)}" selected>${app().esc(runner.category)} (Unmapped)</option>` : ""}
          </select>
        </div>
        <div class="field"><label>Numeric Jersey Size (28–48)</label>
          <select class="select" id="drJersey">
            <option value="">Select numeric size</option>
            ${R.NUMERIC_JERSEY_SIZES.map((s) => `<option value="${s}" ${isEdit && Number(runner.jerseySize) === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
      </div>
      <div id="drEligWarn" class="muted" style="color:var(--red);font-weight:600;"></div>
      <div class="field-grid-2">
        <div class="field"><label>Team / Club</label><input class="input" id="drTeam" value="${app().esc(isEdit ? runner.team : "")}" /></div>
        <div class="field"><label>Ticket ID</label><input class="input" id="drTicket" value="${app().esc(isEdit ? runner.ticketId : "")}" /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Registration ID</label><input class="input" id="drRegId" value="${app().esc(isEdit ? runner.registrationId : "")}" /></div>
        <div class="field"><label>Place</label><input class="input" id="drPlace" value="${app().esc(isEdit ? runner.place : "")}" /></div>
      </div>
      <div class="field"><label>Address</label><input class="input" id="drAddr" value="${app().esc(isEdit ? runner.address : "")}" /></div>
      <div class="field"><label>Additional Notes</label><input class="input" id="drNotes" value="${app().esc(isEdit ? runner.notes : "")}" /></div>
      ${extraKeys.map((k) => `<div class="field"><label>${app().esc(k)}</label><input class="input dr-extra" data-extra-key="${app().esc(k)}" value="${app().esc(runner.extraFields[k])}" /></div>`).join("")}
      <div class="modal-footer" style="position:sticky;bottom:0;background:var(--white);padding-top:10px;border-top:1px solid var(--border);">
        <button type="button" class="btn btn-outline" id="drCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Changes</button>
      </div>
    `;

    backdrop.hidden = false;

    function checkElig() {
      const dob = document.getElementById("drDob").value;
      document.getElementById("drAge").textContent = R.calculateAgeOnEventDate(dob) ?? "—";
      const warns = R.checkCategoryEligibility({
        dob,
        gender: document.getElementById("drGender").value,
        category: document.getElementById("drCat").value,
      });
      document.getElementById("drEligWarn").textContent = warns.join(" • ");
    }

    ["drDob", "drGender", "drCat"].forEach((id) => document.getElementById(id).addEventListener("change", checkElig));
    form.querySelectorAll("input, select").forEach((el) => el.addEventListener("input", () => { dirty = true; }));
    checkElig();

    const closeDrawer = () => {
      if (dirty && !confirm("Discard unsaved runner changes?")) return;
      backdrop.hidden = true;
    };

    document.getElementById("btnCloseRunnerDrawer").onclick = closeDrawer;
    document.getElementById("drCancel").onclick = closeDrawer;
    document.getElementById("drWaBtn")?.addEventListener("click", () => {
      if (dirty) { app().showToast("Save runner changes before sending WhatsApp."); return; }
      triggerWhatsAppHandoff(runner.id);
    });

    form.onsubmit = async (e) => {
      e.preventDefault();
      const extraFields = {};
      form.querySelectorAll(".dr-extra").forEach((inp) => { extraFields[inp.dataset.extraKey] = inp.value.trim(); });
      const jVal = document.getElementById("drJersey").value;
      await mutateRace({
        op: isEdit ? "edit_runner" : "add_runner",
        runnerId: isEdit ? runner.id : undefined,
        runner: {
          name: document.getElementById("drName").value.trim(),
          phone: document.getElementById("drPhone").value.trim(),
          altPhone: document.getElementById("drAltPhone").value.trim(),
          dob: document.getElementById("drDob").value,
          gender: document.getElementById("drGender").value,
          category: document.getElementById("drCat").value,
          jerseySize: jVal ? Number(jVal) : "",
          team: document.getElementById("drTeam").value.trim(),
          ticketId: document.getElementById("drTicket").value.trim(),
          registrationId: document.getElementById("drRegId").value.trim(),
          place: document.getElementById("drPlace").value.trim(),
          address: document.getElementById("drAddr").value.trim(),
          notes: document.getElementById("drNotes").value.trim(),
          extraFields,
        },
      });
      dirty = false;
      backdrop.hidden = true;
      app().showToast(isEdit ? "Runner updated" : "Runner added");
    };
  }

  function buildPassCaption(runner, ev) {
    const lines = [
      `Melattur Marathon 2026 - Official Runner Pass`,
      ``,
      `Name: ${runner.name || "Runner"}`,
      `BIB: ${runner.bibNumber}`,
      `Category: ${runner.category || "Open"}`,
    ];
    if (runner.jerseySize) lines.push(`Jersey Size: ${runner.jerseySize}`);
    if (runner.team) lines.push(`Team: ${runner.team}`);
    lines.push(``);
    lines.push(`Date: ${ev?.date || "Sunday, 20 December 2026"}`);
    lines.push(`${ev?.reportingTime || "Reporting: 6:00 AM"} | ${ev?.flagOffTime || "Flag-off: 6:30 AM onwards"}`);
    lines.push(`Venue: ${ev?.venue || "Jamjoom, Melattur"}`);
    lines.push(`Please carry this pass for race kit collection.`);
    return lines.join("\n");
  }

  function downloadCanvasBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function shareRunnerPassWithWhatsApp(r, existingCanvas) {
    if (!r || !r.bibNumber) {
      app().showToast("Assign a BIB number before sending Runner Pass.");
      return;
    }
    const PassCard = window.MarathonPassCard;
    if (!PassCard) {
      app().showToast("Pass card generator not loaded.");
      return;
    }
    const eventInfo = raceState?.settings?.eventInfo || R.DEFAULT_EVENT_INFO;
    const verifyUrl = `${location.origin}/verify?t=${encodeURIComponent(r.qrToken || "")}`;
    const canvas = existingCanvas || document.createElement("canvas");
    if (!existingCanvas) {
      await PassCard.renderToCanvas(canvas, r, eventInfo, verifyUrl, window.qrcode);
    }

    const safeName = String(r.name || "Runner").replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `Melattur_Marathon_2026_BIB_${r.bibNumber}_${safeName}.png`;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png", 1.0));
    if (!blob) {
      app().showToast("Could not generate Runner Pass PNG.");
      return;
    }

    const caption = buildPassCaption(r, eventInfo);
    const file = new File([blob], filename, { type: "image/png" });
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    // Mobile native file share when supported
    if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Melattur Marathon 2026 — BIB ${r.bibNumber}`,
          text: caption,
        });
        await mutateRace({ op: "log_whatsapp_attempt", runnerId: r.id });
        app().showToast("Shared & marked WhatsApp Sent");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }

    // Desktop (or fallback): copy PNG to clipboard + open WhatsApp chat for runner's phone
    let copied = false;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      downloadCanvasBlob(blob, filename);
    }

    const phoneRes = R.normalizePhone(r.phone);
    if (phoneRes.valid && phoneRes.normalized) {
      const waUrl = `https://wa.me/${phoneRes.normalized}?text=${encodeURIComponent(caption)}`;
      window.open(waUrl, "_blank", "noopener,noreferrer");
      await mutateRace({ op: "log_whatsapp_attempt", runnerId: r.id });
      app().showToast(copied ? "Pass card copied! Press Ctrl+V in WhatsApp to attach & send." : "PNG downloaded & WhatsApp opened!");
    } else {
      app().showToast(copied ? "Pass copied to clipboard (missing/invalid phone)." : "Pass PNG downloaded (missing/invalid phone).");
    }
  }

  async function triggerWhatsAppHandoff(runnerId) {
    const r = raceState.runners.find((x) => x.id === runnerId);
    if (!r) return;
    if (!r.bibNumber) { app().showToast("Generate BIB numbers before sending WhatsApp."); return; }
    if (!confirm(`Send Runner Pass to ${r.name} (BIB ${r.bibNumber}) via Official WhatsApp Cloud API?`)) return;
    try {
      app().showToast(`Sending pass to ${r.name}...`);
      const res = await sendRunnerViaCloudApi(r, null);
      app().showToast(`Sent to ${r.name} via Cloud API (${res.wamid.slice(0, 12)}...)`);
    } catch (err) {
      app().showToast(err.message || "Cloud API send failed");
    }
  }

  async function triggerBibCollectionSend(runnerId) {
    const r = raceState.runners.find((x) => x.id === runnerId);
    if (!r) return;
    if (!r.bibNumber) { app().showToast("Generate BIB numbers first."); return; }
    if (!confirm(`Send BIB Collection Notice (bib_kit_collection_2026) to ${r.name} (BIB ${r.bibNumber})?`)) return;
    try {
      app().showToast(`Sending BIB Collection notice to ${r.name}...`);
      const res = await sendRunnerViaCloudApi(r, null, "bib_kit_collection_2026");
      app().showToast(`BIB Collection sent to ${r.name} (${res.wamid.slice(0, 12)}...)`);
    } catch (err) {
      app().showToast(err.message || "BIB Collection send failed");
    }
  }

  async function openRunnerPassModal(runnerId) {
    const r = raceState?.runners.find((x) => x.id === runnerId);
    if (!r) return;
    if (!r.bibNumber) {
      app().showToast("Assign a BIB number before generating a Runner Pass.");
      return;
    }
    const PassCard = window.MarathonPassCard;
    if (!PassCard) {
      app().showToast("Pass card generator not loaded.");
      return;
    }

    const html = `
      <div style="text-align:center;">
        <canvas id="passPreviewCanvas" style="width:100%;max-width:340px;height:auto;border-radius:10px;border:1px solid var(--border);"></canvas>
      </div>
      <div class="muted" style="text-align:center;font-size:0.76rem;">
        1080 × 1440 px PNG • QR links to <code>/verify?t=${app().esc((r.qrToken || "").slice(0, 8))}...</code>
      </div>
      <div class="modal-footer" style="justify-content:space-between;flex-wrap:wrap;">
        <button type="button" class="btn btn-outline btn-sm" id="btnPassClose">Close</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" id="btnPassDownload">Download PNG</button>
          ${isAdmin() ? `<button type="button" class="btn btn-primary btn-sm" id="btnPassCloudWa">Send Pass API</button>
          <button type="button" class="btn btn-outline btn-sm" id="btnPassColWa">Send WA 2</button>` : ""}
          <button type="button" class="btn btn-orange btn-sm" id="btnPassShareWa">Manual WhatsApp</button>
        </div>
      </div>
    `;

    app().openModal(`Runner Pass — BIB #${r.bibNumber} (${r.name})`, html, (e) => e.preventDefault());
    const canvas = document.getElementById("passPreviewCanvas");
    const verifyUrl = `${location.origin}/verify?t=${encodeURIComponent(r.qrToken || "")}`;
    const eventInfo = raceState.settings?.eventInfo || R.DEFAULT_EVENT_INFO;
    try {
      await PassCard.renderToCanvas(canvas, r, eventInfo, verifyUrl, window.qrcode);
    } catch (err) {
      app().showToast(err.message || "Could not render runner pass");
    }

    const safeName = String(r.name || "Runner").replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `Melattur_Marathon_2026_BIB_${r.bibNumber}_${safeName}.png`;

    function getPngBlob() {
      return new Promise((resolve) => canvas.toBlob(resolve, "image/png", 1.0));
    }

    document.getElementById("btnPassClose").onclick = () => app().closeModal();
    document.getElementById("btnPassDownload").onclick = async () => {
      const blob = await getPngBlob();
      if (blob) {
        downloadCanvasBlob(blob, filename);
        app().showToast("Runner Pass PNG downloaded");
      }
    };

    document.getElementById("btnPassShareWa").onclick = async () => {
      await shareRunnerPassWithWhatsApp(r, canvas);
    };
    if (document.getElementById("btnPassCloudWa")) {
      document.getElementById("btnPassCloudWa").onclick = async () => {
        const btn = document.getElementById("btnPassCloudWa");
        btn.disabled = true;
        btn.textContent = "Sending...";
        try {
          const res = await sendRunnerViaCloudApi(r, canvas, "runner_pass_2026");
          app().showToast(`Sent via Cloud API (${res.wamid.slice(0, 14)}...)`);
        } catch (err) {
          app().showToast(err.message || "Cloud API send failed");
        } finally {
          btn.disabled = false;
          btn.textContent = "Send Pass API";
        }
      };
    }
    if (document.getElementById("btnPassColWa")) {
      document.getElementById("btnPassColWa").onclick = async () => {
        const btn = document.getElementById("btnPassColWa");
        btn.disabled = true;
        btn.textContent = "Sending...";
        try {
          const res = await sendRunnerViaCloudApi(r, null, "bib_kit_collection_2026");
          app().showToast(`WA 2 sent (${res.wamid.slice(0, 14)}...)`);
        } catch (err) {
          app().showToast(err.message || "WA 2 send failed");
        } finally {
          btn.disabled = false;
          btn.textContent = "Send WA 2";
        }
      };
    }
  }

  async function renderPassPngDataUrl(r, existingCanvas) {
    const PassCard = window.MarathonPassCard;
    if (!PassCard) throw new Error("Pass card generator not loaded.");
    const eventInfo = raceState?.settings?.eventInfo || R.DEFAULT_EVENT_INFO;
    const verifyUrl = `${location.origin}/verify?t=${encodeURIComponent(r.qrToken || "")}`;
    const canvas = existingCanvas || document.createElement("canvas");
    if (!existingCanvas) {
      await PassCard.renderToCanvas(canvas, r, eventInfo, verifyUrl, window.qrcode);
    }
    return canvas.toDataURL("image/png");
  }

  async function sendRunnerViaCloudApi(r, existingCanvas = null, templateName = "runner_pass_2026") {
    const isBibCol = templateName === "bib_kit_collection_2026";
    const imageBase64 = isBibCol ? undefined : await renderPassPngDataUrl(r, existingCanvas);
    const csrfMatch = document.cookie.match(/(?:^|;\s*)mm26_csrf=([^;]+)/);
    const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : "";
    const res = await fetch("/api/whatsapp-send", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({
        runnerId: r.id,
        template: templateName,
        ...(imageBase64 ? { imageBase64 } : {}),
        expectedVersion: raceState?.version,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (data.raceState) {
      raceState = data.raceState;
      overview = R.computeRaceOverview(raceState);
      renderDirectoryPage();
    } else if (data.runner && raceState) {
      const idx = raceState.runners.findIndex((x) => x.id === data.runner.id);
      if (idx !== -1) raceState.runners[idx] = data.runner;
      if (data.version) raceState.version = data.version;
      overview = data.overview || R.computeRaceOverview(raceState);
      renderDirectoryPage();
    }
    if (!res.ok || !data.ok) {
      const err = new Error(data.error || `API Error (${res.status})`);
      err.metaCode = data.metaCode || null;
      err.httpStatus = res.status;
      throw err;
    }
    return data;
  }

  function hasTplSent(runner, tplName) {
    const st = runner.whatsappTemplates?.[tplName]?.status;
    if (st === "failed") return false;
    if (st === "sent") return true;
    return (runner.whatsappAttempts || []).some(
      (a) => a.method === "cloud_api" && (a.template || "runner_pass_2026") === tplName
    );
  }

  function get24hUniqueCloudApiCount(runners) {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    let count = 0;
    (runners || []).forEach((r) => {
      const sentRecent = (r.whatsappAttempts || []).some(
        (a) => a.method === "cloud_api" && Date.parse(a.at || "") >= cutoff
      );
      if (sentRecent) count += 1;
    });
    return count;
  }

  function get24hQuotaResetInfo(runners) {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const cutoff = now - dayMs;
    let earliestMs = Infinity;
    (runners || []).forEach((r) => {
      (r.whatsappAttempts || []).forEach((a) => {
        if (a.method !== "cloud_api") return;
        const ts = Date.parse(a.at || "");
        if (Number.isFinite(ts) && ts >= cutoff && ts < earliestMs) {
          earliestMs = ts;
        }
      });
    });
    if (!Number.isFinite(earliestMs)) {
      return { hasActiveWindow: false, resetAtText: "Now", countdownText: "Available now" };
    }
    const resetMs = earliestMs + dayMs;
    const diffMs = Math.max(0, resetMs - now);
    const hrs = Math.floor(diffMs / 3600000);
    const mins = Math.ceil((diffMs % 3600000) / 60000);
    const resetDate = new Date(resetMs);
    const resetAtText = resetDate.toLocaleString("en-IN", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    const countdownText = diffMs <= 0 ? "Available now" : `in ${hrs}h ${mins}m`;
    return { hasActiveWindow: true, resetMs, resetAtText, countdownText };
  }

  function isQuotaOrRateLimitError(err) {
    const code = Number(err?.metaCode);
    if ([4, 17, 32, 200, 613, 130429, 131042, 131048, 131056].includes(code)) return true;
    if (Number(err?.httpStatus) === 429) return true;
    const msg = String(err?.message || "");
    return /rate\s*limit|spam|quota|too many|limit\s*reached|api\s*access\s*blocked|payment/i.test(msg);
  }

  function showQuotaExhaustedPopup(resetInfo, detailText = "") {
    document.getElementById("waQuotaPopupOverlay")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "waQuotaPopupOverlay";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;";
    const timeLine = resetInfo?.hasActiveWindow
      ? `<strong>${app().esc(resetInfo.resetAtText)}</strong> (${app().esc(resetInfo.countdownText)})`
      : "<strong>Later today (when 24h window clears)</strong>";
    overlay.innerHTML = `
      <div style="background:#fff;border-radius:12px;max-width:380px;width:100%;padding:18px 20px;box-shadow:0 20px 40px rgba(0,0,0,0.25);border:1px solid #fed7aa;">
        <div style="font-size:1rem;font-weight:700;color:#c2410c;margin-bottom:8px;">⏳ Quota / Rate Limit Exhausted</div>
        <p style="font-size:0.88rem;color:#334155;margin:0 0 10px;">ഇന്നത്തെ WhatsApp API quota / limit തീർന്നു. Batch സുരക്ഷിതമായി നിർത്തിയിട്ടുണ്ട്.</p>
        <div style="background:#fff7ed;border:1px solid #fdba74;border-radius:8px;padding:10px 12px;font-size:0.85rem;color:#9a3412;margin-bottom:10px;">
          അടുത്തത് അയക്കാൻ തുടങ്ങാവുന്ന സമയം:<br/>${timeLine}
        </div>
        ${detailText ? `<div style="font-size:0.78rem;color:#64748b;margin-bottom:12px;">Reason: ${app().esc(detailText)}</div>` : ""}
        <div style="text-align:right;">
          <button type="button" class="btn btn-orange btn-sm" id="btnCloseQuotaPopup">OK</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    document.getElementById("btnCloseQuotaPopup").onclick = () => overlay.remove();
    overlay.onclick = (ev) => {
      if (ev.target === overlay) overlay.remove();
    };
  }

  async function openCloudWaBatchModal() {
    let cfg;
    try {
      const r = await fetch("/api/whatsapp-send", { credentials: "same-origin" });
      cfg = await r.json();
    } catch {
      app().showToast("Could not check Cloud API status");
      return;
    }
    if (!cfg.configured) {
      app().showToast("WHATSAPP_CLOUD_TOKEN is not set in Vercel yet.");
      return;
    }

    const passTpl = cfg.templateName || "runner_pass_2026";
    const colTpl = cfg.bibCollectionTemplate || "bib_kit_collection_2026";
    const allAssigned = (raceState?.runners || []).filter((r) => r.bibNumber);
    const sentLast24h = get24hUniqueCloudApiCount(allAssigned);
    const remainingDailyQuota = Math.max(0, 250 - sentLast24h);
    const initialResetInfo = get24hQuotaResetInfo(allAssigned);

    const isSunriseTeam = (r) => String(r.team || "").toLowerCase().includes("sunrise");
    const prioritizeNonSunrise = (list) => [
      ...list.filter((r) => !isSunriseTeam(r)),
      ...list.filter((r) => isSunriseTeam(r)),
    ];

    const pendingPass = prioritizeNonSunrise(allAssigned.filter((r) => !hasTplSent(r, passTpl) || r.needsResend));
    const pendingCol = prioritizeNonSunrise(allAssigned.filter((r) => !hasTplSent(r, colTpl)));
    const pendingEither = prioritizeNonSunrise(allAssigned.filter((r) => !hasTplSent(r, passTpl) || !hasTplSent(r, colTpl) || r.needsResend));

    let bibColApproved = false;

    const html = `
      <div class="list-stack" style="margin-bottom:10px;">
        <div class="list-row">
          <span><strong>${app().esc(passTpl)}</strong> (${app().esc(cfg.templateLang)})</span>
          <span id="waPassStatusBadge" class="pill">Checking...</span>
        </div>
        <div class="list-row">
          <span><strong>${app().esc(colTpl)}</strong> (${app().esc(cfg.templateLang)})</span>
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <span id="waColStatusBadge" class="pill">Checking...</span>
            <button type="button" class="btn btn-outline btn-sm" id="btnCheckTplStatus">Refresh</button>
          </span>
        </div>
        <div class="list-row"><span>24h Daily Limit Used</span><strong>${sentLast24h} / 250 unique runners</strong></div>
        ${remainingDailyQuota === 0 && initialResetInfo.hasActiveWindow ? `<div class="list-row" style="color:#c2410c;"><span>Next Quota Window</span><strong>${app().esc(initialResetInfo.resetAtText)} (${app().esc(initialResetInfo.countdownText)})</strong></div>` : ""}
        <div class="list-row"><span>Pending for Selected Mode</span><strong id="waTargetTotal">${pendingEither.length}</strong></div>
      </div>
      <div class="field">
        <label>Send Mode</label>
        <select id="waBatchMode" class="select">
          <option value="both">Both: ${app().esc(passTpl)} first, then ${app().esc(colTpl)} (if Approved)</option>
          <option value="pass">${app().esc(passTpl)} Only (${pendingPass.length} pending)</option>
          <option value="collection">${app().esc(colTpl)} Only (${pendingCol.length} pending — requires Approved)</option>
        </select>
      </div>
      <div class="field">
        <label>How many unique runners in this batch? (Remaining today: ${remainingDailyQuota})</label>
        <input type="number" class="input" id="waBatchLimit" min="1" max="${Math.max(1, pendingEither.length)}" value="${Math.max(1, Math.min(remainingDailyQuota || 250, pendingEither.length))}" required />
      </div>
      <div id="waBatchProgressBox" hidden style="margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:8px;background:#F8FAFC;">
        <div style="display:flex;justify-content:space-between;font-size:0.85rem;margin-bottom:6px;">
          <span>Sent: <strong id="waProgSent" style="color:var(--green);">0</strong></span>
          <span>Failed: <strong id="waProgFail" style="color:var(--red);">0</strong></span>
          <span>Remaining: <strong id="waProgRem">${pendingEither.length}</strong></span>
        </div>
        <div id="waBatchLog" class="muted" style="max-height:140px;overflow-y:auto;font-size:0.78rem;"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="btnWaBatchCancel">Close</button>
        <button type="submit" class="btn btn-orange" id="btnWaBatchStart">Start Cloud API Send</button>
      </div>
    `;

    let stopRequested = false;
    function getActiveTargets() {
      const mode = document.getElementById("waBatchMode")?.value || "both";
      if (mode === "pass") return pendingPass;
      if (mode === "collection") return pendingCol;
      return bibColApproved ? pendingEither : pendingPass;
    }

    function updateBatchCountUI() {
      const list = getActiveTargets();
      document.getElementById("waTargetTotal").textContent = String(list.length);
      const lim = document.getElementById("waBatchLimit");
      if (lim) {
        lim.max = String(Math.max(1, list.length));
        lim.value = String(Math.max(1, Math.min(remainingDailyQuota || 250, list.length)));
      }
      const mode = document.getElementById("waBatchMode")?.value || "both";
      const startBtn = document.getElementById("btnWaBatchStart");
      if (startBtn && startBtn.textContent !== "Sending...") {
        startBtn.disabled = (mode === "collection" && !bibColApproved) || list.length === 0;
      }
    }

    async function refreshTemplateStatuses() {
      const btn = document.getElementById("btnCheckTplStatus");
      const passBadge = document.getElementById("waPassStatusBadge");
      const colBadge = document.getElementById("waColStatusBadge");
      if (btn) { btn.disabled = true; btn.textContent = "..."; }
      try {
        const res = await fetch("/api/whatsapp-send?checkTemplate=1", { credentials: "same-origin" });
        const d = await res.json();
        const tpls = d.templates || {};
        const p = tpls[passTpl] || { status: d.status, label: d.label, category: d.category, approved: d.status === "APPROVED" };
        const c = tpls[colTpl] || { status: "NOT_FOUND", label: "Not Found", approved: false };
        bibColApproved = Boolean(c.approved);

        const paint = (el, info) => {
          if (!el) return;
          if (!res.ok || !d.ok) { el.className = "pill pill-red"; el.textContent = d.error || "Error"; }
          else if (info.approved) { el.className = "pill pill-green"; el.textContent = `✓ Active (${info.category || "UTILITY"})`; }
          else if (info.status === "PENDING") { el.className = "pill pill-orange"; el.textContent = "⏳ Reviewing"; }
          else { el.className = "pill pill-red"; el.textContent = info.label || info.status; }
        };
        paint(passBadge, p);
        paint(colBadge, c);
        updateBatchCountUI();
      } catch {
        if (passBadge) { passBadge.className = "pill pill-red"; passBadge.textContent = "Network error"; }
        if (colBadge) { colBadge.className = "pill pill-red"; colBadge.textContent = "Network error"; }
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = "Refresh"; }
      }
    }

    app().openModal("Official WhatsApp Cloud API — Batch Send", html, async (e) => {
      e.preventDefault();
      const mode = document.getElementById("waBatchMode")?.value || "both";
      if (mode === "collection" && !bibColApproved) {
        app().showToast(`${colTpl} is not APPROVED yet.`);
        return;
      }
      const activeList = getActiveTargets();
      if (activeList.length === 0) {
        app().showToast("No pending runners for this mode.");
        return;
      }
      const limit = Math.max(1, Math.min(activeList.length, parseInt(document.getElementById("waBatchLimit").value, 10) || 1));
      const targets = activeList.slice(0, limit);
      const startBtn = document.getElementById("btnWaBatchStart");
      const cancelBtn = document.getElementById("btnWaBatchCancel");
      const progBox = document.getElementById("waBatchProgressBox");
      const logEl = document.getElementById("waBatchLog");

      stopRequested = false;
      startBtn.disabled = true;
      startBtn.textContent = "Sending...";
      cancelBtn.textContent = "Stop";
      progBox.hidden = false;

      let sent = 0;
      let failed = 0;
      let quotaStopped = false;
      let quotaReason = "";
      for (let i = 0; i < targets.length; i++) {
        if (stopRequested) {
          logEl.innerHTML = `<div>Stopped by user after ${i} runner(s).</div>` + logEl.innerHTML;
          break;
        }
        const r = targets[i];
        let runnerOk = true;
        let sentPassThisRunner = false;
        if (mode === "both" || mode === "pass") {
          if (!hasTplSent(r, passTpl) || r.needsResend) {
            try {
              await sendRunnerViaCloudApi(r, null, passTpl);
              sent += 1;
              sentPassThisRunner = true;
              logEl.innerHTML = `<div style="color:var(--green);">✓ BIB ${app().esc(r.bibNumber)} (${app().esc(r.name)}) [${passTpl}]</div>` + logEl.innerHTML;
            } catch (err) {
              runnerOk = false;
              failed += 1;
              logEl.innerHTML = `<div style="color:var(--red);">✕ BIB ${app().esc(r.bibNumber)} (${app().esc(r.name)}) [${passTpl}]: ${app().esc(err.message)}</div>` + logEl.innerHTML;
              if (isQuotaOrRateLimitError(err)) {
                quotaStopped = true;
                quotaReason = err.message;
              }
            }
          }
        }
        if (!quotaStopped && !stopRequested && runnerOk && (mode === "collection" || (mode === "both" && bibColApproved))) {
          if (!hasTplSent(r, colTpl)) {
            if (sentPassThisRunner) {
              await new Promise((resolve) => setTimeout(resolve, 2500));
            }
            if (!stopRequested) {
              try {
                await sendRunnerViaCloudApi(r, null, colTpl);
                sent += 1;
                logEl.innerHTML = `<div style="color:var(--green);">✓ BIB ${app().esc(r.bibNumber)} (${app().esc(r.name)}) [${colTpl}]</div>` + logEl.innerHTML;
              } catch (err) {
                failed += 1;
                logEl.innerHTML = `<div style="color:var(--red);">✕ BIB ${app().esc(r.bibNumber)} (${app().esc(r.name)}) [${colTpl}]: ${app().esc(err.message)}</div>` + logEl.innerHTML;
                if (isQuotaOrRateLimitError(err)) {
                  quotaStopped = true;
                  quotaReason = err.message;
                }
              }
            }
          }
        }
        document.getElementById("waProgSent").textContent = String(sent);
        document.getElementById("waProgFail").textContent = String(failed);
        document.getElementById("waProgRem").textContent = String(targets.length - (i + 1));
        if (quotaStopped) {
          logEl.innerHTML = `<div style="color:#c2410c;font-weight:600;">⏳ Quota / Rate limit reached. Stopping batch.</div>` + logEl.innerHTML;
          break;
        }
        if (i < targets.length - 1 && !stopRequested) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      }
      startBtn.disabled = false;
      startBtn.type = "button";
      startBtn.textContent = "Done";
      startBtn.onclick = () => app().closeModal();
      cancelBtn.textContent = "Close";
      const postResetInfo = get24hQuotaResetInfo(raceState?.runners || []);
      const postRemaining = Math.max(0, 250 - get24hUniqueCloudApiCount((raceState?.runners || []).filter((x) => x.bibNumber)));
      if (quotaStopped || (postRemaining === 0 && activeList.length > targets.length)) {
        showQuotaExhaustedPopup(postResetInfo, quotaReason || "24h daily limit reached.");
      }
      app().showToast(`Batch finished: ${sent} sent, ${failed} failed`);
    });

    document.getElementById("waBatchMode")?.addEventListener("change", updateBatchCountUI);
    document.getElementById("btnCheckTplStatus")?.addEventListener("click", refreshTemplateStatuses);
    refreshTemplateStatuses();

    document.getElementById("btnWaBatchCancel").onclick = () => {
      if (document.getElementById("btnWaBatchStart")?.textContent === "Sending...") {
        stopRequested = true;
      } else {
        app().closeModal();
      }
    };
  }

  // EXPORT DROPDOWN
  function exportRaceExcel(kind) {
    let list = kind === "filtered" ? getFilteredRunners() : [...(raceState?.runners || [])];
    const today = new Date().toISOString().slice(0, 10);

    if (kind === "jersey") {
      const counts = {};
      list.forEach((r) => {
        const k = r.jerseySize ? String(r.jerseySize) : "Unmapped";
        if (!counts[k]) counts[k] = { total: 0, distributed: 0, pending: 0 };
        counts[k].total += 1;
        if (r.distribution?.jersey?.status === "done") counts[k].distributed += 1;
        else counts[k].pending += 1;
      });
      const rows = [["Jersey Size", "Total Required", "Distributed", "Pending"], ...Object.entries(counts).map(([sz, c]) => [sz, c.total, c.distributed, c.pending])];
      downloadXlsx(rows, `Melattur_Marathon_2026_jersey_requirements_${today}.xlsx`, false);
      return;
    }

    if (kind === "category") list.sort((a, b) => String(a.category).localeCompare(String(b.category)));
    else if (kind === "wa-pending") list = list.filter((r) => r.distribution?.whatsappSent?.status !== "done");
    else if (kind === "dist-pending") list = list.filter((r) => !R.computeRunnerCompletion(r).isComplete);
    else if (kind === "tomorrow-pickup") list = list.filter((r) => r.distribution?.tomorrowPickup?.status === "done");
    else if (kind === "completed") list = list.filter((r) => R.computeRunnerCompletion(r).isComplete);

    const headers = ["BIB", "Name", "Mobile", "DOB", "Gender", "Category", "Jersey Size", "Team", "Ticket ID", "WhatsApp", "BIB Collected", "Jersey", "Food", "Medal", "Certificate", "Tomorrow Pickup"];
    const rows = [
      headers,
      ...list.map((r) => {
        const d = r.distribution || {};
        return [
          r.bibNumber || "", r.name || "", r.phone || "", r.dob || "", r.gender || "",
          r.category || "", r.jerseySize || "", r.team || "", r.ticketId || "",
          d.whatsappSent?.status || "pending", d.physicalBib?.status || "pending",
          d.jersey?.status || "pending", d.food?.status || "pending",
          d.medal?.status || "pending", d.certificate?.status || "pending", d.tomorrowPickup?.status || "pending",
        ].map((c) => R.escapeCsvFormula(c));
      }),
    ];
    downloadXlsx(rows, `Melattur_Marathon_2026_${kind}_${today}.xlsx`, true);
  }

  function downloadXlsx(aoa, filename, preserveBibCol) {
    if (typeof XLSX === "undefined") { app().showToast("Excel exporter not loaded."); return; }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    if (preserveBibCol) {
      for (let i = 1; i < aoa.length; i++) {
        const ref = XLSX.utils.encode_cell({ r: i, c: 0 });
        if (ws[ref]) ws[ref].t = "s";
      }
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Runners");
    XLSX.writeFile(wb, filename);
    app().showToast("Excel exported");
  }

  // EVENT LISTENERS
  document.getElementById("btnOpenExcelModal")?.addEventListener("click", openExcelUploadModal);
  document.getElementById("btnOneClickBib")?.addEventListener("click", openOneClickBibModal);
  document.getElementById("btnSendCloudWaBatch")?.addEventListener("click", openCloudWaBatchModal);
  document.getElementById("btnAddRaceRunner")?.addEventListener("click", () => openRunnerDrawer(null));

  document.getElementById("btnToggleUploadedFiles")?.addEventListener("click", () => {
    const body = document.getElementById("uploadedFilesBody");
    const chev = document.getElementById("uploadedFilesChevron");
    const open = body.hidden;
    body.hidden = !open;
    chev.textContent = open ? "▾" : "▸";
  });

  const btnExport = document.getElementById("btnExportDropdown");
  const exportMenu = document.getElementById("exportMenu");
  if (btnExport && exportMenu) {
    btnExport.onclick = (e) => { e.stopPropagation(); exportMenu.hidden = !exportMenu.hidden; };
    exportMenu.onclick = () => { exportMenu.hidden = true; };
    document.addEventListener("click", (e) => { if (!exportMenu.hidden && !e.target.closest(".export-menu-wrap")) exportMenu.hidden = true; });
  }

  document.getElementById("dirSearch")?.addEventListener("input", () => { dirPage = 1; renderTableAndCards(); });
  ["dirCatFilter", "dirJerseyFilter", "dirTeamFilter", "dirStatusFilter", "dirSortFilter"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => { dirPage = 1; renderTableAndCards(); });
  });
  document.getElementById("btnClearDirFilters")?.addEventListener("click", () => {
    document.getElementById("dirSearch").value = "";
    document.getElementById("dirCatFilter").value = "all";
    document.getElementById("dirJerseyFilter").value = "all";
    document.getElementById("dirTeamFilter").value = "all";
    document.getElementById("dirStatusFilter").value = "all";
    const sortEl = document.getElementById("dirSortFilter");
    if (sortEl) sortEl.value = "default";
    dirPage = 1;
    renderTableAndCards();
  });

  document.addEventListener("change", async (e) => {
    const cb = e.target.closest("[data-dist-check]");
    if (!cb) return;
    const runnerId = cb.dataset.distCheck;
    const item = cb.dataset.distItem;
    const wantDone = cb.checked;
    if (!wantDone && item !== "whatsappSent" && item !== "whatsapp2Sent") {
      if (!confirm(`Revert "${item}" back to pending?`)) {
        cb.checked = true;
        return;
      }
    }
    try {
      await mutateRace({ op: "update_distribution", runnerId, item, status: wantDone ? "done" : "pending" });
    } catch {
      cb.checked = !wantDone; // Rollback on failure
    }
  });

  document.addEventListener("click", async (e) => {
    const editBtn = e.target.closest("[data-edit-race-runner]");
    if (editBtn) {
      const r = raceState?.runners.find((x) => x.id === editBtn.dataset.editRaceRunner);
      if (r) openRunnerDrawer(r);
      return;
    }

    const delBtn = e.target.closest("[data-del-race-runner]");
    if (delBtn) {
      const r = raceState?.runners.find((x) => x.id === delBtn.dataset.delRaceRunner);
      if (r && confirm(`Delete runner ${r.name} (BIB ${r.bibNumber || "None"})? Deleted BIBs are never reused.`)) {
        await mutateRace({ op: "delete_runner", runnerId: r.id });
        app().showToast("Runner deleted");
      }
      return;
    }

    const waBtn = e.target.closest("[data-wa-runner]");
    if (waBtn) { await triggerWhatsAppHandoff(waBtn.dataset.waRunner); return; }

    const kitMsgBtn = e.target.closest("[data-kitmsg-runner]");
    if (kitMsgBtn) { await triggerBibCollectionSend(kitMsgBtn.dataset.kitmsgRunner); return; }

    const passBtn = e.target.closest("[data-pass-runner]");
    if (passBtn) { openRunnerPassModal(passBtn.dataset.passRunner); return; }

    const delBatchBtn = e.target.closest("[data-del-batch]");
    if (delBatchBtn) {
      const b = raceState.batches.find((x) => x.id === delBatchBtn.dataset.delBatch);
      if (!b) return;
      const cnt = raceState.runners.filter((r) => r.batchId === b.id).length;
      const bibs = raceState.runners.filter((r) => r.batchId === b.id && r.bibNumber).length;
      if (!confirm(`PERMANENT DELETION\n\nFile: ${b.filename}\nRunners: ${cnt}\nAssigned BIBs: ${bibs}\n\nDelete this Excel batch and all its runner records?`)) return;
      await mutateRace({ op: "delete_batch", batchId: b.id, confirm: true });
      app().showToast(`Deleted ${b.filename}`);
      return;
    }

    const expBtn = e.target.closest("[data-race-export]");
    if (expBtn) {
      exportRaceExcel(expBtn.dataset.raceExport);
      return;
    }

    const bakBtn = e.target.closest("[data-race-backup]");
    if (bakBtn) {
      const mode = bakBtn.dataset.raceBackup;
      if (mode === "download") {
        const res = await fetch("/api/race?backup=1", { credentials: "same-origin" });
        const data = await res.json();
        if (!res.ok || !data.ok) { app().showToast(data.error || "Backup failed"); return; }
        const blob = new Blob([JSON.stringify(data.backup, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Melattur_Marathon_2026_Race_Backup_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        app().showToast("Race database JSON backup downloaded");
      } else if (mode === "restore") {
        document.getElementById("inputRestoreRaceBackup")?.click();
      } else if (mode === "auto") {
        if (!confirm("Restore the last automatic pre-deletion Race DB snapshot?")) return;
        await mutateRace({ op: "restore_race_backup", useAutoBackup: true });
        app().showToast("Restored last automatic Race DB backup!");
      }
    }
  });

  document.getElementById("inputRestoreRaceBackup")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      const count = backup?.raceState?.runners?.length ?? 0;
      if (!confirm(`Restore Race DB backup from ${file.name} (${count} runners)? An automatic snapshot of the current state will be saved first.`)) return;
      await mutateRace({ op: "restore_race_backup", backup });
      app().showToast(`Restored ${count} runners from backup!`);
    } catch (err) {
      app().showToast(err.message || "Invalid race backup JSON file");
    }
  });

  window.MarathonRaceUI = {
    load,
    getRunners: () => (raceState?.runners?.length ? raceState.runners : volunteerRunners) || [],
  };
})();
