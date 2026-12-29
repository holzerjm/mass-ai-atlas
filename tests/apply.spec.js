/* Deadlines and apply links (see docs/testing.md). Real deadlines change with the calendar, so each
   test sets the entry it needs in the page rather than relying on one. */
const { test, expect, DATA, waitForApp } = require("./helpers/atlas");

const [first, second] = DATA.filter(d => d.cat === "accel").map(d => d.id);
const [fund, otherFund] = DATA.filter(d => d.cat === "vc").map(d => d.id);
const APPLY = "https://example.org/apply";

// Give an entry these application fields and no others, then open its drawer.
const openWith = async (page, fields, id = first) => {
  await page.goto("./");
  await waitForApp(page);
  await page.evaluate(([id, fields]) => {
    for(const k of ["applyBy", "applyNote", "applyUrl"]) delete byId[id][k];
    Object.assign(byId[id], fields);
    openDrawer(id);
  }, [id, fields]);
};
const action = (page, text) => page.locator("#drBody .dr-actions a", { hasText: text });

test("an open application gets an Apply button, and the website steps back", async ({ page }) => {
  await openWith(page, { applyBy: "rolling", applyUrl: APPLY });
  await expect(page.locator("#drBody .dr-apply")).toContainText("Applications open — rolling");
  await expect(action(page, "Apply")).toHaveAttribute("href", APPLY);
  await expect(action(page, "Apply")).toHaveClass(/btn-pri/);
  await expect(action(page, "Apply")).toHaveAttribute("rel", "noopener");
  await expect(action(page, "Visit website")).toHaveClass(/btn-sec/);
});

test("with no application page, the website stays the main button", async ({ page }) => {
  await openWith(page, { applyBy: "rolling" });
  await expect(action(page, "Apply")).toHaveCount(0);
  await expect(action(page, "Visit website")).toHaveClass(/btn-pri/);
});

// Until 2026-12 these buttons were at the panel's foot, under the tags and the connections. On a
// phone, Apply was off the screen on 25 of the 26 panels that had it. The smallest phone gets the
// panels as they are; the others get them all with the longest application line there can be.
for(const [width, height] of [[390, 844], [360, 640], [1280, 720]])
  test(`every panel shows its Apply and website buttons without scrolling, at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("./");
    await waitForApp(page);
    const hidden = await page.evaluate(([fields, long]) => DATA.filter(d => {
      if(long) Object.assign(d, fields);
      openDrawer(d.id);
      const links = [...document.querySelectorAll("#drBody .dr-actions a")];
      return links.length !== (applyOpen(d) && d.applyUrl ? 2 : 1) || links.some(a => a.getBoundingClientRect().bottom > innerHeight);
    }).map(d => d.id), [{ applyBy: "2099-09-30", applyNote: "A note of the longest length allowed: 40", applyUrl: APPLY }, height > 640]);
    expect(hidden).toEqual([]);
  });

// A panel kept the last one's scroll position, so the next one opened part-way down, past its buttons.
test("a panel opens at its top, and saving from it leaves it where it was", async ({ page }) => {
  await page.goto("./");
  await waitForApp(page);
  const at = () => page.evaluate(() => document.getElementById("drBody").scrollTop);
  const open = id => page.evaluate(id => openDrawer(id), id);
  await page.setViewportSize({ width: 390, height: 500 });
  await open(first);
  await page.evaluate(() => { document.getElementById("drBody").scrollTop = 150; });
  await page.evaluate(id => { toggleStar(id); openDrawer(id); }, first);   // what ☆ Save does
  expect(await at()).toBe(150);
  await open(second);   // as from "Connected to"
  expect(await at()).toBe(0);
  await page.evaluate(() => { document.getElementById("drBody").scrollTop = 150; });
  await page.locator("#drClose").click();
  await open(second);
  expect(await at()).toBe(0);
});

// Tab goes through a panel as it reads: out of ✕ and on to its main buttons.
test("Tab reaches Apply first, then the website, Save and Copy link", async ({ page }) => {
  await openWith(page, { applyBy: "rolling", applyUrl: APPLY });
  await expect(page.locator("#drClose")).toBeFocused();
  for(const name of [/^Apply/, /^Visit website/, /Save$/, /Copy link$/]){
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toHaveText(name);
  }
});

// A closed program still tells a founder when to come back, but it isn't open.
test("a closed program says when to come back, and offers no Apply button", async ({ page }) => {
  await openWith(page, { applyNote: "Opens each March", applyUrl: APPLY });
  await expect(page.locator("#drBody .dr-closed")).toContainText("Applications closed · Opens each March");
  await expect(page.locator("#drBody .dr-closed a")).toHaveAttribute("href", APPLY);
  await expect(action(page, "Apply")).toHaveCount(0);
  expect(await page.evaluate(id => applyOpen(byId[id]), first)).toBe(false);
});

// A pitch page is a way in, not an application, so it must not read as one.
test("a funder's pitch page says it takes pitches, and offers no Apply button", async ({ page }) => {
  await openWith(page, { applyUrl: APPLY }, fund);
  await expect(page.locator("#drBody .dr-pitch")).toContainText("Takes pitches");
  await expect(page.locator("#drBody .dr-pitch a")).toHaveAttribute("href", APPLY);
  await expect(page.locator("#drBody .dr-pitch a")).toHaveAttribute("rel", "noopener");
  await expect(page.locator("#drBody .dr-apply")).toHaveCount(1);
  await expect(action(page, "Apply")).toHaveCount(0);
  await expect(action(page, "Visit website")).toHaveClass(/btn-pri/);
  expect(await page.evaluate(id => applyOpen(byId[id]), fund)).toBe(false);
});

test("a funder with a real application is open, not just taking pitches", async ({ page }) => {
  await openWith(page, { applyBy: "rolling", applyUrl: APPLY }, fund);
  await expect(page.locator("#drBody .dr-apply")).toContainText("Applications open — rolling");
  await expect(page.locator("#drBody .dr-pitch")).toHaveCount(0);
  await expect(action(page, "Apply")).toHaveAttribute("href", APPLY);
});

test("only a funder takes pitches: anywhere else, a link alone shows nothing", async ({ page }) => {
  await openWith(page, { applyUrl: APPLY });
  await expect(page.locator("#drBody .dr-apply")).toHaveCount(0);
  await expect(action(page, "Apply")).toHaveCount(0);
});

test("the Open filter leaves out a funder that only takes pitches", async ({ page }) => {
  await page.goto("./?open=1#directory");
  await waitForApp(page);
  await page.evaluate(([id, url]) => {
    for(const k of ["applyBy", "applyNote", "applyUrl"]) delete byId[id][k];
    byId[id].applyUrl = url;
    renderCards();
  }, [fund, APPLY]);
  await expect(page.locator("#cards .card-open").first()).toBeVisible();
  const names = await page.locator("#cards .card-open").allTextContents();
  expect(names.map(n => n.trim())).not.toContain(DATA.find(d => d.id === fund).name);
});

test("Compare links a funder's pitch page in the Applications row", async ({ page }) => {
  await page.goto("./#directory");
  await waitForApp(page);
  await page.evaluate(([a, b, url]) => {
    for(const id of [a, b]) for(const k of ["applyBy", "applyNote", "applyUrl"]) delete byId[id][k];
    byId[a].applyUrl = url;
    toggleCompare(a); toggleCompare(b); openCompare();
  }, [fund, otherFund, APPLY]);
  const row = page.locator("#cmpBody tr", { hasText: "Applications" });
  await expect(row).toContainText("Takes pitches");
  await expect(row.locator("a")).toHaveAttribute("href", APPLY);
  await expect(row.locator("a")).toHaveText("How to pitch ↗");
});

// The note beside a date describes that deadline, so it must not outlive it.
test("a deadline that has passed shows nothing", async ({ page }) => {
  await openWith(page, { applyBy: "2020-01-01", applyNote: "Spring class", applyUrl: APPLY });
  await expect(page.locator("#drBody .dr-apply")).toHaveCount(0);
  await expect(action(page, "Apply")).toHaveCount(0);
});

// A deadline's last day ends at midnight in Massachusetts, wherever the visitor sits. The page took
// the date from UTC until 2026-11, and UTC turns over at 7 PM in Boston (8 PM in summer), so a
// deadline stopped showing five hours before its day was out. The clock is set here, and the
// browser's own time zone too, so this holds at any hour and on any machine.
test.describe("a deadline's last day", () => {
  for(const [when, now, zone, lastDay, says, dayBefore] of [
    ["on a winter evening in Boston", "2026-11-19T01:30:00Z", "America/New_York", "2026-11-18", "November 18, 2026", "2026-11-17"],   // 8:30 PM EST
    ["on a summer evening in Boston", "2026-07-02T03:30:00Z", "America/New_York", "2026-07-01", "July 1, 2026", "2026-06-30"],        // 11:30 PM EDT
    ["read in Tokyo that same evening", "2026-11-19T01:30:00Z", "Asia/Tokyo", "2026-11-18", "November 18, 2026", "2026-11-17"],       // 10:30 AM on the 19th there
  ]) test.describe(when, () => {
    test.use({ timezoneId: zone });
    test("still shows, and the day before it doesn't", async ({ page }) => {
      await page.clock.setFixedTime(new Date(now));
      await openWith(page, { applyBy: lastDay, applyUrl: APPLY });
      await expect(page.locator("#drBody .dr-apply")).toContainText(`Applications open — apply by ${says}`);
      await expect(action(page, "Apply")).toHaveAttribute("href", APPLY);
      await page.evaluate(([id, day]) => { byId[id].applyBy = day; openDrawer(id); }, [first, dayBefore]);
      await expect(page.locator("#drBody .dr-apply")).toHaveCount(0);
    });
  });
  for(const [where, zone] of [["in Boston", "America/New_York"], ["read in Honolulu, where it is still that day", "Pacific/Honolulu"]])
    test.describe(`after midnight in Massachusetts, ${where}`, () => {
      test.use({ timezoneId: zone });
      test("is over", async ({ page }) => {
        await page.clock.setFixedTime(new Date("2026-11-19T05:30:00Z"));      // 12:30 AM EST on Nov. 19
        await openWith(page, { applyBy: "2026-11-18", applyUrl: APPLY });
        await expect(page.locator("#drBody .dr-apply")).toHaveCount(0);
        await page.evaluate(id => { byId[id].applyBy = "2026-11-19"; openDrawer(id); }, first);
        await expect(page.locator("#drBody .dr-apply")).toContainText("apply by November 19, 2026");
      });
    });
});

// An expired date means the entry needs updating, not that the funder takes pitches.
test("a funder's deadline that has passed doesn't turn into a pitch", async ({ page }) => {
  await openWith(page, { applyBy: "2020-01-01", applyUrl: APPLY }, fund);
  await expect(page.locator("#drBody .dr-apply")).toHaveCount(0);
});

test("Closing soon lists the nearest date first, then rolling", async ({ page }) => {
  await page.goto("./#directory");
  await waitForApp(page);
  const [rolling] = DATA.filter(d => d.cat === "vc").map(d => d.id);
  await page.evaluate(([later, sooner, rolling]) => {
    DATA.forEach(d => delete d.applyBy);
    byId[later].applyBy = "2099-06-01";
    byId[sooner].applyBy = "2099-01-01";
    byId[rolling].applyBy = "rolling";
  }, [first, second, rolling]);
  await page.locator("#dirSort").selectOption("deadline");
  await expect(page).toHaveURL(/[?&]sort=deadline/);
  const names = await page.locator("#cards .card-open").evaluateAll(els => els.slice(0, 3).map(e => e.textContent.trim()));
  expect(names).toEqual([second, first, rolling].map(id => DATA.find(d => d.id === id).name));
});
