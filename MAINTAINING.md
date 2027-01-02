# Maintainer Guide — Mass AI Atlas

This guide is for the people who **keep the atlas up to date**. It assumes you are
comfortable using a web browser but **not** that you use Git or GitHub every day —
almost everything here is done by pointing and clicking on **github.com**.

There are two ways new information arrives:

1. **An Issue** — someone filled in the "Suggest an entry" form. It's a wish-list
   item written in plain English. *Your job: turn it into a real entry in `data/entities.yml`.*
2. **A Pull Request (PR)** — someone who knows Git already wrote the entry for you and
   is proposing the exact change. *Your job: check it and merge it.*

> **What is `data/entities.yml`?** It's the single file that holds every organization
> on the map. It's a list of "entries," and each entry is a small block of fields like
> `name`, `category`, `location`, and so on. Everything you do ends up as an edit to
> this one file.

---

## The big picture (read this once)

```
  Someone suggests       You turn it into        A robot double-checks      You publish
  an org (Issue)   ──▶  an entities.yml entry ──▶ the entry (automatic) ──▶  to the live site
       │                  (Part 1 or 2)            (the green ✓ check)        (Part 3)
       │
  …or sends a ready-made edit (Pull Request) ─────────────────────────────────▶
```

- Every change to `data/entities.yml` is **automatically checked by a robot** (GitHub Actions
  CI). It catches the most common mistakes — duplicate names, bad coordinates,
  missing fields — and shows a green ✓ or a red ✗. You do **not** have to memorize the
  rules; the robot is your safety net.
- **Merging is publishing.** The moment a pull request lands on `main`, a GitHub Action
  re-checks the data and updates the live site — there is no separate publish step (Part 3).

---

## Part 1 — Turn an Issue into a `data/entities.yml` entry

Use this when someone used the **"➕ Suggest an entry"** form.

> **The suggestion bot is retired on this repository.** Since 2026-12-07 the
> repository holds no token for it, so turn each suggestion into an entry by hand,
> as below. Don't add the **`bot:draft`** label: the bot would draft the entry and
> then only comment that a maintainer needs to open the pull request. A copy of
> this template can still use the bot with a GitHub App of its own; PROJECT_STATE.md
> §3 says how.

### Step 1 — Open the issue

1. Go to the repository on github.com → click the **Issues** tab.
2. Click the issue (suggestions are labelled **`new-entry`**).
3. You'll see the form they filled in: organization name, website, category,
   location, description, why it matters, stages, tags, and connections.

### Step 2 — Look up the map coordinates (the one thing the form doesn't ask for)

The form collects an **address** but not latitude/longitude. You need those two
numbers so the pin lands in the right spot.

1. Open **[Google Maps](https://www.google.com/maps)** and search the address.
2. **Right-click** the exact spot on the map.
3. The very first item in the little menu is two numbers, e.g. `42.3629, -71.0838`.
   **Click it** — that copies them.
4. The **first** number is `lat`, the **second** is `lng`.

> If the org doesn't have one fixed address (a meetup that moves around, etc.), use the
> neighborhood (e.g. "Kendall Sq") and add `approx: true` to the entry.

> **Which town is it in?** Every entry also names the **city or town** its pin sits in.
> Usually the address says it. A neighborhood or a village isn't one: Kendall Sq is
> `Cambridge`, and Allston, Charlestown and the Seaport are `Boston`. When you can't tell
> (Devens is parts of three towns), ask the Census Bureau, which is how the existing
> entries were filled. Open this address with your two numbers in place of `LNG` and `LAT`,
> and read the name under **County Subdivisions**:
> `https://geocoding.geo.census.gov/geocoder/geographies/coordinates?x=LNG&y=LAT&benchmark=Public_AR_Current&vintage=Current_Current&layers=County%20Subdivisions&format=json`
> It answers "Harvard town" or "Amherst Town city": write `Harvard`, `Amherst`.

### Step 3 — Build the entry

Copy this template and fill it in. Field-by-field help is in
[Appendix A](#appendix-a--field-by-field-cheat-sheet); a filled-in example is below it.

```yaml
- id: 
  name: 
  cat: 
  loc: 
  town: 
  lat: 0
  lng: 0
  url: https://
  desc: 
  why: 
  tags: []
  stages: []
  links: []
  offers: []
  added: 
  lastVerified: 
```

> **YAML tips.** Keep the shape exactly: `- id:` at the very start of the line, every
> other field indented by **two spaces**, no commas at line ends. Text needs no quotes —
> *unless* it contains a colon followed by a space (`: `) or ` #`, or starts with a quote,
> bracket, `&`, `*`, `!`, `|`, `>`, `%` or `@`. Then wrap the whole value in double
> quotes, e.g. `name: "Acme: The AI Lab"`.

Three fields need a quick "translation" from the form's words into the code's words —
the tables in Appendix A do this for you:

- **Category** — the form says *"Venture Capital"*; the code wants `vc`. → see the
  [category table](#category-the-cat-field).
- **Stages** — the form has checkboxes like *"🔧 Build"*; the code wants numbers like
  `3`. → see the [stage table](#stages-the-stages-field).
- **id** — you invent this: the name in **lowercase-with-hyphens**, e.g.
  `Acme AI Labs` → `acme-ai`. Keep it short and make sure it's not already used (in the
  GitHub file view, press **`/`** or `Ctrl/Cmd-F` and search the id).

`offers` is **required** and needs at least one value — an entry without it is invisible to
the "I need…" filter, so validation rejects it. `town` is required too, and has to be one
of the state's 351 cities and towns: the KPI message counts by it. Add a `badge:` line only if
there's something to flag (an empty value is an error). `links` is optional — see
Appendix A. For `added` **and** `lastVerified`, put **today's month** as
`YYYY-MM` (e.g. `2026-08`) — the entry joins the atlas now, and you just verified
the org by building it.

### Step 4 — Add it to `data/entities.yml` (right in the browser)

1. In the repo, open the **`data`** folder and click **`entities.yml`**.
2. Click the **pencil ✏️ icon** ("Edit this file") near the top right.
3. `entities.yml` is split into **category sections**, each starting with a comment banner
   like `# ---------- VENTURE CAPITAL ----------`. Scroll to the section that matches
   your entry's category and paste your filled-in block **between two other entries
   there** — just before a line starting with `- id:` (order within a section doesn't
   matter).
4. Double-check the indentation: your `- id:` line starts at the very left, and every
   other line of your entry is indented by exactly two spaces, like its neighbours.

### Step 5 — Save it as a Pull Request (this is easier than it sounds)

1. Scroll to the bottom of the edit page to the **"Commit changes"** box.
2. In the message, write something like `Add Acme AI Labs (closes #12)` — putting
   **`closes #` and the issue number** automatically closes the suggestion when this
   is merged.
3. Choose **"Create a new branch for this commit and start a pull request."**
   (A "branch" is just a safe scratch copy; this keeps `main` clean until it's
   reviewed.)
4. Click **Propose changes**, then **Create pull request** on the next screen.

### Step 6 — Wait for the green check, then merge

1. On the new PR, a check named **"Validate atlas data"** runs automatically.
   - **Green ✓** → the entry is well-formed. Continue.
   - **Red ✗** → click **Details** to see what's wrong, then click the pencil ✏️ on
     `data/entities.yml` again to fix it. [Appendix D](#appendix-d--when-the-robot-complains)
     lists the common ones.
2. When it's green, click **Merge pull request** → **Confirm merge**. (If you're the
   only reviewer, you can merge your own PR.)
3. The suggestion issue closes itself. 🎉

➡️ **The change is now in the repo but not yet on the public website.** Go to
[Part 3 — Publish](#part-3--publish-to-the-live-site).

---

## Part 2 — Review & merge a Pull Request that edits `data/entities.yml`

Use this when a contributor (someone who knows Git) opened a PR themselves. You're the
reviewer, not the author — most of the work is already done. If they're outside the TOA team,
read [Pull requests from outside the team](#pull-requests-from-outside-the-team) too.

### Step 1 — Open the PR

1. Repo → **Pull requests** tab → click the PR.

### Step 2 — Check the robot's verdict first

Scroll to the bottom of the **Conversation** tab:

- **Green ✓ "All checks have passed"** → the data is structurally valid. Good sign.
- **Red ✗** → click **Details**. The contributor needs to fix it. Leave a friendly
  comment pointing them to the error (see [Appendix D](#appendix-d--when-the-robot-complains)),
  and wait — the check re-runs every time they push a fix.

The robot checks structure against the schemas in `data/` (no duplicates, valid
category, MA coordinates, `https` links, etc.). It does **not** know whether the org is *real and relevant* — that part
is your judgment, next.

A second job, **pre-check (advice only)**, does the machine half of the checklist below, for the entries the pull
request changes: does the website work, does the pin match the address, does the town match the pin, is it a
duplicate, and is the date current. Its report is in the job's **Summary**: open **Details** on the job. ✅ looks
right, ⚠️ look at it, 💬 a machine couldn't settle it. A ⚠️ also shows as a note on its line in **Files
changed**. It never blocks a merge, and a red ✗ there is worth a look and nothing more.

### Step 3 — Read the actual change

1. Click the **Files changed** tab. Added lines are green, removed lines are red.
2. Sanity-check the new entry against this short checklist (the pre-check answers the five marked *pre-check*; check its 💬s and its ⚠️s, and don't take a ✅ for your own look):

   - [ ] **Real, active, Massachusetts** organization relevant to AI founders
   - [ ] **Factual, neutral description** — no marketing hype or unverifiable superlatives
   - [ ] **Website works** and is the official one (click it) · *pre-check*
   - [ ] **Right category** and the **pin location looks correct** (paste the lat/lng into
         Google Maps if unsure) · *pre-check* for the pin, not the category
   - [ ] **`town` is the city or town the pin sits in** — the robot checks the spelling,
         not whether it's the right one · *pre-check* asks the Census Bureau which town the pin is in
   - [ ] **No duplicate** of an org already in the atlas · *pre-check*
   - [ ] **Carries a current `lastVerified`** (this month, or close to it) — it should
         reflect when the org was actually checked · *pre-check*
   - [ ] If the author is **affiliated** with the org, they disclosed it (that's allowed —
         just expected to be stated)

### Step 4 — Approve, or ask for changes

- All good? Click **Review changes** (top right of *Files changed*) → **Approve** →
  **Submit review**.
- Needs a tweak? Same menu → **Request changes**, write what's needed, **Submit
  review**. You can also click the **`+`** on any specific line to comment on it
  directly.

### Step 5 — Merge

Once it's green and approved, click **Merge pull request** → **Confirm merge**.
Prefer **"Squash and merge"** if offered (it keeps history tidy — one clean entry per
contribution).

If the work came from someone outside the core team, credit them in `data/credits.yml`, in
the same pull request or the next one: a new entry, or a new link on theirs. Use their GitHub
handle. Add a real name, LinkedIn link, or photo only once they have said yes.

If a visitor would notice the change, add a line to `data/updates.yml` for the
[What's new page](#whats-new). New organizations don't need one: the page lists them on its own.

➡️ Now publish it → [Part 3](#part-3--publish-to-the-live-site).

---

## Pull requests from outside the team

Anyone can open a pull request from a fork. Merging one gives its author no access to the
repository, its secrets, or anything else on GitHub. Two things still reach further, and these
rules are for them:

- **What you merge goes live**, on the same site as the rest of TOA's, and it runs in the
  workflows that hold the web server's key and the Slack webhooks.
- **What you run on your own machine runs as you**, with your GitHub login and whatever else
  your account can reach.

The rules hold for every contributor outside the team, however many good pull requests they
have sent. Building trust with good work and then slipping in a harmful change is how a backdoor
got into the xz compression library in 2024.

### What an outside pull request may change

The pages and what they load (`index.html`, `atlas3d.html`, `atlas-data.js`,
`map-style-dark.json`, and the `events/`, `credits/`, `updates/` and `kpis/` folders), `data/`,
`docs/`, and the test files in `tests/` that end in `.spec.js`.
[CONTRIBUTING.md](CONTRIBUTING.md#3-fixing-something-in-the-code) tells contributors the same.
Only maintainers change the files in this table:

| Path | Why |
|---|---|
| `.github/` | The workflows. The deploy writes the web server's key to disk, and a pull request's checks run the pull request's own copy of a workflow |
| `scripts/`, and their tests in `test/` | The deploy and the scheduled workflows run these scripts while they hold the web server's key or the Slack webhooks. The deploy runs `scripts/load-data.js` after the key is on disk |
| `package.json` and `package-lock.json` | A dependency's code runs in every workflow, and on your machine |
| `playwright.config.js`, `tests/helpers/`, `tests/server.js` and `tests/deploy/` | They run before every browser test, or as the post-deploy check, on your machine too |

If an outside pull request changes one of these, don't merge it as it stands. Ask the author to
take that part out and say in the pull request what it needs, or make the change yourself in a
pull request of your own.

### Approving its checks

Every push to a pull request from outside the team waits for a maintainer before its checks
run. Since 2026-12-07 that holds for every push, not only a contributor's first pull request:
**Settings → Actions → General → Approval for running fork pull request workflows from
contributors → Require approval for all external contributors**.

Before you press **Approve and run workflows**, open **Files changed** and see what the push
changed. If it touches `.github/`, don't approve it: the run would use their version of the
workflow. Otherwise approving is low-risk. A run from a fork gets a read-only token and none of
the repository's secrets, but it does run their code on GitHub's machines.

> **Running a copy of this template?** The setting belongs to each repository. Set it in yours.

### Reading the change

Read every line, not only the description. A description says what the author meant to do,
and an AI assistant can write a convincing one. In the pages, stop at:

- a new address the page loads from or sends to: a `<script>`, a `fetch`, an image, or a link
  to a host the page didn't use before
- `eval`, `new Function`, `document.cookie`, or a new `localStorage` key
  ([SECURITY.md](SECURITY.md) lists the keys the page uses)
- a long encoded string, or code that does more than the pull request says it does

In `data/`, a new link goes to the organization's own site. A test file drives the page and
reads it. A few tests also read files in the repository or run one of its scripts, so read the
`require` lines at the top: a new `fs`, `os` or `child_process` needs a reason in the test
itself. Nothing in a test reads environment variables or your home folder, or sends data to
another host.

### Trying it on your own machine

A pull request's test files run with your permissions. Run them only when the pull request
changes nothing in the table above and you have read every line of it. Use the dependencies
that `main` installed, and never run `npm ci` or `npm install` on their branch. Otherwise let
CI test it: CI holds none of the secrets.

### What never happens

- An outside contributor doesn't get write access to the repository. Write access is for the
  TOA team.
- Nobody runs a command, installs anything, opens a link or authorizes an app because a pull
  request, an issue or a comment asks them to.

---

## Part 3 — Publish to the live site

**Publishing is automatic.** When a change to `index.html`, `atlas-data.js`, `data/`,
`map-style-dark.json`, `events/`, `credits/` or `updates/` lands on `main` (i.e. when you merge a PR), a GitHub Action
re-checks the data and copies the files to the web server. Within about a minute
the public atlas at **the-open-accelerator.com/ecosystem** shows the change, and a
summary lands in the TOA Slack channel (what deployed, which entries are new or
updated). If the deploy fails, is cancelled or hits its time limit, a 🚨 alert lands
there instead; see below for what a failed deploy leaves live.

The deploy also runs by itself at the start of each month (due on the 1st, and again on the 2nd in
case the first failed; GitHub starts both hours late, sometimes the next day), to rebuild
[the KPI page](#the-kpi-page)'s figures. It deploys `main` as it stands, so it also uploads any
change whose own deploy failed and was never re-run. It posts to Slack only if it fails.

If Slack refuses one of these messages, a single line with a link to the run goes out in its place. If
Slack doesn't take that either, the run's page says so, and the deploy itself isn't affected.

So: **merging IS publishing.** There is no step 3 anymore.

If the deploy ever fails (red ✗ on the "Deploy to TOA site" action, or the 🚨 Slack
message), open the failed run from the Actions tab and see which step failed. A run that
stopped before its **Rsync atlas** step uploaded nothing, so the live site still serves
the previous version. A failure inside **Rsync atlas** can leave the site half updated:
that step copies the files with several `rsync` commands, one after another, and
whatever it copied before the failure is already live. The 🚨 message says which of the
two happened. Fix the cause, then deploy again
from the **Actions tab → Deploy to TOA site → Run workflow**, which copies all the files
again from the current `main`. Don't use **Re-run jobs** on the failed run instead: a re-run
deploys that run's own commit, so if a newer deploy has finished since, it puts older files
back on the live site. **Run workflow** also triggers a deploy by hand at any time.

**A Sunday check warns before a deploy fails.** Every Sunday afternoon the **Weekly server
check** workflow does what a deploy does, as a dry run that copies nothing. If the server
doesn't answer, or answers but refuses the deploy key, a 🚨 lands in the same Slack channel and
says which. A server that stops answering usually has a new address: update the `DEPLOY_HOST`
secret under **Settings → Secrets and variables → Actions**. Then run the check again from
**Actions → Weekly server check → Run workflow**, and if a deploy failed in the meantime, use
**Run workflow** on **Deploy to TOA site** as above. Monday's events refresh uses the same
secrets, so fix it before Monday morning.

Manual fallback (only if GitHub Actions is unavailable), from a computer with the
repo checked out and SSH access to the server:

```bash
git switch main && git pull && npm ci
./scripts/sync-to-site.sh ../atlas-upload   # checks the data, builds everything, and fills that folder
rsync -avz ../atlas-upload/* <user>@<server>:<site folder>/ecosystem/
```

The script publishes nothing. It fills the folder with what the deploy uploads, and the `rsync`
puts it on the server. It stops if a file it would publish isn't committed. Four things to know:

- **`<server>` is the web server's own address,** not the-open-accelerator.com, which leads to
  Cloudflare and doesn't accept SSH. Sign in as the account the deploy uses. The deploy's secrets
  hold these values, but GitHub never shows a secret again, so keep a private note of them, and
  never put them in this repository.
- **Upload it straight to the server's `ecosystem/` directory.** Don't copy it into the source of
  the-open-accelerator.com: that site's own deploy skips `/ecosystem/` on purpose, so nothing
  would go live.
- **Keep the `/*`, and leave out `--delete`.** With the `/*`, `rsync` leaves the permissions of
  `ecosystem/` itself alone. The server also has `events.json`, which the weekly events refresh
  uploads. The page of an organization you removed stays up until the next normal deploy.
- **Signed in to `gh`,** or with a `GITHUB_TOKEN` set, the KPI page keeps its figures on reviews.
  Without either, it says they are not available.

---

## The monthly freshness sweep

Every entry carries a `lastVerified` month — the month a maintainer last confirmed the
org is real, active, and the entry's facts are right.

> **The robot starts this for you.** On the 1st of each month, the "Monthly health
> check" action posts two lists to the TOA Slack: URLs that are **broken or have
> moved** (fix these first — a dead link on a "verified" atlas is the worst look),
> and the entries longest without a check — the first week's batch of the rota. The same
> report is in the action's job summary, or run it yourself:
> `node scripts/linkcheck.js` and `node scripts/stale.js --week`.
> GitHub starts a scheduled run hours late, sometimes the next day, so don't expect the report on
> the morning of the 1st. In case GitHub drops a run, the action tries again on the 2nd and the 3rd,
> and goes ahead only if no check has succeeded that month. To have the report sooner, or if a month
> still has none by the 4th, start it by hand: **Actions → Monthly health check → Run workflow**. The
> late run then skips itself.
>
> If Slack refuses the report, the action posts one line with a link to the run instead. Open the run:
> the report is in its job summary. That counts as the month's check, so the report isn't sent again.
> If Slack refuses that line too, the run fails, and the next day's run tries again.
>
> The link list also names hosts that **refuse bots**, hang up on the check, or leave out part of
> their certificate. Open each one in a real browser before assuming it is fine: in November 2026
> one of them had become a gambling site, and a bot only ever saw its wall. A **parked domain**
> (for sale, or an expired site) answers like a healthy one, so the checker reads the start of
> each page and reports those as broken.

To keep those honest, check a small batch every week:

1. Run `node scripts/stale.js --week` on your computer — it lists this week's batch, the
   entries that have gone longest without a check. (No terminal? The health check's job
   summary has the first week's batch.)
2. For each stale org: open its website, fix anything that changed — or confirm it's
   all still right. If the entry has a `firstMove`, check that the way in is still what
   the line says: a form or a meeting night changes more often than an address. If it has
   `noFirstMove`, look again for a way in: write the line if the site now says, or set the
   month you looked.
3. Bump `lastVerified` to the current month for each one you checked, and put them all
   in **one PR**.
4. If a change you made affects a [pathway](#founder-pathways), read that pathway again.
   An organization can close, move, or stop fitting its step.

The pace lives in one place, `PER_WEEK` in `scripts/kpi.js`: **15 re-checks a week**, about 65 a
month. `stale.js --week` lists that many, the KPI forecast assumes it, and the health
check's Slack post uses it, so changing the number there changes all three. At 251 entries
every entry comes round in under four months, well inside the KPI's six-month window.
Holding every entry inside six months takes a sixth of the atlas a month, so 15 a week
holds up to about 390 entries; past that, the KPI message's forecast starts to fall and
says how many a month it would take. (`--cycle 12`, a twelfth of the atlas a month, was
the pace until December 2026: 20 a month at 235 entries, which let the oldest checks
drift past six months.)

### The KPI message

Right after the health report, the same action posts a second message, **Atlas KPIs**.
It is the output of `node scripts/kpi.js`, which you can run yourself at any time (add
`--offline` to leave GitHub out). The full figures are in the action's job summary.
Nothing is stored: today's figures come from `data/`, the history from git, and the
review figures from this repository's own issues and pull requests, plus the few that
GitHub no longer lists (see **Review** below).

Each figure is printed with what it hides, because each one misleads on its own:

| Figure | What it counts | What it hides |
|---|---|---|
| **Geography** | Entries whose `town` is neither Boston nor Cambridge, then entries whose pin is more than 25 miles from Boston City Hall. Each with and without companies and corporate labs. | A pin is where an organization sits, not whom it serves: a statewide program counts in the town its office is in. So the message also says how many entries are marked `statewide`, and how many of those sit in the two cities. And outside the two cities isn't far from them. Somerville and Brookline count as outside, which is why the 25-mile figure follows. |
| **Freshness** | Entries checked within six months, counted the way `stale.js` counts. | While the oldest check is younger than six months, it reads 100% whatever anyone does. So it comes with a forecast: what it will read on the 1st of each coming month if every week's batch is checked. |
| **Re-checks** | From git: each time an entry's `lastVerified` moved forward, and whether anything else in that entry changed in the same commit. | It includes entries fixed because someone already knew they were wrong, so it runs high. If it says **no entry was re-checked** last month, the queue was skipped. |
| **Review** | Issues and pull requests from anyone but a maintainer or a bot: how many a machine checked, how many it prepared, how many it decided. | **Machine-decided has to read 0.** Nothing is published without a maintainer. If it doesn't, the message names the issue or pull request to look at. GitHub stops listing a submission when its author's account is gone, as it did with #69 in November 2026, so `UNLISTED` in `scripts/kpi.js` keeps each one as it was last read. If the message says **GitHub no longer lists** a number, look it up in your notes or the git log. If it was an outside submission, add a record to `UNLISTED`. If it was spam a maintainer deleted, leave it out. |

A figure that reads **not available** says why: the re-checks need the repository's full
history, and the review figures need GitHub to answer. The others still stand. Trouble
with the KPIs never holds back or changes the health report, which has already gone out.

### The KPI page

The same figures are public at `/ecosystem/kpis/`, "How the atlas is doing", linked from the
atlas's footer. The page, `kpis/index.html`, is hand-written. It draws `kpis/kpis.json`, which
the deploy writes with `node scripts/build-kpis.js` and which is not in git: the same result as
`node scripts/kpi.js --json`, plus the repository its "Suggest it" link opens an issue in. So
the page changes with each deploy, and it gives the date of the run it shows. So that a month
with no merge doesn't leave it on last month's figures, the deploy is also due by itself on the 1st
of each month, with a second chance on the 2nd. Like the health check, it can start hours late, or
the next day. To see the page with today's figures, run the script and open it from a local server.

It shows what the Slack message shows, with the same cautions beside each figure. It works out
nothing of its own beyond differences and the two lowest shares, and a part the run couldn't
count says so where it would be. Its colors are The Open Accelerator's palette: one bright and
deep pair per section, the bright on the dark theme and the deep on the light one.
`tests/kpis.spec.js` checks the figures, the colors and the fit on a phone.

---

## Founder pathways

`data/pathways.yml` holds the hand-written routes at the top of each stage in the Founder
Journey. A filter answers "what exists?" A pathway answers "what do I do first, and why?",
so it's advice from the people who keep the atlas. These rules keep it advice a founder can
trust:

- **A step is a kind of option.** List every entry that fits it, or link to the Directory
  with `more` when too many do. Don't pick 3 funds out of 46. If you can't say what puts an
  organization in a step, it doesn't belong there.
- **The order of the steps is the advice.** `lead` says why they come in that order, and each
  step's `why` says why it comes where it does. Inside a step the Journey puts what is open now first,
  by closing date, then what opens later, then the rest by name, so nobody's position is a judgment.
- **Facts stay in the entry.** The Journey shows each organization's own `why`, its `firstMove`
  where it has one, its application status, and the month it was verified. A step's `why`
  doesn't repeat them, so a correction happens in one place. A step's `do` says what kind of
  thing to do; how to do it at one organization is that entry's `firstMove`.
- **Say what it costs.** Write what a founder gets and what they give up, without selling.
- **Nobody pays or partners their way in, and nobody is kept out.** Sponsoring TOA buys
  nothing here. TOA and the sponsors face the same test as everyone else: an organization is
  in a step because it fits the step, its card states the catch, and the Journey sorts it the
  same way.

`node scripts/validate.js` stops on an entry that doesn't exist, and warns when an entry isn't
listed at its pathway's stage. To remove an entry, take it out of any pathway first.

A link can open a pathway directly: `?pathway=build-compute#journey`. Changing an `id` breaks
links people have shared, so keep it once a pathway is live.

Each pathway has a page of its own, `e/pathways/build-compute/`, so a search engine can list it
and a shared link to it shows the pathway's name. `scripts/build-pages.js` builds it at each deploy
from `data/pathways.yml` and `data/entities.yml`, so there is nothing more to maintain. It shows the steps, and each
organization's `why` and `firstMove`, in order of name. It shows no application status, because a
page built once would still say "open" after a deadline; it sends the reader to the checklist for that.
So write a step that is true in both places: "check which are open now", not "check the status
shown here". An organization's page lists the pathways it is in. The folder is why no organization
can have the id `pathways`.

Each pathway also opens as a checklist, from the button under its steps or by a link:
`?checklist=build-compute#journey`. The checklist is the pathway's steps and organizations
again, with each entry's first move and application status, in a dialog a founder can print
or share. It holds nothing of its own, so there is nothing more to maintain: change the
pathway or an entry, and the checklist follows. The link names the pathway, not the
organizations, so it stays right when a step's list changes, and it breaks with the `id` as a
pathway link does. **Copy share link** copies `e/pathways/build-compute/#checklist` instead: the
pathway's page, so Slack shows the pathway's name, which sends the reader on to the checklist.

Pathways are optional. If you copied this template for another region, write your own, or set
the file to `[]` and the Journey shows its stages alone. No pathway pages are built then, so take
the link to them out of the footer too ([docs/your-region.md](docs/your-region.md)).

---

## What's new

`data/updates.yml` feeds the What's new page at `/ecosystem/updates/`, and the banner that shows
a returning visitor the newest line once. It's a short hand-written list, not a changelog: most
merged work is invisible to a visitor, and listing it would bury what they can use.

- **Add a line when a visitor would notice the change,** in the same pull request. For an
  outside contribution, a maintainer adds it at merge. Leave out fixes and work behind the scenes.
- **Say what a visitor can now do,** in one or two plain sentences.
- **Give a `try` link when there's a place to see it,** such as `?pathway=build-compute#journey`, `credits/` or `atlas3d.html`.
  `node scripts/validate.js` stops if it names a pathway or an entry that doesn't exist.
- **Skip new organizations.** The page lists them by month from each entry's `added` field. The
  first month in the data is where the record starts, so it isn't shown as new.

Each line is also an item in the What's new feed (`/ecosystem/updates/feed.xml`) and in the
monthly digest posted to Slack, where it is read on its own, so a line should make sense without
the page around it. The deploy builds the feed with `scripts/build-feed.js`; it adds one item
for each month's new organizations once that month is over. `node scripts/digest.js` prints the
digest for the month just ended, as Markdown a newsletter can use.

When two lines share a date, the banner shows the one written first. The page's dates make a
quiet stretch visible, so a gap means nothing shipped that a visitor would notice, or someone
forgot. If you copied this template, replace the list or set the file to `[]`.

---

## Ask your own AI

The atlas runs no model. **Ask your own AI**, in the Directory and under each pathway, writes a
prompt for the assistant someone already uses, and `scripts/export-ai.js` builds the file that
prompt points at, `atlas-ai.txt`, on every deploy.

- **The rules live in the prompt, not the file.** The prompt is `askPrompt()` in `index.html`.
  A founder can read it, and pastes it in themselves. A careful assistant is right to distrust
  instructions it finds inside something it fetched, so `atlas-ai.txt` stays data only. A test
  checks that.
- **Nothing typed leaves the page.** What someone types goes into the prompt and nowhere else:
  not the address, not storage, not the network. Don't add links that open a named assistant
  with the prompt filled in. They would put a founder's words in a URL, and favor one vendor.
- **Organizations go A to Z,** so a position depends on nothing but a name.
- **Each pathway carries its checklist link** (`?checklist=<id>#journey`), in the form the page
  makes, so an assistant that starts from a pathway can hand over a list to work through. It is a
  link and not advice, so it belongs in the file. A test ties the two forms together.
- **The file's last line is "End of file".** Web tools can cut a long page without saying so, and
  a file cut at M would quietly lose everything after it. Keep that line, and the prompt's line
  that asks for it.
- **Attaching beats fetching.** On 2026-11-05, one web tool stopped about three-quarters of the
  way through the file and passed on a smaller model's summary, not the text. Both models we tried
  noticed, but their answers lost detail and links. So the dialog recommends attaching the file,
  and the prompt asks the assistant to speak up if it gets only part of the file or a summary.
  Don't shrink the file to fit one tool: that would cut the catches, and an assistant would still
  get a summary.
- **The file has a size limit, and raising it is a decision.** Entries added since October 2026
  average about 1,150 bytes. A test stops the file at 250 KB, about 65,000 tokens, so it still
  fits in an assistant as an attachment. That holds to about 290 organizations. At the limit,
  either raise it, if the assistants people use still take the file whole, or leave a field out
  of every entry.

Before you change the prompt, try it on more than one model, with the file attached and with only
the live URL. Include a question it should refuse to rank ("which accelerator is best?"), one the
atlas can't answer, and a fact the file doesn't hold. Check that every link resolves, that it says
what it doesn't know, and that TOA and the sponsors get the same treatment as everyone else.

---

## Appendix A — Field-by-field cheat sheet

Every entry has these fields. ⭐ = required.

| Field | ⭐ | What to put | Example |
|------|----|-------------|---------|
| `id` | ⭐ | A unique nickname in **lowercase-with-hyphens**. Invent it from the name. | `acme-ai` |
| `name` | ⭐ | The display name (must be unique). | `Acme AI Labs` |
| `cat` | ⭐ | The category **key** — translate from the form using the table below. | `startup` |
| `loc` | ⭐ | Street address, or neighborhood if it moves around. | `1 Broadway, Cambridge` |
| `town` | ⭐ | The **city or town** the pin sits in: one of Massachusetts' 351, spelled as in `scripts/towns.js`. Not a neighborhood or a village. Kendall Sq is `Cambridge`; Allston, Charlestown and the Seaport are `Boston`. If you can't tell, see "Which town is it in?" in Part 1, Step 2. | `Cambridge` |
| `statewide` |  | Add `statewide: true` **only** when the entry's own `desc` or `why` says its mandate or program covers Massachusetts as a whole: a state agency, or a program or network that runs across the state. Not because anyone may apply (most funds and accelerators take applications from anywhere), not for a region of the state, and not for a national program. The entry's panel and card then say so, a search for "statewide" finds it, the AI file carries it, and the KPI message counts these beside the figures by town. | `true` |
| `lat` | ⭐ | First coordinate from Google Maps. | `42.3629` |
| `lng` | ⭐ | Second coordinate from Google Maps. | `-71.0838` |
| `approx` |  | Add `approx: true` **only** if the location is neighborhood-level, not exact. | `true` |
| `url` | ⭐ | Official website. **Must start with `https://`**. | `https://acme.ai` |
| `badge` |  | A short highlight, or omit. | `Applications open` |
| `desc` | ⭐ | 1–2 factual sentences (**max 400 characters**). | `A robotics-AI startup…` |
| `why` |  | One sentence on why an early-stage founder should care. | `Hires from hackathons…` |
| `firstMove` |  | The **first thing a founder does to get in**, as one sentence that starts with a verb and ends with a full stop (**max 140 characters**): how to register, apply, join, book or turn up. **Take it from the organization's own page**, and link that page in the PR so a reviewer can check it. Say the catch if the page does: a fee, who is eligible, a waitlist. It's a fact about the way in, not advice (which organization to try first is a [pathway's](#founder-pathways) job), so don't write "best" or "start here". Leave it out when the page doesn't say, and for a company or lab with nothing for a founder to join. Don't put an email address or a person's name in the line: say which page has it ("Email the center, at the address on its About page…"). The panel shows it as "Your first move" above why it matters, a pathway and the shortlist show it under the name, and the AI file and the CSV carry it. | `Register for a free Thursday Gathering.` |
| `noFirstMove` |  | The month (`YYYY-MM`) someone read the organization's own site and found it **doesn't say how a founder gets in**, so the entry has no `firstMove` on purpose. Every entry that isn't a company (`startup`) or a corporate lab (`corporate`) has one or the other: without either, the validator warns. Never both. The next re-check looks again, and replaces it with a `firstMove` if the site now says. Nothing on the page shows it. | `2026-12` |
| `tags` |  | 2–4 short lowercase tags. | `[robotics, lab space]` |
| `stages` |  | Which founder stages it serves — **numbers**, see table below. | `[1, 3]` |
| `links` |  | `id`s of related entries (draws lines in the Galaxy view). Optional. | `[csail, engine]` |
| `offers` | ⭐ | What founders **get**, 1–6 of: `funding` (invests) · `grants` (equity-free money) · `space` · `compute` · `mentorship` · `community` · `talent` · `customers` (pilots/buyers). **Tag everything the org materially provides to an early-stage founder, not just its headline offering** — an accelerator that gives space, mentoring and a check should carry all three, or the "I need…" filter matches on less than the truth. Powers that filter; the suggestion form asks it as a required multi-select, and the validator errors if it is missing. | `[funding, mentorship]` |
| `applyFrom` |  | The **day applications open**, as `'YYYY-MM-DD'`, while it's still ahead. It goes with `applyBy`, the day they close (or `rolling`), and the validator stops without one. Until that day the app says "Opens January 4, 2027" and doesn't count the entry as open. From midnight in Massachusetts that day it shows as open by itself, until `applyBy` passes, so check the organization's page that day in case it was delayed. Use it only for a day the organization's own page gives. If the page gives a month, or calls its dates approximate, put that in `applyNote` instead. Don't use it on an organization that takes applications now and has a second program opening later: the entry would stop showing as open until then. Once the day has come the line does nothing, so take it out when you next change `applyBy`. | `'2027-01-04'` |
| `applyBy` |  | `rolling`, or the **current application deadline** as `'YYYY-MM-DD'`. Shows "Applications open" in the app; past dates auto-hide and the robot warns so you clear or roll them. A date counts through its whole day in Massachusetts: it shows until midnight in Boston, wherever the visitor is. Only for orgs with a real application (accelerators, grants, programs, and funders whose own page calls it an application). `rolling` means the org's own page says it takes applications now; a program with set windows isn't rolling. If an org has a rolling door and a dated program, use the date while it's open, then set `rolling` again. | `'2026-10-15'` |
| `applyNote` |  | Short label next to the deadline, max 40 chars. With no `applyBy`, it shows as "Applications closed" plus the note, so use it for a program between windows, and say when it reopens if the org has said. If it has given the day, use `applyFrom`. Don't use it alone on a funder that simply has no application. | `Fall 2026 cohort` |
| `applyUrl` |  | The application page, when it isn't the homepage. Shows as an **Apply** button while applications are open, and a "how to apply" link while they're closed or haven't opened. On a VC or angel group with neither `applyBy` nor `applyNote`, it shows as **Takes pitches** with a "how to pitch" link. Use that when the funder's own page offers founders seeking funding a route that isn't an application: a pitch form, an address for decks, or a contact form with a funding option. A general contact page doesn't count, so leave that entry blank. The monthly link check covers it. | `https://example.org/apply` |
| `facts` |  | Optional "at a glance" table, 1–6 `[label, value]` rows. Labels must be one of: Check size, Stage, Terms, Equity, Board seat, Program length, Cohort size, Focus. Facts rot — only add ones you'd bet on, and re-check them at `lastVerified` time. | `[[Check size, $500K–$2M]]` |
| `added` |  | The month (`YYYY-MM`) the entry **joined the atlas** — set it once to the current month and never change it. Powers the "✨ New" chips, the new-this-month banner, and the "Recently added" sort. | `2026-08` |
| `lastVerified` |  | The month (`YYYY-MM`) a maintainer last **confirmed the org is real, active, and the facts are right** — set it when you actually checked the org, not merely when you edited the entry. New entry → today's month. The robot only warns if it's missing, but always set it. | `2026-08` |

### Category (the `cat` field)

The suggestion form uses friendly labels; `entities.yml` uses the short key on the right
(the full list lives in `data/categories.yml`).

| Form says… | Use `cat:` |
|------------|------------|
| AI Companies & Startups | `startup` |
| Venture Capital | `vc` |
| Angel Groups | `angel` |
| Accelerators & Founder Support | `accel` |
| University Labs & Centers | `university` |
| Corporate AI Labs | `corporate` |
| Communities & Meetups | `community` |
| Major Events | `event` |
| Government & Policy | `gov` |
| Spaces & Hubs | `space` |
| Student Groups | `student` |

### Stages (the `stages` field)

The form has checkboxes; put the matching **numbers** in a list. List every box they
ticked, e.g. Build + Fund → `stages: [3, 4]`.

| Form checkbox | Number |
|---------------|--------|
| 💡 Spark — learn & plug in | `1` |
| 🔬 Validate — test the idea | `2` |
| 🔧 Build — team, space & compute | `3` |
| 💸 Fund — raise your first round | `4` |
| 🚀 Scale — grow & lead | `5` |

### `links` (optional, for the Galaxy view)

If the suggestion lists "Connected entries" (e.g. *"spun out of MIT CSAIL"*), find that
org already in `data/entities.yml`, copy its `id`, and add it to `links`. If you can't find a
match, just leave `links` empty (`[]`). Wrong/unknown ids are caught by the robot.

---

## Appendix B — A complete, filled-in example

A suggestion comes in:

> **Organization:** Acme AI Labs · **Website:** https://acme.ai · **Category:**
> AI Companies & Startups · **Location:** 1 Broadway, Cambridge · **Description:**
> "Robotics-AI startup building warehouse pick-and-place arms." · **Why:** "Hires
> interns straight out of MIT hackathons." · **Stages:** ☑ Build ☑ Fund ·
> **Tags:** robotics, warehouse

You look up `1 Broadway, Cambridge` in Google Maps → `42.3629, -71.0838`, and you write:

```yaml
- id: acme-ai
  name: Acme AI Labs
  cat: startup
  loc: 1 Broadway, Cambridge
  town: Cambridge
  lat: 42.3629
  lng: -71.0838
  url: https://acme.ai
  desc: Robotics-AI startup building warehouse pick-and-place arms.
  why: Hires interns straight out of MIT hackathons.
  tags: [robotics, warehouse]
  stages: [3, 4]
  links: []
  offers: [talent]
  added: 2026-08
  lastVerified: 2026-08
```

…and paste it into the `# ---------- STARTUPS / AI COMPANIES ----------` section of
`data/entities.yml`.

---

## Appendix C — Handling "🚩 Flag" issues (updates & removals)

A **Flag** issue reports that an existing entry is wrong (shut down, moved, wrong
category, dead link…). The fix is the same kind of `data/entities.yml` edit:

1. Open the flag issue; note the **entry id** it names and what's wrong.
2. Edit `data/entities.yml` (pencil ✏️), press **`/`** or `Ctrl/Cmd-F` and search that **id** to
   jump to the entry.
3. Then:
   - **Outdated info / wrong category / wrong location** → fix the relevant field(s).
   - **Moved out of the region or shut down** → delete the whole entry block (from its
     `- id:` line down to the line before the next `- id:`). Also
     **search the file for its id in other entries' `links`** and remove it there, or
     the robot will complain about a broken connection.
4. Commit with `Fix <name> per flag (closes #NN)` → open the PR → green check → merge →
   [publish](#part-3--publish-to-the-live-site).

> **Resolving a flag counts as re-verifying.** Whenever you keep the entry — you fixed
> something, *or* you checked and it was already correct — set its `lastVerified` to the
> current month (`YYYY-MM`). "I looked, and it's fine" is exactly the information the
> field records.

### When to bump `lastVerified` — and when not to

- **Bump it** whenever you actually looked at the org: building a new entry, resolving a
  flag, or a fact-check edit where you opened the org's site and confirmed things.
- **Don't bump it** on mechanical edits — fixing a tag typo, adding a `links` edge,
  reformatting. Bumping without looking corrupts the signal: the field is only useful if
  it truly means "a human checked this org then."

---

## Appendix D — When the robot complains

Open the failed **"Validate atlas data"** check → **Details** to see the message.
Schema errors name the entry and field, e.g. `✗ entities.yml [acme-ai] /url: must match
pattern …`. Common ones:

| Message contains… | Fix |
|-------------------|-----|
| `bad indentation` / `can not read` / other messages with a line number and a `^` marker | A YAML formatting slip at that line — usually indentation (two spaces per field) or text containing `: ` that needs double quotes. |
| `duplicate id` / `duplicate name` | That org (or id) is already in the atlas. Pick a new `id`, or it's a true duplicate — close the issue/PR instead. |
| `/id: must match pattern` | Use only lowercase letters, numbers, and hyphens: `acme-ai`, not `Acme_AI`. |
| `unknown category` | The `cat` value must be one of the **keys** in the category table (`vc`, `startup`, …), not the friendly label. |
| `/lat: must be >=` (or `<=`, or `/lng: …`) | A typo in lat/lng, or they're swapped. In Massachusetts, `lat` is around **42** and `lng` is **negative**, around **-71**. |
| `/url: must match pattern` | The URL must start with `https://` (not `http://`) and contain no spaces or quotes. |
| `/desc: must NOT have more than 400 characters` | Trim the description to 400 characters or fewer. |
| `firstMove is a sentence` | Start the line with a verb and a capital letter, and end it with one full stop: `Register for a free Thursday Gathering.` |
| `/firstMove: must NOT have more than 140 characters` | Cut the line to the one thing to do first. The rest belongs in `desc` or `why`. |
| `no firstMove` (a ⚠ warning, not a failure) | Read the organization's own site for how a founder gets in and write the `firstMove`. If the site doesn't say, add `noFirstMove: YYYY-MM` with the month you looked. |
| `has both firstMove and noFirstMove` | Keep the line if the site says how to get in, or keep the month if it no longer does. |
| `applyFrom needs applyBy` | Add the day applications close, or `applyBy: rolling` if they stay open. If the organization hasn't given either, take `applyFrom` out and say when it opens in `applyNote`. |
| `is after applyBy` | The two dates are swapped, or one belongs to another round. `applyFrom` is the first day, `applyBy` the last. |
| `is not a day on the calendar` | A typo in `applyFrom` or `applyBy`, such as February 30. |
| `applyBy … has passed` (a ⚠ warning, not a failure) | Set the next deadline, or remove `applyBy`, and `applyFrom` if the entry has one. |
| `must have required property` | A ⭐ field from Appendix A is missing. |
| `must NOT have additional properties "…"` | A field name is misspelled (e.g. `lastverified`) or isn't one of the fields in Appendix A. |
| `must be string` | A field was left empty (e.g. `badge:` with nothing after it). Fill it in or delete the line. |
| `links to unknown entry` | A value in `links` doesn't match any `id`. Fix the spelling or remove it. |
| `missing town` | Add a `town:` line with the city or town the pin sits in, e.g. `town: Cambridge`. |
| `is not a Massachusetts city or town` | `town` has to be one of the state's 351 cities and towns. If the message asks "did you mean…", that's the spelling. If it doesn't, you probably wrote a neighborhood or a village: that goes in `loc`, and `town` is the city or town it's part of (`Boston` for Allston). |
| `[updates.yml] … links to unknown pathway` (or `entry`) | A `try` link names a pathway or an entry that doesn't exist. Fix the link, or remove it if the feature moved. |
| `[updates.yml] … in the future` | Check the date. Use the day the change goes live. |
| `[pathways.yml] … unknown entry` | A step in `data/pathways.yml` names an `id` that doesn't exist. Fix the spelling, or take it out of the step if the entry was removed. |
| `[pathways.yml] … isn't listed at stage` (a ⚠ warning, not a failure) | A pathway and the entry disagree about the stage. Add the stage to the entry's `stages`, or move the entry out of that pathway. |
| `missing lastVerified` (a ⚠ warning, not a failure) | Add the month you last confirmed this entry: `lastVerified: YYYY-MM`. |
| `/lastVerified: must match pattern` | Fix the format: four-digit year, hyphen, two-digit month — e.g. `2026-08`. |
| `lastVerified … is in the future` | Check the date — it can't be later than the current month. |
| `looks like a typo (before 2020)` | The year in `lastVerified` is wrong — fix it (e.g. a mistyped `2016` for `2026`). |

You can re-run the check just by editing the file again and committing — every commit
re-runs the robot automatically.

---

## Appendix E — Considered and not listed

Research passes keep rediscovering the same candidates. These were checked, found
real, and still left off — recorded so the next pass doesn't redo the work, and so
the reasoning is open rather than a silent judgment.

| Org | Why not |
|---|---|
| **EforAll** (formerly Merrimack Valley Sandbox) | A general small-business accelerator, free and equity-free, but not AI or tech, and since going fully online it is open to anyone in the US. Its Lowell address is an office, with no local cohort or workspace. Listing it would make the atlas a general business-support directory. |
| **Keva Health** | Real, active, Lexington. But it never describes itself as an AI company — the claim rests on a 2022 listing in a programme that helps non-AI companies *adopt* AI. Revisit if it publishes its ML work. |
| **NineTwoThree AI Studio** | Every fact checked out; it is a paid AI development agency. The atlas lists places a founder can get something — funding, space, compute, mentorship, community, talent, customers — not vendors who sell to them. Admitting one agency admits every dev shop in Boston. |
| **Lux Capital** | Listed until October 2026, then removed: its own contact page says New York and Silicon Valley, and no Massachusetts office could be found. It backs Massachusetts companies, but so do dozens of out-of-state funds; a pin implies a presence. |
| **Y Combinator (Boston alumni)** | Listed until October 2026, then removed. Not an organisation with a Massachusetts presence but a category of founders: its `loc` read "Remote / SF (Boston-based founders)" and its `url` was a filtered list of YC companies rather than a front door. YC alumni belong in the atlas as their own entries — several already are. |
| **Fennec Design Studio** | Self-submitted via the entry form, October 2026 (#48). Real, Grafton MA, and candid about its own method — but a paid consultancy, with packages priced from $17,000 for a two-to-three-week engagement. Out under the vendor rule, same as NineTwoThree. It also does not claim to be an AI organisation: it describes AI as speeding up synthesis rather than replacing judgment, and bills itself as workflow and systems consulting. Its founder perk for Open Accelerator companies belongs in the perks marketplace, not the atlas — see #51. |
| **Crunchr** | Submitted through the entry form by someone at the company, November 2026 (#124). Real, with a US office in Boston since 2023, now at 1 Lincoln St, and not a vendor to founders: it sells to companies with 1,000+ employees. But it is headquartered in Amsterdam, the public evidence puts sales and customer success in Boston, and it calls itself a people analytics company, with AI as a product feature. The form's "Mentorship" was an informal offer to share lessons, with no program behind it. Revisit if it builds an AI engineering team here or starts a founder program. |
| **Berthiaume Center for Entrepreneurship** (UMass Amherst) | Real and active: its Innovation Challenge awards up to $65,000 in equity-free funding, open to UMass students and graduates of the last decade. But it is a business school's general entrepreneurship center, and neither its home page nor its Innovation Challenge page makes an AI claim. The one mention found in November 2026 is an "AI-driven food tracking" app among past ventures. UMass Amherst's student AI group, MassAI, is listed. Revisit if it starts an AI track. |
| **Maroon Venture Partners Fund** (Amherst) | Real and open: Fund II, launched in January 2024, puts $100,000 to $300,000 into early-stage companies linked to UMass Amherst and takes pitch decks by email. But none of its pages mentions AI. It says it is "not limited to particular industries", and its portfolio page showed no companies when read in November 2026. Revisit if it names an AI company it has backed. |
| **Mass General Brigham Artificial Intelligence and Digital Innovation Fund** | AI is in its name, and the money is real: a $30 million commitment made in 2020, with first checks of $0.5 million to $1.5 million. But it is not a fund a founder applies to. Its page asks for a contract with Mass General Brigham, signed or under negotiation, by the time it invests. It counts three investments to date and shows nothing dated after 2020. Revisit if it posts a new investment, or opens to companies the health system does not already buy from. |
| **InnoVenture Labs** (formerly North Shore InnoVentures, Beverly) | Real: a nonprofit incubator at the Cummings Center. But it describes itself as a biotech and cleantech incubator, and its home page does not mention AI. |
| **UMass Lowell Innovation Hub** | Its web address now leads to M2D2, the Massachusetts Medical Device Development Center and Biotech Incubator, which serves medical-device and biotech companies and makes no AI claim on its page. UMass Lowell's NERVE Center and its Office of New Venture Development are listed. |
| **MIT Alumni Angels of Boston** | Listed until November 2026, then removed. Its site and pitch form are still up, and it describes quarterly pitch events, but the newest one on its events page is from December 12, 2023 (read in November 2026). A listing implies a way in, and this one showed no sign of still working. Revisit if it posts a new event. |
| **GC Venture Fellowship** (formerly Rough Draft Ventures) | Listed until December 2026, then removed. General Catalyst's only page for it is the announcement of January 26, 2024, its /venture-fellows address redirects to the home page, and its Airtable application form shows an error saying it cannot accept new responses (all read on December 3, 2026). A listing implies a way in, and this one showed none. Revisit if General Catalyst announces a new cohort or the form reopens. |
| **MIT Proto Ventures** | MIT's venture studio, real and active. But its own site labels artificial intelligence a former channel, with geothermal and fusion and clean energy as the current ones. A founder cannot apply to it either: MIT hires a venture builder for each channel, who works with MIT researchers. Revisit if it opens an AI channel again. |
| **Beacon Angels** | Real and active: a Boston-based angel group that invests $50,000 to $400,000 and meets each month in Woburn. But its pages make no AI claim, and invited presenters pay a registration fee that it calls non-waivable. |
| **Dorm Room Fund** | Real, and it backs student founders at Massachusetts schools with first checks of $90,000 to $500,000. But its site names no office here: its student investors work from their campuses. A pin implies a presence, as with Y Combinator, and its companies belong in the atlas as their own entries. |
| **Tectonic Ventures** | Real and active: an early-stage venture firm led by an MIT Sloan professor who, by its own account, helps MIT researchers spin out applied-AI companies. But its site prints no address, email, phone number or contact form, only an investor login and a LinkedIn page, so it gives a founder no way in. The one address found is in a regulatory filing, and the atlas does not pin an address a firm has not published itself. Revisit if it prints an office address or a way to pitch. |
| **Innovation and Digital Health Accelerator** (Boston Children's Hospital) | Real and active: the hospital's digital health group, with an Accelerator Program and spinouts such as Ladder Health in 2023. But its stated mission is to surface, support and accelerate innovations at Boston Children's, and the program works with the hospital's own staff and experts. It shows no application for outside companies: the way in is an interest form, answered within 5 to 10 business days if the team sees an opportunity to connect. AI is one of its tools, not its claim. Revisit if it opens a program outside companies can apply to. |
| **MathWorks Startup Program** (Natick) | Real: MathWorks, headquartered in Natick, offers MATLAB and Simulink to startups at low cost, typically to companies under five years old with fewer than 15 engineers and under $1 million in revenue, and free licenses through more than 500 partner accelerators (read on December 3, 2026). But it is a discounted software license, which makes it a vendor selling to founders, out under the same rule as NineTwoThree. |
| **Chatham Oaks Technologies** (Cape Cod) | Real: by its own account a full-stack AI development firm and consultancy, running its own AI models on servers on Cape Cod. Its Cape Cod AI Readiness Hub gave local business owners free 30-minute sessions in Hyannis and Mashpee, but the summer pilot has ended and no new dates were posted (read on December 3, 2026). The free sessions come from a firm that sells AI development, so it is out under the vendor rule, same as NineTwoThree. |
| **Cape Cod Technology Council** (Barnstable) | Real and active: a membership nonprofit for technology on Cape Cod and the Islands, with monthly First Friday breakfasts at Cape Cod Community College. Two of its seven events from December 2026 to June 2027 are about AI. But its mission is technology in general, from broadband to energy and the workforce, and it runs nothing for founders. Revisit if it starts an AI series or a program for founders. |
| **Smaht.AI** (Boston) | A free, selective online community for AI engineers and entrepreneurs, founded in Boston, which admits members to a private Slack after an application and a 15-minute call. But it has no place or meeting here: its events page says "coming soon" and points to other groups' calendars, and its site showed nothing dated 2026 (read on December 3, 2026). A pin implies a presence, as with Dorm Room Fund. Revisit if it holds events in Massachusetts. |
| **Enterprise Center at Salem State University** (Salem) | Real: a small-business center with workshops, peer groups, office space and one-on-one help, most of it free. It hosted the North Shore Alliance's first AI session for entrepreneurs on September 29, 2026, but its own pages make no AI claim, and its next workshops, read on December 3, 2026, are on nonprofit branding and business finance. A general business-support center, like EforAll. Revisit if it runs AI sessions regularly. |
| **The AI Furnace (Boston)** | Listed until December 2026, then removed. The AI Furnace is active, but not here: its Boston calendar on Luma lists no upcoming events and none since November 20, 2024, its own site names its gatherings as being in New York and London, and the upcoming events on its New York calendar are all in Manhattan (all read on December 6, 2026). A listing implies a way in, and the Boston chapter showed none. Revisit if it posts a Boston event again, and put its calendar, `cal-EnsrRAJPfkZzBsv`, back in `events-sources.json`. |
| **AI For Business \| Western Mass** (Springfield) | Real and free: a meetup for small-business owners learning AI tools, run by one organizer. It met in Ludlow in September 2026 and again in October, has 23 members, and listed no later session when read on December 3, 2026. It is about using AI in a business rather than building with it, and has not yet shown a regular schedule. Revisit if it meets regularly. |
| **Lovable** (Boston) | Real: the Swedish AI app builder opened its first US office in April 2026 at One Lincoln, which the landlord announced as its US go-to-market hub. Its careers page listed eight jobs under Boston, three of them in engineering, and every one was also open to other cities; Stockholm had 36 product, design and engineering jobs and London 20 (read on December 20, 2026). That does not yet show an engineering team here. A US office of a company built elsewhere, as with Crunchr. Revisit if it names an engineering team in Boston. |
| **OpenAI** and **xAI** | Both real, but neither shows a team here. None of OpenAI's 904 job openings was in Massachusetts. SpaceX bought xAI in 2026 and lists its jobs, and none of the roughly 400 listings there that mention xAI or Grok was in Massachusetts either (both read on December 20, 2026). In June 2026 Bisnow reported that a CIC manager had cited an OpenAI satellite office at CIC in Cambridge; in July The Boston Globe reported that OpenAI had no permanent space in the Boston area. The atlas does not pin an office a company has not published itself, and the state's ChatGPT contract makes Massachusetts a customer, not a home. Revisit if either names an office with research or engineering staff here. |
| **Scaled Cognition** | Real: it builds its own AI model for customer-service agents, and had one research job open to Mountain View, Boston or New York. But a news item on its own site calls it a Mountain View startup, and the only Massachusetts address found on the site is a Boston mailbox for legal notices, in its terms (read on December 20, 2026). A mailbox is not an office. Revisit if it names an office with research or engineering staff here. |
| **New England Research Cloud** (NERC, part of the Mass Open Cloud) | Real: a research cloud with GPUs, run by Boston University and Harvard at the MGHPCC, which is listed. But the Mass Open Cloud's FAQ said NERC's services would be suspended on July 31, 2026, for several months while a new platform is built, with no reopening date, and nerc.mghpcc.org no longer loaded (read on December 20, 2026). NERC served research and teaching. The Mass Open Cloud does post GPU prices under its own name, with a separate route for projects from The Open Accelerator, but the pages read do not say whether other startups can use it. Revisit if they do. |
| **186 Ventures** (Boston) | Real: an early-stage venture firm, and its contact page still invites founders. But its own pages do not name AI as something it invests in: AI comes up in its descriptions of companies it has backed, such as Mythica and Monitaur, in what founders say about it and in a press headline (read on December 20, 2026). AI has to be the firm's own claim, not an inference from its portfolio. Revisit if it names AI as a focus. |
| **Offscript** (Boston) | Real: a seed fund that takes pitches by email and shares a partner with 186 Ventures, above. But it calls itself a generalist fund, and none of its four pages mentions AI or names a city; its Boston address is in a regulatory filing and in directories (read on December 20, 2026). Revisit if it names AI as a focus and publishes an address. |
| **Coralogix** (Boston) | Real: observability software with AI built in. It gives Boston as its headquarters on LinkedIn and datelines its 2026 releases there, with an office at 75-101 Federal St. But all four of its engineering jobs and its one product job were in Israel, and its Boston ones were in sales, technical account management, pre-sales, compliance and IT (read on December 20, 2026). A headquarters address is not enough on its own when the engineering is elsewhere: decided by the maintainer the same day, for this row and the next two. Revisit if it builds an engineering team here. |
| **Tines** (Boston) | Real: a platform for building AI agents, apps and automations. It names 99 High St its US headquarters, beside a European one in Dublin. But the jobs that named Boston were in revenue enablement and pricing, and its two engineering jobs were in Ireland and remote in the US (read on December 20, 2026). Out on the same ground as Coralogix. Revisit if it builds an engineering team here. |
| **Dipole Labs** (Boston) | Real: optical hardware for AI data centers, founded in 2026. Its own site names Boston as its headquarters. But the same page puts its R&D centers in San Francisco and Lausanne, and all ten of its open jobs were in those two cities (read on December 20, 2026). Out on the same ground as Coralogix. Revisit if it builds an engineering team here. |
| **Converge Bio** | Real: generative AI for drug discovery, and not to be confused with Converge, the venture firm the atlas lists. Its January and December 2026 releases are datelined Boston, and TechCrunch has called it Boston- and Tel Aviv-based. But its site names no Massachusetts office, and the one job on its careers page was in Tel Aviv (read on December 20, 2026). A dateline is not an office. Revisit if it posts research or engineering jobs here. |

The rules those add up to:

- **A pin implies a presence.** An investor or company with no Massachusetts office
  does not get one, however active it is here.
- **A sales office is a presence, not a home.** Companies are listed for what they
  add here: they are based in Massachusetts, or they have research or engineering
  teams here. A US sales or customer office of a company built elsewhere does not
  qualify. A headquarters address alone is not enough when the engineering is
  elsewhere.
- **AI has to be the org's own claim**, not an inference from one programme listing.
- **The atlas lists what a founder can get, not who sells to them.** Agencies,
  consultancies and other vendors that sell to founders are out as a class.
- **Being real and useful is not enough** — it also has to be AI-relevant and
  Massachusetts-based. Say so plainly when declining; a contributor who gets a
  reason can argue with it.

---

*Maintained by The Open Accelerator. Schema reference: [`CONTRIBUTING.md`](CONTRIBUTING.md).
The robot's exact rules live in the schemas in [`data/`](data/) and in
[`scripts/validate.js`](scripts/validate.js).*
