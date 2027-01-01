#!/usr/bin/env node
/* Link-rot checker — fetches every entry's url and classifies the result.
 * A report, not a gate: ALWAYS exits 0. Run monthly by CI (with the
 * verification rota) and postable to Slack; safe to run locally.
 *
 *   node scripts/linkcheck.js            prints the report; health-slack.js makes the Slack message from it
 *
 * Classifications:
 *   moved    2xx but the final URL is on a different domain — update the url
 *   blocked  403/429/503 — likely bot-blocking, needs a HUMAN look, not a bot.
 *            So does a site that cuts the connection off, or leaves part of its
 *            certificate out: see LOOK below.
 *            Not the same as fine: in November 2026 one of these hosts had
 *            become a gambling site, and its bot wall was all a bot could see.
 *   broken   404/410/other 4xx-5xx, another network error, or timeout (after 1
 *            retry), or a parked domain: a for-sale or expired page served with a 200
 * Healthy URLs are counted but not listed.
 */

const { probe } = require("./probe");

// Network errors that don't say whether a visitor can open the site, so a person has to look. On
// Jan. 1, 2027 they made 8 of the 9 links reported as broken, and all 8 open for a visitor: five
// sites hung up on the name this check gave then (see UA in probe.js), and wne.edu leaves out the
// certificate that links its own to a known one, which most browsers fill in and Node does not.
// A site whose certificate comes from an authority no browser knows can give that same error.
// A domain that is gone, a refused connection, an expired or wrong certificate and a timeout are
// not here: a visitor meets those too, so they stay broken.
const LOOK = {
  UND_ERR_SOCKET: "connection cut off",
  ECONNRESET: "connection cut off",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "incomplete certificate, which a browser may accept",
};
// What an error that came back after the retry counts as
const settle = (r) => r.cls !== "error" ? r
  : LOOK[r.note] ? { cls: "blocked", note: LOOK[r.note] } : { cls: "broken", note: r.note };

// One link's verdict, after one retry
async function check(url, ask = probe) {
  let r = await ask(url);
  if (r.cls === "error") r = await ask(url);
  return settle(r);
}

function report(results) {
  const by = (c) => results.filter(r => r.cls === c);
  const line = (r) => `  ${r.id} — ${r.url} (${r.note})`;
  const out = [`Link check: ${by("ok").length} of ${results.length} URLs healthy` +
    ` · ${by("broken").length} broken · ${by("moved").length} moved · ${by("blocked").length} blocked (need a human look)`];
  const list = (cls, heading) => { if (by(cls).length) out.push("", heading, ...by(cls).map(line)); };
  list("broken", "BROKEN — fix or flag the entry:");
  list("moved", "MOVED — update the url field:");
  list("blocked", "BLOCKED — this check could not get in; open it in a browser before assuming it's fine:");
  return out.join("\n");
}

async function main() {
  const { DATA } = require("./load-data").loadData();
  const results = [];
  // An entry's application page rots on its own schedule, so it gets its own check.
  const queue = DATA.flatMap(d => d.applyUrl ? [d, { id: d.id, name: d.name, url: d.applyUrl }] : [d]);
  const workers = Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const d = queue.shift();
      results.push({ id: d.id, name: d.name, url: d.url, ...await check(d.url) });
    }
  });
  await Promise.all(workers);

  console.log(report(results));

  // Exit explicitly. Node's fetch keeps pooled sockets alive after the last
  // response, which can hold the event loop open indefinitely once we have
  // swept ~170 hosts: on 2026-09-01 this printed the whole report in 40s and
  // then idled until GitHub's 6-hour cap cancelled the job, so the rota and
  // the Slack post never ran. Flush stdout first — it is a pipe under `| tee`,
  // where writes are async and process.exit() would truncate the report — and
  // race a short timer so a stuck flush can never hang the job either.
  await Promise.race([
    new Promise(resolve => process.stdout.write("", resolve)),
    new Promise(resolve => setTimeout(resolve, 2000)),
  ]);
  process.exit(0);
}

if (require.main === module) main();

module.exports = { check, settle, report };
