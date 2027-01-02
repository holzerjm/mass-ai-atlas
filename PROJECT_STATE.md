# Project State — Mass AI Atlas

**Purpose of this file:** a self-contained handoff so development can continue in
Claude Code (or by any new maintainer) without the original chat history. It captures
what this project is, how it's built, what's been decided, and what's left.

**Last updated:** 2026-08-30; 158 entries. Recent history: FoundersEdge + Milemark via
issues #12/#13; 21 VCs from the MGMT Boston sweep; LabCentral via the suggestion bot's
first run (PR #15); 15 gov/space/student orgs; then the first link-rot sweep fixed 19
URLs and retired three defunct orgs (BUMIC → replaced by BU AI Society; Cogito acquired
by Verint; XLR8 defunct).
Repo: <https://github.com/holzerjm/mass-ai-atlas> · Live: <https://the-open-accelerator.com/ecosystem/>

---

## 1. What this is

An interactive map of Massachusetts' AI ecosystem, aimed at **early-stage founders**
(especially young/first-time founders) who need to find capital, labs, community and
programs. Published by **The Open Accelerator (TOA)** — an initiative of the MA AI Hub,
Red Hat and IBM Ventures.

It began as a better answer to <https://daimlas.com/maaimap/> ("MAAI Map"), a static
list that — despite the name — has no map, no search, no filtering, and no entity
detail. The design brief was: *same domain, far more engaging and useful.*

**Four views**, all client-side over one dataset:

| View | What it does |
|------|--------------|
| 🗺️ **Map** | Leaflet dark-tile map, one pin per org, colour-coded by category; searchable; rows of category toggles and "I need…" and stage filters above it. The wheel scrolls the page; ⌘ or Ctrl + wheel zooms |
| ✨ **Galaxy** | Canvas force-directed graph — category hubs plus entity nodes, edges from `links` (179 cited edges across 129 entries as of 2026-11-04). Degree-weighted nodes, hover traces an org's constellation, hub hover lights its category, a row of category toggles above it, and a search box that centers + locks any org's neighborhood. Drag/zoom/click. It opens fitted to its canvas, phones included; on a touch screen the first tap traces a node and the second opens it; the keyboard reaches every node through a tree of organizations by category, and the search's results take the arrow keys |
| 🧭 **Founder Journey** | 5 stages (Spark → Validate → Build → Fund → Scale); each shows hand-written pathways, curated tips, and every entry whose `stages` includes that number. A pathway opens as a checklist in the shortlist's dialog (`?checklist=<pathway id>`): its steps as headings, each organization's first move and application status, a Print button that draws a box beside each row, and a link that names the pathway. Each pathway also has a page of its own, `e/pathways/<id>/` |
| 📇 **Directory** | Card grid, word-by-word search that reads each entry's town as well as its address and finds the entries marked statewide, forgives a one-letter slip and says what it searched for instead, category chips, need and stage filters, an "Added" filter for what joined this month or in the last 3 or 6, sort. The map and the Directory share one set of filters, kept in the address (`?need=`, `?stage=`, `?open=`, `?added=`, `?cat=`, `?sort=`) |

A detail **drawer** is shared by all views: description, "your first move" where the entry
has one (`firstMove`: the first thing a founder does to get in, from the organization's own
page; pathways and the shortlist show it too), whether applications are open or when they open,
the Apply, website, Save and Copy link buttons, "why it matters for founders",
tags, stages, connected entries, "show on map", **places to meet** (cafés,
quick bites and quieter options within ~450 m, read from the basemap's OpenStreetMap
points of interest on demand), and a **🚩 Flag** button. The browser's Back button closes it, and
the shortlist, a checklist, Compare and Ask your own AI: they share one step in the browser's
history (`addStep()` in `index.html`), and everything else in the address changes in place.

**3D Lenses** (`atlas3d.html`) is a page of its own, linked from the corner of the map: a
tiltable map that shows how complete the atlas's record of each entry is ("atlas confidence",
never a rating of the organization), links every gap to its line of `data/entities.yml`, and
draws the Galaxy's connections on the real map. Team CommonSpace built it at Chart the Common
Wealth (#145). It loads the same data and loader as the atlas, deploys with it, and has its
own tests (`tests/atlas3d.spec.js`).

---

## 2. Architecture & conventions

Deliberately **buildless** — it must survive being copied into a static site and
edited by non-developers.

```
index.html          ~210KB  the entire app: HTML + CSS + vanilla JS in one file
atlas-data.js               shared loader: parses data/*.yml, validates against the schemas
data/entities.yml           DATA — the only file most contributors touch
data/categories.yml         CATS
data/stages.yml             STAGES
data/pathways.yml           PATHWAYS — read by the page on its own, after the atlas loads
data/updates.yml            what's new — read by updates/index.html and the page's banner
data/*.schema.yml           JSON Schema (draft-07) for each data file
```

- **No framework, no bundler.** Serve the folder and `index.html` runs. Node (plus
  `npm ci` for js-yaml and Ajv) is used only for the maintenance scripts.
- At load, `index.html` fetches `data/*.yml` and the schemas, validates them via
  `atlas-data.js` (js-yaml from jsDelivr, Ajv from cdnjs), sets the `CATS`/`STAGES`/`DATA` globals,
  then starts the app script (parked as `type="text/plain"` until the data is ready —
  see the comment there for the planned module rewrite). Scripts load the same files
  through `scripts/load-data.js`. **Relative paths matter**: the page must be served at a
  directory URL (`/ecosystem/`), not `/ecosystem`.
- External runtime deps, all CDN: Leaflet 1.9.4 + Leaflet.markercluster 1.5.3 +
  MapLibre GL 5.24 + maplibre-gl-leaflet (map), Google Fonts (Red Hat Display), plus the TOA logo hot-linked
  from `the-open-accelerator.com`.
- **Map basemap (since 2026-08-30): OpenFreeMap vector tiles** — keyless, unlimited,
  commercial use permitted — rendered through MapLibre GL via the `maplibre-gl-leaflet`
  binding (Leaflet remains the map engine; markers/popups unchanged). Light mode uses the
  stock `positron` style; dark mode uses **our own `map-style-dark.json`** — OpenFreeMap's
  `fiord` grafted with positron's highway shields, airport label, and river line-labels
  (fiord's palette), so the two themes have label parity; fiord's ferry-route labels are
  kept. The style file deploys alongside `index.html`/`data/` (deploy.yml + sync script
  include it). Sprites/fonts/tiles load from OpenFreeMap; if it ever degrades, VersaTiles
  is a one-line style-URL fallback. The previous CARTO raster tiles (retired-track,
  key-watermarked as of 2026-08-25) are fully removed.
  *Consequence:* opening `index.html` from `file://` shows a broken TOA logo — expected,
  noted in the README.
- **Brand:** dark theme, Red Hat red (`#EE0000` / `#ff5c45`) for primary actions, Red Hat
  Display typeface, TOA logo in the header, Red Hat + MA AI Hub + IBM logos in the footer.
  Per-category accent colours are defined in `CATS` and used consistently across all views.

### Data model (`data/`)

Three data sets, each a YAML file with a JSON Schema beside it: `CATS` in
`categories.yml` (11 categories → label + colour), `STAGES` in `stages.yml` (5 founder
stages with tips), and `DATA` in `entities.yml` (the list of entries, grouped under
`# ---------- CATEGORY ----------` comment banners). `PATHWAYS` in `pathways.yml` is a fourth,
optional set: the page reads it after the atlas loads and works without it, and it is checked
by `validate.js` in CI rather than in the browser. One entry:

```yaml
- id: acme-ai
  name: Acme AI Labs
  cat: startup
  loc: 1 Broadway, Cambridge
  town: Cambridge
  lat: 42.3629
  lng: -71.0838
  approx: true
  url: https://acme.ai
  badge: Applications open
  desc: 1–2 factual sentences, max 400 chars.
  why: Why an early-stage founder should care.
  tags: [robotics, warehouse]
  stages: [3, 4]
  links: [csail]
  added: 2026-08
  lastVerified: 2026-08
```

YAML is parsed with js-yaml's `CORE_SCHEMA`, so unquoted dates stay strings. Per-field
rules live in `data/*.schema.yml`; `scripts/validate.js` adds what a schema can't express
(uniqueness, cross-file references, links, dates vs. today, warnings).

`id` kebab-case & unique · `cat` ∈ CATS keys · lat/lng inside MA bounds · `url` https ·
`town` is the city or town the pin sits in, one of the 351 in `scripts/towns.js` (optional
in the schema, so the page accepts data from before it; the validator errors if it's
missing or not on the list, because the KPI summary counts by it) · `statewide: true` marks
an entry whose own text says its mandate or program covers the whole state, which the KPI
summary counts beside the figures by town · `firstMove` is optional: one sentence, starting
with a verb, on the first thing a founder does to get in, taken from the organization's own
page (the validator checks its shape; a reviewer checks it against that page), and an
entry that isn't a company or a corporate lab gets a warning without one, unless
`noFirstMove: YYYY-MM` records the month someone looked and the site didn't say ·
`links` must resolve to real ids (they draw Galaxy edges) · `approx: true` when the pin is
neighbourhood-level · `lastVerified` is the month a maintainer last **actually checked**
the org (validator warns if missing, errors if malformed; drawer shows "✓ Verified …",
entries >12 months old get a stale marker). **Since 2026-08-30 ("decision tool" fields):**
`offers` — 1-6 of a controlled 8-value vocabulary (funding · grants · space · compute ·
mentorship · community · talent · customers) powering the "I need…" filter;
`applyBy` — `"rolling"` or a `"YYYY-MM-DD"` deadline (past dates auto-hide in the app,
validator warns until cleared/rolled); `applyFrom` — the day a window opens, only beside an
`applyBy`: until then the app says when it opens, and from that day the entry counts as open
with no edit (added 2026-12-31); `applyNote` — short cohort label; `facts` — an
optional 1-6-row [label, value] "at a glance" table (whitelisted labels). Tags are a
canonical ~45-word vocabulary (list in `validate.js`; unknown tags warn-only).
**Since 2026-08-31:** `added` — the month (`"YYYY-MM"`) the entry joined the atlas, set
once and never changed (backfilled for all entries from git first-commit dates; the bot
stamps it automatically). Powers the "✨ New" chips, the once-a-month new-orgs banner,
and the Directory's "Recently added" sort. Validator warns if missing, errors if
malformed or future. Full reference: `CONTRIBUTING.md`; enforced by `data/entities.schema.yml` + `scripts/validate.js`.

**Current composition (198 entries, 2026-11-04):** vc 48 · startup 35 · accel 20 ·
university 19 · corporate 19 · student 13 · space 10 · community 10 · gov 9 · event 8 ·
angel 7.
(Startup bar raised 15 → 28 on 2026-09-01: a 20-candidate research list was independently
verified by a 4-agent workflow — 13 passed, 4 held, 1 skipped for NYC HQ, 2 were dupes.)

### Editorial voice

Descriptions are factual and neutral; the `why` field is the opinionated, founder-useful
part ("Free money — apply every year you're eligible"). Keep that split. Entries are real,
verified organizations — no aspirational or promotional listings.

---

## 3. Contribution system

Community contributions are **GitHub-native** (chosen over forms/serverless: no backend,
transparent moderation, contribution history, on-brand for an open-source accelerator).

- In-app **➕ Suggest an entry** (nav) and **🚩 Flag** (every detail drawer) open prefilled
  GitHub issue forms. `const GH_REPO` in `index.html` controls the target repo —
  currently `holzerjm/mass-ai-atlas`. **Update it if the repo ever moves to a TOA org.**
- `.github/ISSUE_TEMPLATE/suggest-entry.yml` — structured form incl. category dropdown,
  stage checkboxes, spam/affiliation confirmations.
- `.github/ISSUE_TEMPLATE/flag-entry.yml` — reason dropdown + source link; the entry id is
  prefilled by the app.
- The forms apply `new-entry` / `flag` labels. ⚠️ Those labels must exist in the repo —
  GitHub **silently skips** labels that don't (they were missing until 2026-08-28, which
  is why issues #12/#13 arrived unlabelled). If the repo ever moves, recreate them
  (and `bot:draft`, below).
- **Nothing auto-publishes.** A maintainer converts each issue into a `data/entities.yml` edit
  by hand. The suggestion bot below is retired on this repository since 2026-12-07.

### Suggestion bot (`.github/workflows/suggest-to-pr.yml` + `scripts/issue-to-entry.js`)

**Retired on this repository since 2026-12-07.** On that day the GitHub App the bot used turned
out to be installed on another repository and not on this one, so the bot could no longer open a
pull request here. It had been used once, for LabCentral (#15, Aug. 29). The repository's two App
secrets were deleted and no PAT is set, so a `bot:draft` label now ends with a comment asking a
maintainer to open the pull request by hand. The workflow and the parser stay, for copies of the
template. To bring the bot back, create a GitHub App for this repository alone and set the two
secrets below: one App per repository, so a leaked key reaches only one.

Maintainer adds the **`bot:draft`** label to a suggestion issue → the bot parses the
form, geocodes the address (Nominatim), builds a `yaml.dump`-serialized `data/entities.yml` entry, and
opens a **draft PR** with a review checklist. It never publishes (merge does that). The entry's
`town` comes from the geocoder's answer, and only when that names a city or town on the list in
`scripts/towns.js`. Otherwise the draft has none and stays red until a maintainer adds it.

**Trust model — read before editing this workflow:**
- **Maintainer-gated.** The trigger is `issues: [labeled]` gated on the `bot:draft`
  label, which the form does *not* auto-apply — so untrusted internet input is never
  parsed, geocoded, or handed a token until a human asks. Create the label if the repo
  moves: `gh label create bot:draft`.
- **Two jobs, split on trust.** `draft` (no bot secret, `contents:read`+`issues:write`)
  parses the untrusted issue and uploads an artifact; `publish` (holds the bot token)
  opens the PR from that artifact **without running any issue-derived code**. One parser
  bug can't reach the deploy-capable token.
- **Injection-safe.** Issue text is read from the event file (never `${{ }}`-interpolated
  into `run:`), every value reaches `data/entities.yml` via `yaml.dump`, and the schema
  rejects `<`/`>` in text fields (defence-in-depth with the app's `esc()` render
  escaping). The token pushes via an auth header, not a URL.
- **Token:** a GitHub App (`ATLAS_APP_ID` + `ATLAS_APP_PRIVATE_KEY`, Contents RW + PRs RW)
  — preferred — or a repo-scoped fine-grained PAT (`ATLAS_BOT_PAT`). Must be the bot token,
  not `GITHUB_TOKEN`, so `validate.yml` runs on the bot's PR (GitHub's recursion guard).
- **Applied:** the `Protect main` ruleset (id 24857657) requires the `validate` status
  check and blocks deletion and force-pushes. Requiring a review is still optional and
  not enabled. Nothing automated pushes to `main`, which is what makes this possible.

### CI (`.github/workflows/validate.yml`)

- `validate` job — runs `npm ci` + `scripts/validate.js` on every PR (no path filter, so
  it can be a required check) and on pushes to `main` touching `data/`, `scripts/`,
  `atlas-data.js` or the npm manifests. This is the safety net non-technical maintainers rely on.
- The entry-count shield reads `total` straight from the deployed `atlas.json`; there is no
  badge job and nothing automated pushes to `main`, which is what lets `validate` be a
  required status check.

### Scripts

| Script | Purpose |
|--------|---------|
| `scripts/validate.js` | Schema + integrity validation. Run before every commit. |
| `scripts/load-data.js` | Node side of `atlas-data.js`: `loadData()` returns `{CATS, STAGES, DATA}` (throws on schema errors). Every script loads data through it. |
| `scripts/stale.js` | Freshness report (`lastVerified` older than N months, default 12); `--week` prints this week's verification rota, the entries longest without a check, 15 a week (`PER_WEEK` in `scripts/kpi.js`); `--queue N` and `--cycle N` print a list of any size. Never fails; CI appends it to the job summary. |
| `scripts/linkcheck.js` | Link-rot checker — probes every entry URL, classifies broken/moved/blocked. A report, always exits 0. Run monthly by `monthly-health.yml` (with the rota), posted to Slack. |
| `scripts/health-slack.js` | The health report as one Slack message (Block Kit), made from what `linkcheck.js` and `stale.js --week` printed. Prints, doesn't send: `monthly-health.yml` posts it. |
| `scripts/precheck.js` | The machine half of a reviewer's checklist, for the entries a pull request changes: website, pin, town, duplicate, date. Advice only, always exits 0; run by the `pre-check (advice only)` job in `validate.yml`. `--base`, `--ids`, `--offline`, `--annotations`. |
| `scripts/probe.js` | One URL's health (ok, moved, blocked, broken), for `linkcheck.js` and `precheck.js`. |
| `scripts/geo.js` | Which town a point is in and where a street address is, from the Census Bureau, for `precheck.js`. |
| `scripts/towns.js` | The 351 Massachusetts cities and towns an entry's `town` may name, and `townProblem()`, the validator's rule about it (with a "did you mean" for a slip of spelling). |
| `scripts/today.js` | Today's date in Massachusetts. A deadline's last day ends at midnight there, not at midnight UTC: `export-ai.js` and the validator's "has passed" warning go by it, and `index.html` and `atlas3d.html` do the same sum themselves. |
| `scripts/kpi.js` | KPI summary, each figure with what it hides: entries outside Boston and Cambridge, by each entry's `town`, pins beyond 25 miles of Boston City Hall, and the entries marked `statewide`; entries checked within six months, with a forecast at the rota's pace; how many re-checks needed an edit, read from git; how outside submissions were reviewed, read from GitHub. Stores nothing. A report: when git history or GitHub is missing it says which figure is not available and still exits 0. Run monthly by `monthly-health.yml` after the health report and posted to Slack as a second message. Tests: `node --test test/kpi.test.js`. |
| `scripts/fetch-events.js` | Builds `events.json` (gitignored) for **/ecosystem/events/** — Boston AI events from Luma calendar ICS feeds (`events-sources.json`), Luma's discover API (best-effort, undocumented), AI Tinkerers (`llms-full.txt` + JSON-LD, per their agents.md), and `events-manual.json`. Runs Mondays 7am ET via `weekly-events.yml`, started by a cron on the origin server (`scripts/trigger-weekly-events.sh`, fine-grained token on `toa-forge`) because GitHub starts this repo's scheduled runs hours late, sometimes the next day; GitHub crons remain as Mon/Tue/Wed fallbacks behind a Monday-anchored idempotent gate (a run does the work only if it is past 7am Eastern on the latest Monday and the live `events.json` was not regenerated since; a manual run passes `force=true` to skip it); a sanity check refuses to ship a broken refresh (most sources failed), a Verify step fails the run if the live file does not show it, and a Slack rejection is red, not silent; the workflow then rsyncs the JSON and posts to the Scouts Slack (`SLACK_SCOUTS_WEBHOOK_URL`). The static page `events/index.html` deploys with the atlas; suggestions arrive via `suggest-event.yml` (label `event-suggestion`). Builds on nkpng2k/startup-event-scraper (Apache-2.0, credited). Full maintainer guide: `docs/events-guide.md`. |
| `scripts/events-days.js` | How many days ahead the Monday Slack post and the events page reach, read from `days` in `events-sources.json` and checked. `fetch-events.js` and `build-events-page.js` take the numbers from here, and the Slack post from the file the first one writes. |
| `scripts/build-events-page.js` | Assembles `events/index.html` (a **generated file** — never hand-edit it) by lifting the TOA header/mobile-nav/footer/theme-toggle chrome verbatim from the atlas's `index.html` and wrapping it around the events page content. Re-run after changing either the shared chrome or the events layout. |
| `scripts/export-csv.js` | Dataset → `atlas.csv` for Sheets/Excel. Output is gitignored. |
| `scripts/export-ai.js` | Dataset and pathways → `atlas-ai.txt`, compact plain text for the Ask your own AI prompt, each pathway with the link that opens it as a checklist. Data only: the rules live in the prompt in `index.html`. Output is gitignored. |
| `scripts/export-json.js` | Dataset → `atlas.json` (versioned envelope). Both exports regenerate at deploy and are served publicly at `/ecosystem/atlas.{json,csv}` under **CC BY 4.0**. |
| `scripts/sync-to-site.sh` | The way to publish by hand: runs the deploy's checks and builds, then fills a folder with everything the deploy uploads. That folder goes straight to the server's `ecosystem/` directory, never into the TOA site's source, whose deploy skips `/ecosystem/`. `tests/sync-to-site.spec.js` compares the folder with `deploy.yml`. |

---

## 4. Deployment

**Automatic since 2026-08-29** — merging to `main` is publishing.
`.github/workflows/deploy.yml` fires on pushes touching `index.html`, `atlas-data.js`, `data/`,
`map-style-dark.json`, `events/`, `credits/`, `updates/`, or one of the scripts that build what it uploads
(the exporters, the page builders and `load-data.js`, `today.js`) (plus manual `workflow_dispatch` runs): it re-validates
`data/`, rebuilds the exports, organization and pathway pages, sitemap and events page, rsyncs them with the page,
loader, map style, data files, credits page and updates page to the origin server, and posts a summary (new/updated entry
names, count, links) to the TOA Slack, or a failure alert, which also covers a run that is
cancelled or hits its time limit. A run that fails before its
`Rsync atlas` step leaves the live site unchanged. One that fails inside it can leave the site
half updated: the step's `rsync` commands run one after another, and the files they copied
before the failure are already live. The failure alert says which of the two happened; the
next successful run (a manual `workflow_dispatch` will do) uploads the full set again.

Plumbing (all in repo secrets, Settings → Secrets → Actions): `DEPLOY_SSH_KEY` is a
dedicated ed25519 key whose `authorized_keys` line on the server is
**rrsync-restricted** to writing the ecosystem docroot only; `DEPLOY_HOST` is the
**origin IP** (the domain resolves to Cloudflare's proxy, which won't pass SSH);
`DEPLOY_USER`; `DEPLOY_PATH` is `/` (paths are relative to the rrsync root);
`SLACK_WEBHOOK_URL` is optional — notifications skip silently without it and are
`continue-on-error`, so Slack can never break a deploy. A message that Slack refuses or doesn't
answer is replaced by one line with a link to the run.

Manual fallback: `./scripts/sync-to-site.sh <folder>` from a local checkout, then `rsync` that
folder to the server's `ecosystem/` directory (the commands are in `MAINTAINING.md`). The atlas is **not** on GitHub Pages.

**A weekly check since 2026-11:** `.github/workflows/server-check.yml` runs every Sunday at
18:17 UTC (and on demand). It runs `ssh-keyscan` against `DEPLOY_HOST`, then the deploy's own
rsync with `-n`, so it changes nothing, and posts a 🚨 to `SLACK_WEBHOOK_URL` if either fails.
It exists because on 2026-11-06 the server's address changed without notice and deploys failed
for about 18 hours. The rrsync restriction means it can't read the server's disk use.

**The site-wide deploy must never touch `/ecosystem/`.** The rest of
the-open-accelerator.com deploys separately via Eleventy, from its own source folder.
Always publish it with `npm run deploy:no-delete` there, which rsyncs `_site/` to the
docroot. Never use its `npm run deploy`: that adds `--delete`, and the server holds pages
the site's own build doesn't make. On 2026-08-31 a stale June snapshot in that source folder
(`src/ecosystem/`) overwrote a fresh atlas deploy (CARTO-era `index.html`, 121-entry
`data.js`); a `--delete` run would have wiped the whole server dir. Guarded since then
by two lines there: `eleventyConfig.ignores.add("src/ecosystem/**")` in
`eleventy.config.js` (the folder never reaches `_site`) and `/ecosystem/` in
`.rsync-exclude` (never shipped, and protected from `--delete`). If the atlas ever
regresses on the live site right after a TOA site publish, check those guards first —
recovery is one manual `workflow_dispatch` of `deploy.yml`.

`index.html` carries `<link rel="canonical">` and `og:url` pointing at
`https://the-open-accelerator.com/ecosystem/`, so that URL stays canonical even if a
GitHub Pages copy exists. Each organization also has a page of its own at `e/<id>/`, built at
deploy, and `e/` lists them all. Each names itself as canonical, so a search engine can list it.
A copied link adds `#atlas`, and only that sends a visitor on to the organization's panel. Each
founder pathway has one too, at `e/pathways/<id>/`, and `e/pathways/` lists them.

---

## 5. Documentation map

| File | Audience |
|------|----------|
| `README.md` | Everyone — what it is, run, deploy, contribute, CSV export |
| `CONTRIBUTING.md` | Contributors — entry schema, what's accepted/removed, review process |
| `MAINTAINING.md` | **Maintainers — the full triage playbook**: issue → entry, PR review, publish, field cheat-sheets, flag handling, CI error decoder. Written for people who don't use Git daily; nearly all of it is point-and-click on github.com |
| `docs/add-an-entry-walkthrough.md` | The friendly 10-minute hand-to-anyone version of the above |
| `PROJECT_STATE.md` | This file — handoff/context |

---

## 6. Status & known gaps

**Done:** four views · verified entries · TOA branding · GitHub contribution loop ·
CI validation + live count shield · `validate` as a required status check on `main` ·
auto-deploy on merge + Slack notifications · suggestion bot
(issue → draft PR) · maintainer docs · CSV export · `lastVerified` freshness field + stale
report · shareable deep links (`?entry=` / `#view`) · HTML-escaped rendering · MIT licence ·
OpenFreeMap vector basemap (repo-owned dark style) · guided tour · Galaxy search + focus ·
Galaxy on phones (fitted to the screen, tap to trace) and by keyboard (#45, #47) ·
monthly health rails (link-check + verification rota + KPI summary → Slack) · events page (`/events/`,
weekly Luma/AI-Tinkerers fetch) · founder stickiness: ★ shortlist (localStorage +
`?list=` share links + print), ⚖ compare (up to 3 funders side-by-side), ✨ new-this-month
(banner, chips, "Recently added" sort), 🎟 event ribbons on cards/drawer via `events.json` ·
word-by-word search that takes a founder's sentence, and filters shared by the map and the
Directory · live at `/ecosystem/`.

**Open items / ideas, roughly by value:**

1. **Accessibility pass** — focus states, `prefers-reduced-motion` for the animated
   views. (Shipped in 2026-11: the Galaxy's keyboard navigation, #47, and the light theme's
   contrast, which the axe gate now checks on every page in both themes.)
2. **Self-hosted assets** — vendoring Leaflet/fonts/logo would remove CDN
   dependence and fix the `file://` experience. (Beyond the TOA logo, the favicon is also
   hot-linked, from the-open-accelerator.com. The preview picture, `og:image`, has been the
   atlas's own file since 2026-12: `share/`, which the deploy puts at `e/`.)
3. **Tailwind Play CDN** — (Resolved 2026-11: the site chrome's utility rules, the only
   Tailwind the page used, are written out in `index.html` exactly as the CDN built them, so
   the page no longer loads it or prints its console warning about production use.)

*(Resolved 2026-08-28: README/CONTRIBUTING described a GitHub Pages deploy path that was
never how this ships — both now describe the real sync-to-site flow. `lastVerified`
freshness field + `scripts/stale.js` report shipped, all 123 entries backfilled from git
add-dates. Deep links `?entry=<id>` / `#<view>` + a drawer "Copy link" button shipped.
Resolved 2026-08-29: category balance — gov 9 · space 8 · student 13 after the verified
thin-category sourcing pass; `vc` (49) is heavy by design, tracking the real market.)*

**Deliberate non-goals:** no backend/database, no build step, no auto-publishing of
community submissions, no user accounts.

---

## 7. Working here in Claude Code

- Repo root is the working directory; `main` is the only long-lived branch.
- **Always run `node scripts/validate.js` after touching `data/`** — same check CI runs
  (`npm ci` once first).
- The entry-count shield reads `total` from the deployed `atlas.json`, so it follows a deploy on its own,
  or just let CI do it on merge.
- Commit messages that close a suggestion should say `closes #NN` — it auto-closes the
  issue and links the commit for the contributor.
- To test the whole app quickly: `python3 -m http.server` and open `localhost:8000`.
  (The page fetches `data/*.yml`, which browsers block on `file://`.)
- When adding entries in bulk, keep them inside the correct `# ---------- CATEGORY ----------`
  banner in `data/entities.yml` — order within a section doesn't matter, but the banners are how
  humans navigate the file.
