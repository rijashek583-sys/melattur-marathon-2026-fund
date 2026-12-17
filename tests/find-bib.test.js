// Unit tests for /api/find-bib (Public BIB & Runner Pass Lookup)
const assert = require("assert");
const raceDb = require("../api/_lib/race-db");
const findBibHandler = require("../api/find-bib");

function makeReq(phone) {
  return { method: "GET", query: { phone }, headers: {} };
}

function makeRes() {
  const out = { statusCode: 200, headers: {}, body: null };
  return {
    setHeader(k, v) { out.headers[k] = v; },
    status(c) { out.statusCode = c; return this; },
    json(b) { out.body = b; return out; },
    _out: out,
  };
}

async function run() {
  raceDb.resetMemoryRaceForTests();
  const state = await raceDb.loadRaceState();
  state.runners.push(
    {
      id: "r1",
      bibNumber: "1001",
      name: "Sanju",
      category: "10 KM - Open Run",
      jerseySize: 40,
      team: "Test Team",
      phone: "9400319583",
      dob: "1995-01-01",
      ticketId: "TKT-SECRET-1",
      qrToken: "abc123",
    },
    {
      id: "r2",
      bibNumber: "2002",
      name: "Sinan",
      category: "5 KM - Men",
      jerseySize: 38,
      team: "Test Team",
      phone: "+91 94003 19583",
      dob: "2008-04-19",
      ticketId: "TKT-SECRET-2",
      qrToken: "def456",
    }
  );
  await raceDb.saveRaceStateWithVersion(state, state.version);

  // 1. Short/invalid phone -> 400
  let res = makeRes();
  await findBibHandler(makeReq("12345"), res);
  assert.strictEqual(res._out.statusCode, 400);

  // 2. Unknown phone -> 404
  res = makeRes();
  await findBibHandler(makeReq("9999999999"), res);
  assert.strictEqual(res._out.statusCode, 404);

  // 3. Valid phone -> 200, returns both runners, strips sensitive fields
  res = makeRes();
  await findBibHandler(makeReq("9400319583"), res);
  assert.strictEqual(res._out.statusCode, 200);
  assert.strictEqual(res._out.body.ok, true);
  assert.strictEqual(res._out.body.runners.length, 2);
  assert.strictEqual(res._out.body.runners[0].bibNumber, "1001");
  assert.strictEqual(res._out.body.runners[0].phone, undefined);
  assert.strictEqual(res._out.body.runners[0].dob, undefined);
  assert.strictEqual(res._out.body.runners[0].ticketId, undefined);

  console.log("ALL PUBLIC FIND-BIB TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
