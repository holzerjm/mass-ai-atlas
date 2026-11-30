/* What's new, as items a feed reader or a Slack message can carry. The shared part of
 * scripts/build-feed.js (the Atom feed the deploy publishes at updates/feed.xml) and
 * scripts/digest.js (the monthly digest the health check posts to Slack).
 *
 * It reads and writes nothing, so its tests need no files. Everything comes from data the atlas
 * already keeps, so the feed needs no upkeep of its own:
 *   - each line of data/updates.yml, dated the day it went live;
 *   - each month's new organizations, from every entry's `added` month, once that month is over,
 *     so a reader never sees a month's list while it is still growing.
 * The first month with `added` dates is where the record starts, not a month when that many
 * organizations joined, so it isn't an item, as on the What's new page.
 */
const SITE = "https://the-open-accelerator.com/ecosystem/";   // a copy changes this, as it does in export-ai.js and build-pages.js
const AUTHORITY = "the-open-accelerator.com";                  // the tag: ids below are made under this name

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
  "October", "November", "December"];
// AP style, as TOA's pages write a date: "Nov. 22", "March 3", "Sept. 9".
const SHORT = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];

const monthName = ym => { const [y, m] = ym.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
const dayName = (iso, withYear) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${SHORT[m - 1]} ${d}` + (withYear ? `, ${y}` : "");
};
const nextMonth = ym => { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const prevMonth = ym => { const [y, m] = ym.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
// Whole days, by the calendar: no time zone can move a date.
const addDays = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const slug = s => String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const xml = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// A `try` link is relative to the atlas page; the schema allows nothing else, and this keeps it so.
const TRY = /^(\?|#|[a-z][a-z0-9-]*\/|[a-z][a-z0-9-]*\.html)[^\s"<>]*$/;
const tryLink = (t, site = SITE) => (t && TRY.test(t) ? site + t : site + "updates/");
const entryLink = (id, site = SITE) => `${site}?entry=${encodeURIComponent(id)}`;

// The month the record starts, and the organizations that joined in each month after it.
function joinedByMonth(entries) {
  const months = [...new Set(entries.map(d => d.added).filter(Boolean))].sort();
  const start = months[0] || null;
  const by = new Map();
  for (const d of entries) {
    if (!d.added || d.added === start) continue;
    if (!by.has(d.added)) by.set(d.added, []);
    by.get(d.added).push(d);
  }
  for (const list of by.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return { start, by };
}

// Every item, newest first. `today` is the date in Massachusetts (scripts/today.js): a month is
// over once today is in a later one.
function items({ updates = [], entries = [], cats = {}, today, site = SITE }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || "")) throw new Error("items() needs today as YYYY-MM-DD");
  const thisMonth = today.slice(0, 7);
  const out = updates.map(u => ({
    kind: "update",
    id: `tag:${AUTHORITY},${u.date}:ecosystem/updates/${slug(u.title)}`,
    title: u.title,
    text: u.text,
    link: tryLink(u.try, site),
    date: u.date,
    updated: `${u.date}T12:00:00Z`,
  }));
  const { by } = joinedByMonth(entries);
  for (const [ym, list] of by) {
    if (ym >= thisMonth) continue;
    const day = `${nextMonth(ym)}-01`;
    out.push({
      kind: "joined",
      id: `tag:${AUTHORITY},${day}:ecosystem/joined/${ym}`,
      title: `${list.length} organization${list.length === 1 ? "" : "s"} joined in ${monthName(ym)}`,
      month: ym,
      orgs: list.map(d => ({ id: d.id, name: d.name, category: (cats[d.cat] && cats[d.cat].label) || d.cat, link: entryLink(d.id, site) })),
      link: `${site}updates/#m${ym}`,
      date: day,
      updated: `${day}T12:00:00Z`,
    });
  }
  return out.sort((a, b) => b.updated.localeCompare(a.updated) || a.title.localeCompare(b.title));
}

// The Atom feed. Plain text in titles and summaries; a month's organizations as a short HTML list.
function atom(list, { site = SITE } = {}) {
  const updated = list.length ? list[0].updated : "2026-01-01T00:00:00Z";
  const entry = it => {
    const body = it.kind === "joined"
      ? `    <content type="html">${xml(`<ul>${it.orgs.map(o => `<li><a href="${xml(o.link)}">${xml(o.name)}</a> (${xml(o.category)})</li>`).join("")}</ul>`)}</content>`
      : `    <summary type="text">${xml(it.text)}</summary>`;
    return [
      "  <entry>",
      `    <id>${xml(it.id)}</id>`,
      `    <title type="text">${xml(it.title)}</title>`,
      `    <link rel="alternate" type="text/html" href="${xml(it.link)}"/>`,
      `    <published>${it.updated}</published>`,
      `    <updated>${it.updated}</updated>`,
      body,
      "  </entry>",
    ].join("\n");
  };
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    "  <title>What's new in the Mass AI Atlas</title>",
    "  <subtitle>New features in the Mass AI Atlas, and the organizations that joined it each month.</subtitle>",
    `  <id>${xml(site)}updates/</id>`,
    `  <link rel="self" type="application/atom+xml" href="${xml(site)}updates/feed.xml"/>`,
    `  <link rel="alternate" type="text/html" href="${xml(site)}updates/"/>`,
    `  <updated>${updated}</updated>`,
    "  <author><name>The Open Accelerator</name><uri>https://the-open-accelerator.com</uri></author>",
    "  <rights>Dataset CC BY 4.0</rights>",
    ...list.map(entry),
    "</feed>",
    "",
  ].join("\n");
}

module.exports = { SITE, items, atom, joinedByMonth, monthName, dayName, nextMonth, prevMonth, addDays, slug, xml, tryLink, entryLink };
