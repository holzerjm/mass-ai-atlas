#!/usr/bin/env node
/* The monthly health report as a Slack message (Block Kit), printed, not sent: monthly-health.yml
 * posts it. Made from what two other scripts printed, so it needs no network and no npm packages.
 *
 *   node scripts/linkcheck.js > linkcheck.txt
 *   node scripts/stale.js --week > rota.txt
 *   node scripts/health-slack.js linkcheck.txt rota.txt
 *
 * A report that is missing or empty is said out loud, rather than posted as a blank that reads as
 * an all-clear.
 */
const fs = require("fs");

// Slack refuses a whole message when one section's text passes 3,000 characters. This leaves room
// for the title and the code fence. A longer list goes on in the next section, up to SECTIONS of
// them, and past that the message says how many lines it left out.
const ROOM = 2800;
const SECTIONS = 4;

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isItem = (l) => l.startsWith("  ");
// One line of a report, marked where it was cut if it is very long, as the address of a sign-in page can be
const fit = (raw) => { const l = esc(raw); return l.length <= 500 ? l : l.slice(0, 499).replace(/&[a-z]{0,3}$/, "") + "…"; };

// The report's lines, as the contents of as many sections as they need. Each link must stay under its
// own heading: a section that starts halfway down a list repeats the heading. (In November 2026
// the Slack message lost the BLOCKED heading, and every blocked site read as one that had moved.)
function pack(lines, { room = ROOM, sections = SECTIONS } = {}) {
  const out = [];
  let cur = [], size = 0, heading = null, left = 0;
  const add = (l) => { cur.push(l); size += l.length + 1; };
  for (const [i, raw] of lines.entries()) {
    const l = fit(raw), item = isItem(raw);
    if (!item) heading = l;
    // a heading goes where its first link fits too
    const next = !item && lines[i + 1] !== undefined ? fit(lines[i + 1]).length + 1 : 0;
    if (cur.length && size + l.length + 1 + next > room) {
      if (out.length + 1 === sections) { left = lines.slice(i).filter(isItem).length; break; }
      out.push(cur); cur = []; size = 0;
      if (item && heading) add(heading.replace(/:$/, "") + " (continued):");
    }
    add(l);
  }
  if (cur.length) out.push(cur);
  return { sections: out.map(s => s.join("\n")), left };
}

const linesOf = (text) => String(text || "").split(/\r?\n/).map(l => l.trimEnd()).filter(Boolean);

function message({ links, rota, perWeek = null, env = process.env }) {
  const server = env.GITHUB_SERVER_URL || "https://github.com", repo = env.GITHUB_REPOSITORY || "holzerjm/mass-ai-atlas";
  const run = env.GITHUB_RUN_ID ? `<${server}/${repo}/actions/runs/${env.GITHUB_RUN_ID}|the run's report>` : "the run's report";
  const section = (text) => ({ type: "section", text: { type: "mrkdwn", text } });
  const listed = (title, lines) => {
    const { sections, left } = pack(lines);
    const blocks = sections.map((s, i) => section((i ? "" : `*${title}*\n`) + "```" + s + "```"));
    if (left) blocks.push(section(`…and ${left} more in ${run}.`));
    return blocks;
  };

  const [first, ...rest] = linesOf(links);
  const summary = first ? esc(first) : `Link check did not finish — see ${run}`;
  const queue = linesOf(rota).slice(1).filter(isItem);
  const title = "🩺 Atlas monthly health check";
  return {
    text: `${title} — ${summary}`,
    blocks: [
      { type: "header", text: { type: "plain_text", text: title, emoji: true } },
      section(`*${summary}*`),
      ...(rest.length ? listed("Needs attention:", rest) : []),
      ...(queue.length ? listed(`This week's verification queue${perWeek ? ` (${perWeek} a week)` : ""}:`, queue)
        : [section(`*This week's verification queue:* not available — see ${run}`)]),
      { type: "context", elements: [{ type: "mrkdwn",
        text: `Fix an entry: edit data/entities.yml on <${server}/${repo}|GitHub>, bump lastVerified, merge — it deploys itself.` }] },
    ],
  };
}

if (require.main === module) {
  const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
  const [links, rota] = process.argv.slice(2);
  if (!links || !rota) { console.error("Usage: node scripts/health-slack.js linkcheck.txt rota.txt"); process.exit(1); }
  // kpi.js needs the npm packages, and this report goes out even when installing them failed
  let perWeek = null;
  try { perWeek = require("./kpi").PER_WEEK; } catch {}
  process.stdout.write(JSON.stringify(message({ links: read(links), rota: read(rota), perWeek })) + "\n");
}

module.exports = { message, pack, ROOM, SECTIONS };
