/* /kpis/: how the atlas is doing. The page draws kpis/kpis.json, which the deploy builds with
   scripts/build-kpis.js and which is not in git, so these tests give it a saved run
   (tests/fixtures/kpis.json) and read their expectations from that same file. See docs/testing.md. */
const { test, expect, kpisFixture, waitForApp } = require("./helpers/atlas");

const K = kpisFixture();
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const monthName = ym => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const openKpis = async page => {
  await page.goto("./kpis/");
  await expect(page.locator("body[data-ready='1']")).toBeAttached();
};

test("the KPI page shows the run's figures in its four tiles", async ({ page }) => {
  await openKpis(page);
  const t = K.geography.towns, f = K.freshness, v = K.review;
  await expect(page.locator("#tEntries")).toHaveText(String(K.entries));
  await expect(page.locator("#tOutside")).toHaveText(`${t.all.pct}%`);
  await expect(page.locator("#tOutsideNote")).toContainText(`${t.all.outside} of ${t.all.total} entries`);
  await expect(page.locator("#tFresh")).toHaveText(`${f.pct}%`);
  await expect(page.locator("#tFreshNote")).toHaveText(`Oldest check: ${monthName(f.oldest)}`);
  await expect(page.locator("#tReview")).toHaveText(`${v.medianHours.toFixed(1)}hours`);
  await expect(page.locator("#tReviewNote")).toContainText(`${v.total} outside issues and pull requests`);
  const ends = K.monthEnds.months, last = ends[ends.length - 1], before = ends[ends.length - 2];
  await expect(page.locator("#tEntriesNote")).toHaveText(`+${last.entries - before.entries} in ${MONTHS[Number(last.month.slice(5, 7)) - 1]}`);
  await expect(page.locator("#asof")).toBeVisible();
});

test("every chart draws every row of the run", async ({ page }) => {
  await openKpis(page);
  const texts = async id => page.locator(`#${id} svg text`).allTextContents();
  // a column per month end, each with its count beyond the ring under it
  const growth = await texts("growthChart");
  for(const m of K.monthEnds.months) expect(growth, m.month).toContain(String(m.entries));
  // a bar per city or town, and a bar per need with its share and its count
  const towns = await texts("townsChart");
  for(const r of K.geography.towns.list) expect(towns, r.town).toContain(r.town);
  const needs = await texts("needsChart");
  for(const [need, n] of Object.entries(K.geography.towns.needs)){
    expect(needs).toContain(need.charAt(0).toUpperCase() + need.slice(1));
    expect(needs).toContain(`${n.pct}% · ${n.outside} of ${n.total}`);
  }
  // the forecast's month by month, and what each month's checks found
  await expect(page.locator("#freshChart svg circle")).toHaveCount(K.freshness.forecast.length + 1);
  const checks = await texts("recheckChart");
  for(const m of K.rechecks.months) expect(checks, m.month).toContain(`${m.changed} of ${m.redated}`);
  // one mark per decided outside issue or pull request, and the median
  const decided = K.review.items.filter(i => typeof i.hours === "number" && i.hours > 0).length;
  await expect(page.locator("#reviewChart svg circle:not(.hit)")).toHaveCount(decided);
  expect(await texts("reviewChart")).toContain(`Median ${K.review.medianHours.toFixed(1)} hours`);
  for(const id of ["growthChart", "townsChart", "needsChart", "freshChart", "recheckChart", "reviewChart"]){
    await expect(page.locator(`#${id} svg`)).toHaveAttribute("role", "img");
    expect((await page.locator(`#${id} svg`).getAttribute("aria-label")).length, id).toBeGreaterThan(40);
  }
});

test("the sentences say what the run says", async ({ page }) => {
  await openKpis(page);
  const ends = K.monthEnds.months, first = ends[0], last = ends[ends.length - 1];
  await expect(page.locator("#growthNote")).toContainText(`${first.entries} organizations at the end of ${monthName(first.month)}`);
  await expect(page.locator("#growthNote")).toContainText(`went from ${first.beyond} to ${last.beyond}`);
  const low = Object.entries(K.geography.towns.needs).sort((a, b) => a[1].pct - b[1].pct).slice(0, 2);
  await expect(page.locator("#needsNote")).toContainText(`${low[0][1].pct}% and ${low[1][1].pct}%`);
  await expect(page.locator("#freshNote")).toContainText(`rota of ${K.freshness.rota.batch} entries a month`);
  await expect(page.locator("#freshNote")).toContainText(`takes ${K.freshness.perMonthToHold} checks a month`);
  await expect(page.locator("#recheckNote")).toContainText(`${K.rechecks.changed} of ${K.rechecks.redated} entries`);
  await expect(page.locator("#reviewNote")).toContainText(`opened ${K.review.total} issues and pull requests`);
});

test("the suggest link opens a new-entry issue in the repository the run names", async ({ page }) => {
  await openKpis(page);
  const href = await page.locator("#suggestLink").getAttribute("href");
  const url = new URL(href);
  expect(url.origin + url.pathname).toBe(`https://github.com/${K.repo}/issues/new`);
  expect(url.searchParams.get("template")).toBe("suggest-entry.yml");
  await expect(page.locator("#suggestLink")).toHaveAttribute("target", "_blank");
});

test.describe("a run without git history or GitHub", () => {
  const partial = kpisFixture();
  for(const k of ["rechecks", "monthEnds", "review"]) partial[k] = { available: false, reason: "test" };
  test.use({ kpisFeed: partial });

  test("says so where each missing part would be, and draws the rest", async ({ page }) => {
    await openKpis(page);
    for(const id of ["growthChart", "recheckChart", "reviewChart"]){
      await expect(page.locator(`#${id} .na`), id).toBeVisible();
    }
    for(const id of ["townsChart", "needsChart", "freshChart"]){
      await expect(page.locator(`#${id} svg`), id).toBeVisible();
    }
    await expect(page.locator("#tReview")).toHaveText("—");
    await expect(page.locator("#tEntriesNote")).toHaveText("");
  });
});

test.describe("a run on the weekly rota", () => {
  // The saved run above is from before the rota went weekly (a 12-month cycle, 19 a month).
  // A run since carries the weekly pace, and the page says it in weeks.
  const weekly = kpisFixture(), f = weekly.freshness;
  f.rota = { perWeek: 15, cycle: null, batch: 65, doneThisMonth: 0, leftThisMonth: 65 };
  f.forecast = f.forecast.map(r => ({ ...r, within: f.total, pct: 100 }));
  test.use({ kpisFeed: weekly });

  test("names the pace a week and a month, and says the share holds", async ({ page }) => {
    await openKpis(page);
    await expect(page.locator("#freshNote")).toContainText("rota of 15 entries a week, about 65 a month");
    await expect(page.locator("#freshNote")).toContainText(`holds through ${monthName(f.forecast[f.forecast.length - 1].month)}`);
    await expect(page.locator("#freshChart svg")).toHaveAttribute("aria-label", /at 15 checks a week\.$/);
  });
});

test.describe("no kpis.json", () => {
  test.use({ kpisFeed: "missing", expectedHttpErrors: [/\/kpis\/kpis\.json/] });

  test("says the figures didn't load, and shows no empty tiles", async ({ page }) => {
    await page.goto("./kpis/");
    await expect(page.locator("#error")).toBeVisible();
    await expect(page.locator("#tiles")).toBeHidden();
    await expect(page.locator("#reach")).toBeHidden();
  });
});

// Every label measured on screen: none may cross another or run past its chart, and the page
// may not scroll sideways. SVG text never wraps, so a narrow window is where this would break.
for(const [width, height, theme] of [[375, 667, "dark"], [375, 667, "light"], [1024, 768, "dark"]]){
  test(`at ${width} × ${height} (${theme}), nothing runs off the side and no chart label covers another`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    if(theme === "light") await page.addInitScript(() => { try{ localStorage.setItem("toa-atlas-theme", "light"); }catch(e){} });
    await openKpis(page);
    const problems = await page.evaluate(() => {
      const out = [];
      if(document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push(`page scrolls sideways: ${document.documentElement.scrollWidth}px`);
      for(const chart of document.querySelectorAll(".chart")){
        const svg = chart.querySelector("svg");
        if(!svg) continue;
        const box = svg.getBoundingClientRect();
        const labels = [...svg.querySelectorAll("text")].map(t => ({ t: t.textContent, b: t.getBoundingClientRect() }));
        for(const l of labels) if(l.b.left < box.left - 1 || l.b.right > box.right + 1) out.push(`${chart.id}: "${l.t}" runs past the chart`);
        for(let i = 0; i < labels.length; i++) for(let j = i + 1; j < labels.length; j++){
          const a = labels[i].b, b = labels[j].b;
          if(a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${chart.id}: "${labels[i].t}" covers "${labels[j].t}"`);
        }
      }
      return out;
    });
    expect(problems).toEqual([]);
  });
}

// The Open Accelerator's palette (brand guide v1.1, p.6): each section takes one pair, its bright
// on the dark theme's Jet and its deep on the light theme's Putty.
test("each section wears one pair of The Open Accelerator's colors, in both themes", async ({ page }) => {
  const want = {
    dark: { bg: "rgb(21, 21, 21)", reach: "rgb(119, 197, 213)", freshness: "rgb(255, 198, 0)", response: "rgb(255, 106, 57)" },
    light: { bg: "rgb(247, 245, 243)", reach: "rgb(0, 87, 97)", freshness: "rgb(153, 90, 30)", response: "rgb(122, 31, 0)" },
  };
  await openKpis(page);
  for(const theme of ["dark", "light"]){
    if(theme === "light") await page.locator("button.theme").click();
    const got = await page.evaluate(() => ({
      bg: getComputedStyle(document.body).backgroundColor,
      ...Object.fromEntries(["reach", "freshness", "response"].map(id => [id,
        getComputedStyle(document.querySelector(`#${id} .eyebrow`)).color])),
    }));
    expect(got, theme).toEqual(want[theme]);
  }
});

test("the atlas and events footers link to the KPI page", async ({ page, baseURL }) => {
  // The events page copies the atlas footer, one folder down, so its link is rewritten by
  // scripts/build-events-page.js. Both must land on the same page.
  const want = new URL("kpis/", baseURL).href;
  await page.goto("./");
  await waitForApp(page);
  expect(await page.locator("footer.footer a", { hasText: "how the atlas is doing" }).evaluate(a => a.href)).toBe(want);
  await page.goto("./events/");
  expect(await page.locator("footer.footer a", { hasText: "how the atlas is doing" }).evaluate(a => a.href)).toBe(want);
});
