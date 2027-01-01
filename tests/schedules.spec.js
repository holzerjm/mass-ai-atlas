/* The workflows GitHub starts on a schedule. GitHub says a scheduled run can be delayed, and dropped
   when it is busy, above all at the start of an hour. Here every one comes hours late: the monthly
   health check due Dec. 1, 2026 started 23 hours late, after someone had run it by hand, and posted
   its report, its KPIs and the first digest a second time. The deploy has a schedule too, so the KPI
   page's figures move to each new month. These read the workflow files; no browser is involved. */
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

// The KPI page's figures are built at deploy and count by the month. Before this schedule, a month
// with no merge left the page on last month's figures and forecast.
test("the deploy also runs on the 1st, after the health check, so the KPI page moves to the new month", () => {
  const { wf } = flows.find(f => f.file === "deploy.yml");
  const health = flows.find(f => f.file === "monthly-health.yml").wf;
  const crons = on(wf).schedule.map(s => s.cron.trim().split(/\s+/));
  // the 1st, and the 2nd as a second chance; every month, any weekday
  expect(crons.map(c => c.slice(2).join(" "))).toEqual(["1 * *", "2 * *"]);
  // due after the health check on the 1st, so the page and its KPI message usually count the same
  // day; GitHub starts both hours late, and either can slip to the next
  const minutes = c => Number(c[1]) * 60 + Number(c[0]);
  expect(minutes(crons[0])).toBeGreaterThan(minutes(on(health).schedule[0].cron.trim().split(/\s+/)));
  // still on a merge and by hand, and still skipped in a copy made from the template
  expect(on(wf).push.branches).toEqual(["main"]);
  expect(on(wf)).toHaveProperty("workflow_dispatch");
  expect(wf.jobs.deploy.if).toBe("github.repository == 'holzerjm/mass-ai-atlas'");
  // it builds the figures and uploads them
  const steps = wf.jobs.deploy.steps;
  const runs = steps.map(s => s.run || "").join("\n");
  expect(runs).toContain("node scripts/build-kpis.js");
  expect(runs).toMatch(/rsync [^\n]* kpis\/ /);
  // a scheduled run posts to Slack only when it fails, and then says it was the monthly run
  expect(steps.find(s => s.name === "Notify Slack (deployed)").if).toBe("success() && github.event_name != 'schedule'");
  const failed = steps.find(s => s.name === "Notify Slack (deploy failed)");
  expect(failed.if).toBe("failure() || cancelled()");
  expect(failed.env.EVENT_NAME).toBe("${{ github.event_name }}");
  expect(failed.run).toContain('if [ "$EVENT_NAME" = "schedule" ]');
});
