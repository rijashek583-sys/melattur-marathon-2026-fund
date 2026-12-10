// Deprecated legacy endpoint — locked down
const { requireAuth } = require("./_lib/security");

module.exports = async (req, res) => {
  const session = requireAuth(req, res, "admin", req.method === "POST");
  if (!session) return;
  return res.status(410).json({
    ok: false,
    error: "Legacy /api/verify-pin endpoint is deprecated. Use /api/auth.",
  });
};
