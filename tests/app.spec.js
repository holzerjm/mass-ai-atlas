/* Core invariants founders rely on: the page boots, shared links land where
   they point, and each view actually shows. See docs/testing.md. */
const { test, expect, ROOT, DATA, ATLAS, metersBetween, waitForApp } = require("./helpers/atlas");
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const VIEWS = ["map", "galaxy", "journey", "directory"];
const entry = DATA.find(d => d.id === "csail") || DATA[0];

test.describe("first visit", () => {
  test.use({ firstVisit: true });

  test("the app boots with every entry on the map and no uncaught errors", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    // headline stat is computed from DATA, never hand-typed
    await expect(page.locator("#stats .stat b").first()).toHaveText(String(DATA.length));
    await expect(page.locator("#view-map")).toHaveClass(/\bactive\b/);
    await expect(page.locator("#map .leaflet-marker-icon").first()).toBeVisible();
    // first-time visitors get the guided tour (and the error guard sees its timers run)
    await expect(page.locator("#tourCard")).toBeVisible({ timeout: 8000 });
  });

  test("a shared deep link never starts the first-visit tour", async ({ page }) => {
    // "never over a shared link": the tour would switch views and cover the
    // drawer the sender meant to show
    await page.goto(`./?entry=${entry.id}`);
    await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
    await page.waitForTimeout(2500);   // the tour's auto-start delay is 1.4 s
    await expect(page.locator("#tourCard")).toBeHidden();
  });
});

test.describe("?entry= deep links", () => {
  test("?entry=<id> opens that entry's drawer", async ({ page }) => {
    await page.goto(`./?entry=${entry.id}`);
    await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
    await expect(page.locator("#drName")).toHaveText(entry.name);
    expect(new URL(page.url()).searchParams.get("entry")).toBe(entry.id);
  });

  test("?entry= combines with #view", async ({ page }) => {
    await page.goto(`./?entry=${entry.id}#directory`);
    await expect(page.locator("#view-directory")).toHaveClass(/\bactive\b/);
    await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
    await expect(page.locator("#drName")).toHaveText(entry.name);
  });

  test("an unknown ?entry= id is ignored and the page still works", async ({ page }) => {
    await page.goto("./?entry=no-such-org-" + Date.now());
    await waitForApp(page);
    await expect(page.locator("#drawer")).not.toHaveClass(/\bopen\b/);
    // still fully usable: a real entry opens normally afterwards
    await page.evaluate(id => openDrawer(id), entry.id);
    await expect(page.locator("#drName")).toHaveText(entry.name);
  });
});

for(const [theme, width] of [["light", 1280], ["dark", 390]]){
  test(`a closed entry drawer stays out of Tab order and casts no shadow (${theme}, ${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(theme => localStorage.setItem("toa-atlas-theme", theme), theme);
    await page.goto("./");
    await waitForApp(page);
    const lens = page.locator(".map-3d");
    const close = page.locator("#drClose");
    const drawer = page.locator("#drawer");

    const tabPastDrawer = async () => {
      await lens.focus();
      await expect(lens).toBeFocused();
      await page.keyboard.press("Tab");
      return page.evaluate(() => document.activeElement.closest("#drawer") === null);
    };
    expect.soft(await tabPastDrawer(), "the never-opened drawer must not receive Tab").toBe(true);
    await expect.soft(drawer).toHaveCSS("box-shadow", "none");

    await lens.focus();
    await page.evaluate(id => openDrawer(id), entry.id);
    await expect(close).toBeFocused();
    await expect(drawer).not.toHaveCSS("box-shadow", "none");
    await page.keyboard.press("Escape");
    await expect(lens).toBeFocused();
    await page.keyboard.press("Tab");
    expect.soft(await page.evaluate(() => document.activeElement.closest("#drawer") === null),
      "Tab must skip the drawer while it is closing").toBe(true);
    await expect.soft(drawer).toHaveCSS("box-shadow", "none");
  });
}

test.describe("#view deep links", () => {
  for(const view of VIEWS){
    test(`#${view} shows the ${view} view`, async ({ page }) => {
      await page.goto(`./#${view}`);
      await waitForApp(page);
      await expect(page.locator(`#view-${view}`)).toHaveClass(/\bactive\b/);
      await expect(page.locator(`#view-${view}`)).toBeVisible();
      for(const other of VIEWS.filter(v => v !== view)){
        await expect(page.locator(`#view-${other}`)).toBeHidden();
      }
      await expect(page.locator(`.tab[data-view="${view}"]`)).toHaveClass(/\bactive\b/);
      // and the view has real content, not just an empty active section
      if(view === "map") await expect(page.locator("#map .leaflet-marker-icon").first()).toBeVisible();
      if(view === "galaxy"){
        const box = await page.locator("#galaxy").boundingBox();
        expect(box && box.width > 100 && box.height > 100).toBeTruthy();
      }
      if(view === "journey") await expect(page.locator("#stepper .step")).toHaveCount(ATLAS.STAGES.length);
      if(view === "directory") await expect(page.locator("#cards .card")).toHaveCount(DATA.length);
    });
  }

  test("switching tabs writes the view into the URL hash", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    await page.locator('.tab[data-view="journey"]').click();
    await expect(page).toHaveURL(/#journey$/);
    await page.locator('.tab[data-view="map"]').click();
    await expect(page).not.toHaveURL(/#/);
  });

  test("an unknown #hash falls back to the map", async ({ page }) => {
    await page.goto("./#no-such-view");
    await waitForApp(page);
    await expect(page.locator("#view-map")).toHaveClass(/\bactive\b/);
  });
});

// Contract 2 (Part A brief): the footer count is computed from DATA, rendered
// into #footCount. Before v2.0 it was hand-typed and said 101 while the atlas
// listed 171.
test("footer #footCount shows the live entry count", async ({ page }) => {
  await page.goto("./");
  await waitForApp(page);
  await expect(page.locator("#footCount")).toHaveText(new RegExp(`\\b${DATA.length}\\b`));
});

// The count's twin: "Curated <month>" was left hand-typed when the count was fixed,
// so it still read June 2026 in October. It now renders the newest lastVerified in
// the data. Derived here the same way the page does, so the test tracks the data
// rather than a month someone has to remember to update.
test("footer #footCurated shows the newest verification month", async ({ page }) => {
  const MONTHS = ["January","February","March","April","May","June",
                  "July","August","September","October","November","December"];
  const newest = DATA.map((d) => d.lastVerified).filter(Boolean).sort().pop();
  const [y, m] = newest.split("-");
  await page.goto("./");
  await waitForApp(page);
  await expect(page.locator("#footCurated")).toHaveText(`${MONTHS[+m - 1]} ${y}`);
  // the placeholder must actually have been replaced
  await expect(page.locator("#footCurated")).not.toHaveText("—");
});

test("every entry opens a drawer with its name", async ({ page }) => {
  // cheap full sweep: one bad entry (a missing CATS key, a stage number with no
  // STAGES row) throws inside openDrawer and would only show for that org
  await page.goto("./");
  await waitForApp(page);
  const broken = await page.evaluate(() => {
    const bad = [];
    for(const d of DATA){
      try{ openDrawer(d.id); if(document.getElementById("drName").textContent !== d.name) bad.push(d.id + ": wrong name"); }
      catch(e){ bad.push(d.id + ": " + e.message); }
    }
    return bad;
  });
  expect(broken).toEqual([]);
});

// Each entry says when it joined. The first month in the data is when the atlas began recording
// `added`, so an entry from that month was on the map already, and its drawer says "or earlier".
test("the drawer says when an entry was added", async ({ page }) => {
  const first = DATA.map(d => d.added).filter(Boolean).sort()[0];
  const later = DATA.find(d => d.added && d.added > first), fromTheStart = DATA.find(d => d.added === first);
  test.skip(!later || !fromTheStart, "every entry was added in the same month");
  const month = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 15).toLocaleString("en-US", { month: "long", year: "numeric" });
  await page.goto(`./?entry=${later.id}`);
  await waitForApp(page);
  await expect(page.locator("#drawer .dr-added")).toHaveText(`Added ${month(later.added)}`);
  await page.evaluate(id => openDrawer(id), fromTheStart.id);
  await expect(page.locator("#drName")).toHaveText(fromTheStart.name);
  await expect(page.locator("#drawer .dr-added")).toHaveText(`Added ${month(first)} or earlier`);
});

// Until 2026-11 a panel said what an organization is and why it matters, and left "what do I do
// now?" to its site. An entry can now carry the first thing a founder does to get in, taken from
// the organization's own page. It goes near the top, with the panel's main buttons under it.
test("a panel gives the entry's first move above why it matters, and nothing where the entry has none", async ({ page }) => {
  const withMove = DATA.find(d => d.firstMove && d.why), plain = DATA.find(d => !d.firstMove);
  test.skip(!withMove, "no entry has a first move");
  await page.goto(`./?entry=${withMove.id}`);
  await waitForApp(page);
  const move = page.locator("#drBody .dr-move");
  await expect(move.locator("b")).toHaveText("Your first move");
  await expect(move.locator("div")).toHaveText(withMove.firstMove);
  expect(await page.evaluate(() => {
    const [desc, m, buttons, why] = ["p", ".dr-move", ".dr-actions", ".dr-why"].map(s => document.querySelector("#drBody " + s));
    const before = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return before(desc, m) && before(m, buttons) && before(buttons, why);
  }), "the order is: what it is, the first move, the buttons, why it matters").toBe(true);
  await page.evaluate(id => openDrawer(id), plain.id);
  await expect(page.locator("#drName")).toHaveText(plain.name);
  await expect(page.locator("#drBody .dr-move")).toHaveCount(0);
});

// A pin is where an organization sits, not whom it serves. An entry whose own text says it serves the
// whole state is marked in the data, and until 2026-11 nothing on the page showed it: a founder in
// Pittsfield had no way to tell MassVentures in Waltham from any other Waltham address.
test("an entry that serves the whole state says so, in its panel and on its card", async ({ page }) => {
  const marked = DATA.filter(d => d.statewide), plain = DATA.find(d => !d.statewide);
  test.skip(!marked.length, "no entry is marked statewide");
  await page.goto(`./?entry=${marked[0].id}`);
  await waitForApp(page);
  await expect(page.locator("#drBody .dr-state")).toHaveText("🗺 Serves all of Massachusetts");
  await page.evaluate(id => openDrawer(id), plain.id);
  await expect(page.locator("#drName")).toHaveText(plain.name);
  await expect(page.locator("#drBody .dr-state")).toHaveCount(0);
  await page.evaluate(() => closeDrawer());
  await page.locator('.tab[data-view="directory"]').click();
  const tagged = await page.locator("#cards .card:has(.state-tag) .card-open").evaluateAll(els => els.map(el => el.textContent));
  expect(tagged.sort()).toEqual(marked.map(d => d.name).sort());
});

// "New" is the cards' rule, added this month or last, and the page works it out from today's date.
// The tag goes on the button's line: a popup's content has a limit (POPUP_FITS), and a line of
// its own would have put names behind the button in the tallest popups.
test("a new entry's popup is marked New, and is no taller for it", async ({ page }) => {
  await page.goto("./");
  await waitForApp(page);
  const { fresh, old } = await page.evaluate(() => ({ fresh: (DATA.find(isNew) || {}).id, old: (DATA.find(d => !isNew(d)) || {}).id }));
  test.skip(!fresh || !old, "no entry was added this month or last, or every one was");
  const open = id => page.evaluate(id => {
    setClustered(false);
    map.setView(markers[id].getLatLng(), 15, { animate: false });
    markers[id].openPopup();
  }, id);
  await open(fresh);
  const content = page.locator(".leaflet-popup .leaflet-popup-content"), tag = content.locator(".pop-new");
  await expect(tag).toHaveText("✨ New");
  const heights = await content.evaluate(el => {
    const withTag = el.scrollHeight, new_ = el.querySelector(".pop-new"), after = new_.nextSibling;
    new_.remove();
    const without = el.scrollHeight;
    el.insertBefore(new_, after);
    return { withTag, without };
  });
  expect(heights.withTag).toBe(heights.without);
  // asked of the pin's own popup: the one before it is still on the page while it fades out
  await open(old);
  expect(await page.evaluate(id => {
    const popup = markers[id].getPopup().getElement();
    return markers[id].isPopupOpen() && !!popup.querySelector(".pop-btn") && !popup.querySelector(".pop-new");
  }, old), "an entry that isn't new has the button and no tag").toBe(true);
});

// Serves data/entities.yml with `n` entries moved onto one spot, so a test can see what a pin does
// when many organizations share its place. The real data has no such spot, and the day it had
// one, it failed a test only in CI. The entries with the longest names go there, since they make
// the longest list and the tallest popups. Returns them, in the order the page lists them.
async function crowdSpot(page, n = 7){
  const all = yaml.load(fs.readFileSync(path.join(ROOT, "data", "entities.yml"), "utf8"), { schema: yaml.CORE_SCHEMA });
  const crowd = new Set(all.slice().sort((x, y) => y.name.length - x.name.length).slice(0, n));
  const { lat, lng } = [...crowd][0];
  for(const d of crowd){ d.lat = lat; d.lng = lng; }
  await page.route("**/data/entities.yml", route => route.fulfill({
    status: 200, contentType: "application/yaml; charset=utf-8",
    body: yaml.dump(all, { schema: yaml.CORE_SCHEMA, lineWidth: -1 }) }));
  return all.filter(d => crowd.has(d));
}

// Pins at the same spot draw on top of each other at street zoom (clustering
// stops at z15 and spiderfy is off), so only the top one can be clicked: on
// 2026-11-01, 16 entries could not be reached from the map at all. Each popup
// lists the others within 25 m instead. Groups are computed from DATA with the
// same haversine as index.html's COLOCATED_M grouping, so both sides agree on
// which pairs count; that day the closest pair outside 25 m was 27.7 m apart.
test.describe("co-located pins", () => {
  const NEAR_M = 25;
  const exactGroups = Object.values(DATA.reduce((g, d) => {
    (g[`${d.lat},${d.lng}`] = g[`${d.lat},${d.lng}`] || []).push(d);
    return g;
  }, {})).filter(g => g.length > 1);
  const nearPairs = [];
  for(let i = 0; i < DATA.length; i++) for(let j = i + 1; j < DATA.length; j++){
    const m = metersBetween(DATA[i], DATA[j]);
    if(m > 0 && m <= NEAR_M) nearPairs.push([DATA[i], DATA[j]]);
  }

  // Opens entry `id`'s popup and returns its .pop-colocated text ("" when there
  // is none, null when the popup did not open). Un-grouping the pins first puts
  // every marker on the map: inside a cluster a marker has no map, and
  // openPopup() does nothing. autoPan is off while the test opens it, because
  // each pan re-renders the WebGL basemap and dozens in a row stall a busy machine.
  // Names that would make the popup too tall wait behind its button. On today's data and fonts
  // none do, but a font that wraps more could put some away, so the button is pressed first:
  // the text is every name the popup can show.
  const colocatedText = (page, id) => page.evaluate(id => {
    setClustered(false);
    const m = markers[id], pop = m.getPopup(), autoPan = pop.options.autoPan;
    pop.options.autoPan = false;
    m.openPopup();
    const el = m.isPopupOpen() && pop.getElement(), more = el && el.querySelector(".pop-more");
    if(more) more.click();
    pop.options.autoPan = autoPan;
    if(!el) return null;
    const co = el.querySelector(".pop-colocated");
    return co ? co.textContent : "";
  }, id);

  test("markers stay one per entry, at the entry's exact coordinates", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    const moved = await page.evaluate(() => DATA.filter(d => {
      const ll = markers[d.id] && markers[d.id].getLatLng();
      return !ll || ll.lat !== d.lat || ll.lng !== d.lng;
    }).map(d => d.id));
    expect(moved).toEqual([]);
  });

  test("the data still has co-located pins to guard", () => {
    // if every shared spot is ever resolved in the data, the tests below guard
    // nothing: rethink them rather than let them pass vacuously
    expect(exactGroups.length + nearPairs.length).toBeGreaterThan(0);
  });

  test("every pin that shares its spot lists the others in its popup", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    const missing = [];
    for(const group of exactGroups) for(const d of group){
      const text = await colocatedText(page, d.id);
      for(const other of group.filter(o => o !== d)){
        if(text === null) missing.push(`${d.id}: popup did not open`);
        else if(!text.includes(other.name)) missing.push(`${d.id}: .pop-colocated does not list "${other.name}"`);
      }
    }
    expect(missing).toEqual([]);
  });

  test(`pins within ${NEAR_M} m list each other`, async ({ page }) => {
    test.skip(!nearPairs.length, "no near pairs in the data");
    await page.goto("./");
    await waitForApp(page);
    const missing = [];
    for(const [x, y] of nearPairs) for(const [d, other] of [[x, y], [y, x]]){
      const text = await colocatedText(page, d.id);
      if(!text || !text.includes(other.name)) missing.push(`${d.id} → "${other.name}" (${metersBetween(d, other).toFixed(1)} m)`);
    }
    expect(missing).toEqual([]);
  });

  test("each name in .pop-colocated opens that organization's drawer", async ({ page }) => {
    const [d, other] = exactGroups[0] || nearPairs[0] || [];
    test.skip(!d, "no co-located pins in the data");
    await page.goto("./");
    await waitForApp(page);
    await colocatedText(page, d.id);
    const list = page.locator(".leaflet-popup-content .pop-colocated");
    await expect(list).toBeVisible();
    await list.getByText(other.name, { exact: true }).click();
    await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
    await expect(page.locator("#drName")).toHaveText(other.name);
  });

  // A popup's content keeps to POPUP_FITS, the height the page makes room for (see index.html).
  // Six names at one spot made a popup too tall for a phone on its side, which only CI's fonts
  // showed (2026-11). The tallest popup in the data is 4 px under the limit, so no real list
  // loses a name today. A font that wraps more could change that, so this asks only that the
  // button is never there when every name would have fitted.
  test("a list has the button only when its names don't all fit", async ({ page }) => {
    const shared = [...new Set([...exactGroups.flat(), ...nearPairs.flat()].map(d => d.id))];
    await page.goto("./");
    await waitForApp(page);
    const needless = await page.evaluate(ids => {
      setClustered(false);
      return ids.filter(id => {
        const m = markers[id], pop = m.getPopup(), autoPan = pop.options.autoPan;
        pop.options.autoPan = false;
        m.openPopup();
        const el = pop.getElement(), more = el.querySelector(".pop-more");
        if(more) more.click();
        pop.options.autoPan = autoPan;
        // scrollHeight is the whole content, however much of it the popup shows
        return more && el.querySelector(".leaflet-popup-content").scrollHeight <= POPUP_FITS;
      });
    }, shared);
    expect(needless).toEqual([]);
  });

  // Seven entries share a spot here, so six names. The map goes to the spot first: Leaflet opens
  // a popup inside the map, where its button can be pressed. This window's map has the height
  // for every name, so the popup grows to show them, with its own button still under them.
  test("names that would make a popup too tall wait behind a button, which shows them all", async ({ page }) => {
    const crowd = await crowdSpot(page), total = crowd.length - 1;
    await page.goto("./");
    await waitForApp(page);
    await page.evaluate(id => {
      setClustered(false);
      map.setView(markers[id].getLatLng(), 15, { animate: false });
      markers[id].openPopup();
    }, crowd[0].id);
    const content = page.locator(".leaflet-popup .leaflet-popup-content");
    const list = content.locator(".pop-colocated"), names = list.locator("a"), more = list.locator(".pop-more");
    const scrolls = () => content.evaluate(el => el.classList.contains("leaflet-popup-scrolled"));
    await expect(more).toBeVisible();
    const shown = await names.count();
    expect(shown).toBeGreaterThan(0);
    expect(shown, "some names are put away").toBeLessThan(total);
    await expect(more).toHaveText(`and ${total - shown} more`);
    expect(await content.evaluate(el => el.offsetHeight)).toBeLessThanOrEqual(await page.evaluate(() => POPUP_FITS));
    expect(shown === 1 || !await scrolls(), "a popup scrolls only when one name is still too many").toBe(true);

    await more.click();
    await expect(names).toHaveCount(total);
    await expect(more).toHaveCount(0);
    await expect(names.nth(shown), "the first name it showed takes the focus").toBeFocused();
    expect(await page.evaluate(id => markers[id].isPopupOpen(), crowd[0].id), "the popup stays open").toBe(true);
    expect(await scrolls(), "the map has the height for every name").toBe(false);
    await expect.poll(() => page.evaluate(() => {
      const popup = document.querySelector(".leaflet-popup").getBoundingClientRect(), box = map.getContainer().getBoundingClientRect();
      return popup.top >= box.top && popup.bottom <= box.bottom;
    }), "Leaflet moves the map to keep the taller popup inside it").toBe(true);
    const last = await names.last().textContent();
    await names.last().click();
    await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
    await expect(page.locator("#drName")).toHaveText(last);
  });
});

// What a first screen holds. The map and the galaxy each fill a screen below a tall header,
// so until 2026-11 their category legend sat at the canvas's bottom-left corner and always
// landed just below the first screen (43 px below it at every desktop size), and the
// credits page was linked only from the footer, below the whole map. 1366 × 650 is a
// small laptop's browser window, the shortest of the sizes measured then.
test.describe("on the first screen", () => {
  test.use({ viewport: { width: 1366, height: 650 } });

  test("the map's and the galaxy's category rows, and the credits link", async ({ page }) => {
    const cats = Object.keys(ATLAS.CATS).length;
    await page.goto("./");
    await waitForApp(page);
    const onFirstScreen = async (sel) => {
      const box = await page.locator(sel).boundingBox();
      expect(box, `${sel} is not rendered`).not.toBeNull();
      expect(box.y + box.height, `${sel} ends below the first screen`).toBeLessThanOrEqual(650);
    };
    await expect(page.locator("#mapCatBar .cat-btn")).toHaveCount(cats);
    await onFirstScreen("#mapCatBar");
    const credits = page.locator(".hero-links a", { hasText: "mapmakers" });
    await onFirstScreen('.hero-links a[href="credits/"]');
    expect(await credits.evaluate(a => new URL(a.href).pathname)).toMatch(/\/credits\/$/);
    await onFirstScreen('.hero-links a[href="updates/"]');

    await page.locator('.tab[data-view="galaxy"]').click();
    await expect(page.locator("#gxCatBar .cat-btn")).toHaveCount(cats);
    await onFirstScreen("#gxCatBar");
  });

  // #map and #galaxy are also the ids of the map and the galaxy canvas, so the browser
  // scrolls a #map or #galaxy link down to the canvas, past its category row. The canvases'
  // scroll-margin-top keeps such a link at the top of the page, where a tab click lands.
  for(const view of ["map", "galaxy"]){
    test(`a #${view} link opens at the top, with the category row in view`, async ({ page }) => {
      await page.goto(`./#${view}`);
      await waitForApp(page);
      await page.waitForLoadState("load");
      await page.waitForTimeout(300);   // the browser's scroll to the #fragment comes after load
      expect(await page.evaluate(() => scrollY)).toBe(0);
      const bar = await page.locator(view === "map" ? "#mapCatBar" : "#gxCatBar").boundingBox();
      expect(bar.y + bar.height).toBeLessThanOrEqual(650);
    });
  }
});

// A copy of this repository sets `const GH_REPO`, and the page's links to the repository must
// follow it. The footer's "reviewed openly on GitHub" link was written into the HTML and ignored
// GH_REPO until 2026-11, so a copy's footer linked to the original. This serves index.html with
// another GH_REPO, so it guards the wiring, not the value.
test("the nav's and the footer's GitHub links follow GH_REPO", async ({ page, baseURL }) => {
  const doc = new URL("./", baseURL).href;   // the page itself, not a CDN script also served at "/"
  let replaced = false;
  await page.route(url => url.href === doc, async route => {
    const res = await route.fetch();
    const html = await res.text();
    const copy = html.replace(/^const GH_REPO = "[^"]+"/m, 'const GH_REPO = "example-org/atlas-copy"');
    replaced = copy !== html;
    await route.fulfill({ response: res, body: copy });
  });
  await page.goto("./");
  await waitForApp(page);
  expect(replaced, "index.html must define `const GH_REPO`").toBe(true);
  for(const id of ["#ghLink", "#footGhLink"]){
    await expect(page.locator(id)).toHaveAttribute("href", "https://github.com/example-org/atlas-copy");
  }
});

// A category button hides that category's pins and shows them again, and says which
// state it is in.
test("a category button hides and shows that category's pins", async ({ page }) => {
  const cat = "vc", inCat = DATA.filter(d => d.cat === cat).length;
  await page.goto("./");
  await waitForApp(page);
  const shown = () => page.evaluate(() => (clustered ? clusterGroup : flatGroup).getLayers().length);
  const btn = page.locator(`#mapCatBar .cat-btn[data-cat="${cat}"]`);
  await expect(btn).toHaveAttribute("aria-pressed", "true");
  expect(await shown()).toBe(DATA.length);
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "false");
  expect(await shown()).toBe(DATA.length - inCat);
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
  expect(await shown()).toBe(DATA.length);
});

// Both canvases fill a screen, so until 2026-11 a wheel turn over either one zoomed it,
// and the page below — the footer, the credits link — could not be scrolled to. Now the
// wheel scrolls the page (with a hint), and Ctrl + wheel, or a trackpad pinch, zooms.
test.describe("the wheel over the map and the galaxy", () => {
  test.use({ viewport: { width: 1366, height: 650 } });

  // Near the bottom of the part of the canvas on screen, clear of what sits along its top edge.
  // A fixed point isn't safe: how far down the canvases start depends on the fonts, and a wheel
  // turn just above the map may never reach the canvas.
  async function moveToCanvas(page, selector){
    const box = await page.locator(selector).boundingBox();
    const y = Math.min(box.y + box.height, page.viewportSize().height) - 20;
    expect(y, `${selector} shows too little to aim at`).toBeGreaterThan(box.y);
    await page.mouse.move(box.x + box.width / 2, y);
  }

  // How long the zoom hint stayed, in ms, once it has gone. The page keeps the record because the
  // hint lasts 1.4 s, and on a busy machine the map's first frames can hold the page for longer,
  // so a check made after the wheel, however soon, can find the hint already gone.
  async function watchHint(page, selector){
    await page.evaluate(selector => {
      const hint = document.querySelector(selector);
      new MutationObserver(() => {
        window[hint.classList.contains("show") ? "hintShown" : "hintGone"] ??= performance.now();
      }).observe(hint, { attributes: true, attributeFilter: ["class"] });
    }, selector);
    return () => page.evaluate(() => window.hintGone - window.hintShown);
  }

  test("over the map it scrolls the page; Ctrl + wheel zooms the map", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    const zoom = () => page.evaluate(() => map.getZoom());
    const z0 = await zoom();
    const hintLasted = await watchHint(page, ".map-wrap .zoom-hint");
    await moveToCanvas(page, "#map");
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect.poll(hintLasted, "how long the zoom hint stayed, in ms").toBeGreaterThan(1000);
    expect(await zoom()).toBe(z0);

    await moveToCanvas(page, "#map");   // the map has moved with the page
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -300);
    await page.keyboard.up("Control");
    await expect.poll(zoom).toBeGreaterThan(z0);
  });

  // The galaxy's camera fits it to the canvas and follows the layout as it settles, so its
  // scale moves by itself. Zooming is what hands the camera to the visitor (gxAuto false).
  test("over the galaxy it scrolls the page; Ctrl + wheel zooms the galaxy", async ({ page }) => {
    await page.goto("./#galaxy");
    await waitForApp(page);
    const scale = () => page.evaluate(() => gxScale);
    const auto = () => page.evaluate(() => gxAuto);
    const hintLasted = await watchHint(page, ".galaxy-wrap .zoom-hint");
    await moveToCanvas(page, "#galaxy");
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect.poll(hintLasted, "how long the zoom hint stayed, in ms").toBeGreaterThan(1000);
    expect(await auto()).toBe(true);

    await moveToCanvas(page, "#galaxy");
    const s0 = await scale();
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await expect.poll(auto).toBe(false);
    expect(await scale()).toBeGreaterThan(s0);
  });

  // The hint bar sits on the galaxy and says to hold Ctrl and scroll, so that has to work on the
  // bar too. Until 2026-11 the bar took the wheel itself: the canvas never saw it and nothing
  // prevented the default, so the page scrolled, and a trackpad pinch zoomed the whole page.
  test("Ctrl + wheel over the galaxy's hint bar zooms the galaxy", async ({ page }) => {
    await page.goto("./#galaxy");
    await waitForApp(page);
    const bar = await page.locator(".gx-hint").boundingBox();
    // The page reads the scale either side of the canvas's own handler: as the layout settles the
    // scale can fall about 11% by itself, nearly all of the 12% one wheel turn adds.
    await page.evaluate(() => {
      let before;
      addEventListener("wheel", () => { before = gxScale; }, { capture: true, once: true });
      addEventListener("wheel", e => {
        window.wheeled = { zoomed: gxScale > before, prevented: e.defaultPrevented };
      }, { once: true });
    });
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await expect.poll(() => page.evaluate(() => window.wheeled), "what the wheel turn did")
      .toEqual({ zoomed: true, prevented: true });
  });
});

// The map search's results took only a click until 2026-11, as the galaxy's did; both boxes
// are now the same combobox. A pick still flies the map to the pin and opens its popup.
test("the map search's results can be chosen with the arrow keys and Enter", async ({ page }) => {
  const q = "ventures";
  expect(DATA.filter(d => d.name.toLowerCase().includes(q)).length, `entries named "${q}"`).toBeGreaterThan(1);
  await page.goto("./");
  await waitForApp(page);
  const input = page.locator("#mapSearch"), options = page.locator('#mapResults [role="option"][data-id]');
  await input.fill(q);
  await expect(page.locator("#mapResults")).toBeVisible();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await input.press("ArrowDown");
  await input.press("ArrowDown");
  const second = options.nth(1), id = await second.getAttribute("data-id");
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(input).toHaveAttribute("aria-activedescendant", await second.getAttribute("id"));
  await input.press("Enter");
  await expect(page.locator("#mapResults")).toBeHidden();
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).toHaveValue(DATA.find(d => d.id === id).name);
  await expect.poll(() => page.evaluate(id => markers[id].isPopupOpen(), id), "the pin's popup").toBe(true);
  expect(await page.evaluate(() => map.getZoom())).toBe(15);
});

const scrolled = page => page.evaluate(() => scrollY);
// where the nav reaches the top of the window, with the category row right under it
const navAtTop = (page, view = "map") => page.evaluate(view =>
  document.querySelector(`#view-${view}`).getBoundingClientRect().top + scrollY - document.querySelector(".nav").offsetHeight, view);
const restsAtNav = async (page, slack = 1, view = "map") => {
  const y = await navAtTop(page, view);
  await expect.poll(async () => Math.abs(await scrolled(page) - y), "the page's distance from the nav's place").toBeLessThanOrEqual(slack);
};

// Show on map flies to the pin and opens its popup when the map gets there. Until 2026-11 a
// 950 ms timer opened it against a 900 ms flight, so whether a popup appeared came down to how
// busy the machine was. Nothing here does: slowFlights makes every flight take 2 s or more, and
// the stray moveend comes from the flight's own first frame.
test.describe("Show on map", () => {
  const FLIGHT_MS = 2000;
  const show = page => page.getByRole("button", { name: "Show on map" }).click();
  const isOpen = (page, id) => page.evaluate(id => markers[id].isPopupOpen(), id);
  const popupOpens = (page, id) => expect.poll(() => isOpen(page, id), "the pin's popup").toBe(true);
  const goToPin = (page, id) => page.evaluate(id => { map.setView(markers[id].getLatLng(), 15, { animate: false }); }, id);
  const eastOf = (page, id, zoom, widths) => page.evaluate(({ id, zoom, widths }) => {
    const at = map.project(markers[id].getLatLng(), zoom).add([map.getSize().x * widths, 0]);
    map.setView(map.unproject(at, zoom), zoom, { animate: false });
  }, { id, zoom, widths });
  // Date.now() is the clock flyTo itself runs on, so a popup that waited for the end of the
  // flight can't report less than the whole flight.
  const slowFlights = (page, ms = FLIGHT_MS) => page.evaluate(ms => {
    const fly = map.flyTo;
    map.flyTo = function(ll, z, options){
      const start = Date.now();
      map.once("popupopen", () => { window.popupAfter = Date.now() - start; });
      return fly.call(this, ll, z, { ...options, duration: ms / 1000 });
    };
  }, ms);
  const popupWaited = async page => expect(await page.evaluate(() => popupAfter)).toBeGreaterThanOrEqual(FLIGHT_MS);

  test("the popup opens when the flight ends, however long that takes", async ({ page }) => {
    await page.goto(`./?entry=${entry.id}`);
    await waitForApp(page);
    await slowFlights(page);
    await show(page);
    await popupOpens(page, entry.id);
    await popupWaited(page);
    expect(await page.evaluate(() => map.getZoom())).toBe(15);
  });

  // A pan the flight stops ends inside flyTo, and a zoom or a resize can end during it. With the
  // pins ungrouped the pin is on the map the whole way, so only the check for arriving can hold
  // the popup back: at city zoom with the pin on the screen, and at street zoom with it just off
  // the screen, where the zoom alone already looks like an arrival.
  for(const [zoom, widths] of [[13, 0], [15, .8]]){
    test(`a move that ends during the flight isn't the arrival, from zoom ${zoom}`, async ({ page }) => {
      await page.goto("./");
      await waitForApp(page);
      await page.evaluate(() => setClustered(false));
      await eastOf(page, entry.id, zoom, widths);
      await page.evaluate(id => openDrawer(id), entry.id);
      await slowFlights(page);
      await page.evaluate(() => map.once("zoomstart", () => map.once("move", () => map.fire("moveend"))));
      await show(page);
      await popupOpens(page, entry.id);
      await popupWaited(page);
    });
  }

  // Filters set in the Directory frame the map on the way back to it, but this trip goes to one
  // pin. Framing as well sent the camera to the filters' zoom in the middle of the flight.
  test("the map goes straight to the pin, past the framing filters were waiting for", async ({ page }) => {
    const pin = DATA.find(d => d.offers.includes("compute"));
    await page.goto("./#directory");
    await waitForApp(page);
    await page.locator('#needChips .need-chip[data-need="compute"]').click();
    await page.locator("#cards").getByRole("button", { name: pin.name, exact: true }).click();
    await expect(page.locator("#drName")).toHaveText(pin.name);
    const start = await page.evaluate(() => {
      window.stops = [];
      map.on("moveend", () => stops.push(map.getZoom()));
      return map.getZoom();
    });
    await show(page);
    await popupOpens(page, pin.id);
    expect((await page.evaluate(() => stops)).filter(z => z !== start)).toEqual([15]);
  });

  // Ungrouping leaves the pins inside the cluster group too, which is off the map by then. Until
  // 2026-11 this asked that group to show the pin, which threw, so no popup ever appeared.
  test("it works with the pins not grouped", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    await page.locator(".map-cluster-toggle").click();
    await page.evaluate(id => openDrawer(id), entry.id);
    await show(page);
    await popupOpens(page, entry.id);
  });

  // The cluster group draws one map's width past each side of the screen, and its zoom animation
  // only brings in what was inside its clusters. So a pin that was alone, beyond that edge, stayed
  // off the map after a flight to it: until 2026-11 three pins showed nothing from the first
  // view, not even the pin. The map starts just past the edge here, whatever the data holds.
  for(const reducedMotion of ["no-preference", "reduce"]){
    test(`it reaches a pin the cluster group hasn't drawn (${reducedMotion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await page.goto("./");
      await waitForApp(page);
      const id = await page.evaluate(() => DATA.find(d => markers[d.id].__parent._zoom < 13).id);
      await eastOf(page, id, 13, 1.6);
      await page.evaluate(id => openDrawer(id), id);
      expect(await page.evaluate(id => map.hasLayer(markers[id]), id), "the pin starts off the map").toBe(false);
      await show(page);
      await popupOpens(page, id);
    });
  }

  // Nothing has to move here. A flight still runs, but with reduced motion the only moveend comes
  // before setView returns, so a listener added after it would wait for good.
  for(const reducedMotion of ["no-preference", "reduce"]){
    test(`it works from the pin itself (${reducedMotion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await page.goto(`./?entry=${entry.id}`);
      await waitForApp(page);
      await goToPin(page, entry.id);
      await show(page);
      await popupOpens(page, entry.id);
    });
  }

  // Each of these leaves a flight that will never arrive, so the map stops waiting for it. If it
  // didn't, the popup would open whenever the map next came to rest at the pin.
  test("dragging the map during the flight means no popup later", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });   // tall enough to have the map to drag
    await page.goto(`./?entry=${entry.id}`);
    await waitForApp(page);
    await slowFlights(page, 2 * test.info().timeout);   // it can't arrive first, however busy the machine
    await show(page);
    const start = await page.evaluate(() => map.getZoom());
    await expect.poll(() => page.evaluate(() => map.getZoom()), "the flight has begun").not.toBe(start);
    const box = await page.locator("#map").boundingBox();
    await page.mouse.move(box.x + 300, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 380, box.y + 100, { steps: 5 });
    await page.mouse.up();
    await goToPin(page, entry.id);
    expect(await isOpen(page, entry.id)).toBe(false);
  });

  test("a newer flight replaces the one it interrupts", async ({ page }) => {
    const pick = async d => {
      await page.locator("#mapSearch").fill(d.name);
      await page.locator(`#mapResults [data-id="${d.id}"]`).click();
    };
    const other = DATA.find(d => metersBetween(d, entry) > 5000);
    await page.goto("./");
    await waitForApp(page);
    await slowFlights(page);
    await pick(entry);
    await pick(other);
    await popupOpens(page, other.id);
    await goToPin(page, entry.id);
    expect(await isOpen(page, entry.id)).toBe(false);
  });

  // The map starts most of a screen down the page and a flight ends in the middle of it, so until
  // 2026-11 the pin could land below the window: at 1366 × 650 it was off the screen, with 5% of
  // its popup showing. Each of these has to end with the pin and the whole popup on screen, clear
  // of the sticky nav.
  const inWindow = (page, id) => page.evaluate(id => {
    const top = document.querySelector(".nav").getBoundingClientRect().bottom;
    const fits = el => { const box = el.getBoundingClientRect(); return box.top >= top && box.bottom <= innerHeight; };
    return { pin: fits(markers[id].getElement()), popup: fits(markers[id].getPopup().getElement()) };
  }, id);
  const onScreen = (page, id) => expect.poll(() => inWindow(page, id), "the pin and its popup").toEqual({ pin: true, popup: true });

  // A big window and a tall phone show the pin from the top of the page, so nothing moves there.
  for(const [width, height, moves, touch] of [[1366, 650, true], [1280, 720, true], [1440, 900, true], [1920, 1080, false], [390, 844, false, true]]){
    test.describe(`in a ${width} × ${height} window`, () => {
      test.use({ viewport: { width, height }, ...touch && { isMobile: true, hasTouch: true } });

      test("the pin and its popup end on screen", async ({ page }) => {
        await page.goto(`./?entry=${entry.id}`);
        await waitForApp(page);
        await show(page);
        await popupOpens(page, entry.id);
        await onScreen(page, entry.id);
        if(moves) await restsAtNav(page);
        else expect(await scrolled(page)).toBe(0);
      });
    });
  }

  test.describe("in a laptop's window", () => {
    test.use({ viewport: { width: 1366, height: 650 } });

    // The page has smooth scrolling on, so a tab's move to the top was a glide of about 400 ms, and
    // the flight starts 120 ms in. Near the map, that's a moment when the page looks well placed,
    // so a flight that took its reading then left it to glide on up. Until the page stopped
    // gliding here, 300 px down ended at the top every time, and 1,500 px down never did.
    for(const y of [300, 600, 1500]){
      test(`it works from another view, ${y} px down the page`, async ({ page }) => {
        await page.goto(`./?entry=${entry.id}#directory`);
        await waitForApp(page);
        await page.evaluate(top => window.scrollTo({ top, behavior: "instant" }), y);
        await show(page);
        await popupOpens(page, entry.id);
        await onScreen(page, entry.id);
        await restsAtNav(page);
      });
    }

    // A tab goes to the top of the page. Show on map used to go through one, so with the map
    // already in view the page jumped up and took the pin away.
    test("with the map already in view, the page stays where it is", async ({ page }) => {
      await page.goto("./");
      await waitForApp(page);
      const y = await page.evaluate(({ top, id }) => {
        window.scrollTo({ top, behavior: "instant" });
        window.tops = [];
        addEventListener("scroll", () => tops.push(scrollY));
        openDrawer(id);
        return scrollY;
      }, { top: await navAtTop(page), id: entry.id });
      await show(page);
      await popupOpens(page, entry.id);
      await onScreen(page, entry.id);
      expect(await page.evaluate(() => Math.min(scrollY, ...tops))).toBe(y);
    });

    test("from past the top of the map, the page comes back up", async ({ page }) => {
      await page.goto(`./?entry=${entry.id}`);
      await waitForApp(page);
      await page.evaluate(() => window.scrollTo({ top: 900, behavior: "instant" }));
      await show(page);
      await popupOpens(page, entry.id);
      await onScreen(page, entry.id);
      await restsAtNav(page);
    });

    test("a tab still goes to the top of the page afterwards", async ({ page }) => {
      await page.goto(`./?entry=${entry.id}`);
      await waitForApp(page);
      await show(page);
      await popupOpens(page, entry.id);
      await restsAtNav(page);
      await page.locator('.tab[data-view="map"]').click();
      await expect.poll(() => scrolled(page)).toBe(0);
    });

    // Enter picks a result without the page scrolling to it. This window is taller than the rest
    // here because a short list fits it, so the page hasn't moved for the list and the pick has
    // to do it: this is the search at its worst.
    test("a search pick brings its pin on screen, then leaves the page alone", async ({ page }) => {
      const input = page.locator("#mapSearch");
      const pick = async (d, before) => {
        await input.fill(d.name);
        await expect(page.locator(`#mapResults [data-id="${d.id}"]`)).toBeAttached();
        if(before !== undefined) expect(await scrolled(page), "the page before the pick").toBe(before);
        const place = await page.locator('#mapResults [role="option"][data-id]').evaluateAll((all, id) => all.findIndex(o => o.dataset.id === id), d.id);
        for(let i = 0; i <= place; i++) await input.press("ArrowDown");
        await input.press("Enter");
        await popupOpens(page, d.id);
        await onScreen(page, d.id);
      };
      const other = DATA.find(d => metersBetween(d, entry) > 5000);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("./");
      await waitForApp(page);
      await pick(entry, 0);
      await restsAtNav(page);
      const y = await scrolled(page);
      await pick(other);
      expect(await scrolled(page)).toBe(y);
    });

    // A jump has moved the page by the time scrollTo returns, and a glide hasn't begun, so that's
    // when this looks. Scroll events can't tell them apart: a glide runs on the compositor, so when
    // the main thread is busy the page hears of it once, at the end, the same as a jump. `auto`
    // glides here too, but only because of `scroll-smooth`, so the page has to ask for `smooth`.
    for(const reducedMotion of ["no-preference", "reduce"]){
      test(`the page ${reducedMotion === "reduce" ? "jumps there with reduced motion" : "glides there otherwise"}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await page.goto(`./?entry=${entry.id}`);
        await waitForApp(page);
        await page.evaluate(() => {
          const go = window.scrollTo;
          window.calls = [];
          window.scrollTo = function(...args){   // Leaflet passes two numbers, not an object
            const from = scrollY;
            go.apply(this, args);
            calls.push({ behavior: args[0].behavior, jumped: scrollY !== from });
          };
        });
        await show(page);
        await expect.poll(() => page.evaluate(() => calls.length), "calls to scrollTo").toBeGreaterThan(0);
        await restsAtNav(page);
        const wanted = reducedMotion === "reduce" ? { jumped: true } : { behavior: "smooth", jumped: false };
        expect(await page.evaluate(() => calls)).toEqual([expect.objectContaining(wanted)]);
      });
    }
  });

  // A popup that needs more than half the map pushes its pin down, and a phone on its side has the
  // shortest map there is. The nav's place isn't enough here, so the category row gives way.
  test.describe("on a phone on its side", () => {
    test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

    test("the pin and the tallest popup end on screen", async ({ page }) => {
      await page.goto("./");
      await waitForApp(page);
      const id = await page.evaluate(() => {
        setClustered(false);
        const height = d => {
          markers[d.id].openPopup();
          return markers[d.id].getPopup().getElement().offsetHeight;
        };
        return DATA.map(d => [height(d), d.id]).sort((a, b) => b[0] - a[0])[0][1];
      });
      await page.goto(`./?entry=${id}`);
      await waitForApp(page);
      await show(page);
      await popupOpens(page, id);
      await onScreen(page, id);
    });

    // Seven entries at one spot: with six names the popup didn't fit this window (2026-11). Shown
    // whole, the names are more than this map has the height for, so they scroll inside the popup,
    // and the page gives up the rest of the category row to keep the pin on screen. The button is
    // pressed from the page. Playwright can scroll an element before it clicks it, and the page
    // glides (`scroll-smooth`), so a click of its own left the page still moving after the press:
    // 2 runs in 60 ended with the map's top under the nav, which the page had not put there.
    test("a pin at a crowded spot and its popup end on screen, and stay there with every name shown", async ({ page }) => {
      const [first] = await crowdSpot(page);
      await page.goto(`./?entry=${first.id}`);
      await waitForApp(page);
      await show(page);
      await popupOpens(page, first.id);
      const more = page.locator(".leaflet-popup .pop-more");
      await expect(more).toBeVisible();
      await onScreen(page, first.id);
      await more.evaluate(button => button.click());
      await expect(more).toHaveCount(0);
      await expect(page.locator(".leaflet-popup .leaflet-popup-content")).toHaveClass(/leaflet-popup-scrolled/);
      await onScreen(page, first.id);
    });

    // Wide letter spacing stands in for whatever makes text wrap more than it does today: another
    // font, a bigger text size, a longer name. One name is still too many then, so the popup
    // scrolls instead of growing, and the button at its foot is reached by scrolling inside it.
    test("a popup too tall with one name scrolls, and still ends on screen with its pin", async ({ page }) => {
      const [first] = await crowdSpot(page);
      await page.goto(`./?entry=${first.id}`);
      await waitForApp(page);
      await page.addStyleTag({ content: ".leaflet-popup-content, .leaflet-popup-content *{letter-spacing:3px !important}" });
      await show(page);
      await popupOpens(page, first.id);
      const content = page.locator(".leaflet-popup .leaflet-popup-content");
      await expect(content).toHaveClass(/leaflet-popup-scrolled/);
      await expect(content.locator(".pop-colocated a")).toHaveCount(1);
      await onScreen(page, first.id);
      await content.locator(".pop-btn").click();
      await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
      await expect(page.locator("#drName")).toHaveText(first.name);
    });
  });
});

// Each search box sits at the top of its canvas, most of a screen down the page, so until 2026-11
// the list dropped below the window as someone typed. With the page at the top, 11 px of it showed
// on the map at 1366 × 650, and none at 1024 × 700. On the galaxy it was 56 px and 63 px, and none at
// 820 × 600. A list that doesn't fit now brings the page to it.
// The galaxy has a row less over its box, so some things happen in other windows there. `short` is
// a window where the nav's place isn't far enough, `some` is one that fits a short list and not the
// tallest, and `below` is one with the box out of sight, under the window, with the page at the top.
const SEARCH_LISTS = [
  { name: "map", url: "./", box: "#mapSearch", list: "#mapResults", label: "#mapCatLabel", short: [820, 600], some: [1440, 900], below: [1024, 700],
    windows: [[1366, 650], [1280, 720], [375, 667, true], [1024, 700]], fit: [[1920, 1080]] },
  { name: "galaxy", url: "./#galaxy", box: "#gxSearch", list: "#gxResults", label: "#gxCatLabel", short: [820, 520], some: [1366, 800], below: [820, 600],
    windows: [[1366, 650], [1280, 720], [375, 667, true], [1024, 700], [820, 600]], fit: [[1920, 1080], [1440, 900], [390, 844, true]] },
];
for(const { name, url, box, list, label, short, some, below, windows, fit } of SEARCH_LISTS) test.describe(`the ${name} search's list`, () => {
  const TALLEST = "robot";   // more matches than a list holds, so eight rows
  const GLIDE_MS = 600;      // longer than the page takes to move
  const input = page => page.locator(box);
  const type = (page, text) => input(page).pressSequentially(text, { delay: 30 });
  const open = async page => {
    await page.goto(url);
    await waitForApp(page);
  };
  // The part of the window that shows, the box and the list, and whether each of the list's rows
  // is what's really at its spot on the screen, at both ends as well as in the middle. Boxes alone
  // would pass a list under the nav, and the middle alone would pass the galaxy's first row with
  // the re-center button over its left end.
  const read = page => page.evaluate(({ box, list }) => {
    const res = document.querySelector(list), rows = [...res.querySelectorAll('[role="option"]')];
    const nav = document.querySelector(".nav").getBoundingClientRect().bottom, view = visualViewport;
    const inp = document.querySelector(box).getBoundingClientRect(), { top, bottom } = res.getBoundingClientRect();
    const seen = row => {
      const { left, right, top, height } = row.getBoundingClientRect();
      return [left + 6, (left + right) / 2, right - 6].every(x => res.contains(document.elementFromPoint(x, top + height / 2)));
    };
    return { from: Math.max(nav, view.offsetTop), to: view.offsetTop + view.height, boxTop: inp.top, top, bottom, rows: rows.length, seen: rows.every(seen) };
  }, { box, list });
  // Two pixels to spare, because the page can stop that far off. scrollY is rounded down and the
  // nav's place is fractional, and each key works out the place again from a position in passing.
  const SLACK = 2;
  const fits = ({ from, to, boxTop, top, bottom, rows, seen }) => rows > 0 && seen && boxTop >= from - SLACK && top >= from && bottom <= to + SLACK;
  const shows = page => expect.poll(async () => fits(await read(page)), "the box and the whole list").toBe(true);
  const atNav = page => restsAtNav(page, SLACK, name);
  // A scroll event comes with the next frame, so this waits, or it would land in what's recorded next.
  const placeAt = (page, top) => page.evaluate(top => {
    window.scrollTo({ top, behavior: "instant" });
    return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, top);
  const watch = page => page.evaluate(() => {
    window.tops = [];
    addEventListener("scroll", () => tops.push(scrollY));
  });
  const stays = async (page, y) => {
    await page.waitForTimeout(GLIDE_MS);
    expect(await page.evaluate(() => tops), "the page's moves").toEqual([]);
    expect(await scrolled(page)).toBe(y);
  };

  for(const [width, height, touch] of windows){
    test.describe(`in a ${width} × ${height} window`, () => {
      test.use({ viewport: { width, height }, ...touch && { isMobile: true, hasTouch: true } });

      test("the whole list shows while typing", async ({ page }) => {
        await open(page);
        await type(page, TALLEST);
        await expect(page.locator(`${list} [role="option"]`)).toHaveCount(8);
        await shows(page);
        await atNav(page);
      });
    });
  }

  // Here the nav's place isn't far enough, so the category row gives way.
  test.describe("in a short window with the nav on two rows", () => {
    test.use({ viewport: { width: short[0], height: short[1] } });

    test("the page goes past the nav's place", async ({ page }) => {
      await open(page);
      await type(page, TALLEST);
      await shows(page);
      expect(await scrolled(page)).toBeGreaterThan(await navAtTop(page, name));
    });
  });

  // This window fits the box and a whole list only because the nav takes one row in a short window:
  // two rows left the list 43 px short, on the map and on the galaxy, which took its last row.
  test.describe("on a phone on its side", () => {
    test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

    test("the whole list shows below the nav", async ({ page }) => {
      await open(page);
      await type(page, TALLEST);
      await shows(page);
    });

    test("a list that fits leaves the page alone", async ({ page }) => {
      await open(page);
      await placeAt(page, await input(page).evaluate(box =>
        box.getBoundingClientRect().top + scrollY - document.querySelector(".nav").offsetHeight - 10));
      const y = await scrolled(page);
      await watch(page);
      await input(page).fill(TALLEST);
      await shows(page);
      await stays(page, y);
    });
  });

  // The browsers Playwright drives have no on-screen keyboard. A real one leaves innerHeight alone
  // and shrinks the visual viewport, which is what these stand in for. Keeping innerHeight would
  // leave a 390 × 844 phone's list under the keyboard, because it fits the window.
  const keyboardUp = (page, height) => page.evaluate(height =>
    Object.defineProperty(window, "visualViewport", { value: { offsetTop: 0, height } }), height);

  for(const [width, height, keyboard] of [[375, 667, 260], [390, 844, 330]]){
    test.describe(`on a ${width} × ${height} phone with its keyboard up`, () => {
      test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

      test("the whole list clears the keyboard", async ({ page }) => {
        await open(page);
        await keyboardUp(page, height - keyboard);
        await type(page, TALLEST);
        await shows(page);
      });
    });
  }

  // Too little shows for the box and a whole list, so the box stays in sight, as high as the nav
  // lets it go, and the list takes what's left. It scrolls inside itself, so nothing is out of reach.
  for(const [width, height, keyboard] of [[375, 667, 320], [844, 390, 200]]){
    test.describe(`on a ${width} × ${height} phone with its keyboard up`, () => {
      test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

      test("the box stops right under the nav", async ({ page }) => {
        await open(page);
        await keyboardUp(page, height - keyboard);
        await type(page, TALLEST);
        await expect.poll(async () => {
          const { from, boxTop } = await read(page);
          return Math.abs(boxTop - from);
        }, "how far the box is from where it should stop").toBeLessThanOrEqual(1);
      });
    });
  }

  // Bringing up the keyboard can also pan what shows down the page. Going to the nav's place then
  // would carry the box up out of sight, and going by the height alone would go too far.
  test.describe("on a phone with what shows panned down the page", () => {
    test.use({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    const panned = (page, offsetTop) => page.evaluate(offsetTop =>
      Object.defineProperty(window, "visualViewport", { value: { offsetTop, height: 407 } }), offsetTop);

    test("the box and the list stay in sight", async ({ page }) => {
      await open(page);
      await panned(page, 260);
      await type(page, TALLEST);
      await shows(page);
    });

    test("the page goes no further than it has to", async ({ page }) => {
      await open(page);
      await panned(page, 100);
      await type(page, TALLEST);
      await shows(page);
      await atNav(page);
    });
  });

  for(const [width, height, touch] of fit){
    test.describe(`in a ${width} × ${height} window`, () => {
      test.use({ viewport: { width, height }, ...touch && { isMobile: true, hasTouch: true } });

      test("the tallest list fits, so the page stays where it is", async ({ page }) => {
        await open(page);
        await watch(page);
        await type(page, TALLEST);
        await shows(page);
        await stays(page, 0);
      });
    });
  }

  // A short list fits this window and the tallest doesn't, so what counts is the list, not the box.
  test.describe(`in a ${some[0]} × ${some[1]} window`, () => {
    test.use({ viewport: { width: some[0], height: some[1] } });

    test("a short list stays where it is, and a tall one brings the page", async ({ page }) => {
      await open(page);
      await watch(page);
      // A name the search finds alone, so the shortest list there is. Until 2026-12 this was "MIT CSAIL",
      // whose list grew with each entry that named the lab, until it no longer fit this window.
      const shortest = await page.evaluate(() => DATA.find(d => searchEntries(d.name).list.length === 1).name);
      await input(page).fill(shortest);
      await expect(page.locator(`${list} [role="option"]`)).toHaveCount(1);
      await shows(page);
      await stays(page, 0);
      await input(page).fill(TALLEST);
      await shows(page);
      await atNav(page);
    });
  });

  // With the box out of sight a glide doesn't survive. The browser scrolls to the caret after each
  // key, which stops it, and after a stall it starts from an old position and drags a finished
  // glide back up: at 1024 × 700 the page reached 389 and went back to 34, with the list cut off.
  // That takes a stall to happen, so these check for what prevents it, which is one stop.
  for(const [width, height, y, where] of [[...below, 0, "below"], [1366, 650, 900, "above"]]){
    test.describe(`in a ${width} × ${height} window`, () => {
      test.use({ viewport: { width, height } });

      test(`with the box ${where} the window, the page jumps there`, async ({ page }) => {
        await open(page);
        await input(page).evaluate(box => box.focus({ preventScroll: true }));
        await placeAt(page, y);
        await watch(page);
        await page.keyboard.type(TALLEST, { delay: 30 });
        await shows(page);
        await atNav(page);
        expect(new Set(await page.evaluate(() => tops)).size, "the page's stops").toBe(1);
      });
    });
  }

  // Someone who tabs to the box and types at once types while the page glides to it: a box that
  // takes the focus comes into view, and `scroll-smooth` makes that a glide. Until 2026-11 the jump
  // to the nav's place then went where it was sent, and the glide's latest step was added on top:
  // up to 56 px at 1024 × 700, or 128 px with the machine busy, which put the category row under the
  // nav. It takes a key that comes between the page's frames, and Playwright's keys can't be timed
  // to one, so the page types for itself, between frames, once the glide has begun. The galaxy's
  // search runs the same code; this checks the map's, where CI caught it.
  if(name === "map") test.describe(`in a ${below[0]} × ${below[1]} window`, () => {
    test.use({ viewport: { width: below[0], height: below[1] } });

    test("typing as the box glides into view still stops at the nav's place", async ({ page }) => {
      await open(page);
      const glided = await input(page).evaluate((box, text) => new Promise(done => {
        box.focus();
        let frames = 60;
        requestAnimationFrame(function moved(){
          if(scrollY === 0 && --frames) return requestAnimationFrame(moved);
          const y = scrollY;
          setTimeout(() => { box.value = text; box.dispatchEvent(new Event("input")); done(y > 0); });
        });
      }), TALLEST);
      expect(glided, "the page gliding to the box as it takes the focus").toBe(true);
      await shows(page);
      await atNav(page);
    });
  });

  test.describe("in a laptop's window", () => {
    test.use({ viewport: { width: 1366, height: 650 } });

    // It goes down in one go, however fast the keys come, and then stays there whatever's typed.
    test("the page moves once, not on every key", async ({ page }) => {
      await open(page);
      await watch(page);
      await type(page, TALLEST);
      await shows(page);
      await atNav(page);
      await page.waitForTimeout(GLIDE_MS);
      const y = await scrolled(page), way = await page.evaluate(() => tops.splice(0));
      expect(way, "the page's way down").toEqual([...way].sort((a, b) => a - b));
      for(let i = 0; i < TALLEST.length; i++) await input(page).press("Backspace");
      await type(page, "boston lab");
      for(let i = 0; i < 4; i++) await input(page).press("Backspace");   // and the list grows again
      await shows(page);
      await stays(page, y);
    });

    // Moving on focus would mean guessing at a list that isn't there yet, for someone who may not
    // be typing at all. A closing popup hands the box the focus too.
    test("the box taking the focus leaves the page alone", async ({ page }) => {
      await open(page);
      await watch(page);
      await input(page).click();
      await stays(page, 0);
      if(name !== "map") return;   // the galaxy has no popup to give the focus back
      await input(page).fill(entry.name);
      await input(page).press("Enter");
      await expect.poll(() => page.evaluate(id => markers[id].isPopupOpen(), entry.id), "the pin's popup").toBe(true);
      await placeAt(page, 0);
      await page.evaluate(() => { tops.length = 0; });
      await page.keyboard.press("Escape");
      await expect(input(page)).toBeFocused();
      await stays(page, 0);
    });

    // The list fits and the box is on the screen, but it's under the nav, so what's typed doesn't show.
    test("with the box under the nav, the page comes back", async ({ page }) => {
      await open(page);
      const nav = await page.evaluate(() => document.querySelector(".nav").offsetHeight);
      await placeAt(page, await input(page).evaluate((box, nav) => box.getBoundingClientRect().top + scrollY - nav / 2, nav));
      await input(page).evaluate(box => box.focus({ preventScroll: true }));
      await page.keyboard.type(TALLEST, { delay: 30 });
      await shows(page);
      await atNav(page);
    });

    // A glide from there doesn't survive either. scroll-padding-top tells the browser that the box
    // is out of sight under the nav, so its move to the caret stopped a glide as soon as the caret
    // cleared the nav, with the box still 12 px under it: 25 of 30 times with the CPU slowed, and
    // once in CI. It takes keys that come faster than the page's frames, so this checks for what
    // prevents it: the page asks for a jump, and stops once.
    test("with the box under the nav, the page jumps there", async ({ page }) => {
      await open(page);
      const nav = await page.evaluate(() => document.querySelector(".nav").offsetHeight);
      await placeAt(page, await input(page).evaluate((box, nav) => box.getBoundingClientRect().top + scrollY - nav / 2, nav));
      await input(page).evaluate(box => box.focus({ preventScroll: true }));
      await watch(page);
      await page.evaluate(() => {
        const go = window.scrollTo;
        window.asked = [];
        window.scrollTo = function(...args){ asked.push(args[0].behavior); return go.apply(this, args); };
      });
      await page.keyboard.type(TALLEST, { delay: 30 });
      await shows(page);
      await atNav(page);
      expect([...new Set(await page.evaluate(() => asked))], "what the page asked for").toEqual(["instant"]);
      expect(new Set(await page.evaluate(() => tops)).size, "the page's stops").toBe(1);
    });

    test("a tab still goes to the top of the page afterwards", async ({ page }) => {
      await open(page);
      await type(page, TALLEST);
      await atNav(page);
      await page.locator(`.tab[data-view="${name}"]`).click();
      await expect.poll(() => scrolled(page)).toBe(0);
    });

    test("a click away closes the list", async ({ page }) => {
      await open(page);
      await type(page, TALLEST);
      await shows(page);
      await page.locator(label).click();
      await expect(page.locator(list)).toBeHidden();
      await expect(input(page)).toHaveAttribute("aria-expanded", "false");
    });

    // A jump is one stop on the way down, but one stop doesn't prove a jump: a glide that runs
    // during a stall can arrive as one scroll event too. So this goes by what the page asked for
    // as well.
    for(const reducedMotion of ["no-preference", "reduce"]){
      test(`the page ${reducedMotion === "reduce" ? "jumps there with reduced motion" : "glides there otherwise"}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await open(page);
        await watch(page);
        await page.evaluate(() => {
          const go = window.scrollTo;
          window.asked = [];
          window.scrollTo = function(...args){   // Leaflet passes two numbers, not an object
            asked.push(args[0].behavior);
            return go.apply(this, args);
          };
        });
        await type(page, TALLEST);
        await shows(page);
        await atNav(page);
        if(reducedMotion === "reduce") expect(new Set(await page.evaluate(() => tops)).size).toBe(1);
        expect([...new Set(await page.evaluate(() => asked))]).toEqual([reducedMotion === "reduce" ? "auto" : "smooth"]);
      });
    }
  });
});

// The galaxy's list opens where the re-center button sits. Until 2026-11 the button lay over the
// list: it hid the first row's dot, and a click there cleared the search instead of picking the row.
test.describe("the galaxy search's list and the re-center button", () => {
  test.use({ viewport: { width: 1440, height: 900 } });   // the tallest list fits, so nothing moves
  const home = page => page.locator(".gx-home");
  const open = async (page, query = "robot") => {
    await page.goto("./#galaxy");
    await waitForApp(page);
    await page.locator("#gxSearch").fill(query);
    await expect(page.locator('#gxResults [role="option"]').first()).toBeVisible();
  };

  // A box with the focus goes over the button by itself, and pressing a row takes the focus away,
  // so only a real press and release shows the list going under the button.
  test("a click on the first row's left end picks it", async ({ page }) => {
    await open(page);
    const row = page.locator('#gxResults [role="option"]').first(), id = await row.getAttribute("data-id");
    const { x, y, height } = await row.boundingBox();
    await page.mouse.click(x + 12, y + height / 2);   // goes wherever a real click would, unlike row.click()
    await expect(page.locator("#gxSearch")).toHaveValue(DATA.find(d => d.id === id).name);
    expect(await page.evaluate(() => gxLocked && gxLocked.id), "the organization the search locked").toBe(id);
  });

  // The list would otherwise keep the button from the mouse for as long as it stayed open.
  test("the button can be clicked again after a click away", async ({ page }) => {
    await open(page);
    await page.locator("#gxCatLabel").click();
    await home(page).click();
    await expect(page.locator("#gxSearch")).toHaveValue("");
  });

  // Tab from the box lands on the button, with the list still open. A list that scrolls takes a
  // stop of its own first, so this one is short.
  test("with the focus on it, the button comes back on top", async ({ page }) => {
    await open(page, entry.name);
    await page.locator("#gxSearch").press("Tab");
    await expect(home(page)).toBeFocused();
    expect(await home(page).evaluate(button => {
      const { left, top, width, height } = button.getBoundingClientRect();
      return document.elementFromPoint(left + width / 2, top + height / 2) === button;
    }), "the button is what's at its spot on the screen").toBe(true);
  });
});

// #218. A pick centers its node in the galaxy, which starts most of a screen down the page, so until
// 2026-12 the node could end below the window: at 1440 × 900 the page stayed at the top, and the
// galaxy zoomed in and dimmed around a node that was out of sight. Where the list doesn't fit, the
// page has already moved for it, which is why a smaller window often hid this. The picks come as
// soon as the page is ready, while the layout still drifts, as a visitor's do.
test.describe("a galaxy search pick", () => {
  const GLIDE_MS = 800;   // longer than the page's glide to the galaxy, about 400 ms
  const open = async page => {
    await page.goto("./#galaxy");
    await waitForApp(page);
  };
  // Enter picks a result without the page scrolling to it.
  const pick = async (page, d) => {
    const input = page.locator("#gxSearch"), options = page.locator('#gxResults [role="option"][data-id]');
    await input.fill(d.name);
    await expect(page.locator(`#gxResults [data-id="${d.id}"]`)).toBeAttached();
    const place = await options.evaluateAll((all, id) => all.findIndex(o => o.dataset.id === id), d.id);
    for(let i = 0; i <= place; i++) await input.press("ArrowDown");
    await input.press("Enter");
    expect(await page.evaluate(() => gxLocked && gxLocked.id), "the organization the search locked").toBe(d.id);
  };
  // the node and its name, against the part of the window that shows under the nav
  const onScreen = (page, d) => expect.poll(() => page.evaluate(({ id, name }) => {
    const top = document.querySelector(".nav").getBoundingClientRect().bottom;
    const bottom = visualViewport.offsetTop + visualViewport.height;
    const n = gxNodes.find(x => x.id === id), r = n.r*gxScale, y = gxH/2 + gxOY + n.y*gxScale;
    const box = gxCanvas.getBoundingClientRect(), shown = (y0, y1) => box.top + y0 >= top && box.top + y1 <= bottom;
    const label = gxLabelBoxes.find(b => b.text === name);
    return { node: shown(y - r, y + r), name: !!label && shown(label.y0, label.y1) };
  }, d), "the node and its name").toEqual({ node: true, name: true });
  const other = DATA.find(d => d.cat !== entry.cat);

  for(const [width, height, moves, touch] of [[1440, 900, true], [1920, 1080, false], [390, 844, false, true]]){
    test.describe(`in a ${width} × ${height} window`, () => {
      test.use({ viewport: { width, height }, ...touch && { isMobile: true, hasTouch: true } });

      test(moves ? "brings the node on screen, then leaves the page alone" : "shows the node with the page at the top", async ({ page }) => {
        await open(page);
        await pick(page, entry);
        if(moves) await restsAtNav(page, 1, "galaxy");
        await page.waitForTimeout(GLIDE_MS);   // a glide that is about to start, or its last pixel
        await onScreen(page, entry);
        const y = await scrolled(page);
        if(!moves) expect(y).toBe(0);
        await pick(page, other);
        await page.waitForTimeout(GLIDE_MS);
        await onScreen(page, other);
        expect(await scrolled(page)).toBe(y);
      });
    });
  }

  // The search finds an organization whose category is off, and until 2026-12 the galaxy then went to
  // an empty spot, because nothing in that category is drawn.
  test("brings back the organization's category if it was off, and no other", async ({ page }) => {
    await open(page);
    const button = d => page.locator(`#gxCatBar [data-cat="${d.cat}"]`), inTree = page.locator(`#gxTree [data-node="${entry.id}"]`);
    for(const d of [entry, other]){
      await button(d).click();
      await expect(button(d)).toHaveAttribute("aria-pressed", "false");
    }
    await pick(page, entry);
    await expect(button(entry)).toHaveAttribute("aria-pressed", "true");
    await expect(button(other)).toHaveAttribute("aria-pressed", "false");
    await page.waitForTimeout(GLIDE_MS);
    await onScreen(page, entry);
    await expect(page.locator("#gxSearch")).toBeFocused();
    // the keyboard's list has it again too, as the entry Tab lands on
    await expect(inTree).toHaveAttribute("tabindex", "0");
    expect(await inTree.evaluate(el => !el.closest("[hidden]")), "the entry is in the list").toBe(true);
  });

  // The list has brought the page here, and that's far enough for the node too.
  test.describe("in a 1280 × 720 window", () => {
    test.use({ viewport: { width: 1280, height: 720 } });

    test("the page doesn't move a second time", async ({ page }) => {
      await open(page);
      await page.locator("#gxSearch").fill("robot");
      await restsAtNav(page, 1, "galaxy");
      await page.waitForTimeout(GLIDE_MS);
      await page.evaluate(() => { window.tops = []; addEventListener("scroll", () => tops.push(scrollY)); });
      await pick(page, entry);
      await page.waitForTimeout(GLIDE_MS);
      await onScreen(page, entry);
      expect(await page.evaluate(() => tops), "the page's stops").toEqual([]);
    });
  });

  // The keyboard stays up after a pick, and here it covers the galaxy's middle with the page at the
  // nav's place, so the page goes further and the search box gives way to the node.
  test.describe("on a phone on its side with its keyboard up", () => {
    test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

    test("the node ends above the keyboard", async ({ page }) => {
      await open(page);
      await page.evaluate(() => Object.defineProperty(window, "visualViewport", { value: { offsetTop: 0, height: 190 } }));
      await pick(page, entry);
      await onScreen(page, entry);
    });
  });

  // The layout drifts for seconds after the galaxy opens, and until 2026-12 it took the pick with
  // it, at times off the window. How far is down to chance (the layout starts from random places),
  // so these move the node themselves.
  test.describe("while the layout moves", () => {
    const offCenter = (page, d) => page.evaluate(id => {
      const n = gxNodes.find(x => x.id === id);
      return Math.hypot(gxOX + n.x*gxScale, gxOY + n.y*gxScale);
    }, d.id);
    // frames, not time: a busy machine can go 300 ms without drawing one
    const frames = (page, k = 10) => page.evaluate(async k => { while(k--) await new Promise(requestAnimationFrame); }, k);
    const staysCentered = async (page, d) => {
      await page.evaluate(id => { const n = gxNodes.find(x => x.id === id); n.x += 150; n.y += 100; }, d.id);
      await frames(page);
      expect(await offCenter(page, d), "px from the middle of the galaxy").toBeLessThan(1);
    };
    // a spot on the canvas, clear of the search box and the hint, with no node near it
    const emptySpot = page => page.evaluate(() => {
      const r = gxCanvas.getBoundingClientRect();
      for(let y = r.top + gxH/2; y < Math.min(r.bottom, innerHeight) - 20; y += 9) for(let x = 300; x < gxW - 300; x += 9){
        if(document.elementFromPoint(x, y) === gxCanvas && !gxNodeAt(x - r.left, y - r.top, 30)) return { x, y };
      }
      return null;
    });
    const openAndPick = async page => {
      await open(page);
      await pick(page, entry);
      await restsAtNav(page, 1, "galaxy");
      await page.waitForTimeout(GLIDE_MS);
    };
    const camera = page => page.evaluate(() => [gxOX, gxOY]);
    // Playwright can tap but not drag a finger or pinch, so the page gets the events fingers send.
    const fingers = (page, events) => page.evaluate(events => events.forEach(([type, points]) =>
      gxCanvas.dispatchEvent(Object.assign(new Event(type), { touches: points.map(([clientX, clientY]) => ({ clientX, clientY })) }))), events);
    const range = (from, to, step) => Array.from({ length: (to - from)/step + 1 }, (_, i) => from + i*step);
    const middle = page => page.evaluate(() => { const r = gxCanvas.getBoundingClientRect(); return { x: r.left + gxW/2, y: r.top + gxH/2 }; });

    test("the node stays in the middle, through a zoom too", async ({ page }) => {
      await openAndPick(page);
      await staysCentered(page, entry);
      const canvas = await page.locator("#galaxy").boundingBox(), scale = await page.evaluate(() => gxScale);
      await page.mouse.move(canvas.x + canvas.width/2 + 200, canvas.y + canvas.height/2);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -300);
      await page.keyboard.up("Control");
      await expect.poll(() => page.evaluate(() => gxScale)).toBeGreaterThan(scale);
      await staysCentered(page, entry);
    });

    test("it stays there through a pinch", async ({ page }) => {
      await openAndPick(page);
      const scale = await page.evaluate(() => gxScale);
      const two = d => [[600 - d, 600], [600 + d, 600]], one = d => two(d).slice(0, 1);
      // one finger lands, then the other, and they part
      await fingers(page, [["touchstart", one(40)], ["touchstart", two(40)], ...range(44, 80, 4).map(d => ["touchmove", two(d)])]);
      expect(await page.evaluate(() => gxScale), "the galaxy's scale").toBeCloseTo(scale*2);
      await staysCentered(page, entry);
      // they lift one by one, and the last still slides a little, which is no pan
      await fingers(page, [["touchend", one(80)], ["touchmove", one(84)], ["touchend", []]]);
      await staysCentered(page, entry);
    });

    test("a pan takes it from the middle for good", async ({ page }) => {
      await openAndPick(page);
      const from = await emptySpot(page);
      expect(from, "an empty spot on the canvas").not.toBeNull();
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x - 250, from.y, { steps: 5 });
      await page.mouse.up();
      await frames(page);
      expect(await offCenter(page, entry), "px from the middle of the galaxy").toBeGreaterThan(150);
    });

    test("so does a finger's pan", async ({ page }) => {
      await openAndPick(page);
      const at = x => [[x, 600]];
      await fingers(page, [["touchstart", at(600)], ...range(580, 350, -10).map(x => ["touchmove", at(x)]), ["touchend", []]]);
      await frames(page);
      expect(await offCenter(page, entry), "px from the middle of the galaxy").toBeGreaterThan(150);
    });

    test("the node can be dragged, and stays under the pointer", async ({ page }) => {
      await openAndPick(page);
      const { x, y } = await middle(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      expect(await page.evaluate(() => gxDrag && gxDrag.id), "the node pressed").toBe(entry.id);
      await page.mouse.move(x + 200, y + 40, { steps: 5 });
      await expect.poll(() => page.evaluate(id => {
        const n = gxNodes.find(x => x.id === id);
        return Math.hypot(gxOX + n.x*gxScale - 200, gxOY + n.y*gxScale - 40);
      }, entry.id), "px from the pointer").toBeLessThan(2);
      await page.mouse.up();
    });

    // A hand moves the mouse a pixel or two in a click, which used to count as dragging the node.
    test("a click on the node opens it, and leaves it in the middle", async ({ page }) => {
      await openAndPick(page);
      const { x, y } = await middle(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 2, y + 1);
      await page.mouse.up();
      await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
      await expect(page.locator("#drName")).toHaveText(entry.name);
      await staysCentered(page, entry);
    });

    // The page gets a mouse's own events here, so the press lands on the node wherever the layout has it.
    test("a slow click on another node opens that one", async ({ page }) => {
      await openAndPick(page);
      const press = await page.evaluate(() => {
        const r = gxCanvas.getBoundingClientRect(), spot = n => [gxW/2 + gxOX + n.x*gxScale, gxH/2 + gxOY + n.y*gxScale];
        const n = gxNodes.find(n => { const [x, y] = spot(n); return !n.hub && n !== gxPick && x > 0 && x < gxW && y > 0 && y < gxH && gxNodeAt(x, y) === n; });
        const [x, y] = spot(n);
        window.mouse = (target, type, init = {}) => target.dispatchEvent(new PointerEvent(type,
          { bubbles: true, pointerType: "mouse", clientX: r.left + x, clientY: r.top + y, ...init }));
        mouse(gxCanvas, "pointerdown");
        return { name: n.name, x, y };
      });
      await page.waitForTimeout(500);
      const slid = await page.evaluate(({ name, x, y }) => {
        const n = gxNodes.find(n => n.name === name);
        return Math.hypot(gxW/2 + gxOX + n.x*gxScale - x, gxH/2 + gxOY + n.y*gxScale - y);
      }, press);
      await page.evaluate(() => { mouse(window, "pointerup"); mouse(gxCanvas, "click"); });
      expect(slid, "px the node slid under the pointer").toBeLessThan(1);
      await expect(page.locator("#drName")).toHaveText(press.name);
      await staysCentered(page, entry);
    });

    test("hiding its category leaves the galaxy where it is, and bringing it back finds the node in the middle", async ({ page }) => {
      await openAndPick(page);
      const category = page.locator(`#gxCatBar [data-cat="${entry.cat}"]`);
      await category.click();
      await expect(category).toHaveAttribute("aria-pressed", "false");
      const before = await camera(page);
      await frames(page);
      expect(await camera(page)).toEqual(before);
      await category.click();
      await staysCentered(page, entry);
    });

    test("clearing the pick leaves the galaxy where it is", async ({ page }) => {
      await openAndPick(page);
      await page.keyboard.press("Escape");
      expect(await page.evaluate(() => gxLocked)).toBeNull();
      const before = await camera(page);
      await frames(page);
      expect(await camera(page)).toEqual(before);
    });

    test("the keys can take the galaxy to a node out of view", async ({ page }) => {
      await openAndPick(page);
      // the farthest organization, at a zoom that leaves it outside the canvas
      const far = await page.evaluate(id => {
        gxScale = 4;
        const a = gxNodes.find(x => x.id === id), away = n => Math.hypot(n.x - a.x, n.y - a.y);
        return gxNodes.filter(n => !n.hub).sort((m, n) => away(n) - away(m))[0].id;
      }, entry.id);
      await frames(page, 2);
      expect(await offCenter(page, { id: far })).toBeGreaterThan(await page.evaluate(() => Math.hypot(gxW, gxH)/2));
      // read at once, because nothing follows this node and the layout soon carries it off
      const { off, at } = await page.evaluate(id => {
        gxTreeCurrent(id); document.querySelector(`#gxTree [data-node="${id}"]`).focus();
        const n = gxNodes.find(x => x.id === id);
        return { off: Math.hypot(gxOX + n.x*gxScale, gxOY + n.y*gxScale), at: [gxOX, gxOY] };
      }, far);
      expect(off, "px from the middle of the galaxy").toBeLessThan(1);
      await frames(page);
      expect(await camera(page), "where the camera is, not back at the pick").toEqual(at);
    });

    test("going on to another node in view with the keys leaves the galaxy where it is", async ({ page }) => {
      await openAndPick(page);
      const before = await page.evaluate(id => {
        const a = gxNodes.find(x => x.id === id), away = n => Math.hypot(n.x - a.x, n.y - a.y);
        const near = gxNodes.filter(n => !n.hub && n !== a).sort((m, n) => away(m) - away(n))[0];
        gxTreeCurrent(near.id); document.querySelector(`#gxTree [data-node="${near.id}"]`).focus();
        return [gxOX, gxOY];
      }, entry.id);
      await frames(page);
      expect(await camera(page)).toEqual(before);
    });
  });
});

// The Founder Journey's organizations were spans that took only a click until 2026-11. As
// buttons, Tab reaches them from the Journey's tab, Enter opens one, and closing its drawer
// puts focus back on it.
test("the Founder Journey's organizations can be reached with Tab and opened with Enter", async ({ page }) => {
  await page.goto("./#journey");
  await waitForApp(page);
  const chip = page.locator("#jrPanel .chip").first(), name = (await chip.textContent()).trim();
  await page.locator('.tab[data-view="journey"]').focus();
  const onChip = () => page.evaluate(() => document.activeElement.matches("#jrPanel .chip"));
  for(let i = 0; i < 60 && !(await onChip()); i++) await page.keyboard.press("Tab");
  await expect(chip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#drawer")).toHaveClass(/\bopen\b/);
  await expect(page.locator("#drName")).toHaveText(name);
  await page.keyboard.press("Escape");
  await expect(page.locator("#drawer")).not.toHaveClass(/\bopen\b/);
  await expect(chip).toBeFocused();
});

// The Founder Journey's stages were divs that took only a click until 2026-11, so the keyboard
// saw stage 1 and nothing else. As buttons they say which stage is chosen (aria-pressed), and
// the focus stays on the chosen one when the stepper redraws.
test("the Founder Journey's stages can be chosen by keyboard", async ({ page }) => {
  await page.goto("./#journey");
  await waitForApp(page);
  const step = n => page.locator(`#stepper .step[data-n="${n}"]`);
  await expect(step(1)).toHaveAttribute("aria-pressed", "true");
  await step(1).focus();
  await page.keyboard.press("Tab");
  await expect(step(2)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(step(2)).toHaveAttribute("aria-pressed", "true");
  await expect(step(1)).toHaveAttribute("aria-pressed", "false");
  await expect(step(2)).toBeFocused();
  await expect(page.locator("#jrPanel h3")).toContainText(ATLAS.STAGES.find(s => s.n === 2).t);
});

// "Full details →" in a pin's popup was a span until 2026-11, and Leaflet puts popups after
// every pin in the tab order, so the keyboard could not reach it. The popup now takes the
// focus when it opens, and gives it back when it closes or Escape is pressed inside it.
test("a pin's popup takes the focus, so the keyboard can open its details", async ({ page }) => {
  await page.goto("./");
  await waitForApp(page);
  const input = page.locator("#mapSearch"), details = page.locator(".leaflet-popup .pop-btn");
  await input.fill(entry.name);   // a pick flies to street zoom, where no pin is clustered
  const ids = await page.locator('#mapResults [role="option"][data-id]').evaluateAll(els => els.map(el => el.dataset.id));
  expect(ids, `${entry.name} among the results`).toContain(entry.id);
  for(let i = 0; i <= ids.indexOf(entry.id); i++) await input.press("ArrowDown");
  await input.press("Enter");
  await expect(details).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#drName")).toHaveText(entry.name);
  await page.keyboard.press("Escape");   // closes the drawer
  await expect(details).toBeFocused();
  await page.keyboard.press("Escape");   // then the popup
  await expect(page.locator(".leaflet-popup")).toHaveCount(0);
  await expect(input).toBeFocused();

  // a pin opens its popup with Enter, and gets the focus back when the popup's × closes it
  const pinFocused = () => page.evaluate(id => document.activeElement === markers[id].getElement(), entry.id);
  await page.evaluate(id => markers[id].getElement().focus(), entry.id);
  await page.keyboard.press("Enter");
  await expect(details).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".leaflet-popup-close-button")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".leaflet-popup")).toHaveCount(0);
  expect(await pinFocused(), "the focus back on the pin").toBe(true);
});

// The Directory's category chips were spans that took only a click until 2026-11. As buttons
// they say which categories show (aria-pressed), as the "I need…" chips beside them do.
test("the Directory's category chips work by keyboard and say which categories show", async ({ page }) => {
  await page.goto("./#directory");
  await waitForApp(page);
  const cats = Object.keys(ATLAS.CATS).length, pressed = page.locator('#catChips .cat-chip[aria-pressed="true"]');
  const first = page.locator("#catChips .cat-chip").first(), cat = await first.getAttribute("data-cat");
  await expect(pressed).toHaveCount(cats);
  await first.focus();
  await page.keyboard.press("Enter");   // with every category showing, a chip shows its own alone
  await expect(pressed).toHaveCount(1);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#cards .card")).toHaveCount(DATA.filter(d => d.cat === cat).length);
  await page.keyboard.press("Space");   // and turning that one off shows them all again
  await expect(pressed).toHaveCount(cats);
  await expect(page.locator("#cards .card")).toHaveCount(DATA.length);
});

// The tile provider sends a credit with its tiles, as HTML. Until Jan. 2027 the map showed that text as it
// came, so whoever could change it could run code on this site's address: the map's own credit was under a
// name the plugin ignores. 3D Lenses does show the provider's credit, cleaned by MapLibre, but MapLibre
// 5.24.0 let some of it through (CVE-2026-85061). Nothing here asks the provider for anything.
const TILE_CREDIT = 'Fixture credit <details open onload="1" ontoggle="window.creditRan = true">x</details><img src="x:" onload="1" onerror="window.creditRan = true">';
for(const [name, url, credit] of [["map", "./", ".leaflet-control-attribution"], ["3D page's map", "./atlas3d.html", ".maplibregl-ctrl-attrib-inner"]])
  for(const theme of ["dark", "light"])
    test(`a script in the tile provider's credit doesn't run on the ${name}, in ${theme} theme`, async ({ page }) => {
      const headers = { "access-control-allow-origin": "*" };
      await page.addInitScript(t => localStorage.setItem("toa-atlas-theme", t), theme);
      await page.route("https://tiles.openfreemap.org/**", route => {
        const { pathname } = new URL(route.request().url());
        if(pathname === "/planet") return route.fulfill({ headers, json: { tilejson: "3.0.0", tiles: ["https://tiles.openfreemap.org/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14, attribution: TILE_CREDIT } });
        if(pathname.startsWith("/styles/")) return route.fulfill({ headers, path: path.join(ROOT, "map-style-dark.json"), contentType: "application/json" });
        return route.abort();
      });
      await page.goto(url);
      if(url === "./"){
        // until the map has loaded, so the credit that comes with the tiles has had its turn
        await page.waitForFunction(() => mapTiles?.getMaplibreMap()?.getSource("openmaptiles")?.attribution?.includes("Fixture credit"), null, { timeout: 30_000 });
        await page.waitForFunction(() => mapTiles.getMaplibreMap().loaded(), null, { timeout: 30_000 });
      } else await expect(page.locator(credit)).toContainText("Fixture credit", { timeout: 30_000 });
      // the same two elements, added after the credit's: once both have had their event, so has any of its own
      await page.evaluate(() => new Promise(done => {
        const d = document.createElement("details"), img = document.createElement("img"); let left = 2;
        d.ontoggle = img.onerror = () => { if(!--left) done(); };
        document.body.append(d, img); d.open = true; img.src = "x:";
      }));
      expect(await page.evaluate(() => window.creditRan)).toBeUndefined();
      await expect(page.locator(`${credit} :is([onload], [onerror], [ontoggle])`)).toHaveCount(0);
      if(url === "./") await expect(page.locator(credit)).toHaveText(/OpenFreeMap © OpenMapTiles Data from OpenStreetMap$/);
    });
