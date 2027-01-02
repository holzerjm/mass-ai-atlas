/* Search, in the founder's words (see docs/testing.md). The three search boxes share one word-by-
   word search. Until 2026-11 each looked for the whole query as one exact string, so a sentence
   found nothing and the atlas's own spelling decided what a founder could find. */
const { test, expect, DATA, byId, waitForApp } = require("./helpers/atlas");

const shownIds = page => page.locator("#cards .card .card-open").evaluateAll(els => els.map(el => el.textContent));
// The box waits 220 ms after the last keystroke, so go by the count: empty the box, then search.
async function search(page, text){
  const all = `${DATA.length} of ${DATA.length} organizations`, count = page.locator("#dirCount");
  await page.locator("#dirSearch").fill("");
  await expect(count).toHaveText(all);
  await page.locator("#dirSearch").fill(text);
  await expect(count).not.toHaveText(all);
}
test.beforeEach(async ({ page }) => {
  await page.goto("./#directory");
  await waitForApp(page);
});

// Hyphens, plurals and a different form of a word found different entries, or none.
test("the Directory's search ignores hyphens and plurals, and knows founders' words", async ({ page }) => {
  await search(page, "wet lab");
  expect(await shownIds(page)).toContain(byId.labcentral.name);   // its entry says "wet-lab"
  await search(page, "women");
  expect(await shownIds(page)).toContain(byId.january.name);      // its entry says "Woman-led"
  await search(page, "accelerators");
  expect(await shownIds(page)).toContain(byId.masschallenge.name);
});

// "grant" missed 8 of the 17 entries that offer grants, MassChallenge among them, because the
// search never read `offers`.
test("searching for a need finds every entry that offers it", async ({ page }) => {
  for(const [word, offer] of [["grant", "grants"], ["gpu", "compute"], ["pilot", "customers"], ["mentor", "mentorship"]]){
    await search(page, word);
    const names = await shownIds(page);
    for(const d of DATA.filter(d => d.offers.includes(offer))) expect(names, `"${word}" finds ${d.name}`).toContain(d.name);
  }
});

test("several words must all match, wherever each one is", async ({ page }) => {
  await search(page, "robotics Seaport");
  const names = await shownIds(page);
  expect(names).toContain(byId.massrobotics.name);
  expect(names).not.toContain(byId.bdyn.name);   // robotics, but in Waltham
  await expect(page.locator("#dirCount")).not.toContainText("closest");
});

// An address often names only a neighborhood or a campus: "Kendall Sq", "Seaport", "Allston". Until
// 2026-11 the search read the address alone, so "Cambridge" missed the MIT-IBM lab and "Boston" the
// Kempner Institute: 15 entries named their city nowhere. The search reads each entry's town too.
test("a city finds every entry in it, whatever its address calls the place", async ({ page }) => {
  const named = d => d.loc.toLowerCase().includes(d.town.toLowerCase());
  // every town that some entry's address leaves out, and one that every address names
  const leftOut = [...new Set(DATA.filter(d => !named(d)).map(d => d.town))];
  const spelled = DATA.map(d => d.town).find(t => !leftOut.includes(t));
  expect(leftOut.length, "no address leaves its town out, so this test proves nothing").toBeGreaterThan(0);
  for(const town of [...leftOut, spelled]){
    await search(page, town);
    const names = await shownIds(page);
    for(const d of DATA.filter(d => d.town === town)) expect(names, `"${town}" finds ${d.name}`).toContain(d.name);
  }
  // and beside another word: everything in that town that offers funding, and nothing from a
  // town away that never mentions it
  const town = leftOut[0], funds = d => d.offers.includes("funding");
  const away = DATA.find(d => funds(d) && d.town !== town && !JSON.stringify(d).toLowerCase().includes(town.toLowerCase()));
  await search(page, `funding ${town}`);
  const names = await shownIds(page);
  for(const d of DATA.filter(d => funds(d) && d.town === town)) expect(names, `"funding ${town}" finds ${d.name}`).toContain(d.name);
  expect(names).not.toContain(away.name);
  await expect(page.locator("#dirCount")).not.toContainText("closest");
});

// Until 2027-01 "western massachusetts" found 2 of the 11 entries there, the two whose text says so.
test("a region or a county finds every entry in its towns, by each of its names", async ({ page }) => {
  const found = await page.evaluate(() => {
    const places = [...Object.keys(COUNTY_TOWNS).map(c => ({ names: [foldText(c) + " county"], counties: [c] })), ...SEARCH_REGIONS];
    return places.flatMap(({ names, counties, towns }) => names.map(name => {
      const r = searchEntries(name), ids = r.list.map(d => d.id).join();
      const other = [`the ${name}`, `the ${name} area`, `${name} region`, `${name}, MA`, name.replace(/ mass$/, " MA")].filter(q => searchEntries(q).list.map(d => d.id).join() !== ids);
      return { name, other, towns: [...(counties || []).map(c => COUNTY_TOWNS[c]), towns].filter(Boolean).join(", ").split(", "), ids: r.list.map(d => d.id), exact: r.exact, read: r.read };
    }));
  });
  test.skip(!found.length, "this atlas names no regions");
  const says = (d, name) => ` ${[d.name, d.loc, d.desc, d.why, ...d.tags].join(" ").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ")} `.includes(` ${name}`);
  for(const { name, other, towns, ids, exact, read } of found){
    const there = DATA.filter(d => towns.includes(d.town));
    for(const d of there) expect(ids, `"${name}" finds ${d.name}, in ${d.town}`).toContain(d.id);
    // and nothing from elsewhere, unless its own text names the region by one of its names
    const same = found.filter(f => f.towns.join() === towns.join()).map(f => f.name);
    for(const id of ids.filter(id => !towns.includes(byId[id].town))) expect(same.some(n => says(byId[id], n)), `"${name}" finds ${byId[id].name}, in ${byId[id].town}`).toBe(true);
    if(there.length) expect(exact, `"${name}" finds entries there, not the closest ones`).toBe(true);
    expect(read, `"${name}" is read as it was typed`).toEqual([]);
    expect(other, `and finds the same with more of the place's name around it`).toEqual([]);
  }
  // beside another word, through the box itself: everything there that offers it, and nothing from elsewhere
  const has = f => DATA.filter(d => f.towns.includes(d.town) && d.offers.includes("mentorship"));
  const one = found.find(f => has(f).length > 1 && has(f).length < 20);
  if(!one) return;   // a small atlas may have none
  await search(page, `mentors in ${one.name}`);
  const names = await shownIds(page);
  for(const d of has(one)) expect(names, `"mentors in ${one.name}" finds ${d.name}`).toContain(d.name);
  for(const d of DATA.filter(d => names.includes(d.name) && !one.towns.includes(d.town))) expect(says(d, one.name), `"mentors in ${one.name}" finds ${d.name}, in ${d.town}`).toBe(true);
  await expect(page.locator("#dirCount")).not.toContainText("closest");
  // "mass" after a region is the state, unless it begins a name of its own
  await search(page, "boston area mass robotics");
  expect((await shownIds(page))[0]).toMatch(/^MassRobotics/);
});

// A part of a region's name isn't the region: "boston" would be everything in Greater Boston, and
// "south boston" the South Shore.
test("one word of a region's name doesn't bring in the region", async ({ page }) => {
  const { codes, parts } = await page.evaluate(() => {
    const names = SEARCH_REGIONS.flatMap(r => r.names);
    const parts = [...new Set(names.filter(n => n.includes(" ")).flatMap(n => n.split(" ")))].filter(w => w.length > 2 && !names.includes(w));
    return { codes: parts.map(w => [w, DATA.filter(d => termWeight(d, { forms: [w] }) && !["name", "vocab", "place", "cat", "text"].some(f => hasForm(searchDoc(d)[f], w)) && !searchDoc(d).called[2].split(" ").includes(w)).map(d => d.id)]).filter(([, ids]) => ids.length), parts };
  });
  test.skip(!parts.length, "this atlas names no regions of two words");
  expect(codes).toEqual([]);
});

// The lists in index.html against the validator's: a town left out would never be found by region.
test("every town is in one county, and every region is made of real towns", async ({ page }) => {
  const { TOWNS } = require("../scripts/towns.js");
  const { counties, regions } = await page.evaluate(() => ({ counties: COUNTY_TOWNS, regions: SEARCH_REGIONS }));
  test.skip(!Object.keys(counties).length || !TOWNS.length, "this atlas lists no towns");
  expect(Object.values(counties).flatMap(t => t.split(", ")).sort()).toEqual([...TOWNS].sort());
  for(const r of regions){
    expect((r.counties || []).filter(c => !counties[c]), r.names[0]).toEqual([]);
    const towns = [...(r.counties || []).map(c => counties[c]), r.towns].filter(Boolean).join(", ").split(", ");
    expect(towns.filter(t => !TOWNS.includes(t)), r.names[0]).toEqual([]);
    expect(towns.filter((t, i) => towns.indexOf(t) !== i), `${r.names[0]}: a town twice`).toEqual([]);
  }
  const names = regions.flatMap(r => r.names);
  expect(names.filter((n, i) => names.indexOf(n) !== i), "a name given to two regions").toEqual([]);

  // Written out, because every check above reads the lists it is checking: a town in each of this
  // atlas's regions, and how many the region has. Change one here when you change its list.
  if(!TOWNS.includes("Pittsfield")) return;   // another region's atlas
  const known = { "western mass": ["Pittsfield", 101], berkshires: ["North Adams", 32], "pioneer valley": ["Northampton", 69],
    "central mass": ["Worcester", 60], "north central mass": ["Fitchburg", 26], "blackstone valley": ["Uxbridge", 11],
    metrowest: ["Framingham", 23], "greater boston": ["Cambridge", 101], "merrimack valley": ["Lowell", 23], "north shore": ["Salem", 19],
    "cape ann": ["Gloucester", 4], "northeastern mass": ["Lowell", 42], "south shore": ["Quincy", 25], "south coast": ["New Bedford", 16],
    "southeastern mass": ["Brockton", 44], "cape cod": ["Falmouth", 15], "marthas vineyard": ["Edgartown", 6], "the islands": ["Nantucket", 8],
    "cape and islands": ["Falmouth", 23], "berkshire county": ["Pittsfield", 32], "worcester county": ["Worcester", 60], "middlesex county": ["Cambridge", 54] };
  const inEach = await page.evaluate(known => Object.fromEntries(Object.entries(known).map(([name, [town]]) => {
    const towns = [...regionsOf].filter(([, codes]) => codes.includes((searchSame.get(name) || [])[0])).map(([t]) => t);
    return [name, [towns.includes(town) ? town : "", towns.length]];
  })), known);
  expect(inEach).toEqual(known);
  expect(regions.length, "a region with no town named here").toBe(Object.keys(known).filter(n => !n.endsWith(" county")).length);
});

// An entry marked statewide seldom uses the word itself: until 2026-11 "statewide" found 2 of the
// 10 so marked. The search reads the mark, and knows a few other ways a founder says it.
test("\"statewide\" finds every entry that serves the whole state, however a founder says it", async ({ page }) => {
  const marked = DATA.filter(d => d.statewide);
  expect(marked.length, "no entry is marked statewide, so this test proves nothing").toBeGreaterThan(0);
  for(const words of ["statewide", "state-wide", "across the state", "anywhere in Massachusetts"]){
    await search(page, words);
    const names = await shownIds(page);
    for(const d of marked) expect(names, `"${words}" finds ${d.name}`).toContain(d.name);
    await expect(page.locator("#dirCount")).not.toContainText("closest");
  }
  // beside a need: every marked entry that offers it
  await search(page, "statewide compute");
  const names = await shownIds(page);
  for(const d of marked.filter(d => d.offers.includes("compute"))) expect(names, `"statewide compute" finds ${d.name}`).toContain(d.name);
});

// One or two letters match a whole word only, or "ai" would find "air" and "vc" anything.
test("a word matches at the start of a word, and a short word only as a whole word", async ({ page }) => {
  await search(page, "robot");
  expect(await shownIds(page)).toContain(byId.massrobotics.name);
  await search(page, "bu");
  const names = await shownIds(page);
  expect(names).toContain(byId.buai.name);
  expect(names).not.toContain(byId.bdyn.name);   // Boston Dynamics: "built" and "business" don't count
});

// Every full sentence used to return nothing. Now the closest entries come back best first, the
// page says none matched every word, and each card shows what it matched on.
test("a founder's sentence finds the closest entries, and says that is what they are", async ({ page }) => {
  await search(page, "Six of us, seed-stage robotics. What we actually need is GPU time and a lab bench we can leave hardware on overnight.");
  await expect(page.locator("#dirCount")).toContainText("none match every word, closest first");
  await expect(page.locator("#dirCount")).not.toContainText("showing");   // nothing here is misspelled
  expect(await shownIds(page)).toContain(byId.massrobotics.name);
  await expect(page.locator("#dirSort option").first()).toHaveText("Sort: Best match");
  await expect(page.locator("#cards .card .match-tag").first()).toBeVisible();
  await page.locator("#dirSearch").fill("");
  await expect(page.locator("#dirCount")).toHaveText(`${DATA.length} of ${DATA.length} organizations`);
  await expect(page.locator("#dirSort option").first()).toHaveText("Sort: A → Z");
  await expect(page.locator("#cards .card .match-tag")).toHaveCount(0);
});

test("a word nothing matches finds nothing, and clearing brings everything back", async ({ page }) => {
  await search(page, "zzzzzz");
  await expect(page.locator("#dirCount")).toHaveText(`0 of ${DATA.length} organizations`);
  await page.locator(".dir-count-row .filter-clear").click();
  await expect(page.locator("#dirSearch")).toHaveValue("");
  await expect(page.locator("#cards .card")).toHaveCount(DATA.length);
  await expect(page.locator(".dir-count-row .filter-clear")).toBeHidden();
});

// Every word had to match, "find" and "firms" among them: until 2026-12 "find funding" showed one
// entry, an AI company and no funder at all, and "vc firms" 23 of the 56 that "vc" does.
test("words for what someone is doing don't rule an entry out", async ({ page }) => {
  for(const [asked, meant] of [["find funding", "funding"], ["raise money", "funding"], ["apply for grants", "grants"],
    ["rent lab space", "lab space"], ["join a community", "community"], ["vc firms", "vc"], ["startup accelerators", "accelerators"]]){
    await search(page, meant);
    const names = (await shownIds(page)).sort();
    expect(names.length, `"${meant}" finds too little to prove anything`).toBeGreaterThan(5);
    await search(page, asked);
    expect((await shownIds(page)).sort(), `"${asked}" finds what "${meant}" does`).toEqual(names);
    await expect(page.locator("#dirCount")).not.toContainText("closest");
  }
});

// Until 2026-12 "health care" found 4 entries and "healthcare" 29, and "lab central" missed LabCentral.
test("a word finds the same entries written as one word or as two", async ({ page }) => {
  for(const [two, one] of [["health care", "healthcare"], ["deep tech", "deeptech"], ["life sciences", "lifesciences"]]){
    await search(page, two);
    const names = (await shownIds(page)).sort();
    expect(names.length, `"${two}" finds nothing, so this proves nothing`).toBeGreaterThan(0);
    await search(page, one);
    expect((await shownIds(page)).sort(), `"${one}" finds what "${two}" does`).toEqual(names);
  }
  for(const [typed, id] of [["lab central", "labcentral"], ["tech stars", "techstars"], ["mass challenge", "masschallenge"]]){
    await search(page, typed);
    expect((await shownIds(page))[0], `"${typed}" finds it first`).toBe(byId[id].name);
  }
  // "mass" and "ai" make MassAI's name, and must still find the AI Hub, which has them apart
  await search(page, "mass ai hub");
  expect((await shownIds(page))[0]).toBe(byId.aihub.name);
});

// Most slips of one letter found nothing until 2026-12. Now the closest word is searched for instead,
// and the page says which. A word that isn't a slip has to stay as it is, or "police" finds "policy".
test("a slip in a word still finds it, and the page says what it searched for", async ({ page }) => {
  const count = page.locator("#dirCount");
  for(const [typed, meant] of [["robtics", "robotics"], ["accelarator", "accelerator"], ["investers", "investors"], ["bosotn", "boston"]]){
    await search(page, meant);
    const names = await shownIds(page);
    await expect(count).not.toContainText("showing");
    await search(page, typed);
    expect(await shownIds(page), `"${typed}" finds what "${meant}" does`).toEqual(names);
    await expect(count).toContainText(`showing “${meant}” for “${typed}”`);
  }
  // in a region's name, where the corrected word has to join the one before it
  expect(await page.evaluate(() => {
    const ids = q => searchEntries(q).list.map(d => d.id).join();
    return [ids("western massachusets") === ids("western massachusetts"), searchEntries("western massachusets").read];
  })).toEqual([true, [["massachusets", "massachusetts"]]]);
  for(const word of ["police", "mental", "tumor", "inventors", "Acton", "Bolton", "masks", "country", "store", "inland", "spore"]){
    expect(await page.evaluate(w => searchEntries(w).read, word), `"${word}" is a word of its own`).toEqual([]);
  }
});

// "startup" describes the word after it, but "startups in Boston" asks for startups. A longer
// question has words few entries say, "Massachusetts" among them, and must not come down to the one
// or two that happen to say them all: those come first, and the closest follow.
test("a question keeps the word it is about, and a long one doesn't end in one or two chance matches", async ({ page }) => {
  await search(page, "Boston");
  const all = (await shownIds(page)).length;
  await search(page, "startups in Boston");
  const startups = (await shownIds(page)).length;
  expect(startups).toBeGreaterThan(0);
  expect(startups).toBeLessThan(all);
  await search(page, "support for climate startups in Massachusetts");
  const names = await shownIds(page);
  for(const id of ["greentown", "masscec"]) expect(names).toContain(byId[id].name);
  // only one entry matches every word of this today, so the closest follow it, and the count says so
  await search(page, "startup competition prize money");
  expect((await shownIds(page)).length).toBeGreaterThan(3);
  const { exact } = await page.evaluate(() => searchEntries("startup competition prize money"));
  if(!exact) await expect(page.locator("#dirCount")).toContainText(/(few|none) match every word, closest first/);
});

test("an organization's own name finds it first", async ({ page }) => {
  const missed = await page.evaluate(() => DATA.map(d => [d.name, searchEntries(d.name).list[0]?.name]).filter(([name, first]) => first !== name));
  expect(missed).toEqual([]);
  // and beside another word, by its full name or its short one
  for(const [typed, id] of [["Boston Tech Week hackathon", "techweek"], ["MLSC grants", "mlsc"], ["DIU", "diu"]]){
    await search(page, typed);
    expect((await shownIds(page))[0], `"${typed}" finds it first`).toBe(byId[id].name);
  }
});

// The note is a row of the list, but not a result: the arrow keys and Enter must pass over it.
test("the map's and the galaxy's boxes say what they searched for, and Enter still picks the first result", async ({ page }) => {
  for(const [view, box, list] of [["map", "#mapSearch", "#mapResults"], ["galaxy", "#gxSearch", "#gxResults"]]){
    await page.locator(`.tab[data-view="${view}"]`).click();
    await page.locator(box).fill("masschalenge");
    await expect(page.locator(`${list} [role="option"]`).first()).toHaveText("Showing “masschallenge” for “masschalenge”");
    await expect(page.locator(`${list} ~ [role="status"]`)).toHaveText("Showing “masschallenge” for “masschalenge”");
    await expect(page.locator(`${list} [data-id]`).first()).toHaveText(byId.masschallenge.name);
    await page.locator(box).press("ArrowDown");
    await expect(page.locator(`${list} [aria-selected="true"]`)).toHaveText(byId.masschallenge.name);
    await page.locator(box).press("Enter");
    await expect(page.locator(box)).toHaveValue(byId.masschallenge.name);
  }
});

test("the map's and the galaxy's searches use the same words", async ({ page }) => {
  await page.locator('.tab[data-view="map"]').click();
  await page.locator("#mapSearch").fill("wet lab");
  await expect(page.locator(`#mapResults [data-id="labcentral"]`)).toBeVisible();
  await page.locator('.tab[data-view="galaxy"]').click();
  await page.locator("#gxSearch").fill("wet lab");
  await expect(page.locator(`#gxResults [data-id="labcentral"]`)).toBeVisible();
});

// What someone types must never reach the address: a link, a server log or an analytics beacon
// should not carry a founder's own sentence.
test("what someone types stays out of the address", async ({ page }) => {
  await search(page, "our secret idea for radiology");
  await page.locator("#needChips .need-chip").first().click();
  await expect(page).toHaveURL(/need=/);
  expect(page.url()).not.toContain("radiology");
  expect(page.url()).not.toContain("secret");
});
