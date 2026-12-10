// Deprecated legacy endpoint — locked down with session authentication
const { requireAuth } = require("./_lib/security");

module.exports = async (req, res) => {
  const session = requireAuth(req, res, "admin", req.method === "POST");
  if (!session) return;
  return res.status(410).json({
    ok: false,
    error: "Legacy /api/state endpoint is deprecated. Use /api/ledger.",
  });
};
