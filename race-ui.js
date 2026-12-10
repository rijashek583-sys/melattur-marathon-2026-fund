(function () {
  const R = window.MarathonRace;
  let raceState = null;
  let overview = null;
  let volunteerVersion = 1;
  let volunteerRunners = [];
  let dirPage = 1;
  const PAGE_SIZE = 50;
  let activeReportKind = "master";

  let pendingWorkbook = null;
  let pendingRawRows = [];
  let pendingHeaders = [];

  function app() {
    return window.MM26App;
  }

  async function load() {
    const data = await app().apiFetch("/api/race");
    if (data.role === "volunteer") {
      volunteerVersion = data.version;
      volunteerRunners = data.runners || [];
      overview = data.overview;
      renderQuickMode();
      return;
    }
    raceState = data.raceState;
    overview = data.overview;
    renderAll();
  }

  async function mutateRace(payload) {
    const expectedVersion = app().getRole() === "volunteer" ? volunteerVersion : raceState?.version;
    try {
      const data = await app().apiFetch("/api/race", {
        method: "POST",
        body: JSON.stringify({ ...payload, expectedVersion }),
      });
      if (data.role === "volunteer") {
        volunteerVersion = data.version;
        volunteerRunners = data.runners || [];
        renderQuickMode();
        return data;
      }
      raceState = data.raceState;
      overview = data.overview;
      renderAll();
      return data;
    } catch (err) {
      if (String(err.message || "").includes("Conflict")) {
        await load();
      }
      app().showToast(err.message || "Race update failed");
      throw err;
    }
  }

  function renderAll() {
    if (!raceState || !overview) return;
    const badge = document.getElementById("navBadgeRunners");
    if (badge) {
      badge.textContent = overview.totalRunners;
      badge.style.display = overview.totalRunners > 0 ? "inline-flex" : "none";
    }
    renderOverview();
    renderExcelBatches();
    renderDirectory();
    renderBibManagement();
    renderWhatsApp();
    renderQuickMode();
    renderReports();
  }

  // 1. RACE OVERVIEW
  function renderOverview() {
    const o = overview;
    document.getElementById("raceOverviewKpiGrid").innerHTML = `
      <div class="kpi accent-navy"><div class="kpi-label">Total Runners</div><div class="kpi-val">${o.totalRunners}</div></div>
      <div class="kpi accent-orange"><div class="kpi-label">BIBs Assigned</div><div class="kpi-val">${o.bibAssigned}</div><div class="kpi-sub">${o.bibLocked ? "Locked" : "Draft / Pending"}</div></div>
      <div class="kpi accent-green"><div class="kpi-label">WhatsApp Sent</div><div class="kpi-val">${o.whatsappSent}</div><div class="kpi-sub">Pending: ${o.whatsappPending}</div></div>
      <div class="kpi"><div class="kpi-label">Physical BIB</div><div class="kpi-val">${o.physicalBibDistributed}</div></div>
      <div class="kpi"><div class="kpi-label">Jerseys Distributed</div><div class="kpi-val">${o.jerseysDistributed}</div></div>
      <div class="kpi"><div class="kpi-label">Food Distributed</div><div class="kpi-val">${o.foodDistributed}</div></div>
      <div class="kpi"><div class="kpi-label">Medals Distributed</div><div class="kpi-val">${o.medalsDistributed}</div></div>
      <div class="kpi"><div class="kpi-label">Certificates</div><div class="kpi-val">${o.certificatesDistributed}</div></div>
      <div class="kpi accent-green"><div class="kpi-label">Fully Completed</div><div class="kpi-val">${o.fullyCompleted}</div><div class="kpi-sub">Pending: ${o.pendingDistributions}</div></div>
    `;

    const cats = Object.entries(o.categoryCounts);
    document.getElementById("raceCategoryCounts").innerHTML = cats.length
      ? cats.map(([c, n]) => `<div class="list-row"><span>${app().esc(c)}</span><strong>${n}</strong></div>`).join("")
      : `<p class="muted">No runners imported yet.</p>`;

    const jerseys = Object.entries(o.jerseyCounts);
    document.getElementById("raceJerseyCounts").innerHTML = jerseys.length
      ? jerseys.map(([j, n]) => `<div class="list-row"><span>Size ${app().esc(j)}</span><strong>${n}</strong></div>`).join("")
      : `<p class="muted">No jersey data yet.</p>`;
  }

  // 2. EXCEL MANAGEMENT
  const MAPPABLE_FIELDS = [
    ["name", "Full Name *", ["name", "full name", "runner name", "participant"]],
    ["phone", "Mobile Number", ["phone", "mobile", "contact", "whatsapp"]],
    ["altPhone", "Alternative Mobile", ["alt", "alternative", "secondary phone"]],
    ["dob", "Date of Birth", ["dob", "birth", "date of birth"]],
    ["age", "Age", ["age"]],
    ["gender", "Gender", ["gender", "sex"]],
    ["category", "Race Category", ["category", "race", "event"]],
    ["jerseyRaw", "Jersey Size (Numeric 28-48)", ["jersey", "tshirt", "t-shirt", "size"]],
    ["team", "Team / Club", ["team", "club", "group"]],
    ["registrationId", "Registration ID", ["reg id", "registration id", "reg no"]],
    ["ticketId", "Ticket ID", ["ticket", "order id", "order"]],
    ["address", "Address", ["address"]],
    ["place", "Place / City", ["place", "city", "town"]],
    ["notes", "Additional Notes", ["note", "remark", "comment"]],
  ];

  function autoDetectColumn(headers, keywords) {
    const lower = headers.map((h) => String(h || "").toLowerCase().trim());
    for (const kw of keywords) {
      const idx = lower.findIndex((h) => h === kw || h.includes(kw));
      if (idx !== -1) return headers[idx];
    }
    return "";
  }

  function handleExcelFile(file) {
    if (!file || typeof XLSX === "undefined") {
      app().showToast("Excel parser not loaded.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const wb = XLSX.read(new Uint8Array(ev.target.result), { type: "array", raw: true });
        pendingWorkbook = { file, wb };
        renderSheetMapping(wb.SheetNames[0]);
      } catch {
        app().showToast("Could not read Excel/CSV file.");
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function renderSheetMapping(sheetName) {
    const { file, wb } = pendingWorkbook;
    const sheet = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
    const nonEmpty = matrix.filter((row) => row.some((c) => String(c ?? "").trim() !== ""));
    if (nonEmpty.length < 2) {
      app().showToast("Selected worksheet has no data rows.");
      return;
    }

    pendingHeaders = nonEmpty[0].map((h, i) => String(h || `Column_${i + 1}`).trim());
    pendingRawRows = nonEmpty.slice(1).map((arr) => {
      const obj = {};
      pendingHeaders.forEach((h, i) => { obj[h] = arr[i] ?? ""; });
      return obj;
    });

    const area = document.getElementById("excelMappingArea");
    area.hidden = false;
    area.innerHTML = `
      <div class="card" style="background:#F8FAFC;">
        <div class="card-head">
          <div>
            <strong>File: ${app().esc(file.name)}</strong> (${pendingRawRows.length} rows detected)
          </div>
          <select id="excelSheetSelect" class="select input-sm">
            ${wb.SheetNames.map((s) => `<option value="${app().esc(s)}" ${s === sheetName ? "selected" : ""}>Sheet: ${app().esc(s)}</option>`).join("")}
          </select>
        </div>
        <div class="field-grid-2" style="margin-bottom:12px;">
          ${MAPPABLE_FIELDS.map(([key, label, kws]) => {
            const guessed = autoDetectColumn(pendingHeaders, kws);
            return `
              <div class="field">
                <label>${label}</label>
                <select class="select input-sm map-select" data-map-key="${key}">
                  <option value="">— Skip / None —</option>
                  ${pendingHeaders.map((h) => `<option value="${app().esc(h)}" ${h === guessed ? "selected" : ""}>${app().esc(h)}</option>`).join("")}
                </select>
              </div>
            `;
          }).join("")}
        </div>
        <div id="excelPreviewSummary" class="muted" style="margin-bottom:10px;"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="btnConfirmImport">Import ${pendingRawRows.length} Runners</button>
          <button type="button" class="btn btn-outline btn-sm" id="btnCancelImport">Cancel</button>
        </div>
      </div>
    `;

    document.getElementById("excelSheetSelect").onchange = (e) => renderSheetMapping(e.target.value);
    document.getElementById("btnCancelImport").onclick = () => { area.hidden = true; area.innerHTML = ""; pendingWorkbook = null; };
    document.getElementById("btnConfirmImport").onclick = async () => {
      const mapping = {};
      document.querySelectorAll(".map-select").forEach((sel) => {
        if (sel.value) mapping[sel.dataset.mapKey] = sel.value;
      });
      if (!mapping.name) {
        app().showToast("Please map the Full Name column.");
        return;
      }
      const mappedCols = new Set(Object.values(mapping));
      const runners = pendingRawRows.map((row) => {
        const out = { extraFields: {} };
        Object.entries(mapping).forEach(([fieldKey, colName]) => {
          out[fieldKey] = row[colName];
        });
        pendingHeaders.forEach((h) => {
          if (!mappedCols.has(h) && String(row[h] ?? "").trim() !== "") {
            out.extraFields[h] = row[h];
          }
        });
        return out;
      });

      await mutateRace({
        op: "import_batch",
        filename: file.name,
        sheetName,
        runners,
      });
      area.hidden = true;
      area.innerHTML = "";
      pendingWorkbook = null;
      app().showToast(`Imported ${runners.length} runners from ${file.name}`);
    };
  }

  function renderExcelBatches() {
    const list = document.getElementById("excelBatchesList");
    if (!raceState.batches.length) {
      list.innerHTML = `<p class="muted">No Excel files imported yet.</p>`;
      return;
    }
    list.innerHTML = raceState.batches
      .map((b) => {
        const currentCount = raceState.runners.filter((r) => r.batchId === b.id).length;
        const bibCount = raceState.runners.filter((r) => r.batchId === b.id && r.bibNumber).length;
        return `
        <div class="list-row">
          <div>
            <div class="list-row-title">${app().esc(b.filename)} <span class="pill">${app().esc(b.sheetName)}</span></div>
            <div class="list-row-sub">Runners: ${currentCount} • Assigned BIBs: ${bibCount} • Flagged: ${b.flaggedCount || 0} • ${b.importedAt.slice(0, 10)}</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm admin-only" style="color:var(--red);" data-del-batch="${b.id}">Delete Excel</button>
        </div>
      `;
      })
      .join("");
  }

  // 3. RUNNER DIRECTORY
  function getFilteredRunners() {
    const q = (document.getElementById("dirSearch").value || "").trim().toLowerCase();
    const cat = document.getElementById("dirCatFilter").value;
    const jer = document.getElementById("dirJerseyFilter").value;
    const st = document.getElementById("dirStatusFilter").value;

    return raceState.runners.filter((r) => {
      const matchQ =
        !q ||
        (r.bibNumber || "").toLowerCase().includes(q) ||
        (r.name || "").toLowerCase().includes(q) ||
        (r.phone || "").toLowerCase().includes(q) ||
        (r.ticketId || "").toLowerCase().includes(q) ||
        (r.team || "").toLowerCase().includes(q);
      const matchCat = cat === "all" || r.category === cat;
      const matchJer = jer === "all" || (jer === "unmapped" ? !r.jerseySize : String(r.jerseySize) === jer);
      const comp = R.computeRunnerCompletion(r);
      let matchSt = true;
      if (st === "flagged") matchSt = Boolean(r.jerseyFlagged || r.categoryFlagged || (r.warnings && r.warnings.length > 0));
      else if (st === "complete") matchSt = comp.isComplete;
      else if (st === "pending") matchSt = !comp.isComplete;
      return matchQ && matchCat && matchJer && matchSt;
    });
  }

  function statusDot(distObj) {
    const st = distObj?.status || "pending";
    if (st === "done") return `<span class="pill pill-green">✓</span>`;
    if (st === "na") return `<span class="pill">N/A</span>`;
    return `<span class="pill pill-amber">•</span>`;
  }

  function renderDirectory() {
    const cats = [...new Set(raceState.runners.map((r) => r.category).filter(Boolean))];
    const catSel = document.getElementById("dirCatFilter");
    const prevCat = catSel.value;
    catSel.innerHTML = `<option value="all">All Categories</option>` + cats.map((c) => `<option value="${app().esc(c)}">${app().esc(c)}</option>`).join("");
    if (cats.includes(prevCat)) catSel.value = prevCat;

    const jerSel = document.getElementById("dirJerseyFilter");
    const prevJer = jerSel.value;
    jerSel.innerHTML = `<option value="all">All Jersey Sizes</option><option value="unmapped">Unmapped / Flagged</option>` + R.NUMERIC_JERSEY_SIZES.map((s) => `<option value="${s}">Size ${s}</option>`).join("");
    if (prevJer) jerSel.value = prevJer;

    const filtered = getFilteredRunners();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (dirPage > totalPages) dirPage = totalPages;
    const slice = filtered.slice((dirPage - 1) * PAGE_SIZE, dirPage * PAGE_SIZE);

    document.getElementById("dirTableBody").innerHTML = slice
      .map((r) => {
        const d = r.distribution || {};
        return `
        <tr>
          <td><strong>${app().esc(r.bibNumber || "—")}</strong></td>
          <td><strong>${app().esc(r.name)}</strong>${r.jerseyFlagged ? `<div class="muted" style="color:var(--red);font-size:0.7rem;">⚠ Jersey: ${app().esc(r.jerseyRaw || "Missing")}</div>` : ""}${r.categoryFlagged ? `<div class="muted" style="color:var(--red);font-size:0.7rem;">⚠ Unknown Category: ${app().esc(r.categoryRaw || r.category)}</div>` : ""}</td>
          <td>${app().esc(r.phone || "—")}</td>
          <td>${app().esc(r.dob || "—")}</td>
          <td>${app().esc(r.gender || "—")}</td>
          <td>${app().esc(r.category || "—")}</td>
          <td><strong>${r.jerseySize || "—"}</strong></td>
          <td>${app().esc(r.team || "—")}</td>
          <td>${statusDot(d.whatsappSent)}</td>
          <td>${statusDot(d.physicalBib)}</td>
          <td>${statusDot(d.jersey)}</td>
          <td>${statusDot(d.food)}</td>
          <td>${statusDot(d.medal)}</td>
          <td>${statusDot(d.certificate)}</td>
          <td class="admin-only">
            <div style="display:flex;gap:4px;">
              <button type="button" class="btn btn-outline btn-sm" data-wa-runner="${r.id}">WA</button>
              <button type="button" class="btn btn-outline btn-sm" data-edit-race-runner="${r.id}">Edit</button>
              <button type="button" class="btn btn-outline btn-sm" data-del-race-runner="${r.id}">✕</button>
            </div>
          </td>
        </tr>
      `;
      })
      .join("");

    document.getElementById("dirMobileList").innerHTML = slice
      .map((r) => `
      <div class="card">
        <div class="card-head">
          <div>
            <strong>${r.bibNumber ? `#${app().esc(r.bibNumber)} ` : ""}${app().esc(r.name)}</strong>
            <div class="muted">${app().esc(r.category)} • Jersey: ${r.jerseySize || "Unmapped"} • ${app().esc(r.phone || "No phone")}</div>
          </div>
          <div class="admin-only" style="display:flex;gap:4px;">
            <button type="button" class="btn btn-outline btn-sm" data-wa-runner="${r.id}">WA</button>
            <button type="button" class="btn btn-outline btn-sm" data-edit-race-runner="${r.id}">Edit</button>
          </div>
        </div>
      </div>
    `)
      .join("");

    document.getElementById("dirPagination").innerHTML = `
      <span class="muted">Showing ${slice.length} of ${filtered.length} runners (Page ${dirPage} / ${totalPages})</span>
      <div style="display:flex;gap:6px;">
        <button type="button" class="btn btn-outline btn-sm" id="dirPrev" ${dirPage <= 1 ? "disabled" : ""}>Prev</button>
        <button type="button" class="btn btn-outline btn-sm" id="dirNext" ${dirPage >= totalPages ? "disabled" : ""}>Next</button>
      </div>
    `;
    document.getElementById("dirPrev").onclick = () => { if (dirPage > 1) { dirPage--; renderDirectory(); } };
    document.getElementById("dirNext").onclick = () => { if (dirPage < totalPages) { dirPage++; renderDirectory(); } };
  }

  function openRunnerFormModal(runner = null) {
    const isEdit = Boolean(runner);
    let dirty = false;
    const age = isEdit ? R.calculateAgeOnEventDate(runner.dob) : null;
    const html = `
      ${isEdit ? `<div class="list-row"><span>Internal ID: <code>${app().esc(runner.id)}</code></span><strong>BIB: ${app().esc(runner.bibNumber || "Unassigned")}</strong></div>` : ""}
      <div class="field"><label>Full Name *</label><input class="input" id="rfName" value="${app().esc(isEdit ? runner.name : "")}" required /></div>
      <div class="field-grid-2">
        <div class="field"><label>Mobile Number</label><input class="input" id="rfPhone" value="${app().esc(isEdit ? runner.phone : "")}" /></div>
        <div class="field"><label>Alt Mobile</label><input class="input" id="rfAltPhone" value="${app().esc(isEdit ? runner.altPhone : "")}" /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>DOB (Age on 20 Dec 2026: <span id="rfAge">${age ?? "—"}</span>)</label><input class="input" type="date" id="rfDob" value="${app().esc(isEdit ? runner.dob : "")}" /></div>
        <div class="field"><label>Gender</label>
          <select class="select" id="rfGender">
            <option value="">Select</option>
            <option value="M" ${isEdit && runner.gender === "M" ? "selected" : ""}>Male (M)</option>
            <option value="F" ${isEdit && runner.gender === "F" ? "selected" : ""}>Female (F)</option>
          </select>
        </div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Race Category</label><input class="input" id="rfCat" value="${app().esc(isEdit ? runner.category : "10 KM - Open Run")}" required /></div>
        <div class="field"><label>Numeric Jersey Size (28–48)</label>
          <select class="select" id="rfJersey">
            <option value="">Select numeric size</option>
            ${R.NUMERIC_JERSEY_SIZES.map((s) => `<option value="${s}" ${isEdit && Number(runner.jerseySize) === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
      </div>
      <div id="rfEligibilityWarn" class="muted" style="color:var(--red);font-weight:600;"></div>
      <div class="field-grid-2">
        <div class="field"><label>Team / Club</label><input class="input" id="rfTeam" value="${app().esc(isEdit ? runner.team : "")}" /></div>
        <div class="field"><label>Ticket ID</label><input class="input" id="rfTicket" value="${app().esc(isEdit ? runner.ticketId : "")}" /></div>
      </div>
      <div class="field-grid-2">
        <div class="field"><label>Registration ID</label><input class="input" id="rfRegId" value="${app().esc(isEdit ? runner.registrationId : "")}" /></div>
        <div class="field"><label>Place</label><input class="input" id="rfPlace" value="${app().esc(isEdit ? runner.place : "")}" /></div>
      </div>
      <div class="field"><label>Address</label><input class="input" id="rfAddr" value="${app().esc(isEdit ? runner.address : "")}" /></div>
      <div class="field"><label>Notes</label><input class="input" id="rfNotes" value="${app().esc(isEdit ? runner.notes : "")}" /></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="rfCancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Changes</button>
      </div>
    `;

    app().openModal(isEdit ? `Edit Runner ${runner.bibNumber ? "#" + runner.bibNumber : ""}` : "Add Runner", html, async (e) => {
      e.preventDefault();
      const jVal = document.getElementById("rfJersey").value;
      const payload = {
        name: document.getElementById("rfName").value.trim(),
        phone: document.getElementById("rfPhone").value.trim(),
        altPhone: document.getElementById("rfAltPhone").value.trim(),
        dob: document.getElementById("rfDob").value,
        gender: document.getElementById("rfGender").value,
        category: document.getElementById("rfCat").value.trim(),
        jerseySize: jVal ? Number(jVal) : "",
        team: document.getElementById("rfTeam").value.trim(),
        ticketId: document.getElementById("rfTicket").value.trim(),
        registrationId: document.getElementById("rfRegId").value.trim(),
        place: document.getElementById("rfPlace").value.trim(),
        address: document.getElementById("rfAddr").value.trim(),
        notes: document.getElementById("rfNotes").value.trim(),
      };
      await mutateRace({
        op: isEdit ? "edit_runner" : "add_runner",
        runnerId: isEdit ? runner.id : undefined,
        runner: payload,
      });
      dirty = false;
      app().closeModal();
      app().showToast(isEdit ? "Runner updated (BIB preserved)" : "Runner added");
    });

    function checkEligibility() {
      const dob = document.getElementById("rfDob").value;
      document.getElementById("rfAge").textContent = R.calculateAgeOnEventDate(dob) ?? "—";
      const warns = R.checkCategoryEligibility({
        dob,
        gender: document.getElementById("rfGender").value,
        category: document.getElementById("rfCat").value,
      });
      document.getElementById("rfEligibilityWarn").textContent = warns.join(" • ");
    }
    ["rfDob", "rfGender", "rfCat"].forEach((id) => document.getElementById(id).addEventListener("change", checkEligibility));
    document.querySelectorAll("#modalForm input, #modalForm select").forEach((el) => el.addEventListener("input", () => { dirty = true; }));
    document.getElementById("rfCancel").onclick = () => {
      if (dirty && !confirm("Discard unsaved runner changes?")) return;
      app().closeModal();
    };
    checkEligibility();
  }

  // 4. BIB MANAGEMENT
  function renderBibManagement() {
    const locked = raceState.settings.bibLocked;
    const pill = document.getElementById("bibLockPill");
    pill.textContent = locked ? `Locked (Next: ${R.formatBib(raceState.settings.nextBibNumber)})` : "Unlocked";
    pill.className = `pill ${locked ? "pill-green" : "pill-amber"}`;

    document.getElementById("btnPreviewBibs").disabled = locked;
    document.getElementById("btnLockBibs").disabled = locked;
    document.getElementById("btnResetBibCycle").hidden = raceState.runners.length > 0;

    const cats = raceState.settings.categoryOrder || [];
    document.getElementById("bibCategoryOrderList").innerHTML = cats
      .map((c, idx) => `
      <div class="list-row">
        <span>${idx + 1}. ${app().esc(c)}</span>
        <div style="display:flex;gap:4px;">
          <button type="button" class="btn btn-outline btn-sm" data-cat-up="${idx}" ${locked || idx === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="btn btn-outline btn-sm" data-cat-down="${idx}" ${locked || idx === cats.length - 1 ? "disabled" : ""}>↓</button>
        </div>
      </div>
    `)
      .join("");

    const sortWithin = document.getElementById("bibSortWithin").value;
    const preview = R.generateBibPreview(raceState.runners, cats, 1, sortWithin);
    const flaggedJerseys = raceState.runners.filter((r) => r.jerseyFlagged).length;
    const flaggedCats = raceState.runners.filter((r) => r.categoryFlagged).length;
    const missingPhones = raceState.runners.filter((r) => !R.normalizePhone(r.phone).valid).length;

    document.getElementById("bibRangesPreview").innerHTML = `
      ${flaggedJerseys > 0 || flaggedCats > 0 || missingPhones > 0 ? `<div class="list-row" style="border-color:var(--amber);background:var(--amber-bg);"><span>Warnings: ${flaggedCats} unknown categories • ${flaggedJerseys} unmapped jersey sizes • ${missingPhones} invalid/missing phones</span></div>` : ""}
      ${preview.ranges.map((rng) => `
        <div class="list-row">
          <div><strong>${app().esc(rng.category)}</strong><div class="muted">${rng.count} runners</div></div>
          <strong>BIB ${rng.startBib} – ${rng.endBib}</strong>
        </div>
      `).join("") || `<p class="muted">Import runners first to preview BIB ranges.</p>`}
    `;
  }

  // 5. WHATSAPP DISTRIBUTION
  function renderWhatsApp() {
    document.getElementById("waTemplateInput").value = raceState.settings.waTemplate || R.DEFAULT_WA_TEMPLATE;
    const filter = document.getElementById("waQueueFilter").value;
    const runners = raceState.runners.filter((r) => {
      const sent = r.distribution?.whatsappSent?.status === "done";
      if (filter === "pending") return !sent || r.needsResend;
      if (filter === "sent") return sent && !r.needsResend;
      return true;
    });

    document.getElementById("waQueueList").innerHTML = runners.slice(0, 80).map((r) => {
      const sent = r.distribution?.whatsappSent?.status === "done";
      const attempts = (r.whatsappAttempts || []).length;
      return `
        <div class="list-row">
          <div>
            <div class="list-row-title">${r.bibNumber ? `#${app().esc(r.bibNumber)} ` : ""}${app().esc(r.name)} ${r.needsResend ? `<span class="pill pill-red">Updated – Resend Required</span>` : ""}</div>
            <div class="list-row-sub">${app().esc(r.category)} • Jersey: ${r.jerseySize || "Pending"} • Phone: ${app().esc(r.phone || "None")} • Attempts: ${attempts}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;" class="admin-only">
            <button type="button" class="btn btn-outline btn-sm" data-toggle-wa="${r.id}">${sent ? "✓ Sent (Uncheck)" : "Mark Sent"}</button>
            <button type="button" class="btn btn-orange btn-sm" data-wa-runner="${r.id}">${sent ? "Resend WA" : "Send WhatsApp"}</button>
          </div>
        </div>
      `;
    }).join("") || `<p class="muted">No runners in this filter.</p>`;
  }

  async function triggerWhatsAppHandoff(runnerId) {
    const r = raceState.runners.find((x) => x.id === runnerId);
    if (!r) return;
    if (!r.bibNumber) {
      app().showToast("Assign BIB number before sending WhatsApp.");
      return;
    }
    const built = R.buildWhatsAppUrl(r, raceState.settings.waTemplate);
    if (!built) {
      app().showToast("Invalid or missing phone number for this runner.");
      return;
    }
    window.open(built.url, "_blank", "noopener,noreferrer");
    await mutateRace({ op: "log_whatsapp_attempt", runnerId: r.id });
    app().showToast(`WhatsApp handoff initiated for ${r.name}`);
  }

  // 6. RACE DAY QUICK MODE (Admin & Volunteer)
  function renderQuickMode() {
    const q = (document.getElementById("quickSearchInput").value || "").trim().toLowerCase();
    const source = app().getRole() === "volunteer" ? volunteerRunners : (raceState?.runners || []);
    const matches = q
      ? source.filter((r) => (r.bibNumber || "").toLowerCase().includes(q) || (r.name || "").toLowerCase().includes(q)).slice(0, 15)
      : source.slice(0, 10);

    const ITEMS = [
      ["physicalBib", "Physical BIB"],
      ["jersey", "Jersey"],
      ["food", "Food"],
      ["medal", "Medal"],
      ["certificate", "Certificate"],
    ];

    document.getElementById("quickModeResults").innerHTML = matches.length
      ? matches.map((r) => {
          const dist = r.distribution || {};
          const comp = R.computeRunnerCompletion(r);
          return `
          <div class="card">
            <div class="card-head">
              <div>
                <strong>${r.bibNumber ? `BIB #${app().esc(r.bibNumber)} — ` : ""}${app().esc(r.name)}</strong>
                <div class="muted">${app().esc(r.category)} • Jersey Size: <strong>${r.jerseySize || "Pending"}</strong> • Completion: ${comp.done}/${comp.applicable}</div>
              </div>
              <span class="pill ${comp.isComplete ? "pill-green" : "pill-amber"}">${comp.percent}%</span>
            </div>
            <div class="kit-btn-grid">
              ${ITEMS.map(([k, label]) => {
                const st = dist[k]?.status || "pending";
                return `
                  <button type="button" class="kit-btn ${st}" data-quick-kit="${r.id}" data-kit-item="${k}" data-kit-cur="${st}">
                    ${st === "done" ? "✓ " : st === "na" ? "N/A " : ""}${label}
                  </button>
                `;
              }).join("")}
            </div>
          </div>
        `;
        }).join("")
      : `<p class="muted">No matching runners found.</p>`;
  }

  // 7. RACE REPORTS (Excel & CSV with Formula Injection Protection & Leading Zero BIBs)
  const RACE_REPORTS = [
    ["master", "Complete Runner Master List"],
    ["category", "Category-wise Runner List"],
    ["ranges", "Category-wise BIB Ranges"],
    ["team", "Team-wise Runner List"],
    ["jersey-req", "Jersey Size Requirements"],
    ["jersey-dist", "Jersey Distribution Summary"],
    ["wa-pending", "WhatsApp Pending List"],
    ["bib-pending", "Physical BIB Pending List"],
    ["food", "Food Distribution Report"],
    ["medal", "Medal Distribution Report"],
    ["cert", "Certificate Distribution Report"],
    ["completed", "Fully Completed Runners"],
    ["pending", "Pending Distribution List"],
  ];

  function buildReportRows(kind) {
    const runners = raceState.runners;
    if (kind === "ranges") {
      const preview = R.generateBibPreview(runners, raceState.settings.categoryOrder, 1, "source");
      return {
        headers: ["Category", "Runner Count", "Start BIB", "End BIB"],
        rows: preview.ranges.map((x) => [x.category, x.count, x.startBib, x.endBib]),
      };
    }
    if (kind === "jersey-req" || kind === "jersey-dist") {
      const counts = {};
      runners.forEach((r) => {
        const k = r.jerseySize ? String(r.jerseySize) : "Unmapped";
        if (!counts[k]) counts[k] = { total: 0, distributed: 0, pending: 0 };
        counts[k].total += 1;
        if (r.distribution?.jersey?.status === "done") counts[k].distributed += 1;
        else if (r.distribution?.jersey?.status !== "na") counts[k].pending += 1;
      });
      return {
        headers: ["Jersey Size", "Total Required", "Distributed", "Pending"],
        rows: Object.entries(counts).map(([sz, c]) => [sz, c.total, c.distributed, c.pending]),
      };
    }

    let list = [...runners];
    if (kind === "category") list.sort((a, b) => String(a.category).localeCompare(String(b.category)));
    else if (kind === "team") list.sort((a, b) => String(a.team).localeCompare(String(b.team)));
    else if (kind === "wa-pending") list = list.filter((r) => r.distribution?.whatsappSent?.status !== "done");
    else if (kind === "bib-pending") list = list.filter((r) => r.distribution?.physicalBib?.status !== "done");
    else if (kind === "completed") list = list.filter((r) => R.computeRunnerCompletion(r).isComplete);
    else if (kind === "pending") list = list.filter((r) => !R.computeRunnerCompletion(r).isComplete);

    return {
      headers: ["BIB", "Name", "Mobile", "DOB", "Gender", "Category", "Jersey Size", "Team", "Ticket ID", "WhatsApp", "Physical BIB", "Jersey", "Food", "Medal", "Certificate"],
      rows: list.map((r) => {
        const d = r.distribution || {};
        return [
          r.bibNumber || "",
          r.name || "",
          r.phone || "",
          r.dob || "",
          r.gender || "",
          r.category || "",
          r.jerseySize || "",
          r.team || "",
          r.ticketId || "",
          d.whatsappSent?.status || "pending",
          d.physicalBib?.status || "pending",
          d.jersey?.status || "pending",
          d.food?.status || "pending",
          d.medal?.status || "pending",
          d.certificate?.status || "pending",
        ];
      }),
    };
  }

  function exportReportFile(kind, format) {
    const { headers, rows } = buildReportRows(kind);
    const today = new Date().toISOString().slice(0, 10);
    if (format === "xlsx" && typeof XLSX !== "undefined") {
      const safeRows = [headers, ...rows.map((r) => r.map((c) => R.escapeCsvFormula(c)))];
      const ws = XLSX.utils.aoa_to_sheet(safeRows);
      // Preserve BIB column as text to keep leading zeros (e.g. 001)
      for (let i = 1; i < safeRows.length; i++) {
        const cellRef = XLSX.utils.encode_cell({ r: i, c: 0 });
        if (ws[cellRef]) ws[cellRef].t = "s";
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Report");
      XLSX.writeFile(wb, `Melattur_Marathon_2026_${kind}_${today}.xlsx`);
      app().showToast("Excel report downloaded");
      return;
    }

    const csvCell = (v) => {
      const safe = R.escapeCsvFormula(v);
      return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Melattur_Marathon_2026_${kind}_${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    app().showToast("CSV report downloaded");
  }

  function renderReports() {
    const pillsEl = document.getElementById("raceReportPills");
    if (!pillsEl) return;

    pillsEl.innerHTML = RACE_REPORTS.map(([kind, title]) => `
      <button type="button" class="subtab-btn ${kind === activeReportKind ? "active" : ""}" data-select-rep="${kind}">
        ${app().esc(title)}
      </button>
    `).join("");

    const activeMeta = RACE_REPORTS.find(([k]) => k === activeReportKind) || RACE_REPORTS[0];
    document.getElementById("activeReportTitle").textContent = activeMeta[1];

    const { headers, rows } = buildReportRows(activeReportKind);
    document.getElementById("activeReportCount").textContent = `${rows.length} rows`;

    const wrap = document.getElementById("activeReportTableWrap");
    if (rows.length === 0) {
      wrap.innerHTML = `<div style="padding:16px;"><p class="muted">No records in this report yet. Import runners in Excel Management first.</p></div>`;
      return;
    }

    const previewRows = rows.slice(0, 200);
    wrap.innerHTML = `
      <table class="table">
        <thead>
          <tr>${headers.map((h) => `<th>${app().esc(h)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${previewRows.map((r) => `<tr>${r.map((c) => `<td>${app().esc(c)}</td>`).join("")}</tr>`).join("")}
        </tbody>
      </table>
      ${rows.length > 200 ? `<div style="padding:10px 14px;" class="muted">Showing first 200 of ${rows.length} rows on screen. Download Excel/CSV for all ${rows.length} rows.</div>` : ""}
    `;
  }

  // Event Wiring
  const dropzone = document.getElementById("excelDropzone");
  const fileInput = document.getElementById("excelFileInput");
  if (dropzone && fileInput) {
    dropzone.onclick = () => fileInput.click();
    dropzone.ondragover = (e) => { e.preventDefault(); dropzone.classList.add("dragover"); };
    dropzone.ondragleave = () => dropzone.classList.remove("dragover");
    dropzone.ondrop = (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer.files[0]) handleExcelFile(e.dataTransfer.files[0]);
    };
    fileInput.onchange = () => { if (fileInput.files[0]) handleExcelFile(fileInput.files[0]); fileInput.value = ""; };
  }

  document.getElementById("btnExportAllRunnersXlsx")?.addEventListener("click", () => exportReportFile("master", "xlsx"));
  document.getElementById("btnExportFilteredRunners")?.addEventListener("click", () => exportReportFile("master", "xlsx"));
  document.getElementById("btnAddRaceRunner")?.addEventListener("click", () => openRunnerFormModal(null));
  document.getElementById("dirSearch")?.addEventListener("input", () => { dirPage = 1; renderDirectory(); });
  document.getElementById("dirCatFilter")?.addEventListener("change", () => { dirPage = 1; renderDirectory(); });
  document.getElementById("dirJerseyFilter")?.addEventListener("change", () => { dirPage = 1; renderDirectory(); });
  document.getElementById("dirStatusFilter")?.addEventListener("change", () => { dirPage = 1; renderDirectory(); });
  document.getElementById("bibSortWithin")?.addEventListener("change", renderBibManagement);
  document.getElementById("waQueueFilter")?.addEventListener("change", renderWhatsApp);
  document.getElementById("quickSearchInput")?.addEventListener("input", renderQuickMode);
  document.getElementById("btnClearQuickSearch")?.addEventListener("click", () => {
    const inp = document.getElementById("quickSearchInput");
    inp.value = "";
    inp.focus();
    renderQuickMode();
  });

  document.getElementById("btnPreviewBibs")?.addEventListener("click", async () => {
    await mutateRace({ op: "generate_bibs", lock: false, sortWithin: document.getElementById("bibSortWithin").value });
    app().showToast("BIB preview generated (not yet locked)");
  });

  document.getElementById("btnLockBibs")?.addEventListener("click", async () => {
    if (!confirm("Lock and finalize all BIB numbers? Once locked, BIB numbers are permanent and cannot be changed.")) return;
    await mutateRace({ op: "generate_bibs", lock: true, sortWithin: document.getElementById("bibSortWithin").value });
    app().showToast("BIB numbers locked permanently!");
  });

  document.getElementById("btnResetBibCycle")?.addEventListener("click", async () => {
    if (!confirm("Reset BIB allocation to 001? Warning: If any BIBs were previously distributed physically or via WhatsApp, they may conflict with a fresh allocation.")) return;
    await mutateRace({ op: "reset_bib_cycle", confirm: true });
    app().showToast("BIB cycle reset to 001");
  });

  document.getElementById("btnSaveWaTemplate")?.addEventListener("click", async () => {
    await mutateRace({ op: "update_race_settings", waTemplate: document.getElementById("waTemplateInput").value });
    app().showToast("WhatsApp template saved");
  });

  document.getElementById("btnFindSharedPhones")?.addEventListener("click", () => {
    const groups = new Map();
    raceState.runners.forEach((r) => {
      const p = R.normalizePhone(r.phone).normalized;
      if (!p) return;
      if (!groups.has(p)) groups.set(p, []);
      groups.get(p).push(r);
    });
    const shared = [...groups.entries()].filter(([, list]) => list.length > 1);
    document.getElementById("waSharedPhonesList").innerHTML = shared.length
      ? shared.map(([phone, list]) => `
        <div class="list-row">
          <div>
            <strong>+${phone} (${list.length} runners)</strong>
            <div class="muted">${list.map((x) => `${x.name} (#${x.bibNumber || "TBA"})`).join(", ")}</div>
          </div>
          <button type="button" class="btn btn-orange btn-sm" data-wa-shared="${phone}">Send Combined</button>
        </div>
      `).join("")
      : `<p class="muted">No shared phone numbers detected.</p>`;
  });

  document.addEventListener("click", async (e) => {
    const delBatchBtn = e.target.closest("[data-del-batch]");
    if (delBatchBtn) {
      const b = raceState.batches.find((x) => x.id === delBatchBtn.dataset.delBatch);
      if (!b) return;
      const cnt = raceState.runners.filter((r) => r.batchId === b.id).length;
      const bibs = raceState.runners.filter((r) => r.batchId === b.id && r.bibNumber).length;
      const msg = `PERMANENT DELETION WARNING\n\nExcel File: ${b.filename}\nAffected Runners: ${cnt}\nAssigned BIBs: ${bibs}\n\nThis will permanently delete all runners, BIBs, WhatsApp statuses, and kit distribution records from this import. Existing finance records will NOT be affected. Continue?`;
      if (!confirm(msg)) return;
      await mutateRace({ op: "delete_batch", batchId: b.id, confirm: true });
      app().showToast(`Deleted batch ${b.filename}`);
      return;
    }

    const editRunnerBtn = e.target.closest("[data-edit-race-runner]");
    if (editRunnerBtn) {
      const r = raceState.runners.find((x) => x.id === editRunnerBtn.dataset.editRaceRunner);
      if (r) openRunnerFormModal(r);
      return;
    }

    const delRunnerBtn = e.target.closest("[data-del-race-runner]");
    if (delRunnerBtn) {
      const r = raceState.runners.find((x) => x.id === delRunnerBtn.dataset.delRaceRunner);
      if (r && confirm(`Delete runner ${r.name} (BIB ${r.bibNumber || "None"})? Deleted BIBs are never reused.`)) {
        await mutateRace({ op: "delete_runner", runnerId: r.id });
        app().showToast("Runner deleted");
      }
      return;
    }

    const waBtn = e.target.closest("[data-wa-runner]");
    if (waBtn) { await triggerWhatsAppHandoff(waBtn.dataset.waRunner); return; }

    const waSharedBtn = e.target.closest("[data-wa-shared]");
    if (waSharedBtn) {
      const phone = waSharedBtn.dataset.waShared;
      const list = raceState.runners.filter((r) => R.normalizePhone(r.phone).normalized === phone);
      const built = R.buildCombinedWhatsAppUrl(list, phone);
      if (built) {
        window.open(built.url, "_blank", "noopener,noreferrer");
        await mutateRace({ op: "log_whatsapp_attempt", runnerIds: list.map((x) => x.id) });
      }
      return;
    }

    const toggleWaBtn = e.target.closest("[data-toggle-wa]");
    if (toggleWaBtn) {
      const r = raceState.runners.find((x) => x.id === toggleWaBtn.dataset.toggleWa);
      if (r) {
        const cur = r.distribution?.whatsappSent?.status || "pending";
        await mutateRace({ op: "update_distribution", runnerId: r.id, item: "whatsappSent", status: cur === "done" ? "pending" : "done" });
      }
      return;
    }

    const quickKitBtn = e.target.closest("[data-quick-kit]");
    if (quickKitBtn) {
      const runnerId = quickKitBtn.dataset.quickKit;
      const item = quickKitBtn.dataset.kitItem;
      const cur = quickKitBtn.dataset.kitCur;
      if (cur === "done") {
        if (!confirm(`"${item}" is already marked distributed. Uncheck / revert to pending?`)) return;
      }
      const next = cur === "done" ? "pending" : "done";
      await mutateRace({ op: "update_distribution", runnerId, item, status: next });
      app().showToast(`${item} marked ${next}`);
      return;
    }

    const catUp = e.target.closest("[data-cat-up]");
    if (catUp) {
      const idx = Number(catUp.dataset.catUp);
      const arr = [...raceState.settings.categoryOrder];
      [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
      await mutateRace({ op: "update_race_settings", categoryOrder: arr });
      return;
    }

    const catDown = e.target.closest("[data-cat-down]");
    if (catDown) {
      const idx = Number(catDown.dataset.catDown);
      const arr = [...raceState.settings.categoryOrder];
      [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
      await mutateRace({ op: "update_race_settings", categoryOrder: arr });
      return;
    }

    const repBtn = e.target.closest("[data-race-rep]");
    if (repBtn) {
      exportReportFile(repBtn.dataset.raceRep, repBtn.dataset.repFmt);
      return;
    }

    const selRepBtn = e.target.closest("[data-select-rep]");
    if (selRepBtn) {
      activeReportKind = selRepBtn.dataset.selectRep;
      renderReports();
    }
  });

  document.getElementById("btnActiveRepXlsx")?.addEventListener("click", () => exportReportFile(activeReportKind, "xlsx"));
  document.getElementById("btnActiveRepCsv")?.addEventListener("click", () => exportReportFile(activeReportKind, "csv"));

  window.MarathonRaceUI = { load };
})();
