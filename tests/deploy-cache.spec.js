/* A deploy can add a field to entities.schema.yml and use it in entities.yml. Both have to reach
   someone who already has the last deploy's files, or the old schema refuses the new entry and
   nothing loads. The live server sends a Last-Modified date and no caching rules for data/, so a
   browser may reuse a copy without asking, and What's new asks for entities.yml again without the
   schema: that visit, then the atlas, was the way to one old file and one new one.
   This runs its own server, because the shared one sends no dates, and a context of its own,
   because a page with a route on it doesn't use the browser's cache. See docs/testing.md. */
const { test, expect, ROOT, DATA } = require("./helpers/atlas");
const fs = require("fs");
const http = require("http");
const path = require("path");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };
const FIRST = DATA[0];
let server, base, deployed, asked;

test.beforeEach(async () => {
  deployed = false; asked = new Set();
  server = http.createServer((req, res) => {
    let file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://localhost").pathname));
    if(!file.startsWith(ROOT + path.sep) && file !== ROOT) return res.writeHead(403).end();
    if(fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if(!fs.existsSync(file)) return res.writeHead(404).end();
    asked.add(path.basename(file));
    let body = fs.readFileSync(file);
    // The next deploy: a field nobody has used yet, declared and used at once.
    if(deployed && file.endsWith("entities.schema.yml"))
      body = body.toString().replace(/^( *)applyBy:$/m, "$1shoeSize: { type: string }\n$&");
    if(deployed && file.endsWith("entities.yml"))
      body = body.toString().replace(`- id: ${FIRST.id}\n`, `$&  shoeSize: '9'\n`);
    // The last deploy was ten days ago, so a browser that goes by the date alone keeps a copy for a day.
    const changed = new Date(Date.now() - (deployed ? 0 : 10 * 864e5)).toUTCString();
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "text/plain; charset=utf-8", "Last-Modified": changed });
    res.end(body);
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
});
test.afterEach(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));

for(const [name, file, heading] of [["the atlas", "", "#drawer h2"], ["the 3D page", "atlas3d.html", "#card h3"]])
  test(`an entry with a new field reaches someone who has the last deploy's files: ${name}`, async ({ browser }) => {
    const context = await browser.newContext();
    try{
      const page = await context.newPage();
      const visit = async () => {
        await page.goto(`${base}${file}?entry=${FIRST.id}`);
        await expect(page.locator(heading)).toHaveText(FIRST.name, { timeout: 20_000 });
      };
      await visit();
      deployed = true;
      await page.goto(`${base}updates/`);
      await expect(page.locator("#orgCount")).toHaveText(String(DATA.length));
      asked.clear();
      await visit();
      // and it asked for both, so the two copies are from the same deploy
      expect([...asked]).toEqual(expect.arrayContaining(["entities.yml", "entities.schema.yml"]));
    }finally{ await context.close(); }
  });
