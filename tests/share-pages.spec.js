/* The pages search engines and link previews read (scripts/build-pages.js), and the preview tags
   on the atlas's own pages. The deploy builds these into site-pages/, which is not in git, so the
   tests build them into a temporary folder and serve them at e/, where the live site has them. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const AxeBuilder = require("@axe-core/playwright").default;
const { test, expect, ROOT, ATLAS, DATA, byId, waitForApp } = require("./helpers/atlas");

// Every page in the tree: the .html files at its top, and each folder with an index.html. Read
// from the tree, so a new page fails the tests below until it has its tags and its sitemap line.
const LIVE_PAGES = fs.readdirSync(ROOT, { withFileTypes: true })
  .filter((f) => !f.name.startsWith(".") && !["node_modules", "playwright-report", "e"].includes(f.name))
  .map((f) => (f.isDirectory() ? `${f.name}/index.html` : f.name))
  .filter((f) => f.endsWith(".html") && fs.existsSync(path.join(ROOT, f)));

let out;
test.beforeAll(() => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-pages-"));
  execFileSync("node", [path.join(ROOT, "scripts", "build-pages.js"), out], { stdio: "pipe" });
});
test.afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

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

// Serve the built pages where the live site has them.
async function serveBuilt(page){
  await page.route(/\/e\/(?:[^?#]*)$/, (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/e\//, "");
    const file = path.join(out, "e", rel.endsWith("/") || !rel ? path.join(rel, "index.html") : rel);
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: "not found" });
  });
}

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
  const uses = inTree("scripts/build-pages.js").match(/d\.apply\w+/g);
  expect(uses).toEqual(["d.applyBy", "d.applyNote", "d.applyUrl"]);
  for(const d of DATA.filter((x) => x.applyBy || x.applyNote || x.applyUrl)){
    const html = unescape(built("e", d.id, "index.html"));
    // the panel's own wording for them, and its link: an entry's text may say "applications" itself
    expect(html, d.id).not.toMatch(/Applications open —|Applications closed ·|Takes pitches —/);
    if(d.applyUrl && d.applyUrl !== d.url) expect(html, d.id).not.toContain(`href="${d.applyUrl}"`);
  }
});

test("an organization's page stays put, and opens the atlas and its connections", async ({ page }) => {
  test.skip(!isFull(full), "no entry has every part");
  await serveBuilt(page);
  await page.goto(`./e/${full.id}/`);
  await expect(page.locator("h1")).toHaveText(full.name);
  const main = page.locator("main");
  for(const text of [full.desc, full.firstMove, full.why, full.facts[0][1]]) await expect(main).toContainText(text);
  const linked = byId[full.links.find((x) => byId[x])];
  await expect(main.getByRole("link", { name: linked.name, exact: true })).toHaveAttribute("href", `../${linked.id}/`);
  await expect(main.getByRole("link", { name: "Visit website" })).toHaveAttribute("href", full.url);
  await page.waitForTimeout(500);   // it used to be gone by now
  expect(new URL(page.url()).pathname).toBe(`/e/${full.id}/`);
  await main.getByRole("link", { name: "See it on the map" }).click();
  await waitForApp(page);
  await expect(page.locator("#drName")).toHaveText(full.name);
});

test("a copied link goes to the organization's panel, and Back doesn't return to the page in between", async ({ page, context, baseURL, browserName }) => {
  await context.grantPermissions(browserName === "webkit" ? ["clipboard-read"] : ["clipboard-read", "clipboard-write"], { origin: new URL(baseURL).origin });
  await serveBuilt(page);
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

test("the sitemap has every page once, and each names itself", () => {
  const locs = [...built("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(new Set(locs).size).toBe(locs.length);
  expect(locs.length).toBe(LIVE_PAGES.length + 1 + DATA.length);
  for(const p of LIVE_PAGES){
    const url = BASE + p.replace(/index\.html$/, "");
    expect(locs).toContain(url);
    expect(canonical(inTree(p)), p).toBe(url);
  }
  for(const loc of locs.filter((l) => l.startsWith(`${BASE}e/`))){
    expect(fs.existsSync(path.join(out, loc.slice(BASE.length), "index.html")), loc).toBe(true);
  }
});

test("every page names the same preview picture, and it is there at the size the tags give", () => {
  const pages = { ...Object.fromEntries(LIVE_PAGES.map((p) => [p, inTree(p)])),
    "e/": built("e", "index.html"), [`e/${full.id}/`]: built("e", full.id, "index.html") };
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

test("text from the data can't break out of a page", () => {
  // the loader's own check lets quotes and ampersands through, so build once with a name that
  // uses them, in a copy of the tree
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-tree-"));
  try{
    for(const p of ["scripts", "data", "share", "atlas-data.js"]) fs.cpSync(path.join(ROOT, p), path.join(copy, p), { recursive: true });
    fs.symlinkSync(fs.realpathSync(path.join(ROOT, "node_modules")), path.join(copy, "node_modules"));
    const file = path.join(copy, "data", "entities.yml");
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const at = lines.findIndex((l) => l.trim() === `- id: ${full.id}` || l.trim() === `id: ${full.id}`);
    const name = lines.findIndex((l, i) => i > at && /^\s+name:/.test(l));
    lines[name] = lines[name].replace(/name:.*/, `name: 'A "quoted" & O''Brien name'`);
    fs.writeFileSync(file, lines.join("\n"));
    execFileSync("node", [path.join(copy, "scripts", "build-pages.js"), path.join(copy, "out")], { stdio: "pipe" });
    const html = fs.readFileSync(path.join(copy, "out", "e", full.id, "index.html"), "utf8");
    expect(html).toContain("<h1>A &quot;quoted&quot; &amp; O&#39;Brien name</h1>");
    expect(meta(html, "og:title")).toContain(`A "quoted" & O'Brien name`);
  }finally{ fs.rmSync(copy, { recursive: true, force: true }); }
});

for(const theme of ["dark", "light"]){
  for(const [name, url] of [["an organization's page", `./e/${full.id}/`], ["the list of every organization", "./e/"]]){
    test(`${name} passes axe and fits a phone (${theme} theme)`, async ({ page }) => {
      await page.addInitScript((t) => { try{ localStorage.setItem("toa-atlas-theme", t); }catch(e){} }, theme);
      await page.setViewportSize({ width: 390, height: 844 });
      await serveBuilt(page);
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
