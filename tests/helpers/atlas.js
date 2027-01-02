/* Shared test plumbing for the atlas smoke suite (see docs/testing.md).
   Every spec imports `test`/`expect` from here instead of @playwright/test, so
   each test gets the same error guard and the same deterministic events feed. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const base = require("@playwright/test");

// Same tree the web server serves (playwright.config.js) — the baseline run
// must read the baseline's data, not the working tree's.
const ROOT = path.resolve(process.env.ATLAS_ROOT || path.join(__dirname, "..", ".."));

// The dataset the way scripts/load-data.js reads it — the same shared loader the
// page itself uses — but rooted at ROOT rather than this file, so ATLAS_ROOT still
// selects the tree under test. Throws on a schema error, which is what we want: a
// suite running against invalid data would report confusing failures instead.
const yaml = require("js-yaml");
const Ajv = require("ajv");
function loadAtlas(){
  const { FILES, loadAtlas: load } = require(path.join(ROOT, "atlas-data.js"));
  const dir = path.join(ROOT, "data");
  const texts = Object.fromEntries(
    FILES.map(f => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
  return load(texts, yaml, Ajv);
}
const ATLAS = loadAtlas();
const { DATA } = ATLAS;
const byId = Object.fromEntries(DATA.map(d => [d.id, d]));

function metersBetween(a, b){
  const R = 6371000, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng/2)**2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// events.json is produced weekly by the events pipeline and is not in git, so
// CI never has one and a local checkout has a stale one. Tests get a fixed feed
// dated relative to now: one event hosted by a real atlas entry (exercises the
// "→ on the atlas" link and the drawer's event ribbon), one with no host.
function eventsFixture(){
  const now = Date.now(), h = 3600e3;
  const host = DATA[0];
  return {
    schema: 1,
    generated: new Date(now - 2*h).toISOString(),
    window_days: 10,
    events: [
      { title: "Test fixture: founder office hours", start: new Date(now + 26*h).toISOString(),
        end: new Date(now + 28*h).toISOString(), url: "https://example.com/fixture-1",
        venue: "Cambridge, MA", organizer: host.name, source: "fixture", atlasId: host.id },
      { title: "Test fixture: AI meetup", start: new Date(now + 50*h).toISOString(),
        end: new Date(now + 52*h).toISOString(), url: "https://example.com/fixture-2",
        venue: "Boston, MA", organizer: "Fixture Meetup", source: "fixture" },
    ],
    later_days: 38,
    later: [],
  };
}

// kpis/kpis.json is built at deploy by scripts/build-kpis.js and is not in git either, so tests
// get a saved run: tests/fixtures/kpis.json, the run of 2026-12-02 with every part available. A
// fresh copy each time, so a test that changes it changes only its own.
function kpisFixture(){
  return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "kpis.json"), "utf8"));
}

// WebKit raises a failed cross-origin fetch as an uncaught error in the page, "Fetch API cannot
// load <url> due to access control checks.", where Chromium only logs a failed request. MapLibre
// fetches the map's fonts and tiles from OpenFreeMap that way, so a blip on that server failed
// WebKit tests on 2026-11-09 and 2026-11-12 though nothing in the atlas was wrong. That error is a
// third-party request failure in other words, so the guard below treats it as one: listed on the
// report, not failed. It matches only that wording and only that host, so a real error still fails.
//
// Which text to read matters. Playwright builds WebKit's error from the console text and cuts it
// at the first colon to get a name and a message. Here that colon is the one in "https:", so the
// name is "Fetch API cannot load https" and the message only the rest of the address, and a check
// of `message` never matched: the same test failed again on 2026-11-15. The stack's first line
// keeps the whole text, so that line is read first, and `message` covers an error a page throws.
const TILE_FETCH = /^(?:TypeError: )?Fetch API cannot load https:\/\/tiles\.openfreemap\.org\/\S+ due to access control checks\.?$/;
const isTileFetchError = message => TILE_FETCH.test(String(message || "").trim());
const firstLine = text => String(text || "").split("\n")[0];
const isTileFetchPageError = err => !!err && (isTileFetchError(firstLine(err.stack)) || isTileFetchError(err.message));

const test = base.test.extend({
  // true = behave like a first-time visitor (the guided tour auto-starts on a
  // plain URL). Off by default: the tour switches views and covers the page
  // 1.4 s after load, which would race every other assertion.
  firstVisit: [false, { option: true }],
  // true = a visitor who hasn't read the newest update, so the banner can appear. Off by
  // default: it arrives after load and moves the page down, which would race other assertions.
  newBanner: [false, { option: true }],
  // "fixture" | "missing" — what the page gets when it asks for events.json.
  eventsFeed: ["fixture", { option: true }],
  // "fixture" | "missing" | a result object — what the KPI page gets when it asks for kpis.json.
  kpisFeed: ["fixture", { option: true }],
  // Same-origin URLs a test deliberately makes fail (regexes).
  expectedHttpErrors: [[], { option: true }],

  page: async ({ page, firstVisit, newBanner, eventsFeed, kpisFeed, expectedHttpErrors, baseURL }, use, testInfo) => {
    if(!firstVisit){
      await page.addInitScript(() => { try{ localStorage.setItem("toa-atlas-tour", "done"); }catch(e){} });
    }
    if(!newBanner){
      await page.addInitScript(() => { try{ localStorage.setItem("toa-atlas-newbanner", "9999"); }catch(e){} });
    }
    await page.route("**/events.json*", route => eventsFeed === "missing"
      ? route.fulfill({ status: 404, contentType: "text/plain", body: "File not found" })
      : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(eventsFixture()) }));
    await page.route("**/kpis/kpis.json*", route => kpisFeed === "missing"
      ? route.fulfill({ status: 404, contentType: "text/plain", body: "File not found" })
      : route.fulfill({ status: 200, contentType: "application/json",
        body: JSON.stringify(typeof kpisFeed === "object" ? kpisFeed : kpisFixture()) }));

    // The error guard. Uncaught exceptions always fail the test. So does any
    // failed same-origin request: those are files this repo ships (data/*.yml,
    // map-style-dark.json, events/), so a 404 is our bug. Third-party failures
    // (map tiles, fonts, the hot-linked TOA logo and favicon) are recorded on the
    // report but do not fail: they are outside this repo, CI's network makes them
    // flaky, and if a CDN *script* the app needs (Leaflet, MapLibre) fails, the
    // app throws "L is not defined" and the pageerror rule catches it anyway.
    const origin = new URL(baseURL).origin;
    const pageErrors = [], ownFailures = [], thirdParty = [];
    const expected = url => expectedHttpErrors.some(re => re.test(url));
    page.on("pageerror", err => {
      if(isTileFetchPageError(err)) thirdParty.push(`page error: ${firstLine(err.stack) || err.message}`);
      else pageErrors.push(String(err && err.stack || err));
    });
    page.on("response", res => {
      if(res.status() < 400) return;
      const line = `${res.status()} ${res.url()}`;
      if(res.url().startsWith(origin)) { if(!expected(res.url())) ownFailures.push(line); }
      else thirdParty.push(line);
    });
    page.on("requestfailed", req => {
      const why = (req.failure() || {}).errorText || "failed";
      // navigation away from a page cancels its in-flight requests; not a fault.
      // Chromium says net::ERR_ABORTED, Firefox NS_BINDING_ABORTED, WebKit "cancelled".
      if(/ERR_ABORTED|NS_BINDING_ABORTED|cancell?ed/.test(why)) return;
      const line = `${why} ${req.url()}`;
      if(req.url().startsWith(origin)) { if(!expected(req.url())) ownFailures.push(line); }
      else thirdParty.push(line);
    });

    await use(page);

    for(const t of thirdParty.slice(0, 20)){
      testInfo.annotations.push({ type: "third-party request failed (tolerated)", description: t });
    }
    base.expect(pageErrors, "uncaught errors in the page").toEqual([]);
    base.expect(ownFailures, "failed requests for files this repo ships").toEqual([]);
  },
});

// The app is ready once its synchronous init has run: stats rendered from DATA
// and one Leaflet marker per entry.
async function waitForApp(page){
  await base.expect(page.locator("#stats .stat").first()).toBeVisible();
  await page.waitForFunction(n => typeof markers === "object" && Object.keys(markers).length === n, DATA.length);
}

// Runs one of the repo's scripts on a copy of the data in which the entries named have these
// application lines and no others: `runOnCopy("validate.js", { csail: ["applyBy: rolling"] })`.
// For a state that no real entry may be in on the day the tests run.
function runOnCopy(script, entries, args = []){
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-copy-"));
  try{
    for(const f of ["scripts", "data", "atlas-data.js"]) fs.cpSync(path.join(ROOT, f), path.join(tmp, f), { recursive: true });
    fs.symlinkSync(fs.realpathSync(path.join(ROOT, "node_modules")), path.join(tmp, "node_modules"));
    const file = path.join(tmp, "data", "entities.yml");
    let id = "";
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").split("\n").flatMap(line => {
      const m = line.match(/^- id: (\S+)$/);
      if(m) id = m[1];
      if(!entries[id]) return [line];
      return m ? [line, ...entries[id].map(l => "  " + l)] : /^  apply\w+:/.test(line) ? [] : [line];
    }).join("\n"));
    const r = spawnSync(process.execPath, [path.join(tmp, "scripts", script), ...args], { cwd: tmp, encoding: "utf8" });
    return { status: r.status, out: r.stdout + r.stderr };
  }finally{ fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { test, expect: base.expect, ROOT, ATLAS, DATA, byId, runOnCopy, metersBetween, eventsFixture, kpisFixture, waitForApp, isTileFetchError, isTileFetchPageError };
