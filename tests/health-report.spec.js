/* The monthly health report: which link is called broken, and the Slack message made from the link
   check and the week's queue. On Jan. 1, 2027 the report called 9 links broken and all 9 worked, and
   the message left out 9 of the 23 blocked ones without saying so. No browser, no outside network. */
const { test, expect } = require("./helpers/atlas");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const yaml = require("js-yaml");
const { execFile, execFileSync } = require("child_process");
const { check, settle, report } = require("../scripts/linkcheck");
const { message, pack, ROOM, SECTIONS } = require("../scripts/health-slack");
const { probe } = require("../scripts/probe");

const ROOT = path.join(__dirname, "..");
const link = (i, cls, note) => ({ id: `org-${i}`, name: `Org ${i}`, url: `https://org-${i}.example/a/page`, cls, note });
const many = (n, cls, note, from = 0) => Array.from({ length: n }, (_, i) => link(from + i, cls, note));
const ROTA = "Verification rota — this week's 2, the entries longest without a check (15 a week):\n" +
  "  2026-09  Greentown Labs — https://greentown.org\n  2026-10  Founders & Co — https://f.example\n\nOpen each site, one PR.\n";
const steps = yaml.load(fs.readFileSync(path.join(ROOT, ".github", "workflows", "monthly-health.yml"), "utf8")).jobs.health.steps;
const step = name => steps.find(s => s.name === name);
const texts = m => m.blocks.filter(b => b.type === "section").map(b => b.text.text);
const idsIn = s => s.match(/\borg-\d+(?= — )/g) || [];

test("a site that cuts the check off is one to open in a browser, and a dead one is still broken", async () => {
  // real connections, so the codes are the ones Node gives: a server that hangs up, and no server
  let name = null;
  const server = http.createServer(req => { name = req.headers["user-agent"]; req.socket.destroy(); });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const cut = await probe(url);
  await new Promise(r => server.close(r));
  const gone = await probe(url);
  expect(cut.cls).toBe("error");
  // it gives its own name: sites hang up on a program that says it is an old browser
  expect(name).toContain("mass-ai-atlas");
  expect(name).not.toMatch(/mozilla|chrome|safari/i);
  expect(settle(cut)).toEqual({ cls: "blocked", note: "connection cut off" });
  expect(settle(gone)).toEqual({ cls: "broken", note: "ECONNREFUSED" });
  // a certificate with a missing link is the site's fault, and most browsers open it
  // a certificate from an authority no browser knows gives this error too, so it promises nothing
  expect(settle({ cls: "error", note: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" })).toEqual({ cls: "blocked", note: "incomplete certificate, which a browser may accept" });
  // the other way a server hangs up
  expect(settle({ cls: "error", note: "ECONNRESET" }).cls).toBe("blocked");
  // the link check goes by that verdict, after one retry
  let asked = 0;
  expect(await check("x", async () => { asked++; return { cls: "error", note: "UND_ERR_SOCKET" }; })).toEqual({ cls: "blocked", note: "connection cut off" });
  expect(asked).toBe(2);
  expect(await check("x", async () => asked++ === 2 ? { cls: "error", note: "timeout" } : { cls: "ok" })).toEqual({ cls: "ok" });
  // these stop a visitor too
  for (const note of ["ENOTFOUND", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID", "timeout"])
    expect(settle({ cls: "error", note }), note).toEqual({ cls: "broken", note });
  // and what the probe settled by itself stays as it was
  for (const r of [{ cls: "ok" }, { cls: "moved", note: "x" }, { cls: "broken", note: "HTTP 404" }]) expect(settle(r)).toEqual(r);
});

test("the Slack message names every link the report lists, each under its own heading", () => {
  const results = [link(900, "ok"), ...many(9, "broken", "HTTP 404"), ...many(2, "moved", "now at https://x.example/", 20), ...many(60, "blocked", "HTTP 403", 100)];
  const text = report(results);
  expect(text.split("\n")[0]).toBe("Link check: 1 of 72 URLs healthy · 9 broken · 2 moved · 60 blocked (need a human look)");
  const m = message({ links: text, rota: ROTA, perWeek: 15, env: {} });
  const all = texts(m);
  expect(all.flatMap(idsIn).sort()).toEqual(results.slice(1).map(r => r.id).sort());
  expect(all.join()).not.toContain("more in");
  // more than one section, each inside Slack's limit, and no link under another kind's heading
  expect(all.filter(t => idsIn(t).length).length).toBeGreaterThan(1);
  for (const t of all) {
    expect(t.length).toBeLessThanOrEqual(3000);
    let kind = null;
    for (const l of t.replace(/^\*.*\*\n/, "").replace(/```/g, "").split("\n")) {
      const head = l.match(/^(BROKEN|MOVED|BLOCKED) — /);
      if (head) kind = head[1].toLowerCase();
      const id = idsIn(l)[0];
      if (id) expect(results.find(r => r.id === id).cls, l).toBe(kind);
    }
  }
});

test("a list too long for the Slack message says how many links it left out", () => {
  const n = 400, text = report(many(n, "blocked", "HTTP 403"));
  const m = message({ links: text, rota: ROTA, env: { GITHUB_RUN_ID: "7", GITHUB_REPOSITORY: "o/r", GITHUB_SERVER_URL: "https://github.com" } });
  const all = texts(m), shown = all.flatMap(idsIn).length;
  const left = all.map(t => t.match(/^…and (\d+) more in <https:\/\/github\.com\/o\/r\/actions\/runs\/7\|the run's report>\.$/)).find(Boolean);
  expect(left, "the message says it left links out").toBeTruthy();
  expect(shown).toBeGreaterThan(50);
  expect(shown + Number(left[1])).toBe(n);
  expect(m.blocks.length).toBeLessThanOrEqual(50);
  // whatever the cut falls on: a heading is never left alone at the end, and nothing goes uncounted
  for (let room = 150; room < 900; room += 7) {
    const lines = report([...many(5, "broken", "HTTP 404"), ...many(5, "moved", "x", 20), ...many(9, "blocked", "HTTP 403", 40)]).split("\n").slice(1).filter(Boolean);
    const p = pack(lines, { room, sections: 3 });
    expect(p.sections.flatMap(idsIn).length + p.left, `room ${room}`).toBe(19);
    for (const s of p.sections) expect(s.split("\n").at(-1), `room ${room}`).toMatch(/^  /);
  }
  // the title and the code fence go on top of this, and Slack's limit is 3,000
  expect(ROOM).toBeLessThanOrEqual(2900); expect(SECTIONS).toBeGreaterThan(1);
  // one very long line is cut too, and marked: a sign-in page's address, with its & written out
  for (let pad = 0; pad < 8; pad++) {
    const line = pack([`  org-1 — https://x.example/${"a".repeat(pad)}${"&b=c".repeat(200)} (HTTP 404)`]).sections[0];
    expect(line.length).toBeLessThanOrEqual(500);
    expect(line.endsWith("…")).toBe(true);
    expect(line).not.toMatch(/&(?!(amp|lt|gt);)/);
  }
});

test("a health report that is missing is said out loud, and the message needs no npm packages", () => {
  const empty = texts(message({ links: "", rota: "", env: {} })).join("\n");
  expect(empty).toContain("Link check did not finish");
  expect(empty).toContain("queue:* not available");
  expect(empty).not.toContain("Needs attention");
  // nothing to fix: no empty list
  expect(texts(message({ links: report(many(3, "ok")), rota: ROTA, env: {} })).join("\n")).not.toContain("Needs attention");
  // the script alone in a folder, as it is when installing the packages failed
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-health-"));
  try {
    fs.copyFileSync(path.join(ROOT, "scripts", "health-slack.js"), path.join(dir, "health-slack.js"));
    fs.writeFileSync(path.join(dir, "links.txt"), report(many(2, "broken", "HTTP 404")) + "\n");
    fs.writeFileSync(path.join(dir, "rota.txt"), ROTA);
    const run = (...files) => JSON.parse(execFileSync(process.execPath, ["health-slack.js", ...files], { cwd: dir, encoding: "utf8" }));
    const t = texts(run("links.txt", "rota.txt"));
    expect(t.flatMap(idsIn)).toEqual(["org-0", "org-1"]);
    expect(t.join("\n")).toContain("Founders &amp; Co");
    expect(run("none.txt", "rota.txt").text).toContain("Link check did not finish");
    // and with the packages there, it says how many a week the queue is
    const full = execFileSync(process.execPath, [path.join(ROOT, "scripts", "health-slack.js"), "links.txt", "rota.txt"], { cwd: dir, encoding: "utf8" });
    expect(full).toContain(`(${require("../scripts/kpi").PER_WEEK} a week)`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the monthly health check posts that message, and cuts neither report itself", () => {
  expect(step("Link-rot check").run).toContain("node scripts/linkcheck.js | tee linkcheck.txt");
  expect(step("Verification rota").run).toContain("node scripts/stale.js --week | tee rota.txt");
  const post = step("Post to Slack");
  expect(post.if).toBe("always()");
  const commands = post.run.split("\n").filter(l => !/^\s*#/.test(l)).join("\n");
  expect(commands).toContain("node scripts/health-slack.js linkcheck.txt rota.txt > health-slack.json && send health-slack.json");
  expect(commands).not.toMatch(/\b(head|tail|grep)\b/);
});

test("a report that Slack refuses is replaced by one line, and if that is refused too the run fails", async () => {
  const post = step("Post to Slack");
  // a run that failed is one the gate doesn't count, so the next day's run goes ahead
  expect(post["continue-on-error"]).toBeUndefined();
  const script = post.run.replace(/\$\{\{ github\.(\w+) \}\}/g, (_, k) => ({ server_url: "https://github.com", repository: "o/r", run_id: "7" })[k]);
  expect(script).not.toContain("${{");
  // curl gives up on an answer that never comes; here after a second
  expect(script).toContain(" --max-time 30 ");
  const quick = script.replace(" --max-time 30 ", " --max-time 1 ");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-health-"));
  // the step itself, with a server of our own in Slack's place that answers with these codes in turn,
  // or never answers (null)
  const run = async (...codes) => {
    const got = [];
    const slack = http.createServer((req, res) => {
      let body = ""; req.on("data", d => body += d);
      req.on("end", () => {
        const code = codes[got.length];
        got.push(JSON.parse(body).text);
        if (code !== null) { res.statusCode = code || 500; res.end("answer"); }
      });
    });
    await new Promise(r => slack.listen(0, "127.0.0.1", r));
    try {
      const failed = await new Promise(r => execFile("bash", ["-e", "-c", quick], { cwd: dir, encoding: "utf8",
        env: { ...process.env, NO_PROXY: "127.0.0.1", SLACK_WEBHOOK_URL: `http://127.0.0.1:${slack.address().port}/` } }, err => r(!!err)));
      return { got, failed };
    } finally { slack.close(); slack.closeAllConnections(); }
  };
  try {
    fs.symlinkSync(path.join(ROOT, "scripts"), path.join(dir, "scripts"));
    fs.writeFileSync(path.join(dir, "linkcheck.txt"), report(many(2, "broken", "HTTP 404")) + "\n");
    fs.writeFileSync(path.join(dir, "rota.txt"), ROTA);
    const oneLine = expect.stringMatching(/may not have been posted this month — <https:\/\/github\.com\/o\/r\/actions\/runs\/7\|see the run log>$/);
    expect(await run(200)).toEqual({ got: [expect.stringContaining("2 broken")], failed: false });
    expect(await run(400, 200)).toEqual({ got: [expect.stringContaining("2 broken"), oneLine], failed: false });
    expect(await run(400, 404)).toEqual({ got: [expect.stringContaining("2 broken"), oneLine], failed: true });
    expect(await run(null, 200)).toEqual({ got: [expect.stringContaining("2 broken"), oneLine], failed: false });
    // no script to make the message with: the one line goes out at once
    fs.unlinkSync(path.join(dir, "scripts"));
    expect(await run(200)).toEqual({ got: [oneLine], failed: false });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
