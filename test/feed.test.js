/* scripts/feed.js: What's new as feed items, and the Atom file the deploy publishes.
   Offline, on made-up data, so a data edit can't fail them. Run: node --test test/feed.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const { items, atom, joinedByMonth, nextMonth, prevMonth, addDays, slug, tryLink, SITE } = require("../scripts/feed");

const cats = { vc: { label: "Venture Capital" }, space: { label: "Spaces & Hubs" } };
const entries = [
  { id: "old-a", name: "Old A", cat: "vc", added: "2026-06" },
  { id: "old-b", name: "Old B", cat: "vc", added: "2026-06" },
  { id: "sep-z", name: "Zeta Fund", cat: "vc", added: "2026-09" },
  { id: "sep-a", name: "Alpha Space", cat: "space", added: "2026-09" },
  { id: "oct-a", name: "October One", cat: "vc", added: "2026-10" },
  { id: "nov-a", name: "Still November", cat: "vc", added: "2026-11" },
  { id: "none", name: "No date", cat: "vc" },
];
const updates = [
  { date: "2026-10-04", title: "Search in your own words", text: "Search now takes a founder's own words.", try: "#directory" },
  { date: "2026-11-02", title: "Meet the <mapmakers> & friends", text: "A page credits \"the people\" & teams.", try: "credits/" },
  { date: "2026-11-03", title: "An easier light theme", text: "Text in the light theme is easier to read." },
];

test("the month helpers cross a year, and count whole days", () => {
  assert.equal(nextMonth("2026-12"), "2027-01");
  assert.equal(prevMonth("2027-01"), "2026-12");
  assert.equal(addDays("2026-12-15", 30), "2027-01-14");
  assert.equal(addDays("2027-02-27", 2), "2027-03-01");
});

test("the first month with `added` dates is where the record starts, not a month of new organizations", () => {
  const { start, by } = joinedByMonth(entries);
  assert.equal(start, "2026-06");
  assert.deepEqual([...by.keys()].sort(), ["2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(by.get("2026-09").map(d => d.name), ["Alpha Space", "Zeta Fund"]);   // A to Z
});

test("a month of new organizations is an item only once it is over", () => {
  const list = items({ updates, entries, cats, today: "2026-11-29" });
  const months = list.filter(i => i.kind === "joined").map(i => i.month);
  assert.deepEqual(months, ["2026-10", "2026-09"]);
  const next = items({ updates, entries, cats, today: "2026-12-01" }).filter(i => i.kind === "joined").map(i => i.month);
  assert.deepEqual(next, ["2026-11", "2026-10", "2026-09"]);
});

test("items come newest first, each with a stable id of its own", () => {
  const list = items({ updates, entries, cats, today: "2026-12-01" });
  const when = list.map(i => i.updated);
  assert.deepEqual(when, [...when].sort().reverse());
  assert.equal(new Set(list.map(i => i.id)).size, list.length);
  // the same data gives the same ids, so a reader doesn't see an item twice
  assert.deepEqual(items({ updates, entries, cats, today: "2026-12-20" }).map(i => i.id), list.map(i => i.id));
  const u = list.find(i => i.title === "An easier light theme");
  assert.equal(u.id, "tag:the-open-accelerator.com,2026-11-03:ecosystem/updates/an-easier-light-theme");
  const m = list.find(i => i.month === "2026-11");
  assert.equal(m.id, "tag:the-open-accelerator.com,2026-12-01:ecosystem/joined/2026-11");
  assert.equal(m.title, "1 organization joined in November 2026");
  assert.equal(list.find(i => i.month === "2026-09").title, "2 organizations joined in September 2026");
});

test("a link leads into the atlas: the update's own `try`, or else the What's new page", () => {
  const list = items({ updates, entries, cats, today: "2026-12-01" });
  assert.equal(list.find(i => i.title.startsWith("Search")).link, SITE + "#directory");
  assert.equal(list.find(i => i.title.startsWith("Meet")).link, SITE + "credits/");
  assert.equal(list.find(i => i.title.startsWith("An easier")).link, SITE + "updates/");
  assert.equal(list.find(i => i.month === "2026-10").link, SITE + "updates/#m2026-10");
  assert.equal(list.find(i => i.month === "2026-10").orgs[0].link, SITE + "?entry=oct-a");
  for (const bad of ["https://example.com/", "javascript:alert(1)", "//evil.example", " credits/"])
    assert.equal(tryLink(bad), SITE + "updates/", bad);
});

test("the Atom file escapes what it carries, and has what a reader needs", () => {
  const list = items({ updates, entries, cats, today: "2026-12-01" });
  const x = atom(list);
  assert.match(x, /^<\?xml version="1.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  assert.match(x, /<link rel="self" type="application\/atom\+xml" href="https:\/\/the-open-accelerator.com\/ecosystem\/updates\/feed.xml"\/>/);
  assert.match(x, new RegExp(`<updated>${list[0].updated}</updated>`));
  assert.equal((x.match(/<entry>/g) || []).length, list.length);
  assert.ok(x.includes("<title type=\"text\">Meet the &lt;mapmakers&gt; &amp; friends</title>"));
  assert.ok(x.includes("A page credits &quot;the people&quot; &amp; teams."));
  // a month's list is HTML inside the XML, escaped once more; a category's & survives both
  assert.ok(x.includes("&lt;li&gt;&lt;a href=&quot;https://the-open-accelerator.com/ecosystem/?entry=sep-a&quot;&gt;Alpha Space&lt;/a&gt; (Spaces &amp;amp; Hubs)&lt;/li&gt;"));
  // nothing unescaped slips through: outside the tags the file builds, no < or > or bare &
  const text = x.replace(/<[^<>]+>/g, "");
  assert.doesNotMatch(text, /[<>]/);
  assert.doesNotMatch(text, /&(?!amp;|lt;|gt;|quot;)/);
});

test("an atlas with no updates and no dates still makes a valid, empty feed", () => {
  const x = atom(items({ updates: [], entries: [], cats, today: "2026-12-01" }));
  assert.equal((x.match(/<entry>/g) || []).length, 0);
  assert.match(x, /<updated>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z<\/updated>/);
});

test("items() refuses a date it can't read", () => {
  assert.throws(() => items({ updates, entries, today: "2026-12" }), /YYYY-MM-DD/);
});

test("slugs are plain and stable", () => {
  assert.equal(slug("“Also here” on the map"), "also-here-on-the-map");
  assert.equal(slug("Café & Co."), "cafe-co");
});
