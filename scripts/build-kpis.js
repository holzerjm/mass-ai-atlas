#!/usr/bin/env node
/* Writes kpis/kpis.json, the figures the KPI page (kpis/index.html) draws: one run of the KPI
 * script's computation (scripts/kpi.js), the same JSON `node scripts/kpi.js --json` prints, plus
 * `repo`, the GitHub repository the page's "suggest an organization" link opens an issue in.
 * The deploy runs this, and the file is never committed, like updates/feed.xml.
 *
 *   node scripts/build-kpis.js                       write kpis/kpis.json
 *   node scripts/build-kpis.js --out some/file.json  write somewhere else (tests)
 *
 * It takes kpi.js's own options too (--months, --per-week, --cycle, --repo, --now, --offline). Re-checks and
 * month ends need git history and the review figures need GITHUB_TOKEN or `gh`; without them
 * those parts read "not available", the page says so where they would be, and this still exits 0.
 * It exits 1 only when data/ cannot be read or an option is wrong, which stops the deploy before
 * anything is uploaded. */
const fs = require("fs");
const path = require("path");
const { compute, parseArgs, repoSlug } = require("./kpi");

const OUT = path.join(__dirname, "..", "kpis", "kpis.json");

async function main() {
  const argv = process.argv.slice(2);
  let out = OUT, o;
  try {
    const at = argv.indexOf("--out");
    if (at !== -1) {
      if (!argv[at + 1]) throw new Error("--out needs a file");
      out = path.resolve(argv[at + 1]);
      argv.splice(at, 2);
    }
    o = parseArgs(argv);
  } catch (e) {
    console.error(`build-kpis.js: ${e.message}. Usage is at the top of scripts/build-kpis.js.`);
    process.exit(1);
  }

  let DATA;
  try { ({ DATA } = require("./load-data").loadData()); }
  catch (e) { console.error(`build-kpis.js: cannot read data/: ${e.message}`); process.exit(1); }

  // As kpi.js counts it: the current month in UTC.
  const today = o.today ? `${o.today}T00:00:00Z` : new Date().toISOString().slice(0, 19) + "Z";
  const result = await compute({ DATA, now: today.slice(0, 7), today, months: o.months, perWeek: o.perWeek, cycle: o.cycle,
    repo: o.repo, offline: o.offline, env: process.env });
  result.repo = repoSlug(o.repo, process.env);

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(result) + "\n");
  const missing = ["rechecks", "monthEnds", "review"].filter(k => !result[k].available);
  console.log(`kpis → ${path.relative(process.cwd(), out)}: ${result.entries} entries, ${result.month}` +
    (missing.length ? `; not available: ${missing.map(k => `${k} (${result[k].reason})`).join(", ")}` : ""));
  // Exit explicitly, as kpi.js does: fetch can keep sockets open after the review figures arrive.
  process.exit(0);
}

main();
