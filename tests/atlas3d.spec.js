/* 3D Lenses (atlas3d.html): its own page beside the atlas, linked from the corner of its map.
   The page loads, puts every entry on the map, and an entry's card says how sure the atlas
   is and links each doubt to the line of data behind it. See docs/testing.md. */
const fs = require("fs");
const path = require("path");
const { test, expect, ROOT, DATA, byId, eventsFixture, waitForApp } = require("./helpers/atlas");

// the page sets this once the map style has loaded and its layers are drawn
const ready = page => page.waitForFunction(() => window.__atlas3d && window.__atlas3d.ready, null, { timeout: 30_000 });

// Where each entry's block starts and ends in data/entities.yml, counted the way GitHub
// numbers the lines its source links point at.
const YAML_LINES = fs.readFileSync(path.join(ROOT, "data", "entities.yml"), "utf8").split("\n");
function blockOf(id){
  const at = YAML_LINES.findIndex(l => new RegExp(`^\\s*-\\s+id:\\s*["']?${id}["']?\\s*$`).test(l));
  const next = YAML_LINES.findIndex((l, i) => i > at && /^\s*-\s+id:/.test(l));
  return { first: at + 1, last: next === -1 ? YAML_LINES.length : next };
}

test("3D Lenses loads and puts every entry on the map", async ({ page }) => {
  await page.goto("./atlas3d.html");
  await ready(page);
  // each entry is its own pin or sits in exactly one group, so together they are every entry
  const drawn = await page.evaluate(() => window.__atlas3d.drawn());
  expect(drawn.pins + drawn.grouped).toBe(DATA.length);
  // the legend's confidence rows count every entry once
  const counts = await page.locator("#legend [data-tier] .count").allTextContents();
  expect(counts.reduce((a, c) => a + Number(c), 0)).toBe(DATA.length);
});

test("an entry's card describes the atlas's record and links each signal to its line of data", async ({ page }) => {
  const d = byId.csail || DATA[0];
  await page.goto(`./atlas3d.html?entry=${d.id}`);
  await ready(page);
  const card = page.locator("#card");
  await expect(card).toHaveClass(/open/);
  await expect(card.locator("h3")).toHaveText(d.name);
  await expect(card).toContainText("Atlas confidence:");
  // the score describes the atlas, never the organization (review of #79)
  await expect(page.locator("body")).not.toContainText(/credibility/i);

  const { first, last } = blockOf(d.id);
  const sources = await card.locator(".sig a.src").evaluateAll(as => as.map(a => a.href));
  const dataLinks = sources.filter(h => h.includes("/data/entities.yml"));
  expect(dataLinks.length).toBeGreaterThan(0);
  for(const href of dataLinks){
    const line = Number((href.match(/#L(\d+)$/) || [])[1]);
    expect(line, `${href} should point inside ${d.id}'s block, lines ${first}–${last}`).toBeGreaterThanOrEqual(first);
    expect(line, `${href} should point inside ${d.id}'s block, lines ${first}–${last}`).toBeLessThanOrEqual(last);
  }
});

test("a linked entry's card opens when the page is ready, without waiting for the terrain tiles", async ({ page }) => {
  // hold the terrain tiles back well past the card's wait, as a slow tile server would
  await page.route(/elevation-tiles-prod/, route =>
    new Promise(r => setTimeout(r, 20_000)).then(() => route.abort()).catch(() => {}));
  const d = DATA[0];
  await page.goto(`./atlas3d.html?entry=${d.id}`);
  await ready(page);
  const card = page.locator("#card");
  await expect(card).toHaveClass(/open/);
  await expect(card.locator("h3")).toHaveText(d.name);
});

test("an event the feed says an entry hosts shows on its card as a fact, not a guess", async ({ page }) => {
  const host = DATA[0];   // eventsFixture() makes DATA[0] the host of its first event
  await page.goto(`./atlas3d.html?entry=${host.id}`);
  await ready(page);
  const card = page.locator("#card");
  await expect(card).toContainText("Hosting events this month");
  await expect(card).not.toContainText("(inferred)");
  await expect(card).toContainText(eventsFixture().events[0].title);
});

// An event that only names an entry is a guess. The card shows it and says so, and it adds
// nothing to the score: until 2026-11 a name match added up to 10 points, as a hosted event does.
test("an event that only names an entry shows as a guess and adds no points", async ({ page }) => {
  const named = byId.csail || DATA.find(d => d.id !== DATA[0].id && d.name.length >= 8);
  const now = Date.now(), h = 3600e3;
  await page.route("**/events.json*", route => route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ schema: 1, generated: new Date(now - 2*h).toISOString(), window_days: 10, events: [
      { title: `Test fixture: an evening at ${named.name}`, start: new Date(now + 26*h).toISOString(),
        end: new Date(now + 28*h).toISOString(), url: "https://example.com/fixture-3",
        venue: "Boston, MA", organizer: "Fixture Meetup", source: "fixture" }] }) }));
  await page.goto(`./atlas3d.html?entry=${named.id}`);
  await ready(page);
  const row = page.locator("#card li", { hasText: "(inferred)" });
  await expect(row).toContainText("a name match, not a confirmation");
  await expect(row.locator(".pts")).toHaveText("—");
  await expect(page.locator("#card")).not.toContainText("Hosting events this month");
});

// Two exact pins at one spot are in one building, so sharing it says nothing against either record.
// An approximate pin can be there by chance, so its card says not to assume one building and takes 5
// points off. Five entries get made-up places here: two with exact pins at one spot, and at another
// spot one approximate pin between two exact ones.
test("a shared pin counts against a record only when its own pin is approximate", async ({ page }) => {
  const [a, b, c, near, e] = DATA;
  const place = (d, lat, lng, approx) => ({ ...d, lat, lng, approx });
  const data = [place(a, 42.4321, -71.4321), place(b, 42.4321, -71.4321),
    place(c, 42.4567, -71.4567), place(near, 42.4567, -71.4567, true), place(e, 42.4567, -71.4567), ...DATA.slice(5)];
  await page.route("**/data/entities.yml*", route => route.fulfill({ status: 200, contentType: "text/yaml",
    body: JSON.stringify(data) }));   // JSON is YAML too
  const card = page.locator("#card"), shared = card.locator("li", { hasText: "Shares a pin" });
  await page.goto("./atlas3d.html");
  await ready(page);
  for(const [d, others] of [[a, null], [near, `${c.name}, ${e.name}`], [b, null], [c, null], [e, null]]){
    await page.locator("#q").fill(d.name);
    await page.locator(`#results [data-go="${d.id}"]`).click();
    await expect(card.locator("h3")).toHaveText(d.name);
    if(!others){ await expect(shared).toHaveCount(0); continue; }
    await expect(shared).toContainText(`the same coordinates as ${others}.`);
    await expect(shared).toContainText("Don't assume they are in the same building");
    await expect(shared.locator(".pts")).toHaveText("-5");
  }
});

// A deadline's last day ends at midnight in Massachusetts, wherever the visitor sits, as on the
// atlas page (apply.spec.js). The clock and the browser's time zone are set, and two entries get a
// deadline each in the data the page loads: today in Boston, and the day before.
test.describe("a deadline's last day", () => {
  const [due, over] = DATA.filter(d => !d.applyBy).map(d => d.id);
  for(const [when, now, zone, lastDay, dayBefore] of [
    ["on a winter evening in Boston", "2026-11-19T01:30:00Z", "America/New_York", "2026-11-18", "2026-11-17"],     // 8:30 PM EST
    ["on a summer evening in Boston", "2026-07-02T03:30:00Z", "America/New_York", "2026-07-01", "2026-06-30"],     // 11:30 PM EDT
    ["read in Tokyo that same evening", "2026-11-19T01:30:00Z", "Asia/Tokyo", "2026-11-18", "2026-11-17"],         // 10:30 AM on the 19th there
    ["after midnight in Boston, read in Honolulu", "2026-11-19T05:30:00Z", "Pacific/Honolulu", "2026-11-19", "2026-11-18"],   // 12:30 AM EST, 7:30 PM on the 18th there
  ]) test.describe(when, () => {
    test.use({ timezoneId: zone });
    test("is upcoming, and the day before it has passed", async ({ page }) => {
      await page.clock.setFixedTime(new Date(now));
      const lines = [...YAML_LINES];
      for(const [id, day] of [[due, lastDay], [over, dayBefore]]) lines[blockOf(id).first - 1] += `\n  applyBy: '${day}'`;
      await page.route("**/data/entities.yml*", route => route.fulfill({ status: 200, contentType: "text/yaml", body: lines.join("\n") }));
      const card = page.locator("#card");
      await page.goto(`./atlas3d.html?entry=${due}`);
      await ready(page);
      await expect(card.locator("h3")).toHaveText(byId[due].name);
      await expect(card).toContainText(`Apply by ${lastDay}`);
      await expect(card).not.toContainText("Recorded deadline has passed");
      await page.locator("#q").fill(byId[over].name);
      await page.locator(`#results [data-go="${over}"]`).click();
      await expect(card.locator("h3")).toHaveText(byId[over].name);
      await expect(card).toContainText("Recorded deadline has passed");
      await expect(card).not.toContainText("Upcoming deadline");
    });
  });
});

// A window that opens later is a fact with two days, not a deadline and not a doubt. From its first
// day in Massachusetts the card goes by the deadline, or by "rolling", as for any other entry.
test("a card says when applications open until the day comes, then goes by the deadline", async ({ page }) => {
  const [dated, rolling] = DATA.filter(d => !d.applyBy).map(d => d.id);
  const lines = [...YAML_LINES];
  lines[blockOf(dated).first - 1] += "\n  applyFrom: '2027-01-04'\n  applyBy: '2027-01-14'";
  lines[blockOf(rolling).first - 1] += "\n  applyFrom: '2027-01-04'\n  applyBy: rolling";
  await page.route("**/data/entities.yml*", route => route.fulfill({ status: 200, contentType: "text/yaml", body: lines.join("\n") }));
  const card = page.locator("#card");
  const show = async id => {
    await page.goto(`./atlas3d.html?entry=${id}`);
    await ready(page);
    await expect(card.locator("h3")).toHaveText(byId[id].name);
  };
  const signal = label => card.locator(".sig li", { hasText: label });
  await page.clock.setFixedTime(new Date("2027-01-04T04:30:00Z"));   // 11:30 PM EST on the 3rd
  await show(dated);
  await expect(signal("Applications open later")).toContainText("They open on 2027-01-04, apply by 2027-01-14");
  await expect(signal("Applications open later").locator(".pts")).toHaveText("—");
  await expect(card).not.toContainText("Upcoming deadline");
  await show(rolling);
  await expect(signal("Applications open later")).toContainText("They open on 2027-01-04, then rolling");
  await expect(card).not.toContainText("Deadline recorded as");
  await page.clock.setFixedTime(new Date("2027-01-04T05:30:00Z"));   // 12:30 AM EST on the 4th
  await show(dated);
  await expect(signal("Upcoming deadline")).toContainText("Apply by 2027-01-14");
  await expect(card).not.toContainText("Applications open later");
  await show(rolling);
  await expect(card).toContainText("Deadline recorded as “rolling”");
  await expect(card).not.toContainText("Applications open later");
});

// An event's day is the day it starts in Boston, as on the events page, wherever the visitor sits.
// 9 PM in Boston is already the next day in UTC and in Tokyo, and still the afternoon in Honolulu;
// 1 AM in Boston is still the evening before in Honolulu.
test.describe("an event's day on a card is the day in Boston", () => {
  for(const zone of ["America/New_York", "Asia/Tokyo", "Pacific/Honolulu"]) test.describe(`read in ${zone}`, () => {
    test.use({ timezoneId: zone });
    test("for an event late in the evening and one after midnight", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2027-01-10T17:00:00Z"));   // before all three: a card shows upcoming events only
      const host = DATA[0];
      const event = (title, start) => ({ title, start, end: null, url: "https://example.com/fixture-day",
        venue: "Boston, MA", organizer: host.name, source: "fixture", atlasId: host.id });
      await page.route("**/events.json*", route => route.fulfill({ status: 200, contentType: "application/json",
        body: JSON.stringify({ schema: 1, window_days: 10, events: [
          event("Test fixture: 9 PM in winter", "2027-01-16T02:00:00.000Z"),         // Jan 15, EST
          event("Test fixture: 11 PM in summer", "2027-07-02T03:00:00.000Z"),        // Jul 1, EDT
          event("Test fixture: 1 AM in winter", "2027-01-20T06:00:00.000Z"),         // Jan 20, EST
        ] }) }));
      await page.goto(`./atlas3d.html?entry=${host.id}`);
      await ready(page);
      const row = title => page.locator("#card .ev", { hasText: title });
      await expect(row("9 PM in winter")).toHaveText(/· Jan 15$/);
      await expect(row("11 PM in summer")).toHaveText(/· Jul 1$/);
      await expect(row("1 AM in winter")).toHaveText(/· Jan 20$/);
    });
  });
});

// The feed is weekly, so by midweek it still lists events that are over. The card and the events
// page read the same feed here, at the same moment, and must agree on what is still upcoming.
test("a card lists and counts an event until three hours after it starts, as the events page does", async ({ page }) => {
  const now = Date.parse("2027-01-13T17:00:00Z"), h = 3600e3, min = 60e3;
  await page.clock.setFixedTime(new Date(now));
  // the page finds a name in a title as whole words, so named's must begin and end with a letter or a digit
  const [host, past] = DATA, named = DATA.find(d => ![host, past].includes(d) && /^\w.{6,}\w$/.test(d.name));
  const event = (title, start, by) => ({ title: `Test fixture: ${title}`, start: new Date(start).toISOString(), end: null,
    url: "https://example.com/fixture-over", venue: "Boston, MA", organizer: "Fixture Meetup", source: "fixture",
    ...(by && { atlasId: by.id }) });
  await page.route("**/events.json*", route => route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ schema: 1, generated: new Date(now - 48*h).toISOString(), window_days: 10, events: [
      event("two days ago", now - 48*h, host),
      event("just over three hours ago", now - 3*h - min, host),
      event("just under three hours ago", now - 3*h + min, host),
      event("over, with another host", now - 24*h, past),
      event(`over, at ${named.name}`, now - 24*h),
    ] }) }));
  const card = page.locator("#card"), open = async d => {
    await page.goto(`./atlas3d.html?entry=${d.id}`);
    await ready(page);
    await expect(card.locator("h3")).toHaveText(d.name);
  };

  await page.goto("./events/");
  await expect(page.locator("#list .ev .title")).toHaveText(["Test fixture: just under three hours ago"]);

  await open(host);
  await expect(card.locator(".ev a")).toHaveText(["Test fixture: just under three hours ago"]);
  const hosting = card.locator("li", { hasText: "Hosting events this month" });
  await expect(hosting).toContainText("lists 1 upcoming event it hosts");
  await expect(hosting.locator(".pts")).toHaveText("+5");

  for(const d of [past, named]){
    await open(d);
    await expect(card).not.toContainText("Upcoming events");
    await expect(card).not.toContainText("Hosting events this month");
    await expect(card).not.toContainText("(inferred)");
  }
});

// An event with an end in the feed stays on a card until it ends, when that is more than three hours
// after its start, and the card gives the days it runs. Until Dec. 2026 the end was ignored, so a
// conference left the card, and its host lost the points for it, three hours into its first day.
test("a card lists and counts an event until it ends, with the days it runs", async ({ page }) => {
  const now = Date.parse("2027-01-13T17:00:00Z"), h = 3600e3, min = 60e3;   // noon on Wednesday in Boston
  await page.clock.setFixedTime(new Date(now));
  const host = DATA[0];
  const event = (title, start, end) => ({ title: `Test fixture: ${title}`, start: new Date(start).toISOString(),
    end: new Date(end).toISOString(), url: "https://example.com/fixture-long", venue: "Boston, MA",
    organizer: host.name, source: "fixture", atlasId: host.id });
  await page.route("**/events.json*", route => route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ schema: 1, generated: new Date(now - 48*h).toISOString(), window_days: 10, events: [
      event("since Monday, until Thursday", now - 50*h, now + 29*h),                            // Jan 11, 10 AM to Jan 14, 5 PM
      event("five hours, over a minute ago", now - 5*h, now - min),
      event("an hour long, over an hour ago", now - 2*h, now - h),                                // keeps its three hours
      event("until midnight tonight", now - 20*h, Date.parse("2027-01-14T05:00:00Z")),          // Jan 12, 4 PM to 12 AM tonight
      event("10 PM to 1 AM", Date.parse("2027-01-14T03:00:00Z"), Date.parse("2027-01-14T06:00:00Z")),
    ] }) }));
  await page.goto(`./atlas3d.html?entry=${host.id}`);
  await ready(page);
  const card = page.locator("#card");
  await expect(card.locator("h3")).toHaveText(host.name);
  await expect(card.locator(".ev a")).toHaveText(["since Monday, until Thursday", "an hour long, over an hour ago",
    "until midnight tonight", "10 PM to 1 AM"].map(t => `Test fixture: ${t}`));
  await expect(card.locator(".ev", { hasText: "since Monday" })).toHaveText(/· Jan 11 to Jan 14$/);
  await expect(card.locator(".ev", { hasText: "until midnight" })).toHaveText(/· Jan 12 to Jan 13$/);   // not to Jan 14
  await expect(card.locator(".ev", { hasText: "10 PM to 1 AM" })).toHaveText(/· Jan 13$/);   // an evening keeps its one day
  const hosting = card.locator("li", { hasText: "Hosting events this month" });
  await expect(hosting).toContainText("lists 4 upcoming events it hosts");
  await expect(hosting.locator(".pts")).toHaveText("+10");
});

// The stats count what the map fades and what a card calls "Not re-checked for months": entries
// whose last check is four or more months old. Until 2026-11 the row was fixed to June 2026.
test("the stats count entries not re-checked for four months or more, by age", async ({ page }) => {
  await page.goto("./atlas3d.html");
  await ready(page);
  const months = ym => { const [y, m] = ym.split("-").map(Number), t = new Date(); return (t.getFullYear() - y) * 12 + (t.getMonth() + 1 - m); };
  const expected = DATA.filter(d => !d.lastVerified || months(d.lastVerified) >= 4).length;
  const shown = await page.evaluate(() => {
    const label = [...document.querySelectorAll("#stats span")].find(s => s.textContent.startsWith("Not re-checked for 4 months or more"));
    return label ? label.nextElementSibling.textContent : null;
  });
  expect(shown, "the row is missing").not.toBeNull();
  expect(Number(shown)).toBe(expected);
  await expect(page.locator("#stats")).not.toContainText("June");
});

// The atlas's map links here from its bottom-left corner. It floats over the map rather than
// joining the nav, whose one row is full at laptop widths; on a phone the map attribution wraps
// across the bottom edge, so the link must clear it there.
for(const [width, height] of [[1366, 650], [390, 844]]){
  test(`the atlas map's link to 3D Lenses is clickable at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("./");
    await waitForApp(page);
    const link = page.locator("#view-map .map-3d");
    await expect(link).toHaveAttribute("href", "atlas3d.html");
    await link.scrollIntoViewIfNeeded();
    const onTop = await link.evaluate(a => {
      const r = a.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return a === top || a.contains(top);
    });
    expect(onTop, "something covers the link to 3D Lenses").toBe(true);
  });
}

test("an unknown ?entry= id leaves the map as it was", async ({ page }) => {
  await page.goto("./atlas3d.html?entry=no-such-entry");
  await ready(page);
  await expect(page.locator("#card")).not.toHaveClass(/open/);
});
