/* /updates/: what's new, and the banner and links that lead to it. These tests read the same
   files as the page, so adding an update never means changing a test. See docs/testing.md. */
const { test, expect, ROOT, ATLAS, DATA, waitForApp } = require("./helpers/atlas");
const { buildPages, servePages } = require("./helpers/pages");
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const UPDATES = yaml.load(fs.readFileSync(path.join(ROOT, "data", "updates.yml"), "utf8"),
  { schema: yaml.CORE_SCHEMA }) || [];
const NEWEST = [...UPDATES].sort((a, b) => b.date.localeCompare(a.date))[0];
const FIRST = DATA.map(d => d.added).filter(Boolean).sort()[0];
const ADDED = DATA.filter(d => d.added && d.added !== FIRST);
const openUpdates = async page => {
  await page.goto("./updates/");
  await expect(page.locator("#months .month").first()).toBeVisible();
};

// Gives a page empty pictures and fonts in place of those on other sites. `page.goto` waits for
// them, so one that stalls holds it until the test runs out of time. On 2027-01-02 the credits page
// never finished loading in CI's WebKit, in three tries; the log didn't say which file it waited for.
// Scripts from other sites stay real, because the pages need them: a stalled one still holds the test.
async function stubPicturesAndFonts(page, baseURL){
  await page.route(url => url.protocol === "https:" && url.origin !== new URL(baseURL).origin, route => {
    const req = route.request();
    if(req.resourceType() === "image")
      return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    if(new URL(req.url()).hostname === "fonts.googleapis.com") return route.fulfill({ contentType: "text/css", body: "" });
    return route.fallback();
  });
}

test("the updates page shows every update, newest first", async ({ page }) => {
  test.skip(!UPDATES.length, "this copy of the atlas has no updates");
  await openUpdates(page);
  await expect(page.locator(".timeline li")).toHaveCount(UPDATES.length);
  const dates = await page.locator(".timeline time").evaluateAll(ts => ts.map(t => t.getAttribute("datetime")));
  expect(dates).toEqual(UPDATES.map(u => u.date).sort().reverse());
  expect((await page.locator(".timeline h3").allTextContents()).sort()).toEqual(UPDATES.map(u => u.title).sort());
  await expect(page.locator(".try a")).toHaveCount(UPDATES.filter(u => u.try).length);
});

test("every Try it link lands inside the atlas", async ({ page, baseURL }) => {
  const links = [...new Set(UPDATES.map(u => u.try).filter(Boolean))];   // several updates open the same place
  test.setTimeout(30_000 + links.length * 3_000);   // the list grows as updates link to new places
  const own = new Set();   // the page's requests for this repo's files that are still open
  page.on("request", req => { if(req.url().startsWith(baseURL)) own.add(req); });
  for(const done of ["requestfinished", "requestfailed"]) page.on(done, req => own.delete(req));
  const out = buildPages();   // a link to e/ goes to a page the deploy builds
  try{
    await servePages(page, out);
    await stubPicturesAndFonts(page, baseURL);
    for(const link of links){
      await page.goto("about:blank");   // a hash-only link is otherwise a same-page move with no response
      own.clear();
      const res = await page.goto(new URL(link, baseURL).href);
      expect(res.ok(), link).toBe(true);
      const params = new URLSearchParams(link.split("#")[0].split("?")[1] || "");
      const pathway = params.get("pathway") || params.get("checklist");
      if(pathway) await expect(page.locator(`.pw-pick[data-pathway="${pathway}"]`)).toHaveAttribute("aria-pressed", "true");
      if(params.get("checklist")) await expect(page.locator("#slBody .sl-step").first()).toBeVisible();
      // Stay until the page has its own files, so the error guard sees a missing one or an uncaught error.
      // It counts twice with a pause between, because a page may ask for a file once it has used another.
      if(/^[?#]/.test(link)) await waitForApp(page);
      await expect.poll(async () => {
        const before = own.size;
        await page.evaluate(() => new Promise(done => setTimeout(done, 50)));
        return before + own.size;
      }, { message: `${link} is still waiting for its own files` }).toBe(0);
    }
  }finally{ fs.rmSync(out, { recursive: true, force: true }); }
});

test("a Try it link on the page opens what it says", async ({ page }) => {
  const u = UPDATES.find(x => (x.try || "").includes("pathway="));
  test.skip(!u, "no update links to a pathway");
  await openUpdates(page);
  await page.locator(".timeline li", { hasText: u.title }).locator(".try a").click();
  await waitForApp(page);
  await expect(page.locator(".pw-pick[aria-pressed='true']")).toBeVisible();
  expect(page.url()).toContain(u.try);
});

// The first month is when `added` began, so 116 "new" organizations in it would be false.
test("new organizations appear by month, and the first month is where the record starts", async ({ page }) => {
  await openUpdates(page);
  const months = [...new Set(ADDED.map(d => d.added))];
  for(const ym of months){
    const here = ADDED.filter(d => d.added === ym);
    const box = page.locator(`section[aria-labelledby="m${ym}"] .orgs`);
    await expect(box.locator("summary")).toHaveText(`${here.length} new organization${here.length === 1 ? "" : "s"}`);
    await expect(box.locator("a")).toHaveCount(here.length);
  }
  await expect(page.locator(`section[aria-labelledby="m${FIRST}"] .orgs`)).toHaveCount(0);
  await expect(page.locator("#orgCount")).toHaveText(String(DATA.length));
  await expect(page.locator("#addedCount")).toHaveText(String(ADDED.length));
  await expect(page.locator("#start")).toContainText(`${DATA.length - ADDED.length} organizations already on the map`);
  await expect(page.locator("#start a")).toHaveAttribute("href", "../credits/#historyTitle");
});

test("a new organization's link opens its entry", async ({ page }) => {
  test.skip(!ADDED.length, "no organization joined after the first month");
  await openUpdates(page);
  const name = (await page.locator(".orgs[open] a").first().textContent()).trim();
  await page.locator(".orgs[open] a").first().click();
  await waitForApp(page);
  await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
  await expect(page.locator("#drName")).toHaveText(name);
});

test.describe("when a file doesn't load", () => {
  test.use({ expectedHttpErrors: [/\/data\/(updates|entities)\.yml/] });

  test("the updates still show without the entries", async ({ page }) => {
    await page.route("**/data/entities.yml", route => route.fulfill({ status: 404, body: "" }));
    await page.goto("./updates/");
    await expect(page.locator(".timeline li")).toHaveCount(UPDATES.length);
    await expect(page.locator(".orgs")).toHaveCount(0);
    await expect(page.locator("#stat")).toBeHidden();
  });

  test("the page says so without the updates, and still lists organizations", async ({ page }) => {
    await page.route("**/data/updates.yml", route => route.fulfill({ status: 404, body: "" }));
    await page.goto("./updates/");
    await expect(page.locator(".error")).toContainText("failed to load");
    await expect(page.locator(".orgs").first()).toBeVisible();
  });

  test("the atlas loads as usual without the updates", async ({ page }) => {
    await page.route("**/data/updates.yml", route => route.fulfill({ status: 404, body: "" }));
    await page.goto("./");
    await waitForApp(page);
    await expect(page.locator("#mapCatBar .cat-btn").first()).toBeVisible();
  });
});

// The feed (updates/feed.xml) is What's new for a feed reader. The deploy builds it with
// scripts/build-feed.js; here it is built from the same files the page reads, and read by the
// browser's own XML parser, the strictest reader at hand.
test("the atlas and the updates page point feed readers at the feed", async ({ page }) => {
  await openUpdates(page);
  const feed = page.locator('head link[rel="alternate"][type="application/atom+xml"]');
  await expect(feed).toHaveAttribute("href", "feed.xml");
  await expect(page.locator("#feedLink")).toHaveAttribute("href", "feed.xml");
  expect(await page.locator("#feedLink").evaluate(a => new URL(a.href).pathname)).toBe("/updates/feed.xml");
  await page.goto("./");
  await expect(page.locator('head link[rel="alternate"][type="application/atom+xml"]')).toHaveAttribute("href", "updates/feed.xml");
});

test("the feed is well-formed Atom, with an item for every update and every finished month", async ({ page }) => {
  const { items, atom } = require("../scripts/feed");
  const today = require("../scripts/today")();
  const { CATS } = require("../scripts/load-data").loadData();
  const list = items({ updates: UPDATES, entries: DATA, cats: CATS, today });
  const months = new Set(ADDED.map(d => d.added).filter(m => m < today.slice(0, 7)));
  expect(list.length).toBe(UPDATES.length + months.size);
  await page.goto("about:blank");
  const read = await page.evaluate(x => {
    const doc = new DOMParser().parseFromString(x, "application/xml");
    const bad = doc.getElementsByTagName("parsererror")[0];
    const ns = "http://www.w3.org/2005/Atom";
    const kid = (e, n) => e.getElementsByTagNameNS(ns, n)[0];
    return {
      error: bad ? bad.textContent.slice(0, 200) : null,
      root: doc.documentElement.namespaceURI + " " + doc.documentElement.localName,
      entries: [...doc.getElementsByTagNameNS(ns, "entry")].map(e => ({
        id: kid(e, "id")?.textContent, title: kid(e, "title")?.textContent,
        updated: kid(e, "updated")?.textContent, href: kid(e, "link")?.getAttribute("href") })),
    };
  }, atom(list));
  expect(read.error).toBeNull();
  expect(read.root).toBe("http://www.w3.org/2005/Atom feed");
  expect(read.entries.length).toBe(list.length);
  expect(read.entries.filter(e => !e.id || !e.title || !/^\d{4}-\d{2}-\d{2}T/.test(e.updated || "") || !(e.href || "").startsWith("https://")))
    .toEqual([]);
  // the titles a reader sees are the page's own, letter for letter
  for (const u of UPDATES) expect(read.entries.map(e => e.title)).toContain(u.title);
});

test("the atlas and events footers link to the updates page", async ({ page, baseURL }) => {
  const want = new URL("updates/", baseURL).href;
  await page.goto("./");
  await waitForApp(page);
  expect(await page.locator("footer.footer a", { hasText: "what's new" }).evaluate(a => a.href)).toBe(want);
  await page.goto("./events/");
  expect(await page.locator("footer.footer a", { hasText: "what's new" }).evaluate(a => a.href)).toBe(want);
});

test.describe("the banner, for someone who hasn't read the newest update", () => {
  test.use({ newBanner: true });
  const banner = page => page.locator("#newBanner");
  test.skip(!NEWEST, "this copy of the atlas has no updates");

  test("it names the newest update, and shows once", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    await expect(banner(page)).toBeVisible();
    await expect(page.locator("#newBannerText")).toContainText(NEWEST.title);
    await banner(page).locator(".nb-x").click();
    await expect(banner(page)).toBeHidden();
    await page.reload();
    await waitForApp(page);
    await page.waitForTimeout(400);   // the file is read after load, so give it the time to be wrong
    await expect(banner(page)).toBeHidden();
  });

  test("its link opens the updates page, and counts as reading it", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    await banner(page).locator("a").click();
    await expect(page).toHaveURL(/\/updates\/$/);
    expect(await page.evaluate(() => localStorage.getItem("toa-atlas-newbanner") >= "0")).toBe(true);
    await page.goto("./");
    await waitForApp(page);
    await page.waitForTimeout(400);
    await expect(banner(page)).toBeHidden();
  });

  test("someone who dismissed last month's banner still sees a newer update", async ({ page }) => {
    await page.addInitScript(d => { try{ localStorage.setItem("toa-atlas-newbanner", d.slice(0, 7)); }catch(e){} }, NEWEST.date);
    await page.goto("./");
    await waitForApp(page);
    await expect(page.locator("#newBannerText")).toContainText(NEWEST.title);
  });

  test("a shared shortlist link isn't interrupted", async ({ page }) => {
    await page.goto(`./?list=${DATA[0].id}`);
    await waitForApp(page);
    await page.waitForTimeout(400);
    await expect(page.locator("#newBannerText")).not.toContainText(NEWEST.title);
  });

  test("a checklist link isn't interrupted either", async ({ page }) => {
    const pathways = yaml.load(fs.readFileSync(path.join(ROOT, "data", "pathways.yml"), "utf8"), { schema: yaml.CORE_SCHEMA }) || [];
    test.skip(!pathways.length, "this copy of the atlas has no pathways");
    await page.goto(`./?checklist=${pathways[0].id}#journey`);
    await waitForApp(page);
    await expect(page.locator("#slBody .sl-step").first()).toBeVisible();
    await expect(page.locator("#newBannerText")).not.toContainText(NEWEST.title);
  });
});

test.describe("a first visit", () => {
  test.use({ firstVisit: true, newBanner: true });

  test("gets the tour, not news about what changed", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    await expect(page.locator("#tourCard")).toBeVisible({ timeout: 8000 });
    await expect(page.locator("#newBannerText")).not.toContainText("New:");
  });
});

test.describe("the tour", () => {
  // The tour draws a step 180 ms after it is asked for, title and number together. So after each
  // press this waits for the next step's own number before it reads the card again. A press on a
  // card that still shows the step before leaves the walk one step behind, and it then passes by
  // luck, takes the highlight off the step it wanted, or presses Done.
  const toStep = async (page, title) => {
    const total = await page.evaluate(() => TOUR.length);
    // Start the tour if it isn't running. Otherwise go on from the step it is showing.
    let n = await page.evaluate(() => { if(tourStep < 0) startTour(); return tourStep + 1; });
    for(; n <= total; n++){
      await expect(page.locator("#tourStep")).toHaveText(`${n} / ${total}`);
      await expect(page.locator("#tourCard")).toBeVisible();
      if((await page.locator("#tourTitle").textContent()).includes(title)) return;
      await page.locator("#tourNext").click();
    }
    throw new Error(`the tour has no step called ${title}`);
  };

  test("mentions applying, and points the Journey step at the pathways", async ({ page }) => {
    await page.goto("./#journey");
    await waitForApp(page);
    await expect(page.locator(".pw-picks")).toBeVisible();
    await toStep(page, "The Directory");
    await expect(page.locator("#tourText")).toContainText("Open to apply now");
    await expect(page.locator("#tourText")).toContainText("Closing soon");
    await toStep(page, "Founder Journey");
    await expect(page.locator(".pw-picks")).toHaveClass(/\btour-spot\b/);
  });

  // Two presses inside those 180 ms used to draw two steps. First came the step being skipped: its
  // title beside the next step's number, and an outline on its target that stayed until the next
  // press. Then came the step asked for. So the page keeps a record of the card each time it is
  // drawn. A look after both draws would find the second one's title and number, and miss the first.
  test("two presses at once draw one step", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    const titles = await page.evaluate(() => TOUR.map(s => s.title));
    await toStep(page, titles[0]);
    await page.evaluate(() => {
      const target = s => document.querySelector(s.sel) || (s.alt && document.querySelector(s.alt));
      window.tourDraws = [];
      new MutationObserver(() => tourDraws.push({
        title: document.querySelector("#tourTitle").textContent,
        step: document.querySelector("#tourStep").textContent,
        // the steps whose targets are outlined, by number
        outlined: [...document.querySelectorAll(".tour-spot")].map(el => 1 + TOUR.findIndex(s => target(s) === el)),
      })).observe(document.querySelector("#tourCard"), { childList: true, characterData: true, subtree: true });
    });
    await page.evaluate(() => { nextTourStep(); nextTourStep(); });
    await expect(page.locator("#tourTitle")).toHaveText(titles[2]);   // the newest press's step: it is drawn last
    expect(await page.evaluate(() => tourDraws), "the card, each time it was drawn after the two presses")
      .toEqual([{ title: titles[2], step: `3 / ${titles.length}`, outlined: [3] }]);
  });

  // The same wait, when the tour closes inside it. A step asked for just before Skip or Esc used to
  // draw itself afterwards: the card came back reading "0 / 5", and Esc no longer closed it.
  test("closing it right after a press keeps it closed", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    await toStep(page, await page.evaluate(() => TOUR[0].title));
    // A page's timers run in the order they fall due, so this wait ends after the step's own.
    await page.evaluate(() => { nextTourStep(); endTour(); return new Promise(done => setTimeout(done, 400)); });
    await expect(page.locator("#tourCard")).toBeHidden();
    await expect(page.locator(".tour-spot")).toHaveCount(0);
  });
});

test.describe("the tour without pathways", () => {
  test.use({ expectedHttpErrors: [/\/data\/pathways\.yml/] });

  test("the Journey step points at the stages instead", async ({ page }) => {
    await page.route("**/data/pathways.yml", route => route.fulfill({ status: 404, body: "" }));
    await page.goto("./");
    await waitForApp(page);
    await page.evaluate(() => { tourStep = 2; nextTourStep(); });
    await expect(page.locator("#tourTitle")).toHaveText("Founder Journey");
    await expect(page.locator("#stepper")).toHaveClass(/\btour-spot\b/);
  });
});

test.describe("the updates page on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("fits the screen", async ({ page }) => {
    await openUpdates(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
