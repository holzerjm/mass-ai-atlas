/* scripts/build-kpis.js: the kpis.json the KPI page (kpis/index.html) draws. Offline, and the checks
   are about the file's shape, so a data edit can't fail them. Run: node --test test/build-kpis.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const FIXTURE = require("../tests/fixtures/kpis.json");

// Every field kpis/index.html reads, by part. A part the run couldn't count has only
// `available: false` and a reason, and the page shows that instead, so its fields are checked
// only where it is available.
const READS = {
  "": ["schema", "generated", "month", "entries", "repo"],
  geography: ["miles", "from", "all.beyond", "all.total", "needs", "statewide.total", "statewide.inside", "towns.available"],
  "geography.towns": ["core", "list", "all.pct", "all.outside", "all.total", "needs"],
  freshness: ["months", "pct", "within", "total", "oldest", "rota.batch", "perMonthToHold", "forecast"],
  monthEnds: ["months"],
  rechecks: ["since", "changed", "redated", "pct", "months"],
  review: ["total", "issues", "pulls", "open", "medianHours", "since", "items"],
};
const at = (obj, dotted) => dotted.split(".").filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);
function missing(result){
  const out = [];
  for(const [part, fields] of Object.entries(READS)){
    const base = part ? at(result, part) : result;
    if(part && base && base.available === false) continue;
    for(const f of fields) if(at(base, f) === undefined) out.push(`${part ? part + "." : ""}${f}`);
  }
  return out;
}

function build(args){
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kpis-")), "kpis.json");
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "build-kpis.js"), "--out", out, ...args],
    { cwd: ROOT, env: { ...process.env, GITHUB_TOKEN: "", GH_TOKEN: "" }, stdio: "pipe" });
  return JSON.parse(fs.readFileSync(out, "utf8"));
}

test("it writes the KPI script's result, schema 1, with the repository beside it", () => {
  const r = build(["--offline", "--now", "2026-12-02"]);
  assert.equal(r.schema, 1);
  assert.equal(r.month, "2026-12");
  assert.equal(r.generated, "2026-12-02T00:00:00Z");
  assert.equal(typeof r.entries, "number");
  assert.equal(r.review.available, false, "--offline leaves GitHub out");
  assert.ok(r.repo === null || /^[\w.-]+\/[\w.-]+$/.test(r.repo), `repo is a slug or null, not ${r.repo}`);
});

test("everything the page reads is in what the script writes", () => {
  assert.deepEqual(missing(build(["--offline", "--now", "2026-12-02"])), []);
});

test("the browser tests' saved run has every part, and everything the page reads", () => {
  for(const part of ["monthEnds", "rechecks", "review"]) assert.equal(FIXTURE[part].available, true, part);
  assert.equal(FIXTURE.geography.towns.available, true);
  assert.deepEqual(missing(FIXTURE), []);
});

test("a wrong option stops it, so a deploy can't upload a file it didn't write", () => {
  assert.throws(() => build(["--months", "zero"]), /status 1|Command failed/);
  assert.throws(() => build(["--out"]), /status 1|Command failed/);
});
