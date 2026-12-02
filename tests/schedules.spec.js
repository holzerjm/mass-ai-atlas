/* The workflows GitHub starts on a schedule. GitHub says a scheduled run at the start of an hour can
   be delayed, and dropped when it is busy: on Dec. 1, 2026 the monthly health check, set for 13:00
   UTC, never ran, so its report, its KPIs and the first digest waited a day for someone to run it by
   hand. These read the workflow files; no browser is involved. */
const { test, expect } = require("./helpers/atlas");
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const DIR = path.join(__dirname, "..", ".github", "workflows");
const flows = fs.readdirSync(DIR).filter(f => /\.ya?ml$/.test(f))
  .map(f => ({ file: f, wf: yaml.load(fs.readFileSync(path.join(DIR, f), "utf8")) }));
const on = wf => wf.on ?? wf[true];   // YAML 1.1 reads a bare "on" as true

// Whether a cron minute field ever fires at minute 0. Not only "0": a list ("0,17"), a range
// ("0-5"), "*", and a step from 0 ("*/15", "0/20") all do; "7/15" (7, 22, 37, 52) doesn't.
function firesOnTheHour(field){
  return field.split(",").some(part => {
    const [base, stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    const [from, to] = base === "*" ? [0, 59] : base.includes("-") ? base.split("-").map(Number)
      : [Number(base), stepText === undefined ? Number(base) : 59];
    for(let m = from; m <= to; m += step) if(m === 0) return true;
    return false;
  });
}

test("a cron minute field that ever fires at minute 0 is caught, however it is written", () => {
  for(const f of ["0", "00", "0,17", "17,0", "*", "*/15", "*/7", "0-5", "0/20"]) expect(firesOnTheHour(f), f).toBe(true);
  for(const f of ["7", "17", "5-10", "7/15", "30/30", "7,22,37,52"]) expect(firesOnTheHour(f), f).toBe(false);
});

test("no workflow is scheduled at the start of an hour", () => {
  const crons = flows.flatMap(({ file, wf }) => ((on(wf) || {}).schedule || []).map(s => ({ file, cron: s.cron })));
  expect(crons.length, "no workflow has a schedule, so this test finds nothing").toBeGreaterThan(0);
  expect(crons.filter(c => firesOnTheHour(c.cron.trim().split(/\s+/)[0]))).toEqual([]);
});

test("the monthly health check has second chances, and a gate that lets only one run post", () => {
  const { wf } = flows.find(f => f.file === "monthly-health.yml");
  const days = on(wf).schedule.map(s => s.cron.trim().split(/\s+/)[2]);
  expect(days[0]).toBe("1");
  expect(days.length, "a second chance after the 1st").toBeGreaterThan(1);
  expect(on(wf)).toHaveProperty("workflow_dispatch");
  // the report waits for the gate, and runs only when the gate says so
  expect(wf.jobs.health.needs).toBe("gate");
  expect(wf.jobs.health.if).toBe("needs.gate.outputs.run == 'true'");
  // the gate reads this workflow's own runs this month, leaves its own run out, and goes ahead when
  // started by hand or when it can't tell
  const gate = wf.jobs.gate.steps.map(s => s.run || "").join("\n");
  expect(wf.jobs.gate.permissions).toEqual({ actions: "read" });
  expect(gate).toContain("--workflow monthly-health.yml --status success");
  expect(gate).toContain("select(.databaseId != $GITHUB_RUN_ID)");
  expect(gate).toMatch(/\$EVENT" != "schedule"/);
  expect(gate).toMatch(/else\s+echo "::warning::/);
  expect(wf.jobs.gate.if).toBe("github.repository == 'holzerjm/mass-ai-atlas'");
});
