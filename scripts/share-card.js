#!/usr/bin/env node
/* ============================================================
   Draws the picture Slack, LinkedIn and the rest show for a link to the atlas:
   1200 x 630, the Galaxy of this checkout's data beside the atlas's name.

     npm ci                               # once: Playwright comes with the browser tests
     npx playwright install chromium      # once
     node scripts/share-card.js share/atlas-card-2.jpg

   Those services keep a picture by its address, so a new picture needs a new name (leave
   the old one in share/, for previews already made), and the name goes in every page that shows it: CARD in scripts/build-pages.js,
   scripts/build-events-page.js, and the og:image line of index.html, atlas3d.html and
   the credits, updates and KPI pages. tests/share-pages.spec.js checks that they agree.

   It has no organization count and no date on it, so it doesn't go stale when the data
   changes. Like scripts/record-demo.js, it is run by hand and never at deploy.
   ============================================================ */
const { spawn } = require("child_process");
const path = require("path");
const { chromium } = require("@playwright/test");

const ROOT = path.join(__dirname, "..");
const OUT = process.argv[2];
const PORT = 8437;
if (!OUT || !OUT.endsWith(".jpg")) {
  console.error("usage: node scripts/share-card.js share/atlas-card-<n>.jpg");
  process.exit(2);
}

// Runs in the atlas page: the Galaxy's own nodes and lines, once it has settled.
const readGalaxy = () => ({
  nodes: gxNodes.map((n) => ({ x: n.x, y: n.y, r: n.r, color: CATS[n.cat].color })),
  edges: gxEdges.map((e) => ({ a: e.a, b: e.b, soft: !!e.soft })),
});

function card({ nodes, edges }) {
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Fill the right of the card, and run a little past its top, bottom and right edges.
  const box = { x: 560, y: -30, w: 690, h: 690 };
  const k = Math.max(box.w / (x1 - x0), box.h / (y1 - y0));
  const X = (n) => (box.x + box.w / 2 + (n.x - (x0 + x1) / 2) * k).toFixed(1);
  const Y = (n) => (box.y + box.h / 2 + (n.y - (y0 + y1) / 2) * k).toFixed(1);
  const lines = edges.map((e) => `<line x1="${X(nodes[e.a])}" y1="${Y(nodes[e.a])}" x2="${X(nodes[e.b])}" y2="${Y(nodes[e.b])}" stroke="#9fb4ff" stroke-opacity="${e.soft ? 0.07 : 0.34}" stroke-width="${e.soft ? 1 : 1.4}"/>`).join("");
  const dots = nodes.map((n) => `<circle cx="${X(n)}" cy="${Y(n)}" r="${(n.r * k * 0.95).toFixed(1)}" fill="${n.color}"/>`).join("");
  return `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Caveat+Brush&family=Red+Hat+Display:wght@700;900&family=Red+Hat+Text:wght@500&display=block">
<style>
  *{margin:0;box-sizing:border-box}
  body{width:1200px;height:630px;overflow:hidden;position:relative;background:#0b1020;color:#fff}
  svg{position:absolute;inset:0}
  .veil{position:absolute;inset:0;background:linear-gradient(90deg,#0b1020 0,#0b1020 40%,rgba(11,16,32,.72) 54%,rgba(11,16,32,0) 70%)}
  .text{position:absolute;left:64px;top:0;bottom:62px;width:600px;display:flex;flex-direction:column;justify-content:center}
  h1{font:900 104px/.98 "Red Hat Display",sans-serif;letter-spacing:-.02em}
  h1 b{color:#ffc600;font-weight:900;display:block}
  p{font:500 33px/1.32 "Red Hat Text",sans-serif;margin-top:28px;width:500px;color:#dfe5f5}
  .brush{font:400 50px/1 "Caveat Brush",cursive;color:#ffc600;margin-top:16px}
  img{height:62px;position:absolute;left:58px;bottom:42px}
</style>
<svg viewBox="0 0 1200 630" width="1200" height="630">${lines}${dots}</svg><div class="veil"></div>
<div class="text"><h1>Mass <b>AI Atlas</b></h1><p>The map of Massachusetts’<br>AI ecosystem</p><div class="brush">built for founders</div></div>
<img src="https://the-open-accelerator.com/images/toa-white.png" alt="">`;
}

(async () => {
  const server = spawn("node", [path.join(ROOT, "tests", "server.js"), String(PORT), ROOT], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => server.stdout.once("data", resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await page.addInitScript(() => localStorage.setItem("toa-atlas-tour", "1"));
    await page.goto(`http://127.0.0.1:${PORT}/#galaxy`);
    await page.waitForFunction(() => typeof gxNodes !== "undefined" && gxNodes.length > 0);
    await page.waitForTimeout(8000);   // the layout is still spreading out before this
    const galaxy = await page.evaluate(readGalaxy);
    const shot = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await shot.setContent(card(galaxy), { waitUntil: "networkidle" });
    await shot.evaluate(() => document.fonts.ready);
    // JPEG: a third of the PNG's size. Some chat apps skip a preview picture that is slow to load.
    await shot.screenshot({ path: OUT, type: "jpeg", quality: 90 });
    console.log(`${OUT}: ${galaxy.nodes.length} dots, ${galaxy.edges.length} lines`);
  } finally {
    await browser.close();
    server.kill();
  }
})();
