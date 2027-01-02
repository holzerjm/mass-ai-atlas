/* The Founder Journey's pathways, from data/pathways.yml. These tests read the same file, so
   changing a pathway never means changing a test. See docs/testing.md. */
const { test, expect, ROOT, ATLAS, DATA, byId, waitForApp } = require("./helpers/atlas");
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const PATHS = yaml.load(fs.readFileSync(path.join(ROOT, "data", "pathways.yml"), "utf8"),
  { schema: yaml.CORE_SCHEMA }) || [];
const stageOf = p => PATHS.filter(x => x.stage === p.stage);
const step = (page, n) => page.locator(`#stepper .step[data-n="${n}"]`);
const pick = (page, id) => page.locator(`.pw-pick[data-pathway="${id}"]`);
async function openJourney(page, url = "./#journey", how){
  await page.goto(url, how);
  await waitForApp(page);
  await expect(page.locator(".pw-pick").first()).toBeVisible();
}
// A pathway the test writes itself, drawn the way the page draws one from the file.
const drawPathway = (page, steps) => page.evaluate(steps => {
  PATHWAYS = [{ id: "test", stage: 1, title: "A test", lead: "The order.", steps }];
  jrStage = 1; jrPathway = ""; renderStepper(); renderJourney();
}, steps);

test.describe("pathways", () => {
  test.skip(!PATHS.length, "this copy of the atlas has no pathways");

  test("every pathway shows its steps in order, with each organization's own reason", async ({ page }) => {
    await openJourney(page);
    for(const s of ATLAS.STAGES){
      const here = PATHS.filter(p => p.stage === s.n);
      await step(page, s.n).click();
      await expect(page.locator(".pw-pick")).toHaveCount(here.length);
      if(!here.length) continue;
      await expect(page.locator(".pw-pick").first()).toHaveAttribute("aria-pressed", "true");
      for(const p of here){
        await pick(page, p.id).click();
        await expect(page.locator(".pw-lead")).toHaveText(p.lead);
        await expect(page.locator(".pw-step h5")).toHaveText(p.steps.map(x => x.do));
        await expect(page.locator(".pw-why")).toHaveText(p.steps.map(x => x.why));
        const ids = p.steps.flatMap(x => x.entries || []);
        await expect(page.locator(".pw-org")).toHaveCount(ids.length);
        expect((await page.locator(".pw-org p").allTextContents()).sort())
          .toEqual(ids.map(id => byId[id].why || byId[id].desc).sort());
        expect((await page.locator(".pw-move").allTextContents()).sort(), `${p.id}: first moves`)
          .toEqual(ids.filter(id => byId[id].firstMove).map(id => `First move: ${byId[id].firstMove}`).sort());
        await expect(page.locator(".pw-more")).toHaveCount(p.steps.filter(x => x.more).length);
      }
    }
  });

  // A step says what kind of option this is. What to do at one organization is that
  // organization's own way in, so it comes from the entry, under the entry's reason. The entries
  // here get known lines, so writing or removing a real one can't change this test.
  test("an organization in a step shows its first move under its reason, where its entry has one", async ({ page }) => {
    await openJourney(page);
    const [a, b] = DATA.filter(d => d.why).slice(0, 2).map(d => d.id);
    await page.evaluate(([a, b]) => {
      byId[a].firstMove = "Register for the next open night & bring a demo."; delete byId[b].firstMove;
    }, [a, b]);
    await drawPathway(page, [{ do: "A step", why: "Why", entries: [a, b] }]);
    const org = id => page.locator(".pw-org").filter({ has: page.getByRole("button", { name: byId[id].name, exact: true }) });
    await expect(org(a).locator(".pw-move")).toHaveText("First move: Register for the next open night & bring a demo.");
    await expect(org(a).locator("p + .pw-move")).toHaveCount(1);
    await expect(org(a).locator("p")).toHaveText(byId[a].why);
    await expect(org(b).locator(".pw-move")).toHaveCount(0);
  });

  // The order inside a step is never a judgment. Real entries get known statuses here, so a
  // deadline passing can't change this test.
  test("a step lists its organizations by closing date, then by name", async ({ page }) => {
    await openJourney(page);
    const [a, b, c, d, e, f] = [...DATA].sort((x, y) => x.name.localeCompare(y.name)).map(x => x.id);
    await page.evaluate(([a, b, c, d, e, f]) => {
      for(const id of [a, b, c, d, e, f]) for(const k of ["applyFrom", "applyBy", "applyNote"]) delete byId[id][k];
      byId[e].applyBy = "2099-01-01"; byId[d].applyBy = "2099-06-01"; byId[c].applyBy = "rolling";
      Object.assign(byId[f], { applyFrom: "2098-01-04", applyBy: "2098-01-14", applyNote: "Spring cohort" });
    }, [a, b, c, d, e, f]);
    await drawPathway(page, [{ do: "A step", why: "Why", entries: [a, b, c, d, e, f] }]);
    // what opens later comes after what is open, and before those with nothing to say
    await expect(page.locator(".pw-name")).toHaveText([e, d, c, f, a, b].map(id => byId[id].name));
    await expect(page.locator(".pw-org").nth(3).locator(".pw-status.opens")).toHaveText("📅 Opens January 4, 2098 · apply by January 14, 2098 · Spring cohort");
    await expect(page.locator(".pw-org").nth(0).locator(".pw-status")).toContainText("Apply by January 1, 2099");
    await expect(page.locator(".pw-org").nth(2).locator(".pw-status")).toContainText("Open");
  });

  test("a closed program says so in a step, with its note", async ({ page }) => {
    await openJourney(page);
    const id = DATA[0].id;
    await page.evaluate(id => { delete byId[id].applyFrom; delete byId[id].applyBy; byId[id].applyNote = "Next round in spring"; }, id);
    await drawPathway(page, [{ do: "A step", why: "Why", entries: [id] }]);
    await expect(page.locator(".pw-status.closed")).toHaveText("⏸ Closed · Next round in spring");
  });

  test("a funder that takes pitches says so in a step", async ({ page }) => {
    await openJourney(page);
    const id = DATA.find(d => d.cat === "vc").id;
    await page.evaluate(id => {
      delete byId[id].applyFrom; delete byId[id].applyBy; delete byId[id].applyNote;
      byId[id].applyUrl = "https://example.org/pitch";
    }, id);
    await drawPathway(page, [{ do: "A step", why: "Why", entries: [id] }]);
    await expect(page.locator(".pw-status.pitch")).toHaveText("📨 Takes pitches");
  });

  test("a chosen pathway goes into the link, and the link brings it back", async ({ page }) => {
    const p = PATHS.find(x => stageOf(x)[0] !== x);
    test.skip(!p, "no stage has a second pathway to choose");
    const other = ATLAS.STAGES.find(s => s.n !== p.stage);
    await openJourney(page);
    await step(page, p.stage).click();
    await pick(page, p.id).click();
    await expect(page).toHaveURL(new RegExp(`[?&]pathway=${p.id}(&|#)`));
    await page.reload();
    await waitForApp(page);
    await expect(pick(page, p.id)).toHaveAttribute("aria-pressed", "true");
    await expect(step(page, p.stage)).toHaveAttribute("aria-pressed", "true");
    // a new stage starts at its first pathway, so the link lets go of the old one
    await step(page, other.n).click();
    await expect(page).not.toHaveURL(/pathway=/);
    await page.goto(`./?pathway=${p.id}#journey`);
    await expect(pick(page, p.id)).toHaveAttribute("aria-pressed", "true");
    await page.locator('.tab[data-view="directory"]').click();
    await expect(page).not.toHaveURL(/pathway=/);
  });

  // The pathways start more than a screen down on a phone or a laptop, so a link that leaves the
  // page at its top shows nothing of the pathway there.
  const below = page => page.locator("#pwAsk").evaluate(el =>   // the question above the choices, under the tabs
    Math.round(el.getBoundingClientRect().top - document.querySelector(".nav").getBoundingClientRect().bottom));
  // 12 px, give or take the one that rounding can add when the browser moves the page by itself
  const UNDER_TABS = /^1[123]$/, gap = async page => String(await below(page));
  const clear = (page, loc) => loc.evaluate(el => {   // all of it on screen, and none of it under the tabs
    const box = el.getBoundingClientRect(), nav = document.querySelector(".nav").getBoundingClientRect();
    return box.top >= nav.bottom && box.bottom <= innerHeight;
  });
  // The fonts change the height of the heading above, so the place to check is where the page ends up.
  const settled = async page => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(300); };
  for(const [what, width, height] of [["a phone", 390, 664], ["a phone on its side", 844, 390], ["a laptop", 1280, 720], ["a big screen", 1920, 1080]]){
    test(`a link to a pathway opens at it, clear of the tabs, on ${what}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for(const p of [PATHS[0], PATHS.find(x => stageOf(x)[0] !== x) || PATHS.at(-1)]){
        await openJourney(page, `./?pathway=${p.id}#journey`);
        await settled(page);
        // just under the tabs. On a big screen the question is in sight from the top of the page too.
        expect(await gap(page), `${p.id}: the question above the choices`).toMatch(UNDER_TABS);
        expect(await clear(page, pick(page, p.id)), `${p.id}: its button`).toBe(true);
        await page.goto("about:blank");   // so the next address is a visit, not a change of this one's end
      }
    });
  }

  async function holdFonts(page){
    const fonts = { asked: 0 }, held = new Promise(r => { fonts.go = r; });
    await page.route(/fonts\.gstatic\.com/, async route => { fonts.asked++; await held; await route.continue(); });
    return fonts;
  }
  // Some browsers don't keep the reader's place when something above it changes height, so one test
  // turns that off. The fonts come once the page has moved, which is when it matters.
  for(const anchoring of ["auto", "none"]){
    test(`a link to a pathway is still at it once the fonts are in, with overflow-anchor: ${anchoring}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 664 });
      const fonts = await holdFonts(page);
      await page.addInitScript(a => addEventListener("DOMContentLoaded", () =>
        document.documentElement.style.setProperty("overflow-anchor", a)), anchoring);
      // not the load event, which waits for the fonts
      await openJourney(page, `./?pathway=${PATHS[0].id}#journey`, { waitUntil: "domcontentloaded" });
      await expect.poll(() => gap(page)).toMatch(UNDER_TABS);
      test.skip(!fonts.asked, "the page asked for no font, or Google Fonts can't be reached");
      fonts.go();
      await settled(page);
      expect(await gap(page), "below the tabs").toMatch(UNDER_TABS);
    });
  }

  test("once the fonts are in, the page leaves a reader who has moved on where they are", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    const fonts = await holdFonts(page);
    await page.addInitScript(() => addEventListener("DOMContentLoaded", () =>
      document.documentElement.style.setProperty("overflow-anchor", "none")));
    await openJourney(page, `./?pathway=${PATHS[0].id}#journey`, { waitUntil: "domcontentloaded" });
    await expect.poll(() => gap(page)).toMatch(UNDER_TABS);
    test.skip(!fonts.asked, "the page asked for no font, or Google Fonts can't be reached");
    await page.evaluate(() => window.scrollTo({ top: 1500, behavior: "instant" }));
    fonts.go();
    await settled(page);
    expect(await page.evaluate(() => Math.round(scrollY))).toBe(1500);
  });

  test("a link to a pathway leaves the page alone on a reload, on Back, and once the reader has scrolled", async ({ page, browserName }) => {
    const y = () => page.evaluate(() => Math.round(scrollY));
    const top = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const link = `./?pathway=${PATHS[0].id}#journey`;
    await openJourney(page, link);
    await expect.poll(y).toBeGreaterThan(200);
    if(browserName === "chromium"){   // WebKit often brings back an older place by itself: see back.spec.js
      await top();
      await page.reload();
      await waitForApp(page);
      await expect(pick(page, PATHS[0].id)).toBeVisible();
      await page.waitForTimeout(300);
      expect(await y(), "after a reload at the top").toBe(0);
      await page.goto("./credits/");
      await page.goBack();
      await waitForApp(page);
      await expect(pick(page, PATHS[0].id)).toBeVisible();
      await page.waitForTimeout(300);
      expect(await y(), "after Back to the top").toBe(0);
    }

    // the file is slow, and the reader has started down the page by themselves
    let go;
    const held = new Promise(r => { go = r; });
    await page.route("**/data/pathways.yml", async route => { await held; await route.continue(); });
    await page.goto("about:blank");
    await page.goto(link);
    await waitForApp(page);
    await page.evaluate(() => window.scrollTo({ top: 120, behavior: "instant" }));
    go();
    await expect(pick(page, PATHS[0].id)).toBeVisible();
    await page.waitForTimeout(300);
    expect(await y(), "after the reader has scrolled").toBe(120);
  });

  test("the Journey opens at its top when the link names no pathway, or one that's gone", async ({ page }) => {
    for(const url of ["./#journey", "./?pathway=no-such-route#journey"]){
      await page.goto(url);   // not openJourney(): the first stage of a copy can have no pathway
      await waitForApp(page);
      await page.waitForFunction(() => PATHWAYS.length > 0);
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => scrollY), url).toBe(0);
      await page.goto("about:blank");
    }
  });

  test("a link to a pathway that doesn't exist opens the Journey as usual", async ({ page }) => {
    await openJourney(page, "./?pathway=no-such-route#journey");
    await expect(step(page, ATLAS.STAGES[0].n)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".pw-pick").first()).toHaveAttribute("aria-pressed", "true");
  });

  test("a pathway can be chosen by keyboard, and the focus stays on it", async ({ page }) => {
    await openJourney(page);
    const picks = page.locator(".pw-pick");
    test.skip(await picks.count() < 2, "the first stage has one pathway");
    await picks.nth(0).focus();
    await page.keyboard.press("Tab");
    await expect(picks.nth(1)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(picks.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(picks.nth(0)).toHaveAttribute("aria-pressed", "false");
    await expect(picks.nth(1)).toBeFocused();
  });

  test("an organization in a step opens its drawer, and closing it puts the focus back", async ({ page }) => {
    await openJourney(page);
    const name = page.locator(".pw-name").first(), text = (await name.textContent()).trim();
    await name.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
    await expect(page.locator("#drName")).toHaveText(text);
    await page.keyboard.press("Escape");
    await expect(page.locator("#drawer")).not.toHaveClass(/\bopen\b/);
    await expect(name).toBeFocused();
  });

  test("a step's Directory link lands on as many organizations as it says", async ({ page }) => {
    const p = PATHS.find(x => x.steps.some(s => s.more));
    test.skip(!p, "no step links to the Directory");
    await openJourney(page, `./?pathway=${p.id}#journey`);
    const link = page.locator(".pw-more").first();
    const count = +(await link.textContent()).match(/\d+/)[0];
    await link.click();
    await expect(page).toHaveURL(/#directory$/);
    await waitForApp(page);
    await expect(page.locator("#view-directory .card")).toHaveCount(count);
  });

  // validate.js stops a build on an unknown id. This is the page's own guard, for a copy of
  // the atlas that removed an entry without running it: a name can't reach the page unless
  // it resolves to an entry, and a step left with nothing goes.
  test("an entry that doesn't exist never shows, and a step left empty goes", async ({ page }) => {
    await openJourney(page);
    await drawPathway(page, [
      { do: "Keeps its one real entry", why: "Why", entries: [DATA[0].id, "gone"] },
      { do: "Has nothing left", why: "Why", entries: ["gone-too"] },
      { do: "Links to the Directory", why: "Why", more: { cat: DATA[0].cat } },
    ]);
    await expect(page.locator(".pw-step h5")).toHaveText(["Keeps its one real entry", "Links to the Directory"]);
    await expect(page.locator(".pw-org")).toHaveCount(1);
  });

  test("the whole list still follows the pathways", async ({ page }) => {
    await openJourney(page);
    const s = ATLAS.STAGES[0], n = DATA.filter(d => (d.stages || []).includes(s.n)).length;
    await expect(page.locator(".jr-all")).toHaveText(`All ${n} organizations at this stage`);
    await expect(page.locator("#jrPanel .chip")).toHaveCount(n);
  });
});

// The file adds to the Journey and nothing depends on it. deploy.yml sends the page before
// data/, so a visitor can load a new page a moment before its file arrives.
// A pathway says what kind of thing to do at each step. As a checklist it is something to work
// through and print: the same steps and organizations, each with its first move and whether it
// is taking applications. It opens in the shortlist's dialog, and its link names the pathway.
test.describe("a pathway as a checklist", () => {
  test.skip(!PATHS.length, "this copy of the atlas has no pathways");
  const rows = page => page.locator("#slBody .sl-row:not(.sl-more)");
  const close = page => page.locator("#shortlistModal .modal-head .sl-x").click();
  const show = (page, p) => page.evaluate(p => { jrStage = p.stage; jrPathway = p.id; renderStepper(); renderJourney(); }, { stage: p.stage, id: p.id });

  test("every pathway opens as a checklist, with its steps and organizations in the Journey's order", async ({ page }) => {
    await openJourney(page);
    for(const p of PATHS){
      await show(page, p);
      const steps = await page.locator(".pw-step h5").allTextContents();
      const names = await page.locator(".pw-name").allTextContents();
      await page.locator(".pw-check").click();
      await expect(page.locator("#slTitle")).toHaveText(p.title);
      await expect(page.locator("#slBody .sl-lead")).toHaveText(p.lead);
      await expect(page.locator("#slBody .sl-step")).toHaveText(steps.map((s, i) => `${i + 1}. ${s}`));
      await expect(rows(page).locator(".sl-main > a b")).toHaveText(names);
      await expect(page.locator("#slBody .sl-more")).toHaveCount(p.steps.filter(s => s.more).length);
      await close(page);
      await expect(page.locator("#shortlistModal")).toBeHidden();
    }
  });

  // Real entries get known values here, so a deadline passing or a line being rewritten can't
  // change this test.
  test("a checklist row says whether applications are open, and gives the first move", async ({ page }) => {
    await openJourney(page);
    const [a, b, c] = [...DATA].sort((x, y) => x.name.localeCompare(y.name)).map(x => x.id);
    await page.evaluate(([a, b, c]) => {
      for(const id of [a, b, c]){ for(const k of ["applyFrom", "applyBy", "applyNote", "applyUrl", "firstMove"]) delete byId[id][k]; }
      byId[a].applyBy = "2099-01-01"; byId[a].applyNote = "Spring cohort"; byId[a].firstMove = "Register for the next open night.";
      byId[b].applyNote = "Reopens in spring";
    }, [a, b, c]);
    await drawPathway(page, [{ do: "A step", why: "Why", entries: [a, b, c] }]);
    await page.locator(".pw-check").click();
    const row = id => page.locator("#slBody .sl-row").filter({ has: page.getByRole("link", { name: byId[id].name, exact: true }) });
    await expect(row(a).locator(".sl-status")).toHaveText("⏳ Apply by January 1, 2099 · Spring cohort");
    await expect(row(a).locator(".sl-move")).toHaveText("First move: Register for the next open night.");
    await expect(row(b).locator(".sl-status")).toHaveText("⏸ Closed · Reopens in spring");
    await expect(row(b).locator(".sl-status")).toHaveClass(/\bclosed\b/);
    await expect(row(c).locator(".sl-status, .sl-move")).toHaveCount(0);
  });

  test("a step that points to the Directory is a row of the checklist, with the step's own link", async ({ page }) => {
    const p = PATHS.find(x => x.steps.some(s => s.more));
    test.skip(!p, "no pathway has a step that points to the Directory");
    await openJourney(page, `./?pathway=${p.id}#journey`);
    const hrefs = await page.locator(".pw-step .pw-more").evaluateAll(as => as.map(a => a.getAttribute("href")));
    await page.locator(".pw-check").click();
    expect(await page.locator("#slBody .sl-more a").evaluateAll(as => as.map(a => a.getAttribute("href")))).toEqual(hrefs);
    await expect(page.locator("#slBody .sl-more a").first()).toHaveText(/^See all \d+ in the Directory →$/);
  });

  test("Save all puts the checklist's organizations in the shortlist, and the checklist stays", async ({ page }) => {
    const p = PATHS[0], ids = p.steps.flatMap(s => s.entries || []);
    await openJourney(page, `./?pathway=${p.id}#journey`);
    await page.locator(".pw-check").click();
    await expect(page.locator("#slAdopt")).toHaveText("★ Save all to my shortlist");
    // opening a checklist saves nothing: the organizations are the pathway's until someone asks
    expect(await page.evaluate(() => localStorage.getItem("toa-atlas-stars"))).toBeNull();
    await page.locator("#slAdopt").click();
    await expect(page.locator("#slAdopt")).toHaveText("★ Saved to my shortlist");
    await expect(page.locator("#slTitle")).toHaveText(p.title);
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem("toa-atlas-stars"))).sort()).toEqual([...ids].sort());
    await expect(page.locator("#starCount")).toHaveText(String(ids.length));
  });

  // The link names the pathway and not its organizations, so it stays right when the pathway
  // changes. Like an open entry, an open checklist is in the address, and leaves it when closed.
  // The share button copies the pathway's own page, which tests/share-pages.spec.js follows.
  test("a checklist's link names its pathway, opens over that pathway, and leaves the address when closed", async ({ page, baseURL }) => {
    const p = PATHS[PATHS.length - 1];
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: t => { window.__copied = t; return Promise.resolve(); } } });
    });
    const link = new URL(`./?checklist=${p.id}#journey`, baseURL).href;
    await page.goto(link);
    await waitForApp(page);
    await expect(page.locator("#shortlistModal")).toBeVisible();
    await expect(page.locator("#slTitle")).toHaveText(p.title);
    await expect(pick(page, p.id)).toHaveAttribute("aria-pressed", "true");
    expect(new URL(page.url()).searchParams.get("checklist")).toBe(p.id);
    // the live site is in a folder, /ecosystem/, and these tests serve the atlas without one
    expect(await page.evaluate(async () => {
      const here = location.href;
      history.replaceState(history.state, "", "/ecosystem/" + location.search);
      document.querySelector("#slShare").click();
      history.replaceState(history.state, "", here);
      return new URL(window.__copied).pathname;
    })).toBe(`/ecosystem/e/pathways/${p.id}/`);
    await page.locator("#slShare").click();
    expect(await page.evaluate(() => window.__copied)).toBe(new URL(`./e/pathways/${p.id}/#checklist`, baseURL).href);
    await close(page);
    await expect(page.locator("#shortlistModal")).toBeHidden();
    expect(new URL(page.url()).searchParams.get("checklist")).toBeNull();
    expect(new URL(page.url()).searchParams.get("pathway")).toBe(p.id);
    await page.reload();
    await waitForApp(page);
    await page.waitForTimeout(800);   // a checklist link opens 500 ms after the pathways load
    await expect(page.locator("#shortlistModal")).toBeHidden();
  });

  test("the button puts the checklist in the address, so a reload brings it back", async ({ page }) => {
    const p = PATHS[0];
    await openJourney(page, `./?pathway=${p.id}#journey`);
    await page.locator(".pw-check").click();
    expect(new URL(page.url()).searchParams.get("checklist")).toBe(p.id);
    await page.reload();
    await waitForApp(page);
    await expect(page.locator("#shortlistModal")).toBeVisible();
    await expect(page.locator("#slTitle")).toHaveText(p.title);
  });

  test("an unknown ?checklist= opens nothing and leaves the address clean", async ({ page }) => {
    await page.goto("./?checklist=no-such-pathway#journey");
    await waitForApp(page);
    await expect(page.locator(".pw-pick").first()).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.locator("#shortlistModal")).toBeHidden();
    expect(new URL(page.url()).searchParams.get("checklist")).toBeNull();
  });

  test("printed, a checklist keeps its steps, has a box beside each row, and says where it came from", async ({ page, baseURL }) => {
    const p = PATHS[0];
    await openJourney(page, `./?pathway=${p.id}#journey`);
    await page.locator(".pw-check").click();
    await expect(page.locator("#slBody .sl-source")).toBeHidden();
    await page.emulateMedia({ media: "print" });
    await expect(page.locator("#slBody .sl-step").first()).toBeVisible();
    await expect(page.locator("#slBody .sl-source")).toBeVisible();
    await expect(page.locator("#slBody .sl-source")).toHaveText(`From the Mass AI Atlas: ${new URL(`./?checklist=${p.id}#journey`, baseURL).href}`);
    await expect(page.locator("#shortlistModal .modal-actions")).toBeHidden();
    expect(await rows(page).first().evaluate(el => getComputedStyle(el, "::before").content)).toContain("☐");
  });
});

test.describe("without data/pathways.yml", () => {
  test.use({ expectedHttpErrors: [/\/data\/pathways\.yml/] });

  test("the Journey shows its stages as it always did", async ({ page }) => {
    await page.route("**/data/pathways.yml", route => route.fulfill({ status: 404, body: "" }));
    await page.goto("./#journey");
    await waitForApp(page);
    await expect(page.locator("#jrPanel .jr-tip").first()).toBeVisible();
    await expect(page.locator(".pw")).toHaveCount(0);
    await step(page, ATLAS.STAGES[1].n).click();
    await expect(page.locator("#jrPanel h3")).toContainText(ATLAS.STAGES[1].t);
    await expect(page.locator("#jrPanel .chip").first()).toBeVisible();
  });
});

test.describe("pathways on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the longest pathway fits the screen", async ({ page }) => {
    const size = p => p.steps.reduce((n, s) => n + (s.entries || []).length, 0);
    const p = [...PATHS].sort((a, b) => size(b) - size(a))[0];
    test.skip(!p, "this copy of the atlas has no pathways");
    await openJourney(page, `./?pathway=${p.id}#journey`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
