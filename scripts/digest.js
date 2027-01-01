#!/usr/bin/env node
/* The monthly digest: what a founder or a partner would want to know about the past month, for
 * people rather than maintainers. It prints; it never posts anywhere. monthly-health.yml runs it
 * on the 1st, after the health report and the KPIs, and posts it to Slack. The Markdown it prints
 * by default can go into a newsletter as it is.
 *
 *   node scripts/digest.js                Markdown
 *   node scripts/digest.js --slack        a Slack message (Block Kit), printed, not sent
 *   node scripts/digest.js --json         everything, as JSON
 *
 *   --month YYYY-MM    the month to report (default: the month before today's)
 *   --now YYYY-MM-DD   count as if today were this date (for tests)
 *
 * NEW ORGANIZATIONS   entries whose `added` month is the month reported, grouped by category.
 *                     The month the record starts has none: the atlas began recording `added`
 *                     then, so its entries were already on the map, as the What's new page says.
 * WHAT'S NEW          the lines of data/updates.yml dated in that month.
 * OPENING SOON        entries whose applyFrom day falls from today to 30 days on, soonest first.
 *                     Left out when there are none.
 * CLOSING SOON        entries with an applyBy date from today to 30 days on, soonest first. A
 *                     deadline's last day counts, as on the page: it ends at midnight in
 *                     Massachusetts (scripts/today.js). One that hasn't opened yet says when it does.
 *
 * It exits 1 only when data/ cannot be read or an option is wrong.
 */
const { SITE, joinedByMonth, monthName, dayName, prevMonth, addDays, tryLink, entryLink } = require("./feed");

const WINDOW = 30;   // days ahead for "opening soon" and "closing soon"

function digest({ updates = [], entries = [], cats = {}, today, month, site = SITE }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || "")) throw new Error("digest() needs today as YYYY-MM-DD");
  month = month || prevMonth(today.slice(0, 7));
  const { start } = joinedByMonth(entries);
  const label = c => (cats[c] && cats[c].label) || c;
  const joined = month === start ? [] : entries.filter(d => d.added === month)
    .sort((a, b) => label(a.cat).localeCompare(label(b.cat)) || a.name.localeCompare(b.name))
    .map(d => ({ id: d.id, name: d.name, category: label(d.cat), link: entryLink(d.id, site) }));
  const news = updates.filter(u => u.date.slice(0, 7) === month)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(u => ({ date: u.date, title: u.title, text: u.text, link: tryLink(u.try, site) }));
  const until = addDays(today, WINDOW);
  const ahead = (d, field) => /^\d{4}-\d{2}-\d{2}$/.test(d[field] || "") && d[field] >= today && d[field] <= until;
  const soonest = field => (a, b) => a[field].localeCompare(b[field]) || a.name.localeCompare(b.name);
  const row = d => ({ id: d.id, name: d.name, applyFrom: d.applyFrom || "", applyBy: d.applyBy, note: d.applyNote || "", link: entryLink(d.id, site) });
  const opening = entries.filter(d => d.applyBy && ahead(d, "applyFrom")).sort(soonest("applyFrom")).map(row);
  const closing = entries.filter(d => ahead(d, "applyBy")).sort(soonest("applyBy")).map(row);
  return { schema: 1, month, today, until, organizations: entries.length, recordStarts: month === start, joined, news, opening, closing, site };
}

// What follows an organization's name in each list.
const opensRow = d => `, ${d.applyBy === "rolling" ? "then rolling" : `apply by ${dayName(d.applyBy)}`}${d.note ? `, ${d.note}` : ""}`;
const closesRow = (d, today) => `${d.note ? `, ${d.note}` : ""}${d.applyFrom > today ? ` (opens ${dayName(d.applyFrom)})` : ""}`;

// Categories in order, each with its organizations.
const groups = list => list.reduce((m, o) => (m.get(o.category) || m.set(o.category, []).get(o.category)).push(o) && m, new Map());

function renderText(r) {
  const out = [`# The Mass AI Atlas in ${monthName(r.month)}`, ""];
  if (r.recordStarts) out.push(`The atlas began recording when each organization joined in ${monthName(r.month)}, so this month has no list of new ones.`, "");
  else if (!r.joined.length) out.push(`No organizations joined in ${monthName(r.month)}.`, "");
  else {
    out.push(`## ${r.joined.length} organization${r.joined.length === 1 ? "" : "s"} joined`, "");
    for (const [cat, list] of groups(r.joined)) out.push(`- **${cat}:** ${list.map(o => `[${o.name}](${o.link})`).join(", ")}`);
    out.push("");
  }
  if (r.news.length) {
    out.push("## What's new", "");
    for (const u of r.news) out.push(`- **${u.title}** (${dayName(u.date)}): ${u.text} [Try it](${u.link})`);
    out.push("");
  }
  if (r.opening.length) {
    out.push(`## Opening between ${dayName(r.today)} and ${dayName(r.until)}`, "");
    for (const d of r.opening) out.push(`- ${dayName(d.applyFrom)}: [${d.name}](${d.link})${opensRow(d)}`);
    out.push("");
  }
  out.push(`## Closing between ${dayName(r.today)} and ${dayName(r.until)}`, "");
  if (r.closing.length) for (const d of r.closing) out.push(`- ${dayName(d.applyBy)}: [${d.name}](${d.link})${closesRow(d, r.today)}`);
  else out.push("No deadlines in the atlas fall in these 30 days.");
  out.push("", `The atlas lists ${r.organizations} organizations. Everything that changed is on the What's new page: ${r.site}updates/ (feed: ${r.site}updates/feed.xml).`, "");
  return out.join("\n");
}

// The TOA Slack style, as kpi.js and deploy.yml post it: a header, short sections, a context line.
// Slack is for a glance: the organizations by name, each feature by its title, every opening day
// and deadline.
// The links are in the Markdown. A list that would pass Slack's 3,000 characters for a section is
// cut, and says how many it left out and where they are.
function renderSlack(r, env = process.env) {
  const esc = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const link = (url, text) => `<${url}|${esc(text)}>`;
  const fit = (lines, more) => {
    const kept = [];
    let n = 0;
    for (const [i, l] of lines.entries()) {
      if (n + l.length + 1 > 2700) { kept.push(more(lines.length - i)); break; }
      kept.push(l); n += l.length + 1;
    }
    return kept.join("\n");
  };
  const section = text => ({ type: "section", text: { type: "mrkdwn", text } });
  const month = monthName(r.month);
  const blocks = [{ type: "header", text: { type: "plain_text", text: `🗞️ The Mass AI Atlas in ${month}`, emoji: true } }];
  if (r.recordStarts) blocks.push(section(`The atlas began recording when each organization joined in ${month}, so this month has no list of new ones.`));
  else if (!r.joined.length) blocks.push(section(`No organizations joined in ${month}.`));
  else {
    // One line per category; a cut counts organizations, not lines.
    const lines = [], all = `${r.site}updates/#m${r.month}`;
    let shown = 0;
    for (const [cat, list] of groups(r.joined)) {
      const l = `• *${esc(cat)}:* ${list.map(o => esc(o.name)).join(", ")}`;
      if (lines.join("\n").length + l.length > 2500) break;
      lines.push(l); shown += list.length;
    }
    if (shown < r.joined.length) lines.push(`…and ${r.joined.length - shown} more`);
    lines.push(`Each one, with its link, on ${link(all, "the What's new page")}.`);
    blocks.push(section(`*${r.joined.length} organization${r.joined.length === 1 ? "" : "s"} joined*\n` + lines.join("\n")));
  }
  if (r.news.length) blocks.push(section("*What's new*\n" +
    fit(r.news.map(u => `• ${link(u.link, u.title)} (${dayName(u.date)})`), n => `…and ${n} more on ${link(`${r.site}updates/`, "the What's new page")}`)));
  if (r.opening.length) blocks.push(section(`*Opening between ${dayName(r.today)} and ${dayName(r.until)}*\n` +
    fit(r.opening.map(d => `• ${dayName(d.applyFrom)}: ${link(d.link, d.name)}${esc(opensRow(d))}`), n => `…and ${n} more in the atlas`)));
  blocks.push(section(`*Closing between ${dayName(r.today)} and ${dayName(r.until)}*\n` + (r.closing.length
    ? fit(r.closing.map(d => `• ${dayName(d.applyBy)}: ${link(d.link, d.name)}${esc(closesRow(d, r.today))}`), n => `…and ${n} more deadlines in the atlas`)
    : "No deadlines in the atlas fall in these 30 days.")));
  const context = [`${r.organizations} organizations`, link(`${r.site}updates/`, "What's new"), link(`${r.site}updates/feed.xml`, "the feed")];
  context.push(env.GITHUB_ACTIONS ? "via GitHub Actions" : "node scripts/digest.js");
  blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: context.join(" · ") }] });
  const counts = [`${r.joined.length} joined`, `${r.news.length} new feature${r.news.length === 1 ? "" : "s"}`,
    ...(r.opening.length ? [`${r.opening.length} opening`] : []), `${r.closing.length} closing in 30 days`];
  return { text: `🗞️ The Mass AI Atlas in ${month}: ${counts.join(", ")}`, blocks };
}

function parseArgs(argv) {
  const o = { format: "text", month: null, now: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json" || a === "--slack") o.format = a.slice(2);
    else if (a === "--month" && /^\d{4}-(0[1-9]|1[0-2])$/.test(argv[i + 1] || "")) o.month = argv[++i];
    else if (a === "--now" && /^\d{4}-\d{2}-\d{2}$/.test(argv[i + 1] || "")) o.now = argv[++i];
    else throw new Error(`unknown or incomplete option: ${a}`);
  }
  return o;
}

if (require.main === module) {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
  let r;
  try {
    const { loadData, loadUpdates } = require("./load-data");
    const { CATS, DATA } = loadData();
    r = digest({ updates: loadUpdates() || [], entries: DATA, cats: CATS, today: o.now || require("./today")(), month: o.month });
  } catch (e) { console.error("digest: data/ could not be read:", e.message); process.exit(1); }
  if (o.format === "json") process.stdout.write(JSON.stringify(r, null, 2) + "\n");
  else if (o.format === "slack") process.stdout.write(JSON.stringify(renderSlack(r)) + "\n");
  else process.stdout.write(renderText(r));
}

module.exports = { digest, renderText, renderSlack, parseArgs, WINDOW };
