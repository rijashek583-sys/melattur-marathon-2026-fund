// Shared BIB & Race Management Engine for Melattur Marathon 2026
// Used by both backend (/api/race) and frontend (race-ui.js)

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MarathonRace = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  const EVENT_DATE_STR = "2026-12-20";
  const NUMERIC_JERSEY_SIZES = [22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48];
  const DEFAULT_EVENT_INFO = {
    title: "MELATTUR MARATHON 2026",
    tagline: "RUN FOR A DRUG FREE TOMORROW",
    passLabel: "OFFICIAL RUNNER PASS",
    date: "SUNDAY, 20 DECEMBER 2026",
    reportingTime: "Reporting: 6:00 AM",
    flagOffTime: "Flag-off: 6:30 AM onwards",
    venue: "Melattur, Malappuram, Kerala",
    website: "mm26.sanshouofficial.com",
  };

  const DEFAULT_WA_TEMPLATE = `MELATTUR MARATHON 2026

Dear {runner_name},

Your BIB number has been assigned.

BIB Number: {bib_number}
Race Category: {race_category}
Jersey Size: {jersey_size}

Date: 20 December 2026
Reporting Time: 6:00 AM
Flag-off: 6:30 AM
Venue: Melattur, Malappuram, Kerala

Please keep your BIB number ready for race kit collection.

See you at the starting line!

Team Melattur Marathon 2026`;

  const DEFAULT_CATEGORIES = [
    "10 KM - Open Run",
    "5 KM - Men",
    "5 KM - Women",
    "Kids - 5 KM",
    "Veterans 45+",
  ];

  const CATEGORY_BIB_CONFIG = {
    "10 KM - Open Run": { start: 1001, end: 2000, colorClass: "cat-open", colorLabel: "Blue" },
    "5 KM - Men": { start: 2001, end: 3000, colorClass: "cat-men", colorLabel: "Green" },
    "5 KM - Women": { start: 3001, end: 4000, colorClass: "cat-women-kids", colorLabel: "Pink" },
    "Kids - 5 KM": { start: 4001, end: 5000, colorClass: "cat-women-kids", colorLabel: "Pink" },
    "Veterans 45+": { start: 5001, end: 6000, colorClass: "cat-veterans", colorLabel: "Orange" },
  };

  const DIST_KEYS = ["whatsappSent", "physicalBib", "jersey", "food", "medal", "certificate"];

  function categorySlug(raw) {
    return String(raw ?? "")
      .replace(/[\u2010-\u2015\u2212]/g, "-") // all unicode hyphens/en-dash/em-dash/minus -> ASCII '-'
      .replace(/\s*-\s*/g, " - ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function normalizeCategory(raw, configuredCategories = DEFAULT_CATEGORIES) {
    const original = sanitizeText(raw, 80);
    if (!original) {
      return { canonical: "", raw: "", known: false, flagged: true, reason: "Missing race category" };
    }

    const slug = categorySlug(original);
    const compact = slug.replace(/[^a-z0-9+]/g, "");

    // Direct match against configured canonical categories (dash & case insensitive)
    for (const cat of configuredCategories) {
      if (categorySlug(cat) === slug) {
        return { canonical: cat, raw: original, known: true, flagged: false, reason: "" };
      }
    }

    // Canonical alias mapping for common Marathon category variations
    if (compact.includes("10km") || compact.includes("openrun")) {
      return { canonical: "10 KM - Open Run", raw: original, known: true, flagged: false, reason: "" };
    }
    if ((compact.includes("5km") || compact.includes("5k")) && compact.includes("women")) {
      return { canonical: "5 KM - Women", raw: original, known: true, flagged: false, reason: "" };
    }
    if ((compact.includes("5km") || compact.includes("5k")) && compact.includes("men") && !compact.includes("women")) {
      return { canonical: "5 KM - Men", raw: original, known: true, flagged: false, reason: "" };
    }
    if (compact.includes("kid")) {
      return { canonical: "Kids - 5 KM", raw: original, known: true, flagged: false, reason: "" };
    }
    if (compact.includes("veteran") || compact.includes("senior") || compact.includes("45+")) {
      return { canonical: "Veterans 45+", raw: original, known: true, flagged: false, reason: "" };
    }

    // Unknown category: flag for manual mapping instead of silently creating duplicate categories
    return {
      canonical: original,
      raw: original,
      known: false,
      flagged: true,
      reason: `Unknown category "${original}" requires manual mapping`,
    };
  }

  function deduplicateCategoryOrder(orderList) {
    const seen = new Set();
    const result = [];
    (Array.isArray(orderList) ? orderList : DEFAULT_CATEGORIES).forEach((cat) => {
      const norm = normalizeCategory(cat, DEFAULT_CATEGORIES);
      const key = norm.known ? norm.canonical : categorySlug(cat);
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push(norm.known ? norm.canonical : sanitizeText(cat, 80));
      }
    });
    return result;
  }

  function getCategoryConfig(category) {
    const norm = normalizeCategory(category, DEFAULT_CATEGORIES);
    const key = norm.known ? norm.canonical : category;
    return CATEGORY_BIB_CONFIG[key] || { start: 6001, end: 9999, colorClass: "cat-other", colorLabel: "Slate" };
  }

  function formatBib(num) {
    const n = Math.max(1, parseInt(num, 10) || 0);
    return n >= 1000 ? String(n) : String(n).padStart(3, "0");
  }

  function sanitizeText(val, maxLen = 300) {
    return String(val ?? "")
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .replace(/[<>]/g, "")
      .trim()
      .slice(0, maxLen);
  }

  function escapeCsvFormula(val) {
    const s = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
    return s;
  }

  function parseNumericJersey(raw) {
    if (raw === null || raw === undefined || raw === "") {
      return { valid: false, size: null, raw: "", flagged: true, reason: "Missing jersey size" };
    }
    const str = String(raw).trim();
    // Direct numeric match or e.g. "40" / "L (40)"? Only accept pure numeric or explicit number if unambiguous?
    // Section 9: "Do not use XS, S, M, L, XL or XXL in the final interface. If imported Excel contains letter-based sizes, flag those records for manual correction or an explicitly approved size mapping. Do not guess."
    if (/^\d{2}$/.test(str)) {
      const n = parseInt(str, 10);
      if (NUMERIC_JERSEY_SIZES.includes(n)) {
        return { valid: true, size: n, raw: str, flagged: false, reason: "" };
      }
      return { valid: false, size: null, raw: str, flagged: true, reason: `Unsupported numeric size: ${str}` };
    }
    return { valid: false, size: null, raw: str, flagged: true, reason: `Letter/non-numeric size "${str}" requires manual mapping` };
  }

  function normalizePhone(raw) {
    const digits = String(raw ?? "").replace(/[^\d+]/g, "");
    if (!digits) return { valid: false, normalized: "", reason: "Missing phone" };
    let clean = digits.replace(/^\+/, "");
    if (clean.length === 11 && clean.startsWith("0")) {
      clean = clean.slice(1);
    }
    if (clean.length === 10 && /^[6-9]\d{9}$/.test(clean)) {
      return { valid: true, normalized: `91${clean}`, reason: "" };
    }
    if (clean.length === 12 && clean.startsWith("91") && /^[6-9]\d{9}$/.test(clean.slice(2))) {
      return { valid: true, normalized: clean, reason: "" };
    }
    if (clean.length >= 11 && clean.length <= 15) {
      return { valid: true, normalized: clean, reason: "" };
    }
    return { valid: false, normalized: clean, reason: `Invalid phone format: ${raw}` };
  }

  function parseDateValue(raw) {
    if (raw === null || raw === undefined || raw === "") return "";
    if (typeof raw === "number" && raw > 10000 && raw < 80000) {
      // Excel serial date
      const utc = new Date(Math.round((raw - 25569) * 86400 * 1000));
      if (!isNaN(utc.getTime())) return utc.toISOString().slice(0, 10);
    }
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) {
      const dd = m[1].padStart(2, "0");
      const mm = m[2].padStart(2, "0");
      const yyyy = m[3];
      return `${yyyy}-${mm}-${dd}`;
    }
    return s;
  }

  function calculateAgeOnEventDate(dobStr) {
    const iso = parseDateValue(dobStr);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const [y, m, d] = iso.split("-").map(Number);
    const evY = 2026, evM = 12, evD = 20;
    let age = evY - y;
    if (evM < m || (evM === m && evD < d)) age -= 1;
    return age >= 0 && age <= 120 ? age : null;
  }

  function checkCategoryEligibility(runner) {
    const warnings = [];
    const cat = String(runner.category || "").toLowerCase();
    const gender = String(runner.gender || "").trim().toUpperCase();
    const age = calculateAgeOnEventDate(runner.dob);

    if (cat.includes("women") && gender && gender !== "F" && gender !== "FEMALE") {
      warnings.push("Gender mismatch for Women category");
    }
    if ((cat.includes("men") && !cat.includes("women")) && gender && gender !== "M" && gender !== "MALE") {
      warnings.push("Gender mismatch for Men category");
    }
    if ((cat.includes("veteran") || cat.includes("45+")) && age !== null && age < 45) {
      warnings.push(`Age ${age} on 20 Dec 2026 is under 45 for Veterans 45+`);
    }
    if (cat.includes("kid") && age !== null && age > 15) {
      warnings.push(`Age ${age} on 20 Dec 2026 exceeds Kids limit`);
    }
    return warnings;
  }

  function createDefaultDistribution() {
    const out = {};
    DIST_KEYS.forEach((k) => {
      out[k] = { status: "pending", updatedAt: null, updatedBy: null };
    });
    return out;
  }

  function computeRunnerCompletion(runner) {
    const dist = runner.distribution || createDefaultDistribution();
    let applicable = 0;
    let done = 0;
    DIST_KEYS.forEach((k) => {
      const item = dist[k] || { status: "pending" };
      if (item.status !== "na") {
        applicable += 1;
        if (item.status === "done") done += 1;
      }
    });
    return {
      applicable,
      done,
      isComplete: applicable > 0 && done === applicable,
      percent: applicable > 0 ? Math.round((done / applicable) * 100) : 100,
    };
  }

  function computeRaceOverview(raceState) {
    const runners = Array.isArray(raceState.runners) ? raceState.runners : [];
    const categoryCounts = {};
    const jerseyCounts = {};
    let bibAssigned = 0;
    let whatsappSent = 0;
    let whatsappPending = 0;
    let physicalBibDistributed = 0;
    let jerseysDistributed = 0;
    let foodDistributed = 0;
    let medalsDistributed = 0;
    let certificatesDistributed = 0;
    let fullyCompleted = 0;
    let pendingDistributions = 0;

    runners.forEach((r) => {
      const cat = r.category || "Uncategorized";
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;

      const jKey = r.jerseySize ? String(r.jerseySize) : "Unmapped";
      jerseyCounts[jKey] = (jerseyCounts[jKey] || 0) + 1;

      if (r.bibNumber) bibAssigned += 1;

      const d = r.distribution || {};
      if (d.whatsappSent?.status === "done") whatsappSent += 1;
      else if (d.whatsappSent?.status !== "na") whatsappPending += 1;

      if (d.physicalBib?.status === "done") physicalBibDistributed += 1;
      if (d.jersey?.status === "done") jerseysDistributed += 1;
      if (d.food?.status === "done") foodDistributed += 1;
      if (d.medal?.status === "done") medalsDistributed += 1;
      if (d.certificate?.status === "done") certificatesDistributed += 1;

      const comp = computeRunnerCompletion(r);
      if (comp.isComplete) fullyCompleted += 1;
      else pendingDistributions += 1;
    });

    return {
      totalRunners: runners.length,
      categoryCounts,
      jerseyCounts,
      bibAssigned,
      whatsappSent,
      whatsappPending,
      physicalBibDistributed,
      jerseysDistributed,
      foodDistributed,
      medalsDistributed,
      certificatesDistributed,
      fullyCompleted,
      pendingDistributions,
      bibLocked: Boolean(raceState.settings?.bibLocked),
      nextBibNumber: raceState.settings?.nextBibNumber || 1,
    };
  }

  function renderWaMessage(runner, template) {
    const tpl = template || DEFAULT_WA_TEMPLATE;
    return tpl
      .replace(/\{runner_name\}/g, runner.name || "Runner")
      .replace(/\{bib_number\}/g, runner.bibNumber || "TBA")
      .replace(/\{race_category\}/g, runner.category || "Open")
      .replace(/\{jersey_size\}/g, runner.jerseySize ? String(runner.jerseySize) : "Pending");
  }

  function buildWhatsAppUrl(runner, template) {
    const phone = normalizePhone(runner.phone);
    if (!phone.valid) return null;
    const msg = renderWaMessage(runner, template);
    return {
      url: `https://wa.me/${phone.normalized}?text=${encodeURIComponent(msg)}`,
      message: msg,
      normalizedPhone: phone.normalized,
    };
  }

  function buildCombinedWhatsAppUrl(runners, phoneRaw) {
    const phone = normalizePhone(phoneRaw);
    if (!phone.valid || !runners.length) return null;
    const lines = runners.map(
      (r, idx) =>
        `${idx + 1}. ${r.name} — BIB: ${r.bibNumber || "TBA"} | ${r.category || "Open"} | Jersey: ${r.jerseySize || "Pending"}`
    );
    const msg = `MELATTUR MARATHON 2026\n\nDear Participant / Team Coordinator,\n\nBIB numbers assigned for your registrations:\n\n${lines.join("\n")}\n\nDate: 20 December 2026\nReporting: 6:00 AM | Flag-off: 6:30 AM\nVenue: Melattur, Malappuram, Kerala\n\nTeam Melattur Marathon 2026`;
    return {
      url: `https://wa.me/${phone.normalized}?text=${encodeURIComponent(msg)}`,
      message: msg,
      normalizedPhone: phone.normalized,
    };
  }

  function detectImportDuplicates(rows, existingRunners = []) {
    const dbTickets = new Set();
    const dbRegs = new Set();
    (existingRunners || []).forEach((r) => {
      const t = sanitizeText(r.ticketId, 80).toLowerCase();
      const g = sanitizeText(r.registrationId, 80).toLowerCase();
      if (t) dbTickets.add(t);
      if (g) dbRegs.add(g);
    });

    const fileTickets = new Set();
    const fileRegs = new Set();
    const cleanRows = [];
    const duplicates = [];

    (Array.isArray(rows) ? rows : []).forEach((raw, idx) => {
      const name = sanitizeText(raw?.name, 140);
      if (!name) return;
      const ticketRaw = sanitizeText(raw?.ticketId, 80);
      const regRaw = sanitizeText(raw?.registrationId, 80);
      const tKey = ticketRaw.toLowerCase();
      const gKey = regRaw.toLowerCase();

      const reasons = [];
      let source = "";
      if (tKey && dbTickets.has(tKey)) {
        reasons.push(`Duplicate Ticket ID in database: ${ticketRaw}`);
        source = "database";
      } else if (tKey && fileTickets.has(tKey)) {
        reasons.push(`Duplicate Ticket ID in Excel: ${ticketRaw}`);
        source = "file";
      }
      if (gKey && dbRegs.has(gKey)) {
        reasons.push(`Duplicate Registration ID in database: ${regRaw}`);
        source = source || "database";
      } else if (gKey && fileRegs.has(gKey)) {
        reasons.push(`Duplicate Registration ID in Excel: ${regRaw}`);
        source = source || "file";
      }

      if (reasons.length > 0) {
        duplicates.push({
          rowIndex: idx + 1,
          name,
          ticketId: ticketRaw,
          registrationId: regRaw,
          source,
          reasons,
        });
        return;
      }

      if (tKey) fileTickets.add(tKey);
      if (gKey) fileRegs.add(gKey);
      cleanRows.push({ raw, sourceRow: idx + 1 });
    });

    return { cleanRows, duplicates };
  }

  function generateBibPreview(runners, categoryOrder, startFrom = 1, sortWithin = "source") {
    const order = deduplicateCategoryOrder(categoryOrder);
    const grouped = new Map();
    order.forEach((c) => grouped.set(c, []));
    const unmappedRunners = [];

    runners.forEach((r) => {
      const norm = normalizeCategory(r.category, order);
      if (!norm.known || r.categoryFlagged) {
        unmappedRunners.push({
          id: r.id,
          name: r.name,
          category: r.category,
          categoryRaw: r.categoryRaw || r.category,
        });
      }
      const key = norm.known ? norm.canonical : (r.category || "Uncategorized");
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(r);
    });

    const ranges = [];
    const assignments = [];
    const categoryNextBib = {};
    let fallbackCursor = 6001;

    for (const [cat, list] of grouped.entries()) {
      const cfg = CATEGORY_BIB_CONFIG[cat];
      if (!cfg && list.length === 0) continue;
      let cursor = cfg ? cfg.start : fallbackCursor;
      const limit = cfg ? cfg.end : 9999;

      if (list.length === 0) {
        categoryNextBib[cat] = cursor;
        continue;
      }

      const ordered = [...list];
      if (sortWithin === "name") {
        ordered.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      } else if (sortWithin === "team") {
        ordered.sort((a, b) => String(a.team || "").localeCompare(String(b.team || "")));
      }

      const rangeStart = formatBib(cursor);
      ordered.forEach((r) => {
        if (cursor > limit) {
          throw new Error(`BIB range exhausted for ${cat} (max ${limit})`);
        }
        const bib = formatBib(cursor);
        assignments.push({ runnerId: r.id, bibNumber: bib, bibNumeric: cursor, category: cat });
        cursor += 1;
      });
      const rangeEnd = formatBib(cursor - 1);
      categoryNextBib[cat] = cursor;
      if (!cfg) fallbackCursor = cursor;
      ranges.push({
        category: cat,
        count: ordered.length,
        startBib: rangeStart,
        endBib: rangeEnd,
        colorClass: (cfg || { colorClass: "cat-other" }).colorClass,
      });
    }

    return { ranges, assignments, categoryNextBib, nextBibNumber: fallbackCursor, unmappedRunners };
  }

  function allocateNextBibForCategory(category, runners, categoryNextBib = {}) {
    const norm = normalizeCategory(category, DEFAULT_CATEGORIES);
    const catKey = norm.known ? norm.canonical : (category || "Uncategorized");
    const cfg = getCategoryConfig(catKey);
    let next = Number(categoryNextBib[catKey]) || cfg.start;

    // Ensure strictly higher than any existing BIB in that category range
    (runners || []).forEach((r) => {
      const b = parseInt(r.bibNumber, 10);
      if (Number.isFinite(b) && b >= cfg.start && b <= cfg.end && b >= next) {
        next = b + 1;
      }
    });

    if (next > cfg.end) {
      throw new Error(`BIB range exhausted for ${catKey} (${cfg.start}–${cfg.end})`);
    }
    return { bibNumber: formatBib(next), nextForCat: next + 1, catKey };
  }

  return {
    EVENT_DATE_STR,
    DEFAULT_EVENT_INFO,
    NUMERIC_JERSEY_SIZES,
    DEFAULT_WA_TEMPLATE,
    DEFAULT_CATEGORIES,
    CATEGORY_BIB_CONFIG,
    DIST_KEYS,
    categorySlug,
    normalizeCategory,
    deduplicateCategoryOrder,
    getCategoryConfig,
    formatBib,
    sanitizeText,
    escapeCsvFormula,
    parseNumericJersey,
    detectImportDuplicates,
    normalizePhone,
    parseDateValue,
    calculateAgeOnEventDate,
    checkCategoryEligibility,
    createDefaultDistribution,
    computeRunnerCompletion,
    computeRaceOverview,
    renderWaMessage,
    buildWhatsAppUrl,
    buildCombinedWhatsAppUrl,
    generateBibPreview,
    allocateNextBibForCategory,
  };
});
