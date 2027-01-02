/* The organization and pathway pages (scripts/build-pages.js). The deploy builds them into
   site-pages/, which is not in git, so a test that needs them builds them into a temporary folder
   and serves them at e/, where the live site has them. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { ROOT } = require("./atlas");

// The folder it returns is the caller's to remove.
function buildPages(){
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-pages-"));
  try{ execFileSync("node", [path.join(ROOT, "scripts", "build-pages.js"), out], { stdio: "pipe" }); }
  catch(e){ fs.rmSync(out, { recursive: true, force: true }); throw e; }
  return out;
}

async function servePages(page, out){
  await page.route(/\/e\/(?:[^?#]*)$/, (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/e\//, "");
    const file = path.join(out, "e", rel.endsWith("/") || !rel ? path.join(rel, "index.html") : rel);
    return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: "not found" });
  });
}

module.exports = { buildPages, servePages };
