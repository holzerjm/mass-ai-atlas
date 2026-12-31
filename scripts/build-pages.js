#!/usr/bin/env node
/* Generates the pages search engines and link previews read, into site-pages/ (gitignored;
 * CI runs this at deploy and rsyncs the output):
 *
 *   site-pages/e/<id>/index.html   a readable page per organization, with its own title,
 *                                  description, and preview text
 *   site-pages/e/index.html        every organization on one page, by category
 *   site-pages/e/<CARD>            the preview picture every page of the atlas names (og:image)
 *   site-pages/sitemap.xml         the atlas's pages, and one address per organization
 *
 * An organization's page stays put when someone opens its plain address, e/<id>/. Until 2026-12
 * it sent everyone to ../../?entry=<id> at once and named that as its canonical address, and the
 * atlas page there names itself, so search engines were told not to list any of them. The atlas's
 * Copy link button adds #atlas to the address, and only that still goes straight to the atlas:
 * whatever reads the page without following the # gets the same page a person does.
 *
 * The panel's application line, which goes by today's date, is left out: these pages are rebuilt
 * only when the site deploys, so it could say "open" after a deadline. They point to the panel
 * for that. A date in an entry's own text is printed as written, here as in the panel.
 *
 * Entry text is escaped before it touches HTML, XML or JSON-LD (validate.js also rejects
 * angle brackets in text fields — this is the second layer).
 *
 * Usage: node scripts/build-pages.js [outdir]
 */
const fs = require("fs");
const path = require("path");

const BASE = "https://the-open-accelerator.com/ecosystem/";
// Slack, LinkedIn and the rest keep a preview picture by its address. To change the picture, give
// it a new name here and in the pages that name it (tests/share-pages.spec.js checks they agree).
// Leave the old one in share/: every picture there is uploaded, so older previews keep theirs.
// The deploy doesn't watch share/, and a new name is also what makes the change go live.
const CARD = "atlas-card-1.jpg";
const CARD_ALT = "Mass AI Atlas: the map of Massachusetts' AI ecosystem, built for founders. Colored dots joined by lines.";
// The atlas's other pages, for the sitemap. The home page and e/ come first.
const PAGES = ["", "e/", "events/", "updates/", "credits/", "kpis/", "atlas3d.html"];

const { CATS, STAGES, DATA } = require("./load-data").loadData();
const byId = Object.fromEntries(DATA.map((d) => [d.id, d]));

// The words the atlas's panel uses for each value of `offers` (OFFERS_META in index.html).
const OFFERS = {
  funding: "Funding", grants: "Equity-free money", space: "Space", compute: "Compute",
  mentorship: "Mentorship", community: "Community", talent: "Talent", customers: "Customers & pilots",
};
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];
const month = (ym) => { const [y, m] = ym.split("-"); return `${MONTHS[m - 1]} ${y}`; };

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// JSON inside a <script>: "<" is the one character that could end it early.
const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
// The town with its state: "Harvard" alone reads as the university. Empty in a copy whose entries
// have no town (docs/your-region.md).
const STATE = "MA";
const town = (d) => (d.town ? `${d.town}, ${STATE}` : "");
// "12 Channel St, Seaport, Boston, MA". The town goes on unless a part of the address is the town,
// or the last part has it ("South Boston"). A street doesn't count ("22 Boston Wharf Rd"). The
// state goes on where the address ends with the town. An event's place that carries its dates
// ("Statewide · Sept 16–Oct 28") is left as written.
const place = (d) => {
  if (d.loc.includes(" · ") || !d.town) return d.loc;
  const parts = d.loc.split(/,\s*/);
  const last = parts.at(-1), street = /^\d/.test(last) && !last.endsWith(d.town);
  const at = parts.includes(d.town) || (last.includes(d.town) && !street) ? d.loc : `${d.loc}, ${d.town}`;
  return (at.endsWith(d.town) ? `${at}, ${STATE}` : at) + (d.approx ? " (approximate)" : "");
};

const OUT = process.argv[2] || path.join(__dirname, "..", "site-pages");
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "e"), { recursive: true });
const SHARE = path.join(__dirname, "..", "share");
for (const f of fs.readdirSync(SHARE).filter((f) => f.endsWith(".jpg"))) fs.copyFileSync(path.join(SHARE, f), path.join(OUT, "e", f));

// The palette of the credits and updates pages, already scanned for contrast in both themes.
const CSS = `
  :root{--bg:#0d0f12;--panel:#16191e;--line:#272c35;--text:#e8eaed;--muted:#9aa1ab;--gold:#ffc600;--on-gold:#0d0f12}
  html:not(.dark){--bg:#faf9f7;--panel:#ffffff;--line:#e2ddd6;--text:#1c1a17;--muted:#5d574e;--gold:#b45309;--on-gold:#ffffff}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 "Red Hat Text",system-ui,-apple-system,"Segoe UI",sans-serif}
  a{color:var(--gold);text-decoration:underline;text-underline-offset:2px}
  :focus-visible{outline:2px solid var(--gold);outline-offset:2px}
  .wrap{max-width:760px;margin:0 auto;padding:0 16px}
  .bar{border-bottom:1px solid var(--line)}
  .bar .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:12px;padding-bottom:12px}
  .home{font:700 15px "Red Hat Display",sans-serif;color:var(--text);text-decoration:none}
  .home:hover{color:var(--gold)}
  .theme{font:500 14px "Red Hat Text",sans-serif;color:var(--text);background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:6px 14px;cursor:pointer}
  .theme:hover{border-color:var(--gold)}
  main.wrap{padding-top:36px}
  .checked{margin-top:32px}
  .eyebrow{font:500 12px "Red Hat Mono",monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--gold);margin:0 0 10px}
  h1{font:900 clamp(1.9rem,5vw,3rem)/1.08 "Red Hat Display",sans-serif;margin:0 0 10px;text-wrap:balance;overflow-wrap:anywhere}
  h2{font:700 1.25rem "Red Hat Display",sans-serif;margin:32px 0 8px}
  p{margin:0 0 14px}
  .where,.note{color:var(--muted)}
  .lede{font-size:1.1rem}
  .go{display:flex;flex-wrap:wrap;gap:10px;margin:22px 0 8px}
  .btn{display:inline-block;font:700 15px "Red Hat Display",sans-serif;border:1px solid var(--gold);border-radius:10px;padding:11px 18px;text-decoration:none;color:var(--text)}
  .btn.main{background:var(--gold);color:var(--on-gold)}
  .btn:hover{text-decoration:underline}
  .move{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:10px;padding:14px 18px;margin:24px 0 0}
  .move h2{margin:0 0 4px;font-size:1rem}
  .move p{margin:0}
  .tags{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:0;padding:0}
  .tags li{border:1px solid var(--line);background:var(--panel);border-radius:999px;padding:4px 12px;font-size:14.5px}
  dl{display:grid;grid-template-columns:minmax(90px,max-content) 1fr;gap:6px 18px;margin:0}
  dt{color:var(--muted)}
  dd{margin:0;min-width:0;overflow-wrap:anywhere}
  .list{margin:0;padding:0 0 0 20px}
  .list li{margin:0 0 8px}
  .jump{display:flex;flex-wrap:wrap;gap:6px 16px;margin:20px 0 0;padding:0;list-style:none;font-size:15px}
  .foot{margin:44px 0 0;padding:20px 0 32px;border-top:1px solid var(--line);color:var(--muted);font-size:13.5px}`;

// One page: its head, the bar at the top, and the foot. `up` is the way back to the atlas.
function shell({ title, description, url, ogTitle, up, first = "", ld, body }) {
  return `<!doctype html>
<!-- GENERATED at deploy by scripts/build-pages.js from data/entities.yml. -->
<html lang="en" class="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${first}<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Mass AI Atlas">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${BASE}e/${CARD}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(CARD_ALT)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="https://the-open-accelerator.com/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Red+Hat+Display:wght@700;900&family=Red+Hat+Text:wght@400;500&family=Red+Hat+Mono:wght@500&display=swap">
<script>(function(){try{if(localStorage.getItem('toa-atlas-theme')==='light'){document.documentElement.classList.remove('dark');}}catch(e){}})();</script>
<script type="application/ld+json">${json(ld)}</script>
<style>${CSS}
</style>
</head>
<body>
<header class="bar">
  <div class="wrap">
    <a class="home" href="${up}">← Mass AI Atlas</a>
    <button class="theme" type="button" onclick="toggleTheme()" aria-label="Toggle light/dark theme">Light / dark</button>
  </div>
</header>
<main class="wrap">
${body}
</main>
<footer class="foot">
  <div class="wrap"><a href="${up}">Mass AI Atlas</a> · A project of <a href="https://the-open-accelerator.com">The Open Accelerator</a> · Dataset CC BY 4.0, code MIT</div>
</footer>
<script>
function toggleTheme(){
  const nowLight = document.documentElement.classList.toggle("dark") === false;
  try{ localStorage.setItem("toa-atlas-theme", nowLight ? "light" : "dark"); }catch(e){}
}
</script>
</body>
</html>
`;
}

const crumbs = (...items) => ({ "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) =>
  ({ "@type": "ListItem", position: i + 1, name, item })) });

function entryPage(d) {
  const cat = CATS[d.cat].label;
  const url = `${BASE}e/${d.id}/`;
  const app = `../../?entry=${d.id}`;
  // The panel's own "Connected to": the entry's links, then the entries that link to it.
  const links = (d.links || []).filter((x) => byId[x]);
  const related = [...links, ...DATA.filter((o) => (o.links || []).includes(d.id) && !links.includes(o.id)).map((o) => o.id)];
  const stages = STAGES.filter((s) => (d.stages || []).includes(s.n)).map((s) => s.t);
  const chips = (list) => `<ul class="tags">${list.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
  const part = (title, html) => (html ? `<h2>${title}</h2>\n${html}\n` : "");
  return shell({
    title: `${d.name} — ${[cat, town(d)].filter(Boolean).join(", ")} · Mass AI Atlas`,
    description: d.desc,
    ogTitle: `${d.name} — ${cat} · Mass AI Atlas`,
    url, up: "../../",
    // First in the head, so a copied link goes to the atlas before anything here is drawn.
    first: `<script>if(location.hash==="#atlas")location.replace(${json(app)});</script>\n`,
    ld: { "@context": "https://schema.org", "@graph": [
      { "@type": "WebPage", "@id": url, url, name: `${d.name} on the Mass AI Atlas`, description: d.desc,
        isPartOf: { "@type": "WebSite", name: "Mass AI Atlas", url: BASE },
        about: { "@type": "Thing", name: d.name, url: d.url } },
      crumbs(["Mass AI Atlas", BASE], ["All organizations", `${BASE}e/`], [d.name, url]),
    ] },
    body: `<p class="eyebrow">${esc(cat)}</p>
<h1>${esc(d.name)}</h1>
<p class="where">${esc(place(d))}${d.statewide && !d.loc.startsWith("Statewide") ? " · Serves all of Massachusetts" : ""}</p>
<p class="lede">${esc(d.desc)}</p>
<div class="go">
<a class="btn main" href="${app}">See it on the map</a>
<a class="btn" href="${esc(d.url)}" rel="noopener">Visit website</a>
</div>
${d.applyBy || d.applyNote || d.applyUrl ? `<p class="note">If it is taking applications or pitches, its panel in the atlas says so.</p>\n` : ""}${d.firstMove ? `<div class="move"><h2>Your first move</h2><p>${esc(d.firstMove)}</p></div>\n` : ""}${
part("Why it matters for founders", d.why && `<p>${esc(d.why)}</p>`)}${
part("What founders get", d.offers && d.offers.length && chips(d.offers.map((o) => OFFERS[o] || o)))}${
part("At a glance", d.facts && d.facts.length && `<dl>${d.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`)}${
part("Founder stages", stages.length && chips(stages))}${
part("Connected to", related.length && `<ul class="list">${related.map((x) =>
    `<li><a href="../${x}/">${esc(byId[x].name)}</a> <span class="note">${esc(CATS[byId[x].cat].label)}</span></li>`).join("")}</ul>`)}
<p class="note checked">${d.lastVerified ? `Checked ${month(d.lastVerified)}. ` : ""}See <a href="../">every organization in the atlas</a>.</p>`,
  });
}

for (const d of DATA) {
  fs.mkdirSync(path.join(OUT, "e", d.id), { recursive: true });
  fs.writeFileSync(path.join(OUT, "e", d.id, "index.html"), entryPage(d));
}

// Every organization on one page. The atlas's footer links here, which is how a search engine
// that starts at the atlas gets to the rest: the map, the Galaxy and the Directory open panels.
const groups = Object.entries(CATS)
  .map(([key, c]) => ({ key, label: c.label, list: DATA.filter((d) => d.cat === key).sort((a, b) => a.name.localeCompare(b.name)) }))
  .filter((g) => g.list.length);
fs.writeFileSync(path.join(OUT, "e", "index.html"), shell({
  title: "Massachusetts AI organizations, by category · Mass AI Atlas",
  ogTitle: "Every organization in the Mass AI Atlas",
  description: "Every organization in the Mass AI Atlas on one page: AI companies, investors, accelerators, labs, spaces, communities, events, and public programs in Massachusetts.",
  url: `${BASE}e/`, up: "../",
  ld: { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${BASE}e/`, url: `${BASE}e/`, name: "Every organization in the Mass AI Atlas",
      isPartOf: { "@type": "WebSite", name: "Mass AI Atlas", url: BASE } },
    crumbs(["Mass AI Atlas", BASE], ["All organizations", `${BASE}e/`]),
  ] },
  body: `<p class="eyebrow">All organizations</p>
<h1>Massachusetts' AI ecosystem, on one page</h1>
<p class="lede">All ${DATA.length} organizations in the atlas, by category. To search them, filter them, or see them on a map, <a href="../">open the atlas</a>.</p>
<p class="note">The data is open, as <a href="../atlas.json">JSON</a> and <a href="../atlas.csv">CSV</a> (CC BY 4.0).</p>
<ul class="jump">${groups.map((g) => `<li><a href="#${g.key}">${esc(g.label)}</a> <span class="note">${g.list.length}</span></li>`).join("")}</ul>
${groups.map((g) => `<h2 id="${g.key}">${esc(g.label)}</h2>
<ul class="list">
${g.list.map((d) => `<li><a href="${d.id}/">${esc(d.name)}</a> <span class="note">${esc(town(d))}</span><br>${esc(d.desc)}</li>`).join("\n")}
</ul>`).join("\n")}`,
}));

// The sitemap gives no <lastmod>. The data has the month an entry was last checked, not the day its
// page last changed, and a search engine that trusted the first would skip pages that are new to it.
const urls = [...PAGES.map((p) => `<url><loc>${BASE}${p}</loc></url>`),
  ...DATA.map((d) => `<url><loc>${BASE}e/${d.id}/</loc></url>`)];
fs.writeFileSync(path.join(OUT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`);

console.log(`site-pages → ${DATA.length} organization pages + index + sitemap (${urls.length} URLs)`);
