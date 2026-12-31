/* scripts/sync-to-site.sh is the way to publish when GitHub Actions can't, so nobody runs it until
   the day it matters. Until 2026-12-31 it copied index.html, the loader, the map style and data/*.yml,
   and left out everything the deploy had learned to upload since: the 3D page, the exports, the
   organization pages, the feed, the credits, updates, events and KPI pages. This runs it on a copy
   of the repository and compares the folder it fills with what deploy.yml says it uploads. */
const { test, expect, ROOT } = require("./helpers/atlas");
const fs = require("fs");
const os = require("os");
const path = require("path");
const yaml = require("js-yaml");
const { execFileSync, spawnSync } = require("child_process");

// What the deploy builds is in .gitignore, so a checkout may hold old copies. They stay out of this
// copy, or a build step the script forgot would go unnoticed.
const LEAVE_OUT = [".git", ".claude", "node_modules", "test-results", "playwright-report", "site-pages", "e",
  "atlas.json", "atlas.csv", "atlas-ai.txt", "events.json", "updates/feed.xml", "kpis/kpis.json"];

// Read inside the tests, not while this file loads: an error here would stop every other test too.
const deploySteps = () => yaml.load(fs.readFileSync(path.join(ROOT, ".github", "workflows", "deploy.yml"), "utf8")).jobs.deploy.steps;
// [{ from: ["index.html", …], to: "" }, { from: ["data/"], to: "data/" }, …]
function deployUploads(){
  const rsync = deploySteps().find(s => s.id === "rsync").run.replace(/\\\n/g, " ").replace(/^\s*#.*$/gm, "");
  return rsync.split("\n").filter(l => l.trim()).map(l => {
    const m = l.trim().match(/^rsync (?:-\S+ )+"ssh [^"]*" (.+?)\s+"[^"]*DEPLOY_PATH \}\}\/([^"]*)"$/);
    if(!m) throw new Error(`deploy.yml has an upload this test can't read: ${l.trim()}`);
    return { from: m[1].split(/\s+/), to: m[2] };
  });
}

const filesIn = (dir, at = "") => fs.readdirSync(path.join(dir, at), { withFileTypes: true })
  .flatMap(f => f.isDirectory() ? filesIn(dir, path.join(at, f.name)) : [path.join(at, f.name)]);

let tmp, repo, dest;
test.beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-sync-"));
  repo = path.join(tmp, "repo");
  dest = path.join(tmp, "a folder", "ecosystem");
  fs.cpSync(ROOT, repo, { recursive: true, filter: f => !LEAVE_OUT.includes(path.relative(ROOT, f)) });
  // Committed, because the script publishes only what is.
  const git = (...a) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: repo, stdio: "pipe" });
  git("init", "-q"); git("add", "-A"); git("commit", "-q", "-m", "test");
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, "node_modules")), path.join(repo, "node_modules"));
  // A `gh` that always fails, so the KPI figures never ask GitHub from here.
  fs.mkdirSync(path.join(tmp, "bin"));
  fs.writeFileSync(path.join(tmp, "bin", "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
});
test.afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const run = (to = dest) => spawnSync(path.join(repo, "scripts", "sync-to-site.sh"), [to], { cwd: tmp, encoding: "utf8",
  env: { ...process.env, GITHUB_TOKEN: "", GH_TOKEN: "", PATH: path.join(tmp, "bin") + path.delimiter + process.env.PATH } });

test("the folder holds what the deploy uploads, and nothing else", () => {
  // Left from an earlier run: the page of an organization that has since been removed.
  fs.mkdirSync(path.join(dest, "e", "an-organization-since-removed"), { recursive: true });
  fs.writeFileSync(path.join(dest, "e", "an-organization-since-removed", "index.html"), "old");
  fs.writeFileSync(path.join(repo, "data", ".DS_Store"), "left by Finder");
  // Readable by its owner only, as every file is on a computer set up that way.
  fs.chmodSync(path.join(repo, "data", "entities.yml"), 0o600);

  const r = run();
  expect(r.status, r.stderr).toBe(0);

  const expected = new Map();       // where a file goes, and the one it is a copy of
  for(const { from, to } of deployUploads()) for(const src of from){
    if(src.endsWith("/")) for(const f of filesIn(path.join(repo, src)).filter(f => !f.endsWith(".DS_Store"))) expected.set(path.join(to, f), path.join(repo, src, f));
    else expected.set(path.join(to, path.basename(src)), path.join(repo, src));
  }
  for(const f of ["index.html", "atlas3d.html", "e/index.html", "kpis/kpis.json", "updates/feed.xml"]) expect([...expected.keys()], f).toContain(f);
  expect(filesIn(dest).sort()).toEqual([...expected.keys()].sort());
  for(const [f, src] of expected) expect(fs.readFileSync(path.join(dest, f)).equals(fs.readFileSync(src)), f).toBe(true);
  expect(filesIn(dest).filter(f => !(fs.statSync(path.join(dest, f)).mode & 0o004)), "files the web server couldn't read").toEqual([]);
});

test("it runs every check and build the deploy runs before it uploads", () => {
  const steps = deploySteps();
  const before = steps.slice(0, steps.findIndex(s => s.id === "rsync")).map(s => s.run || "").join("\n");
  const scripts = [...before.matchAll(/^\s*(node scripts\/[\w-]+\.js.*?)\s*$/gm)].map(m => m[1]);
  expect(scripts.length).toBeGreaterThanOrEqual(8);
  const mine = fs.readFileSync(path.join(ROOT, "scripts", "sync-to-site.sh"), "utf8").split("\n").filter(l => l.startsWith("node "));
  expect(mine).toEqual(scripts);
});

test("data that isn't valid stops it before it copies anything", () => {
  fs.appendFileSync(path.join(repo, "data", "entities.yml"), "\n- id: not a real entry\n");
  fs.rmSync(path.join(repo, ".git"), { recursive: true });      // or it would stop for the uncommitted change
  const r = run();
  expect(r.status).not.toBe(0);
  expect(r.stdout).toContain("FAILED");
  expect(filesIn(dest)).toEqual([]);
});

// .gitignore covers *.csv, so `git status` alone doesn't mention the second one.
test("a file that isn't committed stops it, so a draft in data/ is never published", () => {
  for(const draft of ["notes.txt", "drafts.csv"]){
    fs.writeFileSync(path.join(repo, "data", draft), "not for publishing");
    const r = run();
    expect(r.status, draft).toBe(1);
    expect(r.stderr).toContain(`data/${draft}`);
    expect(filesIn(dest), draft).toEqual([]);
    fs.rmSync(path.join(repo, "data", draft));
  }
});

test("it refuses to fill a folder inside the repository", () => {
  for(const inside of [repo, path.join(repo, "events")]){
    const page = fs.readFileSync(path.join(inside, "index.html"), "utf8");
    const r = run(inside);
    expect(r.status, inside).toBe(1);
    expect(r.stderr).toContain("outside the repository");
    expect(fs.readFileSync(path.join(inside, "index.html"), "utf8") === page, inside).toBe(true);
  }
});
