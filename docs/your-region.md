# Start an atlas for your region

The Mass AI Atlas is a GitHub template, so another state, city, or region can start its own
atlas from it. This note is for the organization that would run one: a state AI hub, an
economic development agency, an accelerator, or a university. The code is ready to reuse. The
real work is the research behind each entry, and the care to keep it current.

## What you get

- **Four ways in:** a map, the Galaxy of connections between organizations, a Founder Journey
  of stages and pathways, and a Directory that answers a question typed in plain words. Filters
  narrow by category, by what founders need, and by stage.
- **Applications:** programs that take applications show a deadline or "rolling", an Apply
  link, or when they reopen, and a founder can sort by what closes soonest. One whose opening
  day is known shows that day, and switches to open by itself when it comes.
- **Open data:** every entry is published as JSON, as CSV, and as a plain-text file sized for
  AI assistants.
- **Pages around it:** What's new, a credits page for contributors, and an optional weekly
  events page built from public calendars.
- **Checks on every change:** schema validation of the data, browser tests across the views in
  both themes, a deploy when a change merges, a monthly link check, and a form that becomes a
  draft pull request once a maintainer asks for it.
- **No backend:** no server code, no database, no accounts, and no build step. It's static files
  that any web host can serve.

## What it takes

- **A maintainer who reviews every change.** Each entry is a public claim about a real
  organization, so a person approves every listing before it goes live.
- **People to research entries and re-check them.** The Massachusetts atlas re-checks 15 entries a
  week, so each one gets checked about every four months. To set your own pace, change `PER_WEEK`
  in `scripts/kpi.js` and the numbers `test/kpi.test.js` expects.
- **Rules for what belongs.** Decide them before the first outside suggestion arrives. The
  Massachusetts rules are in [MAINTAINING.md](../MAINTAINING.md), Appendix E.
- **A web host for static files,** plus a place to run the deploy workflow, or deploy by hand
  with `scripts/sync-to-site.sh`. A Slack webhook for alerts is optional.

## Start your copy

1. Choose **Use this template** on GitHub to create your own repository.
2. Run `scripts/setup-labels.sh <owner/repo>`. It creates the labels the suggestion forms and
   the bot depend on, and points the site's GitHub links at your repository.
3. Work through **Make it yours** in [HACKATHON.md](../HACKATHON.md): the workflows, the
   security contact, the code of conduct, credits, pathways, What's new, and branding.
4. Change what's specific to Massachusetts, in the table below.
5. Replace `data/entities.yml` with your own entries. Keep the schema, so validation, the tests,
   and the exports keep working. Run `node scripts/validate.js` after each change.
6. Point the deploy at your server: replace the repository guard and the secrets in the
   workflows, as **Make it yours** describes.

## What's specific to Massachusetts

| Where | What to change |
|---|---|
| `data/entities.schema.yml` | The `lat` and `lng` limits form a box around Massachusetts that catches typed-in mistakes. Set your region's box. |
| `scripts/towns.js` | The cities and towns an entry's `town` may name. Put in your region's, or empty the list to make `town` optional free text. |
| `index.html`, `COUNTY_TOWNS` and `SEARCH_REGIONS` | The counties and region names the search knows, such as "western mass", with the towns in each. Put in your own, or set them to `{}` and `[]`. |
| `scripts/kpi.js`, `CORE_TOWNS` and `CITY_HALL` | The KPI summary reports the share of entries outside Boston and Cambridge, and beyond 25 miles of Boston City Hall. Name your own center. |
| `index.html` and `atlas3d.html`, `ATLAS_ZONE`, and `scripts/today.js`, `ZONE` | The time zone a deadline's last day ends in. All three say `America/New_York`. The 3D page shows event days in it too. |
| `scripts/build-events-page.js`, `TZ`, and `.github/workflows/weekly-events.yml` | The time zone the events page and the weekly Slack post show days and times in, and the one the Monday 7 AM refresh goes by. Both files say `America/New_York`. After changing `TZ`, run the script and commit the `events/index.html` it writes. |
| `index.html`, `MA_BOUNDS` and the map's views | The map's outer bounds, its two preset views ("Boston area" and "Whole Commonwealth"), and the re-center button's label. |
| The name and the region, in the copy | Search the repository for `Mass AI Atlas`, `Massachusetts` and `Boston`. Besides `index.html` they are in `atlas3d.html`, the credits, updates and KPI pages, and in `scripts/`: `build-pages.js` (with `STATE`, the "MA" after a town), `build-events-page.js`, `export-ai.js`, `export-json.js`, `feed.js` and `digest.js`. |
| Your site's address | `BASE` in `scripts/build-pages.js`, `SITE` in `scripts/export-ai.js` and `scripts/feed.js`, `website` in `scripts/export-json.js`, the links in `scripts/build-events-page.js`, the default in `tests/deploy/verify-live.js`, and the canonical, `og:url` and `og:image` links at the top of `index.html`, `atlas3d.html`, and the credits, updates and KPI pages. `index.html` gives it again in the structured data near its end. |
| `share/` | The picture a link to the atlas shows in Slack or LinkedIn. Change the words in `scripts/share-card.js`, run it, and put the new file's name in the pages it lists. |
| `events-sources.json` | The calendars behind the events page are Boston's. Swap in your region's and set how many `days` ahead to list ([docs/events-guide.md](events-guide.md#how-many-days-ahead)), or leave the events page out, and take `events/` out of `PAGES` in `scripts/build-pages.js`. |
| `data/pathways.yml` | The founder pathways name Massachusetts organizations. Write your own, or set the file to `[]`: no pathway pages are built then, so take the link to them (`e/pathways/`) out of the footer in `index.html` and run `node scripts/build-events-page.js`. |
| The header, footer and logo | They are The Open Accelerator's site design, styled by the `TOA SITE CHROME CSS` block at the end of `index.html`'s `<head>`. Use your own. |

The categories in `data/categories.yml` and the founder stages in `data/stages.yml` aren't
specific to Massachusetts, so most regions can keep them.

## Credit and licences

The code is MIT, so keep its licence notice. The Massachusetts data is CC BY 4.0: if you start
from any of its entries, credit the Mass AI Atlas. `data/credits.yml` names the people who built
the atlas upstream. Keep them, and add your own contributors below them.

## Tell us

When your atlas is live, [open an issue upstream](https://github.com/holzerjm/mass-ai-atlas/issues/new)
with its name and address. Hearing what you changed helps the next region start faster.
