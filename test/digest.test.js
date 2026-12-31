/* scripts/digest.js: the monthly digest the health check posts to Slack. Offline, on made-up data,
   so a data edit can't fail them. Run: node --test test/digest.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const path = require("path");
const { digest, renderText, renderSlack, parseArgs } = require("../scripts/digest");

const cats = { vc: { label: "Venture Capital" }, space: { label: "Spaces & Hubs" } };
const entries = [
  { id: "start", name: "From the start", cat: "vc", added: "2026-06" },
  { id: "nov-z", name: "Zeta <Fund>", cat: "vc", added: "2026-11" },
  { id: "nov-a", name: "Alpha Space", cat: "space", added: "2026-11" },
  { id: "dec-a", name: "December One", cat: "vc", added: "2026-12" },
  { id: "today", name: "Closes today", cat: "vc", applyBy: "2026-12-01", applyNote: "Spring cohort" },
  { id: "last", name: "Closes on day 30", cat: "vc", applyBy: "2026-12-31" },
  { id: "later", name: "Closes on day 31", cat: "vc", applyBy: "2027-01-01" },
  { id: "gone", name: "Closed yesterday", cat: "vc", applyBy: "2026-11-30" },
  { id: "rolling", name: "Rolling", cat: "vc", applyBy: "rolling" },
];
const updates = [
  { date: "2026-11-22", title: "Turn a pathway into a checklist", text: "Each pathway opens as a checklist.", try: "?checklist=spark-new-here#journey" },
  { date: "2026-11-05", title: "Ask your own AI", text: "Copy a prompt into your own assistant." },
  { date: "2026-10-30", title: "October's", text: "Not in November's digest." },
];

test("on the 1st it reports the month before, across a year too", () => {
  assert.equal(digest({ entries, updates, cats, today: "2026-12-01" }).month, "2026-11");
  assert.equal(digest({ entries, updates, cats, today: "2027-01-01" }).month, "2026-12");
  assert.equal(digest({ entries, updates, cats, today: "2026-12-01", month: "2026-10" }).month, "2026-10");
});

test("it lists the month's new organizations by category, and its What's new lines, newest first", () => {
  const r = digest({ entries, updates, cats, today: "2026-12-01" });
  assert.deepEqual(r.joined.map(o => o.name), ["Alpha Space", "Zeta <Fund>"]);   // Spaces & Hubs before Venture Capital
  assert.deepEqual(r.news.map(u => u.title), ["Turn a pathway into a checklist", "Ask your own AI"]);
  assert.equal(r.news[1].link, "https://the-open-accelerator.com/ecosystem/updates/");
  assert.equal(r.organizations, entries.length);
});

test("the month the record starts has no list of new organizations, and says why", () => {
  const r = digest({ entries, updates, cats, today: "2026-07-01" });
  assert.equal(r.month, "2026-06");
  assert.equal(r.recordStarts, true);
  assert.deepEqual(r.joined, []);
  assert.match(renderText(r), /began recording when each organization joined in June 2026/);
});

test("closing soon runs from today to 30 days on, both days counted, soonest first", () => {
  const r = digest({ entries, updates, cats, today: "2026-12-01" });
  assert.equal(r.until, "2026-12-31");
  assert.deepEqual(r.closing.map(d => d.id), ["today", "last"]);
  assert.equal(r.closing[0].note, "Spring cohort");
});

test("opening soon runs over the same days, and a program that hasn't opened says so where it closes", () => {
  const windows = [
    { id: "o-today", name: "Opens today", cat: "vc", applyFrom: "2026-12-01", applyBy: "2027-03-01" },
    { id: "o-both", name: "Opens and closes", cat: "vc", applyFrom: "2026-12-04", applyBy: "2026-12-14", applyNote: "Spring & summer" },
    { id: "o-last", name: "Opens on day 30", cat: "vc", applyFrom: "2026-12-31", applyBy: "rolling" },
    { id: "o-later", name: "Opens on day 31", cat: "vc", applyFrom: "2027-01-01", applyBy: "2027-02-01" },
    { id: "o-past", name: "Opened yesterday", cat: "vc", applyFrom: "2026-11-30", applyBy: "2026-12-20" },
  ];
  const r = digest({ entries: [entries[0], ...windows], updates: [], cats, today: "2026-12-01" });
  assert.deepEqual(r.opening.map(d => d.id), ["o-today", "o-both", "o-last"]);
  assert.deepEqual(r.closing.map(d => d.id), ["o-both", "o-past"]);
  const md = renderText(r);
  assert.match(md, /## Opening between Dec. 1 and Dec. 31\n\n- Dec. 1: \[Opens today\]\([^)]*\), apply by March 1\n- Dec. 4: \[Opens and closes\]\([^)]*\), apply by Dec. 14, Spring & summer\n- Dec. 31: \[Opens on day 30\]\([^)]*\), then rolling\n\n## Closing/);
  assert.match(md, /- Dec. 14: \[Opens and closes\]\([^)]*\), Spring & summer \(opens Dec. 4\)\n- Dec. 20: \[Opened yesterday\]\([^)]*\)\n/);
  const s = renderSlack(r, {});
  assert.match(s.text, /, 3 opening, 2 closing in 30 days$/);
  const said = s.blocks.map(b => (b.text ? b.text.text : "")).join("\n");
  assert.match(said, /\*Opening between Dec. 1 and Dec. 31\*\n• Dec. 1: <[^|]*\|Opens today>, apply by March 1\n/);
  assert.match(said, /Spring &amp; summer \(opens Dec. 4\)/);
  // with nothing about to open, neither has the section
  const none = digest({ entries, updates, cats, today: "2026-12-01" });
  assert.deepEqual(none.opening, []);
  assert.doesNotMatch(renderText(none), /Opening between/);
  assert.doesNotMatch(JSON.stringify(renderSlack(none, {})), /pening/);
});

test("the Markdown names each part, links each organization, and says when nothing closes", () => {
  const md = renderText(digest({ entries, updates, cats, today: "2026-12-01" }));
  assert.match(md, /^# The Mass AI Atlas in November 2026/);
  assert.match(md, /## 2 organizations joined/);
  assert.match(md, /- \*\*Spaces & Hubs:\*\* \[Alpha Space\]\(https:\/\/the-open-accelerator.com\/ecosystem\/\?entry=nov-a\)/);
  assert.match(md, /- \*\*Turn a pathway into a checklist\*\* \(Nov. 22\): Each pathway opens as a checklist. \[Try it\]/);
  assert.match(md, /## Closing between Dec. 1 and Dec. 31/);
  assert.match(md, /- Dec. 1: \[Closes today\]\(.*\), Spring cohort/);
  const quiet = renderText(digest({ entries: entries.filter(d => !d.applyBy), updates: [], cats, today: "2026-12-01" }));
  assert.match(quiet, /No deadlines in the atlas fall in these 30 days./);
  assert.doesNotMatch(quiet, /## What's new/);
});

test("the Slack message is short, escaped, and under Slack's limits", () => {
  const s = renderSlack(digest({ entries, updates, cats, today: "2026-12-01" }), {});
  assert.equal(s.text, "🗞️ The Mass AI Atlas in November 2026: 2 joined, 2 new features, 2 closing in 30 days");
  assert.equal(s.blocks[0].type, "header");
  const all = JSON.stringify(s.blocks);
  assert.ok(all.includes("Zeta &lt;Fund&gt;"), "names are escaped");
  assert.ok(all.includes("Spaces &amp; Hubs"));
  assert.ok(!all.includes("Copy a prompt"), "a feature shows by its title, not its text");
  for (const b of s.blocks.filter(x => x.type === "section")) assert.ok(b.text.text.length < 3000);
  assert.ok(s.blocks.length <= 50);
});

test("a long month is cut in Slack, and says how many organizations it left out", () => {
  const many = Array.from({ length: 400 }, (_, i) => ({ id: `o${i}`, name: `Organization number ${String(i).padStart(3, "0")}`, cat: i % 2 ? "vc" : "space", added: "2026-11" }));
  const s = renderSlack(digest({ entries: [entries[0], ...many], updates, cats, today: "2026-12-01" }), {});
  const joined = s.blocks[1].text.text;
  assert.ok(joined.length < 3000);
  const shown = (joined.match(/Organization number/g) || []).length;
  assert.ok(shown < 400);
  assert.match(joined, new RegExp(`…and ${400 - shown} more`));
});

test("the command line takes its options, and refuses others", () => {
  assert.deepEqual(parseArgs(["--slack", "--month", "2026-11", "--now", "2026-12-01"]), { format: "slack", month: "2026-11", now: "2026-12-01" });
  assert.throws(() => parseArgs(["--month", "2026-13"]));
  assert.throws(() => parseArgs(["--post"]));
  const out = execFileSync(process.execPath, [path.join(__dirname, "..", "scripts", "digest.js"), "--json", "--now", "2026-12-01"]).toString();
  const r = JSON.parse(out);
  assert.equal(r.month, "2026-11");
  assert.equal(r.schema, 1);
});
