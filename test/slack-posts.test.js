/* Every message the workflows send to Slack. curl calls a message that Slack refused a success unless
   told otherwise, and waits for an answer that never comes until the job is cancelled, so until 2027 a
   lost message left no sign. These run the workflows' own steps, with a server of our own in Slack's
   place. The health report's post has its own test, in tests/health-report.spec.js.
   Here and not with the browser tests because the steps use jq, which GitHub's own machines have and
   Playwright's image doesn't. Offline. Needs bash, curl, git and jq.
   Run: node --test test/slack-posts.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const yaml = require("js-yaml");
const { execFile, execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, ".github", "workflows");
const steps = fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)).flatMap((file) =>
  Object.values(yaml.load(fs.readFileSync(path.join(DIR, file), "utf8")).jobs).flatMap((j) => (j.steps || []).map((s) => ({ file, ...s }))));
const step = (file, name) => steps.find((s) => s.file === file && s.name === name);
// a step's commands: no comments, and a command written over several lines as one
const commands = (s) => (s.run || "").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n").replace(/\\\n\s*/g, " ").split("\n");

test("no message to Slack can be refused, or go unanswered, without a sign", () => {
  const posts = steps.filter((s) => /secrets\.SLACK/.test(JSON.stringify(s)));
  assert.deepEqual(posts.map((s) => `${s.file}: ${s.name}`).sort(), [
    "deploy.yml: Notify Slack (deploy failed)", "deploy.yml: Notify Slack (deployed)",
    "monthly-health.yml: Post KPIs to Slack", "monthly-health.yml: Post the digest to Slack", "monthly-health.yml: Post to Slack",
    "server-check.yml: Alert Slack", "weekly-events.yml: Post to TOA Scouts Slack"]);
  for (const s of posts) {
    const at = `${s.file}: ${s.name}`, curls = commands(s).filter((l) => /\bcurl\b/.test(l));
    assert.ok(curls.length, at);
    for (const line of curls) {
      assert.match(line, / --max-time \d+ /, at);
      // the weekly post reads Slack's answer instead, and fails on anything but "ok"
      if (s.file === "weekly-events.yml") assert.ok(commands(s).join("\n").includes('if [ "$RESP" != "ok" ]; then'), at);
      else assert.match(line, / --fail-with-body /, at);
    }
  }
});

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-slack-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// A step as GitHub runs it ("bash -e"), in this folder, against a server that answers with these codes
// in turn, or never answers (null). Returns the messages it got, how the step ended and what it printed.
async function post(s, dir, codes, env = {}) {
  const script = s.run.replace(/\$\{\{ github\.(\w+) \}\}/g, (_, k) => ({ server_url: "https://github.com", repository: "o/r", run_id: "7", sha: "abc" })[k]);
  assert.ok(!script.includes("${{"), "an expression this test doesn't fill in");
  assert.ok(script.includes(" --max-time 30 "));
  const got = [];
  const slack = http.createServer((req, res) => {
    let body = ""; req.on("data", (d) => { body += d; });
    req.on("end", () => {
      const answer = codes[got.length];
      got.push(JSON.parse(body));
      // like Slack's, these answers don't end with a new line
      if (answer !== null) { res.statusCode = answer || 500; res.end(answer === 200 ? "ok" : "invalid_blocks"); }
    });
  });
  await new Promise((r) => slack.listen(0, "127.0.0.1", r));
  try {
    const { failed, out } = await new Promise((r) => execFile("bash", ["-e", "-c", script.replaceAll(" --max-time 30 ", " --max-time 3 ")],
      { cwd: dir, encoding: "utf8", env: { ...process.env, FORCE_COLOR: undefined, NO_PROXY: "127.0.0.1", ...env,
        ...Object.fromEntries(["SLACK_WEBHOOK_URL", "SLACK_SCOUTS_WEBHOOK_URL"].map((k) => [k, `http://127.0.0.1:${slack.address().port}/`])) } },
      (err, stdout) => r({ failed: !!err, out: stdout })));
    return { got, failed, out, texts: got.map((m) => m.text) };
  } finally { slack.close(); slack.closeAllConnections(); }
}

const RUN = "<https://github.com/o/r/actions/runs/7|";
const KPIS = execFileSync(process.execPath, ["scripts/kpi.js", "--json", "--offline"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const ERROR = /^::error::Slack took neither this message nor the line sent in its place\.$/m;   // GitHub reads it only at the start of a line

test("a message Slack refuses is replaced by one line, and the run says so if that is refused too", { concurrency: 3 }, async (t) => {
  // made once and before any message goes out: this process is also the server, and can't answer while git runs
  const repo = temp(t);
  execFileSync("bash", ["-e", "-c", "git init -q . && git -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false commit -q --allow-empty -m 'A change'"], { cwd: repo });
  await Promise.all([
    { file: "deploy.yml", name: "Notify Slack (deployed)", full: /Mass AI Atlas updated — \d+ organizations live$/, line: "Mass AI Atlas updated. The summary may not have been posted — ", env: { EVENT_NAME: "workflow_dispatch", BEFORE_SHA: "" } },
    { file: "deploy.yml", name: "Notify Slack (deploy failed)", full: /Mass AI Atlas deploy FAILED$/, line: "Mass AI Atlas deploy FAILED — ", env: { RSYNC_OUTCOME: "failure", JOB_STATUS: "failure", EVENT_NAME: "push" } },
    { file: "server-check.yml", name: "Alert Slack", full: /Mass AI Atlas server check FAILED$/, line: "Mass AI Atlas server check FAILED — ", env: { PROBLEM: "It didn't answer." } },
    { file: "monthly-health.yml", name: "Post KPIs to Slack", full: /KPI/, line: "The atlas KPIs may not have been posted this month — " },
    { file: "monthly-health.yml", name: "Post the digest to Slack", full: /atlas/i, line: "The atlas digest may not have been posted this month — " },
  ].map(({ file, name, full, line, env }) => t.test(`${file}: ${name}`, async (t) => {
    const s = step(file, name);
    // none of these may fail the run it reports on, so the run's page has to say it
    assert.equal(s["continue-on-error"], true);
    const ran = await Promise.all([[200], [400, 200], [null, 200], [400, 400]].map((codes) => {
      const dir = temp(t);   // the steps write files, and four run at once
      for (const f of ["scripts", "data", "atlas-data.js", "node_modules"]) fs.symlinkSync(path.join(ROOT, f), path.join(dir, f));
      fs.cpSync(path.join(repo, ".git"), path.join(dir, ".git"), { recursive: true });
      fs.writeFileSync(path.join(dir, "kpi.json"), KPIS);
      return post(s, dir, codes, env);
    }));
    const isFull = (r) => assert.match(r.texts[0], full);
    const isLine = (r) => { assert.equal(r.got.length, 2); assert.ok(r.texts[1].includes(line + RUN), r.texts[1]); assert.deepEqual(Object.keys(r.got[1]), ["text"]); };
    // taken
    isFull(ran[0]); assert.equal(ran[0].got.length, 1); assert.equal(ran[0].failed, false); assert.ok(ran[0].got[0].blocks.length > 1);
    // refused, and never answered: one line with the run's address goes in its place
    for (const r of [ran[1], ran[2]]) { isFull(r); isLine(r); assert.equal(r.failed, false); assert.doesNotMatch(r.out, ERROR); }
    // both refused: the step fails and says why
    isFull(ran[3]); isLine(ran[3]); assert.equal(ran[3].failed, true); assert.match(ran[3].out, ERROR);
  })));
});

test("an alert goes out even when the checkout failed, and when its full message can't be made", async (t) => {
  const dir = temp(t);   // an empty folder that isn't a repository
  const bin = temp(t);
  fs.writeFileSync(path.join(bin, "jq"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const env = { GIT_CEILING_DIRECTORIES: path.dirname(dir), RSYNC_OUTCOME: "skipped", JOB_STATUS: "failure", EVENT_NAME: "push", PROBLEM: "" };
  for (const [file, name] of [["deploy.yml", "Notify Slack (deploy failed)"], ["server-check.yml", "Alert Slack"]]) {
    const full = await post(step(file, name), dir, [200], env);
    assert.equal(full.failed, false, file); assert.match(full.texts.join(), /FAILED$/, file); assert.equal(full.got[0].blocks.length, 2, file);
    const bare = await post(step(file, name), dir, [200], { ...env, PATH: `${bin}:${process.env.PATH}` });
    assert.equal(bare.failed, false, file); assert.equal(bare.got.length, 1, file); assert.ok(bare.texts[0].includes(`FAILED — ${RUN}`), file);
  }
});

test("when the KPIs or the digest can't be made, the message says so and links to the run", async (t) => {
  for (const [name, said] of [["Post KPIs to Slack", "could not be counted this month — "], ["Post the digest to Slack", "could not be made this month — "]]) {
    const r = await post(step("monthly-health.yml", name), temp(t), [200]);   // no scripts in this folder, so the script fails
    assert.equal(r.failed, false, name); assert.equal(r.got.length, 1, name); assert.ok(r.texts[0].includes(said + RUN), r.texts[0]);
  }
});

// The days are set in events-sources.json and come to the post in the file. Until Jan. 2027 the post had
// "10 days" typed into it, next to a count that came from the file.
test("the weekly events post takes its days from the file, next to the counts for them", async (t) => {
  const bin = temp(t);
  fs.writeFileSync(path.join(bin, "date"), "#!/bin/sh\necho January 11\n", { mode: 0o755 });   // macOS has no date -d
  const event = { title: "AI talk", start: "2027-01-12T23:00:00Z", url: "https://luma.com/talk", organizer: "TOA" };
  const said = async (feed, codes = [200]) => {
    const dir = temp(t);
    fs.writeFileSync(path.join(dir, "events.json"), JSON.stringify({ events: Array(feed.total).fill(event), ...feed }));
    const r = await post(step("weekly-events.yml", "Post to TOA Scouts Slack"), dir, codes, { MONDAY: "2027-01-11", PATH: `${bin}:${process.env.PATH}` });
    return { ...r, line: r.got[0].blocks[1].text.text.split(" — ")[0], list: r.got[0].blocks[2].text.text };
  };
  const month = await said({ window_days: 10, total: 6, page_days: 30, page_total: 14 });
  assert.equal(month.failed, false, month.out);
  assert.equal(month.texts[0], "🗓️ Boston AI events, week of January 11 — 6 events in the next 10 days, 14 in the next 30");
  assert.equal(month.line, "*6 events in the next 10 days*, 14 in the next 30");
  assert.ok(month.list.startsWith("*Tue, Jan 12*\n• 6:00 PM — <https://luma.com/talk|AI talk> · TOA\n"), month.list);
  assert.equal((await said({ window_days: 14, total: 1, page_days: 45, page_total: 2 })).line, "*1 event in the next 14 days*, 2 in the next 45");
  // no second count: a source failed halfway, the page shows no more days than the post, or the file has none
  assert.equal((await said({ window_days: 10, total: 0, page_days: 30, page_total: null })).line, "*0 events in the next 10 days*");
  assert.equal((await said({ window_days: 10, total: 2, page_days: 10, page_total: 2 })).line, "*2 events in the next 10 days*");
  assert.equal((await said({ window_days: 10, total: 2 })).line, "*2 events in the next 10 days*");
  assert.equal((await said({ window_days: 10, total: 2 }, [400])).failed, true);
});

test("the weekly events job refuses a refresh with all of Luma down, however many calendars there are", (t) => {
  const run = step("weekly-events.yml", "Fetch events").run;
  const check = run.slice(run.indexOf("LUMA=$("));
  const dir = temp(t);
  const ships = (calendars, total, errors) => {
    fs.writeFileSync(path.join(dir, "events-sources.json"), JSON.stringify({ luma_calendars: Array(calendars).fill({}), luma_discover: [{}, {}], aitinkerers: {} }));
    fs.writeFileSync(path.join(dir, "events.json"), JSON.stringify({ total, errors: Array(errors).fill("x"), events: [] }));
    try { execFileSync("bash", ["-eo", "pipefail", "-c", check], { cwd: dir, stdio: "ignore" }); return true; } catch { return false; }
  };
  for (const calendars of [1, 2, 3, 6]) {
    const luma = calendars + 2, at = `${calendars} calendars`;
    assert.equal(ships(calendars, 12, 0), true, at);
    assert.equal(ships(calendars, 0, 0), true, `${at}, a quiet week`);
    assert.equal(ships(calendars, 12, luma - 1), true, at);
    assert.equal(ships(calendars, 4, luma), false, `${at}, all of Luma down`);
    assert.equal(ships(calendars, 0, 1), false, `${at}, nothing found while one failed`);
  }
  // the file the job reads has the two lists the limit counts
  const real = JSON.parse(fs.readFileSync(path.join(ROOT, "events-sources.json"), "utf8"));
  assert.ok(Array.isArray(real.luma_calendars) && Array.isArray(real.luma_discover));
});
