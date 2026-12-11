// Shared Integer-Paise Financial Engine for Melattur Marathon 2026
// All monetary values are stored and computed in integer paise (1 INR = 100 paise)
// to eliminate IEEE-754 floating-point rounding errors.

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MarathonFinance = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  const MARATHON_FEE_PAISE = 30000; // ₹300.00
  const PLATFORM_FEE_PAISE = 2832;  // ₹28.32
  const STANDARD_TOTAL_PAISE = 32832; // ₹328.32

  function toPaise(rupees) {
    if (typeof rupees === "number" && Number.isFinite(rupees)) {
      return Math.round(rupees * 100);
    }
    const cleaned = String(rupees ?? "0").replace(/[₹,\s]/g, "");
    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.round(num * 100) : 0;
  }

  function formatINR(paise) {
    const p = Math.trunc(Number(paise) || 0);
    const sign = p < 0 ? "-" : "";
    const abs = Math.abs(p);
    const rupees = Math.floor(abs / 100);
    const rem = String(abs % 100).padStart(2, "0");
    return `${sign}₹${rupees.toLocaleString("en-IN")}.${rem}`;
  }

  function formatPlainINR(paise) {
    const p = Math.trunc(Number(paise) || 0);
    const sign = p < 0 ? "-" : "";
    const abs = Math.abs(p);
    const rupees = Math.floor(abs / 100);
    const rem = String(abs % 100).padStart(2, "0");
    return `${sign}${rupees.toLocaleString("en-IN")}.${rem}`;
  }

  function computeTeamBreakdown(team, transactions) {
    const runners = Math.max(0, parseInt(team.runners, 10) || 0);
    const freeRunners = Math.max(0, Math.min(runners, parseInt(team.freeRunners ?? team.free, 10) || 0));
    const paidRunners = Math.max(0, runners - freeRunners);
    const isOffline = Boolean(team.isOffline || Number(team.platformPerPersonPaise ?? (team.platformPerPerson !== undefined ? toPaise(team.platformPerPerson) : PLATFORM_FEE_PAISE)) === 0);

    const marathonFeePerPersonPaise = team.entryPerPersonPaise !== undefined
      ? Math.trunc(team.entryPerPersonPaise)
      : MARATHON_FEE_PAISE;
    const platformFeePerPersonPaise = isOffline
      ? 0
      : (team.platformPerPersonPaise !== undefined ? Math.trunc(team.platformPerPersonPaise) : PLATFORM_FEE_PAISE);

    // Standard registration: paidRunners * 328.32 + freeRunners * 28.32
    // Offline registration: paidRunners * 300 + 0 platform fee
    const expectedPaise = paidRunners * (marathonFeePerPersonPaise + platformFeePerPersonPaise) + freeRunners * platformFeePerPersonPaise;
    const platformFeePaise = isOffline ? 0 : runners * platformFeePerPersonPaise;

    // Derive actual received from confirmed income/correction transactions for this team
    const teamTxns = Array.isArray(transactions)
      ? transactions.filter((tx) => tx.teamId === team.id && !tx.voided && (tx.type === "registration_income" || tx.type === "partial_payment" || tx.type === "correction" || tx.type === "refund"))
      : [];

    let receivedPaise = 0;
    if (teamTxns.length > 0) {
      teamTxns.forEach((tx) => {
        if (tx.type === "refund") receivedPaise -= Math.trunc(tx.amountPaise || 0);
        else receivedPaise += Math.trunc(tx.amountPaise || 0);
      });
    } else if (team.receivedPaise !== undefined) {
      receivedPaise = Math.trunc(team.receivedPaise);
    }

    const diffPaise = expectedPaise - receivedPaise;
    const pendingPaise = diffPaise > 0 ? diffPaise : 0;
    const excessPaise = diffPaise < 0 ? Math.abs(diffPaise) : 0;
    const netMarathonSharePaise = receivedPaise - platformFeePaise;

    let paymentStatus = team.paymentStatus || "Pending";
    if (receivedPaise === 0 && expectedPaise > 0) {
      paymentStatus = team.paymentStatus === "Unconfirmed" ? "Unconfirmed" : "Pending";
    } else if (pendingPaise === 0 && excessPaise === 0) {
      paymentStatus = "Received";
    } else if (pendingPaise > 0 && pendingPaise <= 2000) {
      paymentStatus = "Verify Difference";
    } else if (pendingPaise > 2000) {
      paymentStatus = "Partial / Pending";
    } else if (excessPaise > 0) {
      paymentStatus = "Excess Received";
    }

    return {
      ...team,
      runners,
      freeRunners,
      paidRunners,
      isOffline,
      marathonFeePerPersonPaise,
      platformFeePerPersonPaise,
      expectedPaise,
      receivedPaise,
      pendingPaise,
      excessPaise,
      platformFeePaise,
      netMarathonSharePaise,
      paymentStatus,
      websiteStatus: team.websiteStatus || (isOffline ? "Offline Pending Entry" : "Entered"),
      transactionCount: teamTxns.length,
    };
  }

  function computeDashboard(ledger) {
    const teams = Array.isArray(ledger.teams) ? ledger.teams : [];
    const transactions = Array.isArray(ledger.transactions) ? ledger.transactions : [];
    const expenses = Array.isArray(ledger.expenses) ? ledger.expenses : [];
    const platformSettlements = Array.isArray(ledger.platformSettlements) ? ledger.platformSettlements : [];
    const pendingActions = Array.isArray(ledger.pendingActions) ? ledger.pendingActions : [];
    const corrections = Array.isArray(ledger.corrections) ? ledger.corrections : [];

    const teamRows = teams.map((t) => computeTeamBreakdown(t, transactions));

    let totalParticipants = 0;
    let onlineParticipants = 0;
    let platformOnlineParticipants = 0;
    let manualPlatformParticipants = 0;
    let offlineParticipants = 0;
    let completedEntries = 0;
    let pendingEntries = 0;
    let totalExpectedPaise = 0;
    let totalReceivedPaise = 0;
    let totalPendingCollectionsPaise = 0;
    let totalExcessPaise = 0;
    let totalPlatformFeePaise = 0;

    teamRows.forEach((r) => {
      totalParticipants += r.runners;
      if (r.isOffline) {
        offlineParticipants += r.runners;
      } else {
        onlineParticipants += r.runners;
        if (r.source === "platform_online" || /^platform\s+online/i.test(String(r.name || ""))) {
          platformOnlineParticipants += r.runners;
        } else {
          manualPlatformParticipants += r.runners;
        }
      }

      if (r.websiteStatus === "Entered") completedEntries += r.runners;
      else pendingEntries += r.runners;

      totalExpectedPaise += r.expectedPaise;
      totalReceivedPaise += r.receivedPaise;
      // Never offset one team's excess against another team's pending
      totalPendingCollectionsPaise += r.pendingPaise;
      totalExcessPaise += r.excessPaise;
      totalPlatformFeePaise += r.platformFeePaise;
    });

    const totalExpensesPaise = expenses
      .filter((e) => !e.voided)
      .reduce((sum, e) => sum + Math.trunc(e.amountPaise || 0), 0);

    const platformPaidPaise = platformSettlements
      .filter((s) => !s.voided)
      .reduce((sum, s) => sum + Math.trunc(s.amountPaise || 0), 0);

    const remainingPlatformFeePaise = Math.max(0, totalPlatformFeePaise - platformPaidPaise);
    // Cash balance is reduced by both expenses and actual platform settlements paid out
    const currentCashBalancePaise = totalReceivedPaise - totalExpensesPaise - platformPaidPaise;
    // Net available marathon fund = cash in hand minus remaining unpaid platform fee
    const netAvailableFundPaise = currentCashBalancePaise - remainingPlatformFeePaise;

    const openActionsCount =
      pendingActions.filter((a) => !a.done).length +
      corrections.filter((c) => c.status !== "Done").length;

    const pendingTeamsCount = teamRows.filter((r) => r.pendingPaise > 0).length;

    return {
      teamRows,
      totalParticipants,
      onlineParticipants,
      platformOnlineParticipants,
      manualPlatformParticipants,
      offlineParticipants,
      completedEntries,
      pendingEntries,
      platformApplicableCount: onlineParticipants,
      platformExemptedCount: offlineParticipants,
      totalExpectedPaise,
      totalReceivedPaise,
      totalExpensesPaise,
      currentCashBalancePaise,
      totalPlatformFeePaise,
      platformPaidPaise,
      remainingPlatformFeePaise,
      netAvailableFundPaise,
      totalPendingCollectionsPaise,
      totalExcessPaise,
      openActionsCount,
      pendingTeamsCount,
    };
  }

  return {
    MARATHON_FEE_PAISE,
    PLATFORM_FEE_PAISE,
    STANDARD_TOTAL_PAISE,
    toPaise,
    formatINR,
    formatPlainINR,
    computeTeamBreakdown,
    computeDashboard,
  };
});
