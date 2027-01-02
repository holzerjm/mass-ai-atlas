// Assembler for events/index.html: lifts the standard TOA chrome (header +
// mobile nav + footer + theme toggle) verbatim from the atlas's index.html
// and wraps it around the events page content. events/index.html is GENERATED
// — edit this script (or index.html's chrome) and re-run:
//   node scripts/build-events-page.js
const fs = require("fs");
const path = require("path");
const REPO = path.join(__dirname, "..");
const src = fs.readFileSync(REPO + "/index.html", "utf8");

// How many days ahead the page lists, and the Monday Slack post: `days` in events-sources.json, the one
// place to change them (docs/events-guide.md). Both are checked here, because this runs on every pull request.
const { slack, page: DAYS } = JSON.parse(fs.readFileSync(REPO + "/events-sources.json", "utf8")).days || {};
for (const [name, n] of [["slack", slack], ["page", DAYS]])
  if (!Number.isInteger(n) || n < 1 || n > 90) throw new Error(`events-sources.json: days.${name} must be a whole number from 1 to 90, not ${JSON.stringify(n)}`);
if (DAYS < slack) throw new Error(`events-sources.json: days.page (${DAYS}) can't be less than days.slack (${slack}), because the Slack post sends people to the page for the full list`);

// The contribution links below must point at whichever repository this copy IS,
// not at the one it was copied from. index.html's `const GH_REPO` is the single
// place that decides; read it rather than hardcoding, so that setting GH_REPO
// (or running scripts/setup-labels.sh --set-repo) fixes the atlas page AND this
// one together. Hardcoded here until 2026-10-23, when a dry run of the hackathon
// setup path found a copy's "Add your event" links filing issues upstream.
const GH_REPO = (src.match(/^const GH_REPO = "([^"]+)"/m) || [])[1];
if (!GH_REPO) throw new Error("GH_REPO: `const GH_REPO = \"owner/repo\"` was not found in index.html — the events page would ship contribution links pointing at someone else's repository");
const issueUrl = (template) => `https://github.com/${GH_REPO}/issues/new?template=${template}`;

function between(startMark, endMark, from = 0) {
  const a = src.indexOf(startMark, from);
  if (a === -1) throw new Error("start not found: " + startMark);
  const b = src.indexOf(endMark, a);
  if (b === -1) throw new Error("end not found: " + endMark);
  return src.slice(a, b + endMark.length);
}

// The chrome's CSS: the utility rules its header, mobile menu and footer use, marker to marker.
// Until 2026-11 this copied the Tailwind Play CDN's <script> tag and config instead.
const chromeCss = between("<!-- ============ TOA SITE CHROME CSS ============ -->", "<!-- ============ END TOA SITE CHROME CSS ============ -->");
const bootstrap = between("<script>(function(){try{if(localStorage.getItem('toa-atlas-theme')", "</script>");
const header = between("<!-- ============ STANDARD TOA SITE HEADER ============ -->", "</header>");
const mobileNav = between("<!-- Mobile Nav Overlay -->", "</div>");
// The atlas page fills #footCount from the dataset at runtime. This page ships no
// such script, so any number lifted into it can only go stale — it read "101
// organizations" for months. Baking the real count in at build time (as this did)
// only moved the problem: the number froze at whatever the last run saw, and now
// that validate.yml re-runs this generator on every pull request, a baked count
// would fail that check on every data change. Drop the clause instead; the atlas
// page still shows a live count, and scripts/lint-copy.js keeps a literal from
// creeping back.
const footerRaw = between('<footer class="footer">', "</footer>");
const COUNT_CLAUSE = /\s*·\s*<span id="footCount"[^>]*>[^<]*<\/span>\s*organizations across Massachusetts\./;
const withoutCount = footerRaw.replace(COUNT_CLAUSE, ".");
if (withoutCount === footerRaw) throw new Error("footer: the #footCount clause was not found in index.html — the events page would ship a count it cannot keep current");
// Same reasoning for the curation month. The atlas page fills #footCurated from the
// newest lastVerified in the data; this page has no script, so a month lifted into
// it could only rot — it said "Curated June 2026" into October. Drop the clause
// rather than bake in a date the page cannot keep current.
const CURATED_CLAUSE = /\s*·\s*Curated\s*<span id="footCurated"[^>]*>[^<]*<\/span>/;
const withoutCurated = withoutCount.replace(CURATED_CLAUSE, "");
if (withoutCurated === withoutCount) throw new Error("footer: the #footCurated clause was not found in index.html — the events page would ship a curation date it cannot keep current");
// The footer's "Suggest an entry" link calls suggestEntry(), which the atlas page defines and
// this page does not, so here a click did nothing but throw a ReferenceError. Point it at the
// suggestion form instead. issueUrl() reads GH_REPO, so a copy's link opens its own repository's
// form. tests/events.spec.js checks the link.
const SUGGEST_LINK = '<a href="#" onclick="suggestEntry();return false">';
const withSuggestForm = withoutCurated.replace(SUGGEST_LINK, `<a href="${issueUrl("suggest-entry.yml")}" target="_blank" rel="noopener">`);
if (withSuggestForm === withoutCurated) throw new Error("footer: the Suggest an entry link was not found in index.html, so the events page could ship a link to suggestEntry(), which it does not define");
// The footer's link to the repository is written into index.html, and the atlas page points it
// at GH_REPO when its script runs. This page does not run that script, so point it here from the
// same GH_REPO, or a copy's events page links to the repository it was copied from.
// tests/events.spec.js checks this with a different GH_REPO.
const REPO_LINK = /<a id="footGhLink" href="[^"]*"/;
if (!REPO_LINK.test(withSuggestForm)) throw new Error("footer: the GitHub link (#footGhLink) was not found in index.html, so a copy's events page could link to the repository it was copied from");
const withRepoLink = withSuggestForm.replace(REPO_LINK, `<a id="footGhLink" href="https://github.com/${GH_REPO}"`);
// The footer's links to the credits, updates, KPI and all-organizations pages are relative to the atlas page. This
// page sits one folder down, at events/, so the same hrefs would point at events/credits/.
// Point them up a level. tests/credits.spec.js, tests/updates.spec.js, tests/kpis.spec.js
// and tests/share-pages.spec.js check that both footers reach those pages.
const footer = withRepoLink.replace('href="credits/"', 'href="../credits/"').replace('href="updates/"', 'href="../updates/"')
  .replace('href="kpis/"', 'href="../kpis/"').replace('href="e/pathways/"', 'href="../e/pathways/"')
  .replace('href="e/"', 'href="../e/"');
const footerCss = between("/* ---------- FOOTER ---------- */", ".footer a{color:var(--gold);text-decoration:none}");
// The footer band has to stay dark in both themes: its partner marks are white artwork (the
// reverse Red Hat wordmark, and IBM's logo inverted by `.partners img.ibm`). index.html keeps it
// dark in light mode with rules up in its theme block, outside the slice above, so they never came
// across and the marks sat on this page's near-white ground. Nor could they come across as they
// are: they re-assert the atlas's dark palette, and this page's light --gold (#b45309) reads 3.93:1
// on a dark ground. So the page writes its own dark palette once, for :root and for that footer.
// In this palette and the light one in the page's <style>, --faint must sit closer to --bg than
// --muted does, at 4.5:1 or more: tests/events.spec.js checks it, since axe passed when #65 swapped
// the two.
const DARK = `--bg:#0d0f12;--panel:#16191e;--panel2:#1c2027;--line:#272c35;--text:#e8eaed;
    --muted:#9aa1ab;--faint:#848c97;--gold:#ffc600;--red:#ff5c45;--ok:#4ade80`;
// chrome script: from toggleMobileMenu's containing <script> to the updateLogos sync call
const scriptStart = src.lastIndexOf("<script>", src.indexOf("function toggleMobileMenu"));
const scriptEnd = src.indexOf("</script>", src.indexOf("updateLogos(document.documentElement.classList.contains"));
const chromeJs = src.slice(scriptStart, scriptEnd + "</script>".length)
  .replace("if(typeof setMapTiles==='function')setMapTiles();", "");

// The page's own content is its <main> (class "wrap"), between the site header (banner) and the
// atlas's footer (contentinfo). Until 2026-11 it was a <div>, so the page had no main landmark
// and its content sat outside every landmark.
const page = `<!doctype html>
<!-- GENERATED FILE — do not edit by hand. Rebuild with: node scripts/build-events-page.js (see docs/events-guide.md) -->
<html lang="en" class="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Boston AI Events — the next ${DAYS} days</title>
<meta name="description" content="AI community events across Greater Boston for the next ${DAYS} days — meetups, workshops, demo nights and hackathons. Refreshed every Monday by the Mass AI Atlas.">
<link rel="canonical" href="https://the-open-accelerator.com/ecosystem/events/">
<meta property="og:title" content="Boston AI Events — the next ${DAYS} days">
<meta property="og:description" content="AI community events across Greater Boston, refreshed every Monday. A companion to the Mass AI Atlas by The Open Accelerator.">
<meta property="og:url" content="https://the-open-accelerator.com/ecosystem/events/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Mass AI Atlas">
<meta property="og:image" content="https://the-open-accelerator.com/ecosystem/e/atlas-card-1.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Mass AI Atlas: the map of Massachusetts' AI ecosystem, built for founders. Colored dots joined by lines.">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="https://the-open-accelerator.com/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Red+Hat+Display:wght@500;700;900&family=Red+Hat+Text:ital,wght@0,400;0,500;1,400&family=Red+Hat+Mono:wght@400;500&display=swap">
${bootstrap}
<style>
  :root{${DARK}}
  html:not(.dark){--bg:#faf9f7;--panel:#ffffff;--panel2:#f3f1ee;--line:#e2ddd6;--text:#1c1a17;
    --muted:#5d574e;--faint:#6b6255;--gold:#b45309;--red:#cc0000;--ok:#15803d}
  /* light --red is darkened from brand #ee0000, which reads 4.31:1 on this ground */
  *{margin:0;padding:0;box-sizing:border-box}
  /* No CSS reset (matching the atlas): restore the border base the chrome's
     utilities rely on, and the link reset for the ported chrome. */
  *,::before,::after{border-width:0;border-style:solid}
  #site-header a,#mobile-nav a{text-decoration:none}
  body{background:var(--bg);color:var(--text);font-family:"Red Hat Text",-apple-system,sans-serif;
    font-size:15.5px;line-height:1.5}
  .wrap{max-width:780px;margin:0 auto;padding:40px 20px 90px}
  .eyebrow{font-family:"Red Hat Mono",monospace;font-size:11.5px;letter-spacing:.14em;
    text-transform:uppercase;color:var(--red);margin-bottom:10px}
  h1{font-family:"Red Hat Display",sans-serif;font-weight:900;font-size:36px;line-height:1.05;
    margin-bottom:8px;text-wrap:balance}
  .stand{color:var(--muted);max-width:62ch}
  .topnav{display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin:20px 0 0;
    border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:11px 2px;font-size:13.5px}
  .topnav a{color:var(--gold);text-decoration:none}
  .topnav a:hover{text-decoration:underline}
  .topnav .meta{color:var(--faint);margin-left:auto;font-size:12px}
  .weeks{display:flex;flex-wrap:wrap;gap:8px;margin-top:22px}
  .weeks a{color:var(--text);text-decoration:none;font-size:13.5px;border:1px solid var(--line);
    border-radius:999px;background:var(--panel);padding:6px 13px}
  .weeks a:hover{border-color:var(--gold);color:var(--gold)}
  .weeks a span{color:var(--muted)}
  .short{margin-top:22px;color:var(--muted);font-size:13.5px}
  .day{margin-top:34px;scroll-margin-top:16px}
  .day h2{font-family:"Red Hat Display",sans-serif;font-weight:700;font-size:17px;
    display:flex;align-items:baseline;gap:10px}
  .day h2 .dow{color:var(--red)}
  .day h2 .tonight{font-size:11px;font-family:"Red Hat Mono",monospace;letter-spacing:.08em;
    color:var(--gold);border:1px solid var(--gold);border-radius:999px;padding:2px 8px}
  .ev{display:flex;gap:14px;border:1px solid var(--line);border-radius:10px;background:var(--panel);
    padding:13px 15px;margin-top:9px;cursor:pointer;transition:border-color .15s}
  .ev:hover{border-color:var(--gold)}
  .ev .time{font-family:"Red Hat Mono",monospace;font-size:12.5px;color:var(--muted);
    min-width:72px;padding-top:2px;white-space:nowrap}
  .ev .time .until{display:block}   /* "until" above its time, so titles stay in line */
  .ev .title{color:var(--text);text-decoration:none;font-weight:500;font-size:15px}
  .ev:hover .title{color:var(--gold)}
  .ev .sub{color:var(--muted);font-size:13px;margin-top:3px}
  a.atlas{color:var(--gold);text-decoration:none;white-space:nowrap}
  a.atlas:hover{text-decoration:underline}
  .empty{color:var(--muted);border:1px dashed var(--line);border-radius:10px;padding:22px;
    margin-top:26px;text-align:center}
  .contrib{margin-top:44px;border:1px solid var(--line);border-left:3px solid var(--red);
    border-radius:10px;background:var(--panel);padding:16px 20px}
  .contrib h3{font-family:"Red Hat Display",sans-serif;font-size:16px;margin-bottom:6px}
  .contrib p{color:var(--muted);font-size:14px}
  .contrib a{color:var(--gold);text-decoration:none}
  .contrib a:hover{text-decoration:underline}
  :focus-visible{outline:2px solid var(--gold);outline-offset:2px}
${footerCss}
  /* the footer band stays dark in light mode too: its partner marks are white artwork */
  html:not(.dark) .footer{${DARK};background:var(--bg)}
    /* Make inline links distinguishable without relying on colour alone. */
  #add p a,
  .footer-inner a,
  #list .atlas {
    text-decoration: underline;
    text-underline-offset: 2px;
    text-decoration-color: var(--muted);
  }
  @media (max-width:520px){h1{font-size:29px}.ev{flex-direction:column;gap:4px}.ev .time{min-width:0}.ev .time .until{display:inline}}
</style>
${chromeCss}
</head>
<body>
${header}</header>
${mobileNav}
<main class="wrap">
  <p class="eyebrow">The Open Accelerator · Mass AI Atlas</p>
  <h1>Boston AI Events</h1>
  <p class="stand">Every AI community event we can find across Greater Boston for the next
  ${DAYS} days — meetups, workshops, demo nights, hackathons. Refreshed every Monday morning.</p>
  <div class="topnav">
    <a href="../">🗺️ The Atlas</a>
    <a href="https://the-open-accelerator.com/calendar/">🗓️ TOA's own calendar</a>
    <a href="${issueUrl("suggest-event.yml")}" target="_blank" rel="noopener">➕ Add your event</a>
    <span class="meta" id="genLine">loading…</span>
  </div>

  <div id="list"><div class="empty">Loading events…</div></div>

  <div class="contrib" id="add">
    <h3>Get your event on this list</h3>
    <p>Three ways, easiest first: run your events on a public
    <b>Luma calendar</b> and <a href="${issueUrl("suggest-event.yml")}">tell us its address</a>
    (we'll ingest everything you publish, forever) · submit it to
    <a href="https://luma.com/toa">TOA's Luma calendar</a> (admin-approved) · or
    <a href="${issueUrl("suggest-event.yml")}">suggest a one-off event</a>.
    AI-relevant, Greater Boston, open to the community — that's the whole bar.</p>
  </div>

  <p style="margin-top:36px;color:var(--faint);font-size:12px">
    A companion to the <a style="color:var(--faint)" href="../">Mass AI Atlas</a> · sources: community Luma calendars,
    Luma's Boston AI feed, and <a style="color:var(--faint)" href="https://boston.aitinkerers.org/">AI Tinkerers Boston</a> ·
    aggregation approach builds on <a style="color:var(--faint)" href="https://github.com/nkpng2k/startup-event-scraper">nkpng2k's startup-event-scraper</a> (Apache-2.0)
  </p>
</main>
${footer}</footer>
<script>
const esc = s => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
  .replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const TZ = "America/New_York";
const fmtTime = d => new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:TZ}).format(d);
const dayKey = d => new Intl.DateTimeFormat("en-CA",{dateStyle:"short",timeZone:TZ}).format(d);
const fmtDay = d => ({
  dow: new Intl.DateTimeFormat("en-US",{weekday:"long",timeZone:TZ}).format(d),
  rest: new Intl.DateTimeFormat("en-US",{month:"long",day:"numeric",timeZone:TZ}).format(d),
});
const fmtShort = d => new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:TZ}).format(d);
// An event is listed until it ends, or until three hours after it starts if that is later or the
// feed gives no end, as on the atlas's pages and in scripts/fetch-events.js. Until Dec. 2026 its end
// was ignored, so a conference left this page three hours into its first day.
const goneAt = e => Math.max(e.startD.getTime() + 3*3600e3, Date.parse(e.end) || 0);
(async () => {
  const list = document.getElementById("list");
  let data;
  try { data = await (await fetch("../events.json", {cache:"no-cache"})).json(); }
  catch(e){ list.innerHTML = '<div class="empty">Couldn’t load events right now — try again shortly.</div>'; return; }
  const gen = new Date(data.generated);
  document.getElementById("genLine").textContent =
    "refreshed " + new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:TZ}).format(gen);
  const now = Date.now();
  // \`events\` is the first days of the feed and \`later\` the weeks after them. The last day shown is a
  // whole one, in Boston: it has the same events in the morning as in the evening.
  const lastDay = dayKey(new Date(now + ${DAYS}*864e5));
  const upcoming = [...(data.events||[]), ...(data.later||[])].map(e=>({...e, startD:new Date(Date.parse(e.start))}))
    .filter(e=>goneAt(e) > now && dayKey(e.startD) <= lastDay)
    .sort((a,b)=>a.startD-b.startD);
  // A feed that missed a refresh, lost a source halfway, or is from before Jan. 2027, when it had ten days,
  // falls short of the days promised above, so say where. Its own last day ends at the hour it was made,
  // 7 AM, before most of that day's events, so the last whole day is the one before.
  const whole = new Date(gen.getTime() + ((data.later_days ?? data.window_days ?? 10) - 1)*864e5);
  const short = dayKey(whole) >= lastDay ? "" : '<p class="short">' +
    (dayKey(whole) < dayKey(new Date(now)) ? "Some events" : "Events after " + esc(fmtShort(whole))) + " may be missing until the next refresh.</p>";
  if(!upcoming.length){
    list.innerHTML = short + '<div class="empty">Quiet stretch — no AI events found' + (short ? "" : " for the next ${DAYS} days") + '.<br>Know one we missed? Add it below. 👇</div>';
    return;
  }
  const today = dayKey(new Date(now));
  // An event from an earlier day that has not yet ended is listed under today, with when it ends in
  // place of its start time. One that is over, kept for its three hours, stays under its own day.
  const onFromEarlier = e => dayKey(e.startD) < today && Date.parse(e.end) > now;
  const when = e => {
    if(!onFromEarlier(e)) return esc(fmtTime(e.startD));
    const end = new Date(Date.parse(e.end)), last = new Date(end - 1);   // an end at midnight belongs to the day before
    const at = dayKey(last) !== today ? fmtShort(last) : dayKey(end) !== today ? "midnight" : fmtTime(end);
    return '<span class="until">until</span> ' + esc(at);
  };
  const groups = new Map();
  for(const e of upcoming){
    const k = onFromEarlier(e) ? today : dayKey(e.startD);
    if(!groups.has(k)) groups.set(k, {day: k === today ? new Date(now) : e.startD, evs: []});
    groups.get(k).evs.push(e);
  }
  // A month can be a hundred events in the fall, so the page starts with a link to each week, Monday
  // to Sunday, and how many are in it. One that is over, kept for its three hours, can be from last
  // Sunday; it counts as this week's.
  const monday = k => { const d = new Date(k + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); };
  const thisWeek = monday(today), nextWeek = monday(new Date(Date.parse(thisWeek + "T12:00:00Z") + 7*864e5).toISOString().slice(0, 10));
  const days = [...groups].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0), weeks = new Map();
  for(const [k, {evs}] of days){
    const w = monday(k) < thisWeek ? thisWeek : monday(k);
    if(!weeks.has(w)) weeks.set(w, {first: k, n: 0});
    weeks.get(w).n += evs.length;
  }
  let html = short + (weeks.size < 2 ? "" : '<nav class="weeks" aria-label="Weeks">' + [...weeks].map(([w, {first, n}]) =>
    \`<a href="#day-\${first}">\${w === thisWeek ? "This week" : w === nextWeek ? "Next week" : "Week of " + esc(fmtShort(new Date(w + "T12:00:00Z")))} <span>(\${n})</span></a>\`).join("") + "</nav>");
  for(const [k, {day, evs}] of days){
    const {dow, rest} = fmtDay(day);
    html += \`<section class="day" id="day-\${k}"><h2><span class="dow">\${esc(dow)}</span> \${esc(rest)}\` +
      (k===today ? ' <span class="tonight">today</span>' : "") + \`</h2>\`;
    for(const e of evs){
      const who = [e.organizer, e.venue].filter(Boolean).map(esc).join(" · ");
      const atlas = e.atlasId ? \` <a class="atlas" href="../?entry=\${encodeURIComponent(e.atlasId)}">→ on the atlas</a>\` : "";
      html += \`<div class="ev" data-url="\${esc(e.url)}" role="link" tabindex="0" aria-label="\${esc(e.title)}">\` +
        \`<span class="time">\${when(e)}</span>\` +
        \`<span><a class="title" href="\${esc(e.url)}" target="_blank" rel="noopener">\${esc(e.title)}</a>\` +
        \`<div class="sub">\${who}\${atlas}</div></span></div>\`;
    }
    html += \`</section>\`;
  }
  list.innerHTML = html;
  // The browser looks for a week's day, and for the place a reader had reached, before the list is there.
  // So a week's link opened in a new tab, or sent to someone, goes to its day from here, and a reload or
  // Back goes to where the reader was, which may be far from the week they once clicked. That place is
  // kept for each visit in the tab's history, so one visit's doesn't move another. A browser without the
  // Navigation API, such as Safari before 26.2, keeps one for the whole tab.
  const nav = performance.getEntriesByType("navigation")[0];
  const visit = () => "events-y " + (window.navigation?.currentEntry?.key || "");
  let was = null;
  try { if(nav && nav.type !== "navigate") was = sessionStorage.getItem(visit()); } catch(e){}
  const at = location.hash.startsWith("#day-") && document.getElementById(location.hash.slice(1));
  if(Number(was)) window.scrollTo(0, Number(was));
  else if(at && was === null && !window.scrollY) at.scrollIntoView();
  addEventListener("pagehide", () => { try { sessionStorage.setItem(visit(), window.scrollY); } catch(e){} });
  list.addEventListener("click", ev=>{
    if(ev.target.closest("a")) return;                       // inner links win
    const card = ev.target.closest(".ev");
    if(card && card.dataset.url) window.open(card.dataset.url, "_blank", "noopener");
  });
  list.addEventListener("keydown", ev=>{
    if(ev.key!=="Enter") return;
    const card = ev.target.closest(".ev");
    if(card && card.dataset.url) window.open(card.dataset.url, "_blank", "noopener");
  });
})();
</script>
${chromeJs}
</body>
</html>
`;
fs.writeFileSync(REPO + "/events/index.html", page);
console.log("events/index.html assembled:", page.length, "bytes; chrome pieces: header",
  header.length, "· mobileNav", mobileNav.length, "· footer", footer.length, "· js", chromeJs.length);
