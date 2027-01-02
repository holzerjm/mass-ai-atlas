/* The pages search engines and link previews read (scripts/build-pages.js), one for each
   organization and each founder pathway, and the preview tags on the atlas's own pages.
   tests/helpers/pages.js builds and serves the pages. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const yaml = require("js-yaml");
const { spawnSync } = require("child_process");
const AxeBuilder = require("@axe-core/playwright").default;
const { test, expect, ROOT, ATLAS, DATA, byId, waitForApp } = require("./helpers/atlas");
const { buildPages, servePages } = require("./helpers/pages");

// Every page in the tree: the .html files at its top, and each folder with an index.html. Read
// from the tree, so a new page fails the tests below until it has its tags and its sitemap line.
const LIVE_PAGES = fs.readdirSync(ROOT, { withFileTypes: true })
  .filter((f) => !f.name.startsWith(".") && !["node_modules", "playwright-report", "e"].includes(f.name))
  .map((f) => (f.isDirectory() ? `${f.name}/index.html` : f.name))
  .filter((f) => f.endsWith(".html") && fs.existsSync(path.join(ROOT, f)));

// The Founder Journey's pathways, as tests/pathways.spec.js reads them. A copy may have none.
const PATHS = yaml.load(fs.readFileSync(path.join(ROOT, "data", "pathways.yml"), "utf8"), { schema: yaml.CORE_SCHEMA }) || [];
// The pathway with the most organizations.
const longest = [...PATHS].sort((a, b) => b.steps.flatMap((s) => s.entries || []).length - a.steps.flatMap((s) => s.entries || []).length)[0];
const byName = (ids) => (ids || []).map((id) => byId[id]).sort((a, b) => a.name.localeCompare(b.name));

let out;
test.beforeAll(() => {
  out = buildPages();
});
test.afterAll(() => { if(out) fs.rmSync(out, { recursive: true, force: true }); });

const built = (...p) => fs.readFileSync(path.join(out, ...p), "utf8");
const inTree = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const unescape = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const meta = (html, name) => {
  const all = [...html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)">/g)].filter((m) => m[1] === name);
  expect(all.length, `${name} tags on the page`).toBe(1);
  return unescape(all[0][2]);
};
const canonical = (html) => (html.match(/<link rel="canonical" href="([^"]+)">/) || [])[1];
// The address every other page and the builder must agree with. Read from index.html, so a copy
// of the atlas doesn't set it here.
const BASE = canonical(inTree("index.html"));
// The words the panel uses for each value of `offers`; the builder has its own list of them.
const OFFER_WORDS = Object.fromEntries([...inTree("index.html").match(/const OFFERS_META = \{([\s\S]*?)\n\};/)[1]
  .matchAll(/(\w+):\s*\{icon:"[^"]*",\s*label:"([^"]*)"\}/g)].map((m) => [m[1], m[2]]));

// An entry with every part a page can show. A copy of the atlas may not have one yet.
const isFull = (d) => d.firstMove && d.why && (d.facts || []).length && (d.links || []).some((x) => byId[x]);
const full = DATA.find(isFull) || DATA[0];

test("every organization has a page that names itself as the address to list, and never leaves by itself", () => {
  for(const d of DATA){
    const html = built("e", d.id, "index.html");
    const url = `${BASE}e/${d.id}/`;
    expect(canonical(html), d.id).toBe(url);
    expect(meta(html, "og:url"), d.id).toBe(url);
    expect(html, d.id).not.toMatch(/http-equiv="?refresh|noindex/i);
    expect(unescape(html.match(/<title>([^<]*)<\/title>/)[1]), d.id).toContain(d.name);
    expect(meta(html, "og:title"), d.id).toContain(d.name);
    // in full: cut short, one lost the sentence that said the group may be inactive
    expect(meta(html, "description"), d.id).toBe(d.desc);
    expect(meta(html, "og:description"), d.id).toBe(d.desc);
    // the page's structured data parses, and is about this organization
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    expect(ld["@graph"][0].about, d.id).toEqual({ "@type": "Thing", name: d.name, url: d.url });
  }
});

test("every organization's page shows what its panel shows, but for tags, places to meet, the month added and what goes by today's date", () => {
  expect(Object.keys(OFFER_WORDS).length).toBeGreaterThan(5);
  for(const d of DATA){
    const main = unescape(built("e", d.id, "index.html").match(/<main[\s\S]*<\/main>/)[0]);
    const linked = [...(d.links || []).filter((x) => byId[x]), ...DATA.filter((o) => (o.links || []).includes(d.id)).map((o) => o.id)];
    const want = [d.name, d.desc, d.why, d.firstMove, ...(d.facts || []).flat(), ...(d.offers || []).map((o) => `<li>${OFFER_WORDS[o]}</li>`),
      ...ATLAS.STAGES.filter((s) => (d.stages || []).includes(s.n)).map((s) => `<li>${s.t}</li>`),
      ...linked.map((x) => `<a href="../${x}/">${byId[x].name}</a>`)].filter(Boolean);
    for(const text of want) expect(main.includes(String(text)), `${d.id}: ${text}`).toBe(true);
    expect(main, d.id).not.toMatch(/undefined|\[object|NaN/);
  }
});

test("an address names its town once, the title names it with the state, and an event's dates are left alone", () => {
  for(const d of DATA.filter((x) => x.town)){
    const html = unescape(built("e", d.id, "index.html"));
    const where = html.match(/<p class="where">([^<]*)<\/p>/)[1];
    expect(html.match(/<title>([^<]*)<\/title>/)[1], d.id).toMatch(new RegExp(`, ${d.town}, [^,·]+ · `));
    expect(where.startsWith(d.loc), `${d.id}: ${where}`).toBe(true);
    expect(where, d.id).not.toMatch(/(?:^|, )([^,]+), \1(?:,|$)/);
    if(d.loc.includes(" · ")) expect(where.replace(" · Serves all of Massachusetts", ""), d.id).toBe(d.loc);
    // "22 Boston Wharf Rd, Seaport" names a street, not the city
    else expect(where.split(/,\s*/).some((part) => part.includes(d.town) && (!/^\d/.test(part) || part.endsWith(d.town))), `${d.id}: ${where}`).toBe(true);
  }
});

test("no page repeats the panel's application line, which goes by today's date", () => {
  // the builder reads these fields only to say where to look
  const uses = inTree("scripts/build-pages.js").match(/\.apply\w+/g);
  expect(uses).toEqual([".applyBy", ".applyNote", ".applyUrl"]);
  for(const d of DATA.filter((x) => x.applyBy || x.applyNote || x.applyUrl)){
    const html = unescape(built("e", d.id, "index.html"));
    // the panel's own wording for them, and its link: an entry's text may say "applications" itself
    expect(html, d.id).not.toMatch(/Applications open —|Applications closed ·|Takes pitches —/);
    if(d.applyUrl && d.applyUrl !== d.url) expect(html, d.id).not.toContain(`href="${d.applyUrl}"`);
  }
  // nor a pathway's, whose steps must not send a reader to a status that isn't on the page
  for(const p of PATHS){
    const html = unescape(built("e", "pathways", p.id, "index.html"));
    expect(html, p.id).not.toMatch(/⏳|⏸|📅|📨/);   // the marks the Journey puts before a status
    expect(html, p.id).not.toMatch(/(?:status|date)s? shown here/i);
    const applies = p.steps.flatMap((s) => s.entries || []).some((id) => byId[id].applyBy || byId[id].applyNote || byId[id].applyUrl);
    expect(html.includes("the checklist says so"), p.id).toBe(applies);
  }
});

test("every pathway has a page that names itself, with its steps in order and each organization's own words", () => {
  for(const p of PATHS){
    const html = built("e", "pathways", p.id, "index.html");
    const url = `${BASE}e/pathways/${p.id}/`;
    expect(canonical(html), p.id).toBe(url);
    expect(meta(html, "og:url"), p.id).toBe(url);
    expect(html, p.id).not.toMatch(/http-equiv="?refresh|noindex/i);
    expect(html, p.id).not.toMatch(/undefined|\[object|NaN/);
    expect(unescape(html.match(/<title>([^<]*)<\/title>/)[1]).startsWith(`${p.title}: `), p.id).toBe(true);
    expect(meta(html, "og:title"), p.id).toContain(p.title);
    expect(meta(html, "description"), p.id).toBe(p.lead);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    expect(ld["@graph"][1].itemListElement.map((x) => x.item), p.id).toEqual([BASE, `${BASE}e/pathways/`, url]);

    const steps = html.match(/<ol class="steps" role="list">([\s\S]*?)<\/ol>/)[1].split(/(?=<li><h2>)/).slice(1).map(unescape);
    expect(steps.length, p.id).toBe(p.steps.length);
    p.steps.forEach((s, i) => {
      const at = `${p.id}, step ${i + 1}`;
      expect(steps[i].startsWith(`<li><h2>${s.do}</h2>\n<p>${s.why}</p>`), at).toBe(true);
      const orgs = steps[i].split("<li><h3>").slice(1), want = byName(s.entries);
      expect(orgs.map((o) => o.match(/^<a href="\.\.\/\.\.\/([^"]+)\/">([^<]*)<\/a>/).slice(1)), at).toEqual(want.map((d) => [d.id, d.name]));
      want.forEach((d, n) => {
        for(const text of [d.why || d.desc, d.firstMove, d.town].filter(Boolean)) expect(orgs[n].includes(text), `${at}, ${d.id}: ${text}`).toBe(true);
        expect(orgs[n].includes("First move:"), `${at}, ${d.id}`).toBe(!!d.firstMove);
      });
      expect(/class="more"/.test(steps[i]), at).toBe(!!s.more);
      if(s.more){
        const [, q, n] = steps[i].match(/class="more"><a href="\.\.\/\.\.\/\.\.\/\?([^"#]+)#directory">See all (\d+) /);
        expect(Object.fromEntries(new URLSearchParams(q)), at).toEqual({ ...s.more, stage: String(p.stage) });
        expect(+n, at).toBe(DATA.filter((d) => (d.stages || []).includes(p.stage) && (!s.more.cat || d.cat === s.more.cat)
          && (!s.more.need || (d.offers || []).includes(s.more.need))).length);
      }
    });
    // one folder deeper than an organization's page, and a link one folder off is a real page too
    for(const link of ['class="home" href="../../../"', '<a href="../">every founder pathway</a>', '<a href="../../">every organization']) expect(html, p.id).toContain(link);
    // the other pathways of its stage, and no others
    const also = [...html.slice(html.indexOf("</ol>")).matchAll(/<li><a href="\.\.\/([^"]+)\/">/g)].map((m) => m[1]);
    expect(also, p.id).toEqual(PATHS.filter((o) => o.stage === p.stage && o !== p).map((o) => o.id));
  }
});

test("an organization's page links to the pathways that list it, and to no others", () => {
  for(const d of DATA){
    const html = built("e", d.id, "index.html");
    const linked = [...html.matchAll(/<a href="\.\.\/pathways\/([^"]+)\/">/g)].map((m) => m[1]);
    expect(linked, d.id).toEqual(PATHS.filter((p) => p.steps.some((s) => (s.entries || []).includes(d.id))).map((p) => p.id));
  }
});

test("a pathway's page opens the Founder Journey at it, its checklist, and the Directory it counts", async ({ page }) => {
  test.skip(!PATHS.length, "this copy of the atlas has no pathways");
  // not its stage's first, which the Journey shows when a link names none
  const p = PATHS.find((x) => x.steps.some((s) => s.more) && PATHS.find((o) => o.stage === x.stage) !== x) || longest;
  await servePages(page, out);
  const main = page.locator("main");
  await page.goto(`./e/pathways/${p.id}/`);
  await expect(page.locator("h1")).toHaveText(p.title);
  await main.getByRole("link", { name: "Open in the atlas" }).click();
  await waitForApp(page);
  await expect(page.locator(`.pw-pick[data-pathway="${p.id}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".pw-lead")).toBeInViewport();

  await page.goto(`./e/pathways/${p.id}/`);
  await main.getByRole("link", { name: "Open as a checklist" }).click();
  await waitForApp(page);
  await expect(page.locator("#slTitle")).toHaveText(p.title);
  await expect(page.locator("#slBody .sl-step").first()).toBeVisible();

  const more = p.steps.find((s) => s.more);
  if(!more) return;
  await page.goto(`./e/pathways/${p.id}/`);
  const link = main.locator(".more a").first();
  const count = +(await link.textContent()).match(/\d+/)[0];
  await link.click();
  await waitForApp(page);
  await expect(page.locator("#view-directory .card")).toHaveCount(count);
});

test("an organization's page stays put, and opens the atlas and its connections", async ({ page }) => {
  test.skip(!isFull(full), "no entry has every part");
  await servePages(page, out);
  await page.goto(`./e/${full.id}/`);
  await expect(page.locator("h1")).toHaveText(full.name);
  const main = page.locator("main");
  for(const text of [full.desc, full.firstMove, full.why, full.facts[0][1]]) await expect(main).toContainText(text);
  const linked = byId[full.links.find((x) => byId[x])];
  await expect(main.getByRole("link", { name: linked.name, exact: true })).toHaveAttribute("href", `../${linked.id}/`);
  await expect(main.getByRole("link", { name: "Visit website" })).toHaveAttribute("href", full.url);
  await page.waitForTimeout(500);   // it used to be gone by now
  expect(new URL(page.url()).pathname).toBe(`/e/${full.id}/`);
  await main.getByRole("link", { name: "Open in the atlas" }).click();
  await waitForApp(page);
  await expect(page.locator("#drName")).toHaveText(full.name);
});

test("a copied link goes to the organization's panel, and Back doesn't return to the page in between", async ({ page, context, baseURL, browserName }) => {
  await context.grantPermissions(browserName === "webkit" ? ["clipboard-read"] : ["clipboard-read", "clipboard-write"], { origin: new URL(baseURL).origin });
  await servePages(page, out);
  await page.goto(`./?entry=${full.id}`);
  await waitForApp(page);
  await page.locator("#drBody").getByRole("button", { name: "Copy link" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(`e/${full.id}/#atlas`, baseURL).href);
  const copied = await page.evaluate(() => navigator.clipboard.readText());

  await page.goto("./credits/");
  await page.goto(copied);
  await waitForApp(page);
  await expect(page.locator("#drName")).toHaveText(full.name);
  expect(new URL(page.url()).search).toBe(`?entry=${full.id}`);
  await page.goBack();
  await expect(page).toHaveURL(/\/credits\/$/);
});

// A checklist's link used to open the atlas itself, so Slack showed the atlas's name for all of them.
test("a checklist's copied link goes to the checklist, and Back doesn't return to the page in between", async ({ page, context, baseURL, browserName }) => {
  test.skip(!PATHS.length, "this atlas has no pathways");
  await context.grantPermissions(browserName === "webkit" ? ["clipboard-read"] : ["clipboard-read", "clipboard-write"], { origin: new URL(baseURL).origin });
  await servePages(page, out);
  await page.goto(`./?checklist=${longest.id}#journey`);
  await waitForApp(page);
  await page.getByRole("button", { name: "Copy share link" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(`e/pathways/${longest.id}/#checklist`, baseURL).href);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  // what an app that previews links reads: the page itself, which names the pathway
  expect(meta(built("e", "pathways", longest.id, "index.html"), "og:title")).toContain(longest.title);

  await page.goto("./credits/");
  await page.goto(copied);
  await waitForApp(page);
  await expect(page.locator("#slTitle")).toHaveText(longest.title);
  expect(new URL(page.url()).searchParams.get("checklist")).toBe(longest.id);
  await page.goBack();
  await expect(page).toHaveURL(/\/credits\/$/);

  // and in a tab that already shows the pathway's page, where only the hash changes
  const plain = copied.replace("#checklist", "");
  await page.goto(plain);
  await page.goto(copied);
  await waitForApp(page);
  await expect(page.locator("#slTitle")).toHaveText(longest.title);
  await page.goBack();
  await expect(page).toHaveURL(plain);
});

test("the list of every organization links to each one, and both footers link to the list", async ({ page, baseURL }) => {
  const html = built("e", "index.html");
  for(const d of DATA) expect(html, d.id).toContain(`<a href="${d.id}/">`);
  expect(canonical(html)).toBe(`${BASE}e/`);
  const want = new URL("e/", baseURL).href;
  await page.goto("./");
  await waitForApp(page);
  expect(await page.locator("footer.footer a", { hasText: "list of every organization" }).evaluate((a) => a.href)).toBe(want);
  await page.goto("./events/");
  expect(await page.locator("footer.footer a", { hasText: "list of every organization" }).evaluate((a) => a.href)).toBe(want);
});

test("the list of pathways links to each one, by stage, and both footers and the list of organizations link to it", async ({ page, baseURL }) => {
  test.skip(!PATHS.length, "this copy of the atlas has no pathways");
  const html = built("e", "pathways", "index.html");
  const listed = [...html.matchAll(/<li><a href="([^"]+)\/">([^<]*)<\/a><br>([^<]*)<\/li>/g)].map((m) => m.slice(1).map(unescape));
  expect(listed).toEqual(ATLAS.STAGES.flatMap((s) => PATHS.filter((p) => p.stage === s.n)).map((p) => [p.id, p.title, p.lead]));
  expect(html).toContain('href="../../#journey"');
  expect(built("e", "index.html")).toContain('<a href="pathways/">');
  const want = new URL("e/pathways/", baseURL).href;
  for(const from of ["./", "./events/"]){
    await page.goto(from);
    expect(await page.locator("footer.footer a", { hasText: "founder pathways" }).evaluate((a) => a.href), from).toBe(want);
  }
});

test("the sitemap has every page once, and each names itself", () => {
  const locs = [...built("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(new Set(locs).size).toBe(locs.length);
  expect(locs.length).toBe(LIVE_PAGES.length + 1 + DATA.length + (PATHS.length && 1 + PATHS.length));
  for(const p of LIVE_PAGES){
    const url = BASE + p.replace(/index\.html$/, "");
    expect(locs).toContain(url);
    expect(canonical(inTree(p)), p).toBe(url);
  }
  for(const loc of locs.filter((l) => l.startsWith(`${BASE}e/`))){
    expect(canonical(built(loc.slice(BASE.length), "index.html")), loc).toBe(loc);
  }
});

test("every page names the same preview picture, and it is there at the size the tags give", () => {
  const pages = { ...Object.fromEntries(LIVE_PAGES.map((p) => [p, inTree(p)])),
    "e/": built("e", "index.html"), [`e/${full.id}/`]: built("e", full.id, "index.html"),
    ...(longest && { "e/pathways/": built("e", "pathways", "index.html"), [`e/pathways/${longest.id}/`]: built("e", "pathways", longest.id, "index.html") }) };
  const image = meta(pages["index.html"], "og:image");
  for(const [name, html] of Object.entries(pages)){
    expect(meta(html, "og:image"), name).toBe(image);
    expect(meta(html, "twitter:card"), name).toBe("summary_large_image");
    expect(meta(html, "og:site_name"), name).toBe(meta(pages["index.html"], "og:site_name"));
    for(const tag of ["description", "og:title", "og:description", "og:image:alt"]) expect(meta(html, tag), `${name} ${tag}`).toBeTruthy();
  }
  expect(image.startsWith(`${BASE}e/`), image).toBe(true);
  const file = fs.readFileSync(path.join(out, image.slice(BASE.length)));
  // a JPEG's size is in its start-of-frame marker: FF C0 or C2, length, precision, height, width
  let i = 2;
  while(![0xc0, 0xc2].includes(file[i + 1])) i += 2 + file.readUInt16BE(i + 2);
  expect([file.readUInt16BE(i + 7), file.readUInt16BE(i + 5)]).toEqual([1200, 630]);
  expect([meta(pages["index.html"], "og:image:width"), meta(pages["index.html"], "og:image:height")]).toEqual(["1200", "630"]);
  expect(file.length, "some chat apps skip a picture over 300 KB").toBeLessThan(300_000);
});

// A copy of the tree whose data a test has changed: `change` gets its data folder, and `script`
// then runs in it. build-pages.js writes its pages to the copy's out/, which `read` gets.
function inCopy(change, script, read){
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-tree-"));
  try{
    for(const p of ["scripts", "data", "share", "atlas-data.js"]) fs.cpSync(path.join(ROOT, p), path.join(copy, p), { recursive: true });
    fs.symlinkSync(fs.realpathSync(path.join(ROOT, "node_modules")), path.join(copy, "node_modules"));
    change(path.join(copy, "data"));
    const run = spawnSync("node", [path.join(copy, "scripts", script), path.join(copy, "out")], { encoding: "utf8" });
    return read(path.join(copy, "out"), run.stdout + run.stderr, run.status);
  }finally{ fs.rmSync(copy, { recursive: true, force: true }); }
}

test("text from the data can't break out of a page", () => {
  // the loader's own check lets quotes and ampersands through, so build once with a name and a
  // pathway that use them
  inCopy((data) => {
    const file = path.join(data, "entities.yml");
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const at = lines.findIndex((l) => l.trim() === `- id: ${full.id}` || l.trim() === `id: ${full.id}`);
    const name = lines.findIndex((l, i) => i > at && /^\s+name:/.test(l));
    lines[name] = lines[name].replace(/name:.*/, `name: 'A "quoted" & O''Brien name'`);
    fs.writeFileSync(file, lines.join("\n"));
    fs.writeFileSync(path.join(data, "pathways.yml"), yaml.dump([{ id: "test", stage: ATLAS.STAGES[0].n, title: 'A "quoted" & odd one', lead: "It's \"R&D\".",
      steps: [{ do: 'Say "hi" & wave', why: "It's free.", entries: [full.id, "no-such-entry"] }, { do: "Nothing left", why: "Why.", entries: ["no-such-entry"] }] },
      { id: "emptied", stage: ATLAS.STAGES[0].n, title: "No steps left", lead: "Lead.", steps: [{ do: "Nothing left", why: "Why.", entries: ["no-such-entry"] }] }]));
  }, "build-pages.js", (pages) => {
    const html = fs.readFileSync(path.join(pages, "e", full.id, "index.html"), "utf8");
    expect(html).toContain("<h1>A &quot;quoted&quot; &amp; O&#39;Brien name</h1>");
    expect(meta(html, "og:title")).toContain(`A "quoted" & O'Brien name`);
    const way = fs.readFileSync(path.join(pages, "e", "pathways", "test", "index.html"), "utf8");
    expect(way).toContain("<h1>A &quot;quoted&quot; &amp; odd one</h1>");
    expect(meta(way, "description")).toBe(`It's "R&D".`);
    expect(way).toContain("<h2>Say &quot;hi&quot; &amp; wave</h2>");
    expect(way).toContain("A &quot;quoted&quot; &amp; O&#39;Brien name</a></h3>");
    // an id the data no longer has is left out, and so is a step with nothing else, as in the Journey
    expect(way).not.toMatch(/no-such-entry|Nothing left|undefined/);
    // and a pathway with no step left gets no page, and no link from anywhere
    expect(fs.readdirSync(path.join(pages, "e", "pathways")).sort()).toEqual(["index.html", "test"]);
    for(const p of ["sitemap.xml", "e/pathways/index.html", "e/pathways/test/index.html"]) expect(fs.readFileSync(path.join(pages, p), "utf8"), p).not.toMatch(/emptied|No steps left/);
  });
});

test("a copy of the atlas with no pathways gets no pages for them, and no link to them from the pages it has", () => {
  inCopy((data) => fs.writeFileSync(path.join(data, "pathways.yml"), "[]\n"), "build-pages.js", (pages, said, status) => {
    expect(status, said).toBe(0);
    expect(fs.existsSync(path.join(pages, "e", "pathways"))).toBe(false);
    for(const p of ["sitemap.xml", "e/index.html", `e/${full.id}/index.html`]) expect(fs.readFileSync(path.join(pages, p), "utf8"), p).not.toMatch(/["/]pathways\/|founder pathways/i);
  });
});

test("the validator keeps the address of the pathway pages free", () => {
  inCopy((data) => {
    const file = path.join(data, "entities.yml");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(`- id: ${DATA[0].id}\n`, "- id: pathways\n"));
  }, "validate.js", (_, said, status) => {
    expect(said).toContain('[pathways] the id "pathways" is taken');
    expect(status).toBe(1);
  });
});

for(const theme of ["dark", "light"]){
  for(const [name, url] of [["an organization's page", `./e/${full.id}/`], ["the list of every organization", "./e/"],
    ...(longest ? [["a pathway's page", `./e/pathways/${longest.id}/`], ["the list of pathways", "./e/pathways/"]] : [])]){
    test(`${name} passes axe and fits a phone (${theme} theme)`, async ({ page }) => {
      await page.addInitScript((t) => { try{ localStorage.setItem("toa-atlas-theme", t); }catch(e){} }, theme);
      await page.setViewportSize({ width: 390, height: 844 });
      await servePages(page, out);
      await page.goto(url);
      expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(theme === "dark");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      // the category line starts below the bar, with room (it touched the bar while this was written)
      const [bar, eyebrow] = [await page.locator(".bar").boundingBox(), await page.locator(".eyebrow").boundingBox()];
      expect(eyebrow.y - (bar.y + bar.height)).toBeGreaterThan(20);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
      expect(await page.locator("body > header, body > main, body > footer").count()).toBe(3);
    });
  }
}
