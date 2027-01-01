# Mass AI Atlas

[![Validate atlas data](https://github.com/holzerjm/mass-ai-atlas/actions/workflows/validate.yml/badge.svg)](https://github.com/holzerjm/mass-ai-atlas/actions/workflows/validate.yml)
[![Organizations](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fthe-open-accelerator.com%2Fecosystem%2Fatlas.json&query=%24.total&label=organizations&color=60a5fa)](data/entities.yml)
[![Live site](https://img.shields.io/badge/live-the--open--accelerator.com%2Fecosystem-EE0000)](https://the-open-accelerator.com/ecosystem/)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-4ade80)](CONTRIBUTING.md)
[![The Open Accelerator](https://img.shields.io/badge/by-The%20Open%20Accelerator-EE0000)](https://the-open-accelerator.com)

The living map of Massachusetts' AI ecosystem — built by the community for the community and founders, presented by
[The Open Accelerator](https://the-open-accelerator.com) (an initiative between the
MA AI Hub, Red Hat & IBM Ventures).

[![A 29-second tour: searching the Map over the Boston area, an entry's drawer with the places to meet nearby, the Map filtered to what a founder needs, the Galaxy of connections, the Founder Journey, a pathway opened as a checklist with each organization's first move, and the Directory answering a founder's sentence](docs/demo.gif)](https://the-open-accelerator.com/ecosystem/)

**Four ways to explore the Massachusetts AI ecosystem:**

- 🗺️ **Map** — every VC, lab, accelerator and community pinned across Massachusetts
- ✨ **Galaxy** — an animated network of how the ecosystem connects (spinouts, funds, hosts)
- 🧭 **Founder Journey** — from first spark to scale: hand-written pathways, with an ordered list of what to do next and why, which you can open as a checklist to print or share
- 📇 **Directory** — search in your own words or by city, typos forgiven, with category, need, stage, and date-added filters

The [What's new page](https://the-open-accelerator.com/ecosystem/updates/) lists recent features,
with a link to try each one, and new organizations by month. [How the atlas is doing](https://the-open-accelerator.com/ecosystem/kpis/)
shows the atlas's own measures: how far it reaches beyond Boston and Cambridge, how recently its entries
were checked, what the checks find, and how soon contributors hear back. **Ask your own AI** writes a prompt
for the assistant you already use, so it can answer from the atlas's data. The atlas runs no AI itself.
[3D Lenses](https://the-open-accelerator.com/ecosystem/atlas3d.html) shows on a 3D map how complete
the atlas's record of each organization is, with a link from every gap to the line of data behind it.

Each entry's drawer says what the organization offers founders, shows when a maintainer
last verified it and when it was added, and under **places to meet** lists the cafés, quick
bites and quieter spots within a five-minute walk. Some also give **your first move**, the
first thing to do to get in, taken from the organization's own page.
Every entry and view is linkable — `?entry=csail` opens straight to an organization,
`#galaxy` to a view (there's a 🔗 Copy link button in each entry's drawer). Filters are
linkable too: `?need=compute&stage=3` opens the map and the Directory with them set, and
`?added=3` shows what was added in the last three months. So are pathways:
`?checklist=build-compute#journey` opens one as a checklist, and each also has a page of its
own, such as `e/pathways/build-compute/`.

> **Building on this as a template?** Start with [HACKATHON.md](HACKATHON.md): setup, the
> architecture on one page, where to extend it, and what to change because it is still
> pointed at The Open Accelerator. Starting an atlas for another state or region? See
> [docs/your-region.md](docs/your-region.md).

## Run it

It's a static site — no build step.

The hosted live page is at https://the-open-accelerator.com/ecosystem/

```bash
# locally
python3 -m http.server     # then open http://localhost:8000
```

Opening `index.html` straight from `file://` doesn't work: the page fetches its data
from `data/*.yml`, which browsers block on `file://`. Use the local server above.

The maintenance scripts (`scripts/`) need Node 20+ and the two npm dependencies
(js-yaml, Ajv): run `npm ci` once.

## Deploy

**Merging is publishing.** A GitHub Action deploys `index.html`, `atlas3d.html`, `atlas-data.js`,
`data/`, the map style, the events page, the credits page and the updates page to [the live site](https://the-open-accelerator.com/ecosystem/) on every
merge to `main` that touches them or the scripts that build them — it re-validates the data first, then rsyncs to
the server and posts a summary to the TOA Slack. (Not GitHub Pages.)

Manual fallback, from a checkout with SSH access to the server:

```bash
./scripts/sync-to-site.sh <folder>    # checks and builds what the deploy uploads, into that folder
rsync -avz <folder>/* <user>@<server>:<site folder>/ecosystem/
```

[MAINTAINING.md](MAINTAINING.md) says what to watch for.

The page must be served at a directory URL (`…/ecosystem/`, trailing slash) so the
relative `data/` fetches resolve.

**If the repo ever moves (or you host your own copy):** set `GH_REPO` in
`index.html` (search for `const GH_REPO`) to your `org/repo` so the in-app
**Suggest** and **Flag** buttons point at the right issue forms, and the GitHub links in the
nav and footer point at your repository.

## Contribute

The atlas is community-maintained:

- **➕ Suggest an entry** — [open a suggestion](../../issues/new?template=suggest-entry.yml)
  or edit [`data/entities.yml`](data/entities.yml) and send a PR
- **🚩 Flag an entry** — [report something outdated or miscategorized](../../issues/new?template=flag-entry.yml)
  (or use the Flag button on any entry inside the atlas)

See [CONTRIBUTING.md](CONTRIBUTING.md) for the entry schema, how to fix something in the
code, and the review process.
Every PR is automatically validated by CI, and a maintainer can
hand your suggestion to the **atlas bot**, which drafts it as a pull request
(geocoded and validated) for human review — nothing publishes without a maintainer
merge.

**Maintainers** turn accepted issues and PRs into entries — see
[MAINTAINING.md](MAINTAINING.md) for the step-by-step process.

## Repo layout

```
index.html                        the app — one file of HTML/CSS/vanilla JS (Leaflet +
                                  MapLibre GL & web fonts via CDN; TOA-branded)
atlas3d.html                      3D Lenses: how sure the atlas is about each entry, on a 3D map
data/entities.yml                 the dataset — this is what you edit
data/categories.yml, stages.yml   the categories and founder stages
data/pathways.yml                 hand-written routes through the Founder Journey
data/credits.yml                  who has contributed, and the milestones (consent rules inside)
data/updates.yml                  what a visitor would notice, for the What's new page
data/*.schema.yml                 JSON Schemas for the data files
credits/index.html                the credits page, which reads data/credits.yml
updates/index.html                What's new, which reads data/updates.yml and data/entities.yml
kpis/index.html                   How the atlas is doing, which reads kpis/kpis.json (built at deploy)
atlas-data.js                     shared loader: parses data/*.yml + validates against
                                  the schemas (used by index.html and scripts/)
package.json                      npm deps for the scripts (js-yaml, Ajv) — `npm ci`
map-style-dark.json               the dark basemap style (OpenFreeMap fiord + our grafts)
scripts/validate.js               schema + integrity validation (runs in CI and locally)
scripts/load-data.js              Node wrapper around atlas-data.js — scripts load data via this
scripts/stale.js                  freshness report — entries longest unverified
scripts/health-slack.js           the monthly health report as a Slack message
scripts/kpi.js                    KPI summary: geography, freshness and its forecast, review
scripts/digest.js                 the monthly digest: new organizations, new features, opening days and deadlines ahead
scripts/feed.js, build-feed.js    What's new as an Atom feed, built at deploy into updates/feed.xml
test/feed.test.js, digest.test.js tests for the feed and the digest (node --test, offline)
test/kpi.test.js                  tests for scripts/kpi.js (node --test, offline)
scripts/build-kpis.js             the KPI page's figures, built at deploy into kpis/kpis.json
test/build-kpis.test.js           tests for scripts/build-kpis.js (node --test, offline)
scripts/precheck.js               advice on a pull request's changed entries (website, pin, town, duplicate, date)
scripts/probe.js, scripts/geo.js  one URL's health, and Census Bureau lookups, for the checks above
test/precheck.test.js             tests for scripts/precheck.js (node --test, offline)
test/slack-posts.test.js          tests for the workflow steps that post to Slack (node --test, offline)
scripts/export-json.js            export the whole dataset as JSON, in a versioned envelope
scripts/export-csv.js             export the dataset to a spreadsheet-friendly CSV
scripts/export-ai.js              export a compact text file for a founder's own AI assistant
scripts/issue-to-entry.js         the suggestion bot's form parser / entry builder
scripts/fetch-events.js           events aggregator — feeds /ecosystem/events/ weekly
scripts/build-events-page.js      assembles events/index.html (generated — see docs/)
scripts/build-pages.js            a page per organization and per pathway, a list of each, and a sitemap, at deploy
scripts/record-demo.js            re-records docs/demo.gif, the tour at the top of this page
scripts/share-card.js             redraws share/, the picture a link to the atlas shows in Slack or LinkedIn
scripts/trigger-weekly-events.sh  server-side cron that starts the weekly refresh (GitHub cron is late)
scripts/sync-to-site.sh           fills a folder with what the deploy uploads, to publish by hand
.github/ISSUE_TEMPLATE/           suggest & flag forms
.github/workflows/validate.yml    CI validation + freshness summary on every data PR
.github/workflows/deploy.yml      auto-deploy to the live site + Slack notification; also on the 1st, for the KPI page
.github/workflows/suggest-to-pr.yml  the suggestion bot (maintainer-gated, drafts PRs)
.github/workflows/weekly-events.yml  Monday 7am ET events refresh + Slack post
.github/workflows/e2e.yml         browser tests on every pull request and push to main
.github/workflows/monthly-health.yml  monthly link check + re-check queue + KPIs + digest, posted to Slack
.github/workflows/server-check.yml  Sunday check that a deploy can still reach the server
docs/events-guide.md              how the events page & weekly refresh work
docs/your-region.md               starting an atlas for another state or region
CONTRIBUTING.md                   entry schema & contributor workflow
MAINTAINING.md                    maintainer guide — turn issues & PRs into data/entities.yml
PROJECT_STATE.md                  architecture, decisions & backlog (start here if new)
```

## The data

The atlas is also an **open dataset** — the only maintained, human-verified dataset of
Massachusetts' AI ecosystem. Four machine-readable endpoints regenerate on every
deploy:

- **JSON** — <https://the-open-accelerator.com/ecosystem/atlas.json> — a versioned
  envelope (`schema: 1`) with all entries, categories, stages and per-category counts
- **For AI assistants** — <https://the-open-accelerator.com/ecosystem/atlas-ai.txt> — every
  organization and pathway as compact plain text, for the Ask your own AI prompt
- **What's new, as a feed** — <https://the-open-accelerator.com/ecosystem/updates/feed.xml> — an
  Atom feed of each new feature, and of each month's new organizations once the month is over
- **CSV** — <https://the-open-accelerator.com/ecosystem/atlas.csv> — one row per
  organization, ready for Google Sheets (*File → Import*) or Excel (*Data → From
  Text/CSV*)

Columns/fields include name, category, location, city or town, lat/lng, website,
description, tags, founder stages and the month a maintainer last verified the entry.

To regenerate locally: `node scripts/export-json.js`, `node scripts/export-csv.js`,
`node scripts/export-ai.js`, `node scripts/build-feed.js`, and `node scripts/build-kpis.js`.

**Methodology:** every entry is checked by a human against the organization's own
website plus an independent source before it ships, and re-verified on a rolling
basis (`lastVerified` records the month; entries more than a year unverified are
flagged in the app). Defunct or unverifiable organizations are removed.

**License:** the dataset is licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — free to use, share and
adapt with attribution to **The Open Accelerator**. Suggested citation:
*"Mass AI Atlas, The Open Accelerator — the-open-accelerator.com/ecosystem"*.

Some pin locations are approximate (neighborhood-level) and community groups move
between venues — check official sites before visiting. Curated since June 2026.

© 2026 The Open Accelerator.
