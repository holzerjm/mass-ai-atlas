#!/usr/bin/env node
/* fetch-events.js — builds events.json for /ecosystem/events/: Boston AI
 * community events over the next days that Slack lists, and under `later` the
 * weeks after them that the events page needs (`days` in events-sources.json).
 *
 * Sources (see events-sources.json; no headless browser anywhere):
 *   1. Luma calendar ICS feeds        — public subscribe URLs, keyless
 *   2. Luma discover API (slug=ai)    — undocumented; best-effort, may break
 *   3. AI Tinkerers Boston            — homepage JSON-LD + llms-full.txt,
 *                                       per their agents.md usage terms
 *   4. events-manual.json             — maintainer/community one-offs
 *
 * The Luma discover-API approach builds on Nick Png's startup-event-scraper
 * (github.com/nkpng2k/startup-event-scraper, Apache-2.0) — thanks Nick.
 *
 * Output: events.json (gitignored) — rsynced to the server by CI, never
 * committed. Run weekly by .github/workflows/weekly-events.yml.
 *
 * Usage: node scripts/fetch-events.js [--days 10] [--out events.json]
 */
const fs = require("fs");
const path = require("path");
const { ZONE } = require("./today");

const ROOT = path.join(__dirname, "..");
const SOURCES = JSON.parse(fs.readFileSync(path.join(ROOT, "events-sources.json"), "utf8"));
const UA = "mass-ai-atlas-events/1.0 (github.com/holzerjm/mass-ai-atlas; weekly)";

const argv = process.argv.slice(2);
const argN = (flag, dflt) => { const i = argv.indexOf(flag); return i !== -1 && argv[i+1] ? argv[i+1] : dflt; };
const PAGE_DAYS = SOURCES.days.page;
const DAYS = Number(argN("--days", SOURCES.days.slack));
if (!Number.isInteger(DAYS) || DAYS < 1) throw new Error("--days takes a whole number of days, 1 or more");
const OUT = argN("--out", path.join(ROOT, "events.json"));
// What comes after the first days goes in a list of its own, `later`: the Monday Slack post counts and
// lists `events`, and an event in it adds to its host's score on the 3D page. The page needs 8 days more
// than it shows: 7 to be full still just before the next refresh, and one because a refresh at 7 AM
// sees only the morning of its last day.
const ALL_DAYS = Math.max(DAYS, PAGE_DAYS + 8);

const NOW = new Date();
const LATER = new Date(NOW.getTime() + DAYS * 86400e3);        // where `events` stops and `later` starts
const HORIZON = new Date(NOW.getTime() + ALL_DAYS * 86400e3);

// Relevance for general (non-AI-default) sources: AI proper, plus the
// data-infrastructure community — in Boston it is the same crowd.
const AI_RE = /\b(ai|a\.i\.|artificial intelligence|machine learning|\bml\b|llm|genai|gen-ai|generative|agentic|agents?|deep learning|neural|nlp|computer vision|robotics|data science|mlops|rag\b|foundation model|openai|anthropic|hugging ?face)\b/i;
const DATA_RE = /\b(data (party|engineer\w*|infra\w*|platform|stack|pipeline|meetup)|clickhouse|databricks|snowflake|kafka|duckdb|postgres|analytics|database|vector (db|database|search)|observability|etl)\b/i;
const relevant = (txt) => AI_RE.test(txt) || DATA_RE.test(txt);

// ---------- tiny ICS parser (only what Luma feeds emit) ----------
function parseICS(text) {
  const events = [];
  const unfold = text.replace(/\r?\n[ \t]/g, "");          // unfold continuations
  for (const block of unfold.split("BEGIN:VEVENT").slice(1)) {
    const body = block.split("END:VEVENT")[0];
    const get = (k) => { const m = body.match(new RegExp("^" + k + "[^:]*:(.*)$", "m")); return m ? m[1].trim() : ""; };
    const unesc = (s) => s.replace(/\\n/g, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
    const dt = (v) => {  // 20260903T220000Z or date-only
      const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?/);
      if (!m) return null;
      return m[4] !== undefined
        ? new Date(Date.UTC(+m[1], +m[2]-1, +m[3], +m[4], +m[5], +m[6]))
        : new Date(Date.UTC(+m[1], +m[2]-1, +m[3]));
    };
    const desc = unesc(get("DESCRIPTION"));
    const urlM = desc.match(/https:\/\/(?:lu\.ma|luma\.com)\/[A-Za-z0-9-]+/);
    events.push({
      title: unesc(get("SUMMARY")),
      start: dt(get("DTSTART")),
      end: dt(get("DTEND")),
      url: urlM ? urlM[0] : "",
      venue: unesc(get("LOCATION")),
      organizer: (body.match(/^ORGANIZER;CN=([^:;]+)/m) || [,""])[1].replace(/^"|"$/g, ""),
      desc,
    });
  }
  return events;
}

async function get(url, accept = "*/*") {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);   // for the whole answer: one that stalls halfway would hold the job for five minutes
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": UA, "Accept": accept } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.text();
  } finally { clearTimeout(t); }
}

const events = [];   // {title,start,end,url,venue,organizer,source,ai}
const errors = [];
// An event is kept while it is on: until it ends, or until three hours after it starts if that is
// later or the source gives no end. The events page and the atlas's pages use the same rule. Until
// Dec. 2026 this kept only events that had not started, so a conference under way when the Monday
// refresh ran left every page that morning.
const goneAt = (e) => Math.max(e.start.getTime() + 3 * 3600e3, e.end ? e.end.getTime() : 0);
const push = (e, source, ai) => {
  if (!e.title || !e.start || !e.url) return;
  if (!(e.start instanceof Date) || isNaN(e.start)) return; // a bad date in events-manual.json must not crash the whole refresh
  if (!(e.end instanceof Date) || isNaN(e.end)) e.end = null;   // nor a bad end, which toISOString() below threw on
  if (goneAt(e) <= NOW.getTime() || e.start > HORIZON) return;
  events.push({ ...e, source, ai });
};

// Where an event is, with its city unless the place's name has it, as "The Langham, Boston" does. In a place
// that starts with a number the city counts only after a comma: 100 Cambridge St may be in Boston. A web
// address is no place: a calendar's feed gives one when the address is only on the event's own page.
function where(place, city) {
  city = String(city || "").replace(/, Massachusetts$/, ", MA");
  if (!place || /^https?:/i.test(place)) return city;
  const town = city.split(",")[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return !town || new RegExp((/^\d/.test(place) ? ", " : "\\b") + town + "\\b", "i").test(place) ? place : `${place}, ${city}`;
}

// ---------- 1. Luma calendar ICS feeds ----------
// These feeds name a person as the organizer of nearly every event. Until Jan. 2027 the page showed that
// person as the host, and the event had no link to its host on the atlas. The host is now the calendar,
// unless the organizer is an organization on the atlas ("Red Hat" is, as "Red Hat (Boston)"), or its name
// has the whole name of the calendar or of an organization in it, as "The Open Accelerator & SundAI Club"
// does. Not when that name is a single word, which may be a person's first name too.
const words = (s) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
const ON_ATLAS = require("./load-data").loadData().DATA.map(d => d.name);
function hostOn(cal, organizer) {
  const o = words(organizer);
  const named = [cal.name, ...ON_ATLAS].some(n =>
    o === words(n) || o === words(n.replace(/\s*\(.*/, "")) || (/\S \S/.test(words(n)) && o.includes(words(n))));
  return named ? organizer : cal.name;
}
async function pullCalendars() {
  for (const cal of SOURCES.luma_calendars) {
    try {
      const ics = await get(`https://api.luma.com/ics/get?entity=calendar&id=${cal.id}`, "text/calendar");
      for (const e of parseICS(ics))
        push({ ...e, organizer: hostOn(cal, e.organizer), venue: where(e.venue) },
          `luma:${cal.slug}`, cal.ai_default || relevant(e.title + " " + e.desc));
    } catch (err) { errors.push(`calendar ${cal.slug}: ${err.message}`); }
  }
}

// ---------- 2. Luma discover (best-effort; undocumented API) ----------
// Two passes: the AI category feed (everything is in-scope) and the
// unfiltered Boston city feed, keyword-screened for AI/data relevance.
// Each feed comes in pages of about 22 events, by date, and is read until it passes the last day.
// The cap only stops a feed that never ends: 37 quiet days in January 2027 took 4 pages, and a busy
// fall has several times as many events. Until 2027-01 it was 8, which was for ten days.
const MAX_PAGES = 40;
// One that stops early, at the cap or on an error, leaves the weeks after that point thin, and nothing
// in them would show it. So keep how far each got: `later_days` says it, and the events page repeats it.
const stoppedAt = [];
// A month takes more pages than ten days did, so one failed request is likelier and loses more: try
// again, twice. Not after a plain refusal (404, 403), which another try won't change.
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function getPage(url) {
  for (let tries = 1; ; tries++) {
    try { return JSON.parse(await get(url, "application/json")); }
    catch (err) { if (tries === 3 || /^HTTP 4(?!29)/.test(err.message)) throw err; }
    await pause(tries * 3000);
  }
}
async function pullDiscover() {
  for (const cfg of SOURCES.luma_discover) {
    const label = cfg.slug ? `luma:discover-${cfg.slug}` : "luma:discover-boston";
    let cursor = "", pages = 0, reached = NOW;
    try {
      for (;;) {
        const qs = new URLSearchParams({ latitude: cfg.latitude, longitude: cfg.longitude, pagination_limit: "25" });
        if (cfg.slug) qs.set("slug", cfg.slug);
        if (cursor) qs.set("pagination_cursor", cursor);
        const data = await getPage(`https://api.luma.com/discover/get-paginated-events?${qs}`);
        for (const it of data.entries || []) {
          const ev = it.event || it;
          // a person's own calendar is called "Personal": the event then has no host, and not that person's name
          const cal = it.calendar || {}, organizer = cal.is_personal || cal.name === "Personal" ? "" : cal.name || "";
          const geo = ev.geo_address_info || {};
          push({
            title: ev.name || "",
            start: ev.start_at ? new Date(ev.start_at) : null,
            end: ev.end_at ? new Date(ev.end_at) : null,
            url: ev.url ? `https://luma.com/${ev.url}` : "",
            venue: where(geo.address, geo.city_state),
            organizer,
            desc: "",
          }, label, cfg.ai_default || relevant((ev.name || "") + " " + (cal.name || "")));
        }
        if (!data.has_more || !data.next_cursor) break;
        const last = (data.entries || []).map(x => (x.event || x).start_at).filter(Boolean).pop();
        if (last) reached = new Date(last);
        if (reached > HORIZON) break;
        if (++pages >= MAX_PAGES) { stoppedAt.push(reached); console.log(`${label}: stopped after ${MAX_PAGES} pages, at ${last}; later events may be missing`); break; }
        cursor = data.next_cursor;
      }
    } catch (err) { stoppedAt.push(reached); errors.push(`${label}: ${err.message} (best-effort source — page still builds)`); }
  }
}

// "GMT-05:00" in winter, "GMT-04:00" in summer: Boston's offset at noon UTC that day, after any clock change
const bostonOffset = (noon) => new Intl.DateTimeFormat("en-US", { timeZone: ZONE, timeZoneName: "longOffset" })
  .formatToParts(noon).find(p => p.type === "timeZoneName").value;

// ---------- 3. AI Tinkerers Boston ----------
async function pullTinkerers() {
  const base = SOURCES.aitinkerers.base;
  const browserUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
  // 3a: homepage JSON-LD ItemList of Event objects
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
    const res = await fetch(base + "/", { signal: ctl.signal, headers: { "User-Agent": browserUA } });
    const html = res.ok ? await res.text() : "";
    clearTimeout(t);
    if (res.ok) {
      for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        let ld; try { ld = JSON.parse(m[1]); } catch { continue; }
        const items = ld["@type"] === "ItemList" ? (ld.itemListElement || []).map(x => x.item || x) : (ld["@type"] === "Event" ? [ld] : []);
        for (const ev of items) {
          if (!ev || ev["@type"] !== "Event") continue;
          const loc = ev.location || {}, address = loc.address || {};
          push({
            title: ev.name || "",
            start: ev.startDate ? new Date(ev.startDate) : null,
            end: ev.endDate ? new Date(ev.endDate) : null,
            url: ev.url || "",
            venue: where(loc.name || address.streetAddress),   // no city: the page says Boston for every event, in Cambridge too
            organizer: "AI Tinkerers Boston", desc: "",
          }, "aitinkerers", true);
        }
      }
    }
  } catch (err) { errors.push(`aitinkerers homepage: ${err.message}`); }
  // 3b: llms-full.txt — catches events the homepage JSON-LD omits
  try {
    const txt = await get(base + "/llms-full.txt", "text/plain");
    for (const sec of txt.split(/^### /m).slice(1)) {
      const title = sec.split("\n")[0].trim();
      const url = (sec.match(/^> Source: (\S+)/m) || [,""])[1];
      const date = (sec.match(/\*\*Date:\*\*\s*(?:\w+day,\s*)?([A-Z][a-z]+ \d{1,2}, \d{4})/) || [,""])[1];
      const time = (sec.match(/Time:\**\s*(\d{1,2}:\d{2}\s*[AP]M)/i) || [,""])[1];
      const loc = (sec.match(/\*\*Location:\*\*\s*(.+)/) || [,""])[1];
      if (!title || !url || !date) continue;
      const noon = new Date(`${date} 12:00 GMT`);
      if (isNaN(noon)) continue;
      const start = new Date(`${date} ${time || "6:00 PM"} ${bostonOffset(noon)}`);   // the file gives Boston's clock time, with no offset
      if (isNaN(start)) continue;
      push({ title, start, end: null, url, venue: (loc || "").trim(), organizer: "AI Tinkerers Boston", desc: "" },
        "aitinkerers", true);
    }
  } catch (err) { errors.push(`aitinkerers llms-full: ${err.message}`); }
}

// ---------- 4. manual one-offs ----------
function pullManual() {
  const p = path.join(ROOT, "events-manual.json");
  if (!fs.existsSync(p)) return;
  try {
    for (const e of JSON.parse(fs.readFileSync(p, "utf8")))
      push({ title: e.title, start: new Date(e.start), end: e.end ? new Date(e.end) : null,
        url: e.url, venue: e.venue || "", organizer: e.organizer || "", desc: "" }, "manual", e.ai !== false);
  } catch (err) { errors.push(`events-manual.json: ${err.message}`); }
}

// ---------- atlas host matching (adds atlasId when the organizer is an entry) ----------
function matchAtlas(list) {
  const { DATA } = require("./load-data").loadData();
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const byName = DATA.map(d => [d.id, norm(d.name)]);
  for (const e of list) {
    const o = norm(e.organizer || "");
    if (!o) continue;
    const hit = byName.find(([, n]) => n === o || (o.length > 5 && (n.includes(o) || o.includes(n))));
    if (hit) e.atlasId = hit[0];
  }
}

(async () => {
  await Promise.all([pullCalendars(), pullDiscover(), pullTinkerers()]);
  pullManual();

  // AI filter + dedupe (by url, then by title+day). Startup Boston gives its calendar's own page as the
  // link of every event it lists for someone else, so that link doesn't make two events the same one.
  const calendarPages = new Set(SOURCES.luma_calendars.map(c => "luma/" + c.slug));
  // Of two copies of one event, the one from Luma's Boston feeds stays: it nearly always has a place, and
  // a calendar's own feed often has none. Before, it was the one whose source had answered first. The other
  // copy fills in a host or a place that the one that stays doesn't have, if both start at the same moment:
  // two events can share a link, or a title and a day.
  const discovered = (e) => e.source.startsWith("luma:discover");
  const seen = new Map();
  const clean = [];
  for (const e of events.sort((a, b) => a.start - b.start || discovered(b) - discovered(a))) {
    if (!e.ai) continue;
    const day = e.start.toISOString().slice(0, 10);
    const k1 = e.url.replace(/^https:\/\/(lu\.ma|luma\.com)/, "luma").replace(/\/$/, "");
    const k2 = e.title.toLowerCase().replace(/\s+/g, " ") + "|" + day;
    for (const f of ["title", "venue", "organizer"])
      e[f] = String(e[f] || "").replace(/[<>]/g, "").slice(0, 200);   // never HTML
    const kept = (!calendarPages.has(k1) && seen.get(k1)) || seen.get(k2);
    if (kept) {
      if (kept.start === e.start.toISOString()) { kept.organizer ||= e.organizer; kept.venue ||= e.venue; }
      continue;
    }
    const event = { title: e.title, start: e.start.toISOString(), end: e.end ? e.end.toISOString() : null,
      url: e.url, venue: e.venue, organizer: e.organizer, source: e.source, atlasId: undefined };
    seen.set(k1, event); seen.set(k2, event); clean.push(event);
  }
  matchAtlas(clean);

  const listed = clean.filter(e => new Date(e.start) <= LATER), later = clean.filter(e => new Date(e.start) > LATER);
  const allRead = Math.max(0, Math.min(ALL_DAYS, ...stoppedAt.map(d => Math.floor((d - NOW) / 86400e3))));
  // What the events page lists today, by its own rule: whole days in Boston. Not counted when it would fall short.
  const day = (d) => new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: ZONE }).format(d);
  const lastDay = day(new Date(NOW.getTime() + PAGE_DAYS * 86400e3));
  const onPage = allRead > PAGE_DAYS ? clean.filter(e => day(new Date(e.start)) <= lastDay).length : null;
  const out = {
    schema: 1,
    generated: NOW.toISOString(),
    window_days: DAYS,   // what `total` and `events` cover
    source: "https://github.com/holzerjm/mass-ai-atlas",
    credits: "Luma discover approach builds on github.com/nkpng2k/startup-event-scraper (Apache-2.0)",
    errors,
    total: listed.length,
    events: listed,
    later,               // goes on from there
    later_days: allRead,   // how far both of Luma's feeds were read: 0 when one failed at its first page
    page_days: PAGE_DAYS,
    page_total: onPage,   // how many of both the events page lists today
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log(`events.json → ${listed.length} AI events in the next ${DAYS} days, and ${later.length} more by day ${ALL_DAYS} → ${OUT}`);
  if (allRead < ALL_DAYS) console.log(`some events after day ${allRead} may be missing; the events page says so if that is within its ${PAGE_DAYS} days`);
  const bySrc = {};
  for (const e of clean) bySrc[e.source] = (bySrc[e.source] || 0) + 1;
  console.log("by source:", JSON.stringify(bySrc));
  if (errors.length) console.log("source errors (page still builds):\n  " + errors.join("\n  "));
})();
