# Testing — the smoke suite and the post-deploy check

Two checks, both added in v2.0 Part A (2026-09-30):

1. **A Playwright + axe smoke suite** (`tests/`) that loads the real page in
   Chromium and checks the things founders rely on: shared links land where they
   point, every view shows, the counts are real, nothing throws, and there are
   no critical accessibility failures. It runs in CI on every pull request, and
   there it also runs in WebKit, the engine Safari is built on, to report only.
2. **A post-deploy check** (`tests/deploy/verify-live.js`) that confirms the
   live site is serving exactly the files in your checkout. You run it by hand,
   with `npm run verify:live`: no workflow runs it, `deploy.yml` included.

Several scripts, and the workflow steps that post to Slack, have tests of their own, in `test/`: see [Script tests](#script-tests-test).

The atlas itself is still buildless: `index.html` + `data/*.yml` open in a browser
with no npm step. `package.json` exists only for this tooling — nothing in it
is deployed, and nobody editing `data/entities.yml` needs to install anything.

---

> **In CI.** `.github/workflows/e2e.yml` runs this suite on every pull request. It is
> deliberately **not** a required check while there is no history on GitHub runners — see
> the note below. Promote it by adding both of its checks, `e2e (1 of 2)` and
> `e2e (2 of 2)`, to the required status checks of the `main` ruleset; nothing in the
> workflow changes. The same tests also run in WebKit, as `webkit, report only (1 of 2)`
> and `(2 of 2)`; those stay out of the required checks either way (see the CI section).

> **A note on workers.** Every spec renders a WebGL basemap and the Galaxy canvas, so
> the suite is sensitive to how many browsers run at once. The config uses 4 locally
> and 2 in CI. On a machine with less GPU headroom those still contend and a spec can
> fail for lack of frames rather than a real defect. If a run fails where a serial run
> passes, re-run with `--workers=1` before believing it. Until 2026-11 `axe: galaxy view`
> was listed here as the usual casualty. That one was the test's own doing: see
> [the accessibility gate](#the-accessibility-gate-axe). Retries are deliberately off locally so flakes stay visible. A serial
> re-run only settles frames: when the page says "the atlas data failed to load", read
> the failure first (see [Telling a flake from a failure](#telling-a-flake-from-a-failure)).

> **A note on the test server.** The suite serves the repo with `tests/server.js`, a
> small Node static server that `playwright.config.js` starts, with a listen backlog of
> 511. The page requests every `data/*.yml` file at once, and on a Mac, parallel browsers
> overflowed the queue of 5 that `python3 -m http.server` keeps by default: Chrome got
> `net::ERR_CONNECTION_RESET` or `net::ERR_SOCKET_NOT_CONNECTED`, the page said "Sorry —
> the atlas data failed to load", and the test timed out in `waitForApp`. On 2026-11-01,
> 4 of 10 local runs at `--workers=2` failed that way, and none of 10 once the queue was
> raised to 128. In 2026-11 the server moved from Python to Node, so CI can run in
> Playwright's own image, which has no Python. Keep a long backlog if you change
> `webServer.command`. Serving the atlas by hand
> with the stock server is rarely affected: one browser opens at most six connections to
> a host, and 300 requests six at a time drew no resets. Rarely is not never, though: the
> same day, a `--workers=1` run, which is a single browser, still lost `axe: map view` to a
> reset. If a page you serve by hand says its data failed to load, reload it.

## Running the suite locally

You need Node 20+. The tests serve the repo with `tests/server.js`, which keeps a long
connection queue: see the note on the test server above.

```sh
npm ci                              # once: installs Playwright + axe (dev only)
npx playwright install chromium     # once: the browser the tests drive
npm run test:e2e                    # the whole suite, ~25 s
```

Useful variations:

```sh
npx playwright test tests/shortlist.spec.js   # one file
npx playwright test -g "#galaxy"              # tests whose title matches
npx playwright test --headed                  # watch it drive a real window
npx playwright test --ui                      # step through, with DOM snapshots
npx playwright show-report                    # the HTML report of the last run
npx playwright install webkit                 # once, for the line below
ATLAS_BROWSER=webkit npm run test:e2e         # the same tests in WebKit, Safari's engine
```

The suite starts its own server on port **8101** (set `ATLAS_PORT` to change it)
and stops it afterwards. It refuses to reuse a server already on that port, so a
leftover one serving some other folder can't quietly be tested instead.

**Testing a different tree.** `ATLAS_ROOT` serves another directory with the
same tests. The main use is telling "my change broke it" from "the test is
wrong" — run the suite against the last commit:

```sh
mkdir -p /tmp/atlas-base && git archive HEAD | tar -x -C /tmp/atlas-base
ln -sfn "$PWD/node_modules" /tmp/atlas-base/node_modules   # for the tests that run its build scripts
ATLAS_ROOT=/tmp/atlas-base npm run test:e2e
```

Retries are off locally (a flaky test should be seen) and 2 in CI (shared runner
network, CDN-hosted scripts). Workers are capped at 4 locally and 2 in CI: every
page renders a WebGL basemap, and at 8 parallel browsers a busy laptop stalled
pages for 10–20 s at a time.

### Telling a flake from a failure

Read a failure before you re-run it. The terminal shows each test's errors, and
`npx playwright show-report` keeps a screenshot and a trace of every failed test.

A page showing **"Sorry — the atlas data failed to load"** never got its data, so
`waitForApp` times out on `#stats .stat`. What else the test reports says why:

| The test also reports | Which means |
|---|---|
| "failed requests for files this repo ships" with `net::ERR_CONNECTION_RESET` or `net::ERR_SOCKET_NOT_CONNECTED` on `data/` | the test server dropped the connection: the backlog in the note on the test server. Check that `webServer.command` still raises it |
| the same list with a `404` | a file the page asks for is missing from the tree being served |
| no failed request, and a YAML or schema error in the trace's console | the data is wrong; `node scripts/validate.js` reports the same error |
| no failed request, and "third-party request failed (tolerated)" for js-yaml or Ajv | the page could not load the library that reads its data. That is the network: re-run |

Anything else that fails under parallel workers but passes at `--workers=1` — most
often a test that waits on the map or the galaxy to draw — is GPU contention, as in the note
on workers. `axe: galaxy view` failing with `color-contrast` on `button[data-view="map"]`
was not: until 2026-11 its scan could land inside a fade, and the scans now wait for those.

---

## What each test guards

| File | Test | Guards against |
|---|---|---|
| `app.spec.js` | the app boots | any uncaught error on load; the headline stat not matching `DATA.length`; the map not drawing pins; the first-visit tour not starting |
| | a shared deep link never starts the tour | the tour switching views over a link someone sent |
| | `?entry=<id>` opens that drawer | shared entry links (and copied links, `/e/<id>/#atlas`, which redirect to them) landing on a blank map |
| | `?entry=` combines with `#view` | a link copied from the address bar while a drawer is open in, say, the Directory (`?entry=x#directory`) losing its entry |
| | unknown `?entry=` id | a mistyped or retired id breaking the page |
| | a closed drawer stays out of the tab order and casts no shadow (light at 1280 px, dark at 390 px) | Tab walking into the ✕ and "Connected to" buttons of a drawer that is closed or was never opened, while they're off screen, and its shadow showing as a grey strip at the window's right edge (#217) |
| | `#map`, `#galaxy`, `#journey`, `#directory` | each view link showing that view, with real content (pins, canvas, 5 stages, one card per entry) |
| | tab clicks write the hash; unknown hash → map | the URL staying shareable as people move around |
| | footer `#footCount` | the footer count being hand-typed again (it said "101 organizations" while the atlas listed 171) |
| | footer `#footCurated` | the curation month being hand-typed again (it still said "Curated June 2026" in October). The test takes the newest `lastVerified` in the data, the way the page does, so it never needs updating by hand |
| | the drawer says when an entry was added | an entry's month going unshown, or an entry from the month the record began claiming it joined then: its drawer says "or earlier" |
| | a statewide entry says so, in its panel and on its card | the mark staying in the data where no visitor sees it, as it did until 2026-11. A marked entry's panel must say "Serves all of Massachusetts", an unmarked one must not, and the Directory must chip exactly the marked entries |
| | a panel gives the entry's first move above why it matters | the line staying in the data where no visitor sees it, or sinking below the fold. A panel must show "Your first move" between the description and "Why it matters", and an entry without one must show nothing |
| | a new entry's popup is marked New, and is no taller for it | the tag costing a popup a line. A popup's content has a limit (`POPUP_FITS`), so the tag sits on the button's line, and the test takes it out and checks the content is the same height. An entry that isn't new has no tag |
| | every entry opens a drawer | one malformed entry (unknown category, stage with no row) throwing only when someone opens it |
| | co-located pins | a pin that shares its spot losing the others: every pin within 25 m of another (exact or near, by the map's own haversine) must list them in its popup's `.pop-colocated`, each name there must open that entry's drawer, and markers must stay at their exact coordinates. Without it, 16 entries could not be reached from the map at street zoom (2026-11-01) |
| | co-located pins: names that would make a popup too tall wait behind a button, which shows them all | a crowded spot making a popup too tall. A popup's content keeps to `POPUP_FITS` (212 px; the tallest in the data is 208), and names that would take it over wait behind a button, "and 4 more". The data has no crowded spot, so the test serves it with seven entries moved onto one (`crowdSpot`, in the same file). Some names must be put away, the button must say how many, and the content must be within the limit. Pressing the button must show every name, move the focus to the first of them, leave the popup open, and leave each name opening its drawer. In this window the map has the height for every name, so the popup must grow without scrolling and stay inside the map. Leaflet took the press for a click on the map and shut the popup until the click was stopped at the button, which this catches |
| | co-located pins: a list has the button only when its names don't all fit | names being put away for no reason. On today's data and fonts every list fits, so no popup has the button, but a font that wraps more could put some away. So for every real list, a button may be there only if the content with every name is taller than `POPUP_FITS`. The tests that read a list press the button first, so they hold either way |
| | category rows and the credits and updates links on the first screen | the categories dropping below the first screen again. In a 1366 × 650 window, the map's and the galaxy's rows of category buttons, and the header's link to the credits page, must end above the fold. Until 2026-11 the categories were a legend in the canvas's bottom-left corner, which always sat just below the first screen, and the credits page was linked only from the footer |
| | a `#map` or `#galaxy` link opens at the top | the browser scrolling such a link down to the element with that id (the map or the galaxy canvas), past its category row. The canvases' `scroll-margin-top` keeps the page at the top, where a tab click leaves it |
| | the nav's and the footer's GitHub links follow `GH_REPO` | a copy of this repository linking to the one it was copied from. The test serves `index.html` with a different `GH_REPO` and checks both links. The footer's link was written into the HTML and ignored `GH_REPO` until 2026-11 |
| | a category button hides and shows its pins | a category toggle that stops removing that category's pins, or doesn't put them back, or doesn't report its state in `aria-pressed` |
| | the wheel over the map and the galaxy | a full-screen canvas swallowing the wheel again. A plain wheel turn must scroll the page without zooming, and show the zoom hint for over a second before it goes, and Ctrl + wheel must zoom. Until 2026-11 any wheel turn zoomed, and the footer could not be scrolled to. The galaxy's scale moves by itself while its layout settles, so there the test checks that only Ctrl + wheel takes the camera off its fitted view (`gxAuto`). The page records how long the hint stayed, because a check made after the wheel can find it gone: it lasts 1.4 s, and the map's first frames can hold the page for longer on a busy machine. The test aims from the canvas's own box, and fails if that point isn't on the canvas, because a fixed point can land above the map, where the test still passes about 9 times in 10 |
| | Ctrl + wheel over the galaxy's hint bar zooms the galaxy | the bar keeping the wheel from the canvas again. The bar says to hold Ctrl and scroll, and until 2026-11 doing that over the bar never reached the galaxy: nothing prevented the default, so the page scrolled, and a trackpad pinch zoomed the whole page. The test aims at the middle of the bar and checks that the wheel zoomed the galaxy and that its default was prevented. The page reads the scale either side of the canvas's handler, because as the layout settles the scale can fall about 11% by itself, nearly all of the 12% one wheel turn adds |
| | the map search's results take the arrow keys and Enter | the map search taking only a click again. It is the galaxy search's combobox (`searchBox`): the arrow keys must move through the results (`aria-activedescendant`, `aria-selected`), and Enter must pick one, which flies the map to the pin at zoom 15 and opens its popup. Until 2026-11 only a mouse could pick a result, and a 950 ms timer opened the popup. When a busy machine finished the 900 ms flight after that timer, the pin was still inside a cluster and no popup appeared: 5 of 20 runs at 4 workers. The popup now opens when the flight ends |
| | Show on map: the popup opens when the flight ends, however long that takes | the popup going back to a timer. Show on map kept the 950 ms timer longer than the search did. When the timer won, the pin was still inside a cluster, the code that went looking for it stopped the flight, and no popup appeared: `a pin the filters hide can still be reached` failed 15 times in 10 CI runs in its first two days. Here every flight takes 2 s, so the result doesn't depend on how fast the machine is, and the popup must come after all 2 s |
| | Show on map: a move that ends during the flight isn't the arrival, from zoom 13 and 15 | the first `moveend` opening the popup. A pan that the flight stops ends inside `flyTo`, and a zoom or a resize can end during it, so only a `moveend` at street zoom with the pin on the screen counts. The test fires one from the flight's first frame, with the pins ungrouped so the pin is on the map the whole way: from city zoom with the pin on the screen, and from street zoom with it just off the screen, where the zoom alone already looks like an arrival |
| | Show on map: the map goes straight to the pin, past the framing filters were waiting for | filters set in the Directory framing the map on the way to the pin. The framing's zoom ended in the middle of the flight and sent the camera to the filters' zoom, so the only stops allowed are where the map started and zoom 15 |
| | Show on map: it works with the pins not grouped | the ∴ control breaking Show on map. Ungrouping leaves the pins in the cluster group as well, which is off the map by then. Until 2026-11 asking that group to show the pin threw, and no popup opened |
| | Show on map: it reaches a pin the cluster group hasn't drawn, with and without reduced motion | a flight arriving at nothing. The cluster group's zoom animation only brings in what was inside its clusters, and it ignores `moveend` until it ends, so a pin that was alone and past what the group had drawn stayed off the map. Until 2026-11 three pins showed neither a popup nor the pin from the first view at 1280 × 720, by Show on map or the search. On a phone profile, where the group draws no margin, none of the 198 failed from that view, so which pins fail depends on the window and the view. The test puts the map just past that edge, so it doesn't depend on which entries exist |
| | Show on map: it works from the pin itself, with and without reduced motion | a map with nowhere to go never saying it has arrived. With reduced motion the only `moveend` comes before `setView` returns, so the listener must already be on |
| | Show on map: dragging the map during the flight means no popup later | a flight that will never arrive leaving the map waiting, so the popup opens by itself the next time the map stops at that pin |
| | Show on map: a newer flight replaces the one it interrupts | the same for a flight cut short by another. The test picks two search results in a row |
| | Show on map: the pin and its popup end on screen, in five window sizes | the pin landing below the window again, so that Show on map looks as if it did nothing. The map starts most of a screen down the page and a flight ends in the middle of it: until 2026-11 the pin was off the screen at 1366 × 650, 1280 × 720 and 1440 × 900, with 5%, 31% and 87% of its popup showing. The page must now stop where the nav reaches the top of the window, with the category row under it. At 1920 × 1080 and on a 390 × 844 phone the pin shows from the top of the page, so the page must stay there |
| | Show on map, in a laptop's window: it works from another view, 300, 600 and 1,500 px down the page | the view's move to the top undoing the move to the map. The page has smooth scrolling on (`scroll-smooth` on `<html>`), so until 2026-11 a tab's `scrollTo({top:0})` was a glide of about 400 ms, and the flight starts 120 ms in. From 300 px down the page looked well placed at that moment, so nothing stopped it gliding on up to the top: 12 of 12 trips from 300 and 450 px ended there. From 1,500 px it never happened, so one start isn't enough. A tab jumps now, so this keeps it from going back to a glide |
| | Show on map, in a laptop's window: with the map already in view, the page stays where it is | Show on map going through a tab again. A tab goes to the top of the page, so a visitor with the map in view saw it jump away, and the pin with it. The test records every scroll |
| | Show on map, in a laptop's window: from past the top of the map, the page comes back up | the page only ever moving down. Past the top of the map, the popup's top is under the sticky nav |
| | Show on map, in a laptop's window: a tab still goes to the top of the page afterwards | the move to the pin spreading to the tabs, which must keep opening at the top with the category row in view |
| | Show on map, in a laptop's window: a search pick brings its pin on screen, then leaves the page alone | the map search flying to a pin below the window. It had the same fault as Show on map, because a pick by Enter doesn't scroll the page. The test runs at 1440 × 900, where a short list fits, so the page hasn't moved for the list and the pick has to do it. A second pick with the map in view must not move the page |
| | Show on map, in a laptop's window: the page glides there otherwise, and jumps there with reduced motion | the page's move ignoring a stated preference for less motion. The test wraps `window.scrollTo` and looks as the call returns: a jump has moved the page by then, and a glide hasn't begun. Reduced motion must have jumped. Otherwise the page must not have, and must ask for `smooth`, because `auto` only glides thanks to `scroll-smooth`. Until 2026-11 the test counted scroll events, which can't tell the two apart: a glide runs on the compositor, so with the main thread busy the page hears of it once, at the end. That failed 5 of 12 tries on CI in a day with nothing wrong, and let a page that glided with reduced motion pass |
| | Show on map, on a phone on its side: the pin and the tallest popup end on screen | a short map losing the pin. A popup that needs more than half the map pushes its pin down, so the middle of the map isn't enough, and `POPUP_ROOM` allows for the tallest one, which the page now sets: a popup's content keeps to `POPUP_FITS`, and `POPUP_ROOM` is that plus the popup's own margins, tip and gap. Until 2026-11 it was a guess of 240 px, which the tallest popup had grown to within 2 px of. At 844 × 390 the map is 320 px tall and nearly every popup needs more than half of it. The test finds the tallest popup itself, so it doesn't depend on which entries exist |
| | Show on map, on a phone on its side: a pin at a crowded spot and its popup end on screen, and stay there with every name shown | a long "Also here" list shutting the popup. Leaflet moves the map to fit a popup as it opens. With six names the popup was taller than this window's map, so the pin was pushed out of the map, the pin group dropped it as off-screen, and the popup shut (2026-11, and only CI's fonts showed it). Seven entries share a spot here. The pin and the popup must end on screen, and stay there after the button is pressed: the names are then more than this map has the height for, so they must scroll inside the popup. The test presses the button from the page, because Playwright can scroll before a click of its own and the page glides, which left the page moving after the press in 2 runs of 60. Against main's `index.html` the popup never opens |
| | Show on map, on a phone on its side: a popup too tall with one name scrolls, and still ends on screen with its pin | a popup outgrowing its room for a reason other than a long list: another font, bigger text, a longer name. The first fix limited only the list, and CI's fonts wrapped the rest of the popup onto one more line, which was enough. Wide letter spacing stands in for all of that here, so it fails on any machine. With one name left the content is still over `POPUP_FITS`, so the popup must scroll (Leaflet's `maxHeight`), end on screen with its pin, and its button must still be reached by scrolling inside it |
| | the map search's list: the whole list shows while typing, in four window sizes | the list dropping below the window as someone types. The box sits at the top of the map, most of a screen down the page, so until 2026-11, with the page at the top, 11 px of the list showed at 1366 × 650, 81 px at 1280 × 720, 71 px at 375 × 667, and none at 1024 × 700. The box and every row must be on screen, clear of the nav, and the page must stop at the nav's place. The test checks what's really at each row's spot on the screen, because boxes alone would pass a list under the nav. It allows 2 px: `scrollY` is rounded down, the nav's place is fractional, and each key works out the place again from a position in passing |
| | the map search's list, in a short window with the nav on two rows: the page goes past the nav's place | the nav's place being treated as far enough. At 820 × 600 it cuts the list off, so the category row has to give way |
| | the map search's list, on a phone on its side: the whole list shows below the nav | the nav going back to two rows in a short window. At 844 × 390 they left the list 43 px short, which took its last row |
| | the map search's list, on a phone on its side: a list that fits leaves the page alone | the page moving from a place where the list fits |
| | the map search's list, on a phone with its keyboard up: the whole list clears the keyboard, at 375 × 667 and 390 × 844 | the list sitting under the keyboard. A keyboard leaves `innerHeight` alone and shrinks the visual viewport, so at 390 × 844 the list fits the window and none of it shows. Playwright's browsers have no on-screen keyboard, so the test replaces `visualViewport` with what one would report. That proves the page reads it, not how a real phone behaves |
| | the map search's list, on a phone with its keyboard up: the box stops right under the nav, at 375 × 667 and 844 × 390 | a window with too little showing for the box and a whole list pushing the box out of sight. The box stays, as high as the nav lets it go, and the list takes what's left and scrolls inside itself |
| | the map search's list, on a phone with what shows panned down the page: the box and the list stay in sight, and the page goes no further than it has to | going to the nav's place while a keyboard has panned what shows down the page, which would carry the box up out of sight, or going by the height alone, which would take the page too far. The tests set `visualViewport`'s `offsetTop` as well as its height |
| | the map search's list, in a 1920 × 1080 window: the tallest list fits, so the page stays where it is | the page moving when nothing needs it. Where the list fits, it records every scroll and there must be none |
| | the map search's list, in a 1440 × 900 window: a short list stays where it is, and a tall one brings the page | the page moving for the box, or for a guess at a list, rather than for the list on the screen |
| | the map search's list: with the box below, or above, the window, the page jumps there | a glide where one can't survive. With the box out of sight the browser scrolls to the caret after each key, which stops a glide, and after a stall it starts from an old position and drags a finished glide back up: at 1024 × 700 the page reached 389 and went back to 34. That takes a stall, so it can't be forced here. The test checks for what prevents it, which is one stop on the way |
| | the map search's list, in a 1024 × 700 window: typing as the box glides into view still stops at the nav's place | a jump that lands off. A box that takes the focus comes into view, and `scroll-smooth` makes that a glide, so someone who tabs to the box and types at once types during it. A jump then goes where it was sent, and the glide's latest step is added on top: up to 56 px past the nav's place, or 128 px with the machine busy, with the category row under the nav, and 12 px in 2 of 5 CI runs on main in November 2026. The page now makes a jump again in each of the next three frames (`holdJump`). It takes a key that comes between the page's frames, which Playwright's keys can't be timed to, so the page types for itself, between frames, once the glide has begun. Without the fix it failed 3 of 3 runs, 10 to 128 px past |
| | the map search's list, in a laptop's window: the page moves once, not on every key | the page jumping as someone types. It must go down without coming back, and then stay put through more typing, deleting, and a list that grows again |
| | the map search's list, in a laptop's window: the box taking the focus leaves the page alone | the move going back to the focus. Measured on 2026-11-06, that took the page 387 px for a click in the box with nothing typed, and again when a closing popup gave the box the focus back |
| | the map search's list, in a laptop's window: with the box under the nav, the page comes back | a box the list fits below, but that nobody can see into. The box is on the screen with the nav over it, so a check for the list alone would leave it there |
| | the map search's list, in a laptop's window: with the box under the nav, the page jumps there | a glide the browser stops. `scroll-padding-top` tells it that a box under the nav is out of sight, so after the keys it moves the page just far enough for the caret to clear the nav, and on 2026-11-07 that stopped a glide with the box still 12 px under it. That takes keys coming faster than the page's frames: it happened once in CI, and with the CPU slowed (`taskpolicy -c utility`) in 25 and 17 of 30 runs. So the test checks for what prevents it, as the ones for a box outside the window do: the page asks for a jump, and stops once |
| | the map search's list, in a laptop's window: a tab still goes to the top of the page afterwards | the move to the list spreading to the tabs, which must keep opening at the top |
| | the map search's list, in a laptop's window: the page glides there otherwise, and jumps there with reduced motion | the page's move ignoring a stated preference for less motion. A jump is one stop, but a glide that runs during a stall can arrive as one scroll event too, so the test goes by what the page asked for as well |
| | the map search's list, in a laptop's window: a click away closes the list | a list left open over the map. Both boxes now share this, in `searchBox` |
| | the galaxy search's list: the whole list shows while typing, in five window sizes | the map's fault on the galaxy. Its box sits at the top of the canvas, most of a screen down the page, so until 2026-11, with the page at the top, 56 px of the list showed at 1366 × 650, 126 px at 1280 × 720, 116 px at 375 × 667, 63 px at 1024 × 700, and none at 820 × 600. The page must stop at the nav's place for the galaxy, not the map's, which is hidden. Each row is checked at both ends and in the middle, because the re-center button lay over the first row's left end |
| | the galaxy search's list, in a short window with the nav on two rows: the page goes past the nav's place | the nav's place being treated as far enough. The galaxy has a row less over its box than the map, so at 820 × 600 it is far enough here. At 820 × 520 the list needs 43 px more. The window can't be much shorter, because under 500 px tall the nav takes one row |
| | the galaxy search's list, on a phone on its side: the whole list shows below the nav | the nav going back to two rows in a short window, as on the map. They left the galaxy's list 43 px short too |
| | the galaxy search's list, on a phone on its side: a list that fits leaves the page alone | the page moving from a place where the list fits |
| | the galaxy search's list, on a phone with its keyboard up: the whole list clears the keyboard, at 375 × 667 and 390 × 844 | the list sitting under the keyboard, as on the map. The test replaces `visualViewport`, so it proves the page reads it, not how a real phone behaves |
| | the galaxy search's list, on a phone with its keyboard up: the box stops right under the nav, at 375 × 667 and 844 × 390 | a whole list pushing the box out of sight when too little shows for both |
| | the galaxy search's list, on a phone with what shows panned down the page: the box and the list stay in sight, and the page goes no further than it has to | going by the nav's place, or by the height alone, while a keyboard has panned what shows down the page |
| | the galaxy search's list, in a window the tallest list fits: the page stays where it is, at 1920 × 1080, 1440 × 900 and 390 × 844 | the page moving when nothing needs it. It records every scroll and there must be none. Each row is still checked, so these also fail with the re-center button over the list |
| | the galaxy search's list, in a 1366 × 800 window: a short list stays where it is, and a tall one brings the page | the page moving for the box, or for a guess at a list. The map's test uses 1440 × 900, but the galaxy's tallest list fits that |
| | the galaxy search's list: with the box below, or above, the window, the page jumps there | a glide where one can't survive, as on the map. With the page at the top the box is below the window at 820 × 600, and in sight at 1024 × 700, where the map's isn't |
| | the galaxy search's list, in a laptop's window: the page moves once, not on every key | the page jumping as someone types |
| | the galaxy search's list, in a laptop's window: the box taking the focus leaves the page alone | the move going back to the focus |
| | the galaxy search's list, in a laptop's window: with the box under the nav, the page comes back | a box the list fits below, but that nobody can see into |
| | the galaxy search's list, in a laptop's window: with the box under the nav, the page jumps there | a glide the browser stops, as on the map. With the CPU slowed it happened in 23 of 30 runs |
| | the galaxy search's list, in a laptop's window: a tab still goes to the top of the page afterwards | the move to the list spreading to the tabs |
| | the galaxy search's list, in a laptop's window: a click away closes the list | a list that stays open over the canvas. Until 2026-11 only the map's closed on a click away, and the galaxy's now covers the re-center button while it's open |
| | the galaxy search's list, in a laptop's window: the page glides there otherwise, and jumps there with reduced motion | the page's move ignoring a stated preference for less motion |
| | the galaxy search's list and the re-center button: a click on the first row's left end picks it | the button lying over the list again. It sits where the list opens, so until 2026-11 it hid the first row's dot, and a click there cleared the search instead of picking the row. A box with the focus goes over the button by itself, so reading the rows can't show this one: pressing a row takes the focus away, and the button would come back before the release |
| | the galaxy search's list and the re-center button: the button can be clicked again after a click away | an open list keeping the button from the mouse. With the list over the button, a click away is how to reach it |
| | the galaxy search's list and the re-center button: with the focus on it, the button comes back on top | the keyboard's focus going under the list. Tab from the box lands on the button with the list still open. A list that scrolls takes a stop of its own first, so the test uses a short one |
| | a galaxy search pick: in a 1440 × 900 window, it brings the node on screen, then leaves the page alone | the galaxy centering a picked organization below the window. The galaxy starts most of a screen down the page, so its middle is below this window, and until 2026-12 a pick didn't move the page: the galaxy zoomed in and dimmed, and the organization itself could be out of sight. A smaller window often hid that, because the page had already moved for the list. The node and its name must both be on screen, and a second pick must not move the page |
| | a galaxy search pick: with the page at the top it shows the node, at 1920 × 1080 and 390 × 844 | the page moving for a node that already shows |
| | a galaxy search pick: in a 1280 × 720 window, the page doesn't move a second time | the pick moving a page that the list has already brought to the galaxy. It records every scroll and there must be none |
| | a galaxy search pick: on a phone on its side with its keyboard up, the node ends above the keyboard | the pick counting what the keyboard covers as on screen, or keeping the galaxy's top in sight at the node's expense. The test replaces `visualViewport`, so it proves the page reads it, not how a real phone behaves |
| | a galaxy search pick: brings back the organization's category if it was off, and no other | the search going to an empty spot. It finds an organization whose category is switched off, but until 2026-12 the category stayed off, so nothing was drawn where the galaxy went. Its button, the canvas and the keyboard's list must all have it back |
| | a galaxy search pick, while the layout moves: the node stays in the middle, through a zoom too, and it stays there through a pinch | the camera centering a pick once and letting the layout carry it off. The layout drifts for seconds after the galaxy opens, so until 2026-12 a pick made right away could slide 200 px, at times out of the window, and a zoom threw it aside. How far it drifts is down to chance, so the tests move the node themselves. Playwright can't pinch, so that test sends the page the events two fingers would, and looks both before they lift and after |
| | a galaxy search pick, while the layout moves: a pan takes it from the middle for good, and so does a finger's pan | the camera pulling the galaxy back from someone who moved it. The second test sends the page a finger's events too |
| | a galaxy search pick, while the layout moves: the node can be dragged, and stays under the pointer | the camera chasing a node that someone drags |
| | a galaxy search pick, while the layout moves: a click on the node opens it, and leaves it in the middle | a click's jitter counting as a drag. A hand moves the mouse a pixel or two in a click, and that let the layout carry the pick off again |
| | a galaxy search pick, while the layout moves: a slow click on another node opens that one | the camera sliding the galaxy under a pressed mouse button, so that the click lands beside the node, or on another |
| | a galaxy search pick, while the layout moves: clearing the pick leaves the galaxy where it is, and so does hiding its category, until it comes back | the camera still following an organization after Escape, or one that isn't drawn, or losing one whose category was off for a while |
| | a galaxy search pick, while the layout moves: the keys can take the galaxy to a node out of view, and going on to one in view leaves the galaxy where it is | the camera still following the pick when the keyboard list has moved on to another organization |
| | the Journey's organizations take Tab and Enter | the Founder Journey's organizations going back to spans that take only a click. Tab must reach the first one from the Journey's tab, Enter must open its drawer, and closing the drawer must put focus back on it |
| | the Journey's stages take the keyboard | the Founder Journey's stages going back to divs that take only a click, which left the keyboard with stage 1 and nothing else. Tab must move from stage 1 to stage 2, Enter must choose it (`aria-pressed`) and show its panel, and the focus must stay on it when the stepper redraws |
| | a pin's popup takes the focus | "Full details →" falling out of a keyboard's reach again. Leaflet puts popups after every pin in the tab order, so the popup must take the focus when it opens: after a search pick, and after Enter on a focused pin. Enter must open the drawer, Escape must close the drawer and then the popup, and the focus must go back to the search box, or to the pin when the popup's × closes it |
| | the Directory's category chips take the keyboard | the Directory's category chips going back to spans that take only a click, or not saying which categories show. Enter on a chip must show its category alone (`aria-pressed`, and that category's cards), and turning it off must bring every category back |
| | a script in the tile provider's credit doesn't run on the map or on the 3D page's map, in both themes | the tile provider's credit reaching the page as it came. It is HTML, and until Jan. 2027 whoever could change it could run code on this site's address. On the map, the credit must be our own, set under `attributionControl`: the plugin ignores an `attribution`. On the 3D page MapLibre cleans the provider's, which needs 5.24.1 or later. The test answers for the provider, so it passes or fails the same when the provider is down |
| `popups.spec.js` | nothing covers a popup's name, its button or its ×, in five windows and both themes | a popup opening under what floats on the map again. Leaflet's popups sit under the search box, the view switch, the filter note and the map's buttons unless they have a pane above them, and until 2026-11 they didn't: 197 of 198 names were partly hidden at 375 × 667, 155 buttons at 360 × 640, and 41 names on a laptop when a pin in the top half of the map opened. Every popup opens at Show on map's place and by both top corners, and every point across its name, button and × must be the popup. The pans are instant, so all 594 take a few seconds |
| | nothing covers a popup's name, its button or its ×, with a filter's note on the map | the note, which only shows with a filter on, covering a popup |
| | a popup stays on its pin however the map moves | the popups' pane losing the map. It isn't inside Leaflet's map pane, so the page's code moves it. The gap between the popup and the pin is read every frame through a zoom each way, a glide and a jump, because a popup that catches up at the end would look right afterwards. The glide comes between the zooms: a zoom that starts straight after another can part the two for a moment, with Leaflet's own pane as well. The next popup must then open on its pin, not glide in from the map's corner |
| | a popup's × and its button take a tap | a real tap on a phone landing on something else. Until 2026-11 the search box or the view switch took a tap on × |
| | a tap on the view switch leaves it under the popup | a tap lifting a control over a popup. Only the keyboard's focus may, because a tap leaves the focus on the button it hit, and the control would then cover the popup again |
| | a popup opened from the search isn't under the search box | the box covering the name of what it just found. Enter leaves the focus in the box, and the box comes back over a popup while it has the focus, so the popup has to take the focus |
| | the search's results come up over an open popup | the results going behind a popup that's open by the search box. They're inside the search box's own stacking, so the box has to rise while it has the focus |
| | a control that takes the keyboard's focus comes back over an open popup | Tab moving to something the popup hides. Tab goes from the popup to the search box and the view switch, and the focused button must be on top |
| | the wheel's hint shows over an open popup | the hint going behind a popup. It takes no pointer, so the test has it take one for a moment, to ask what's on top |
| | the nav stays over an open popup | the popups' pane rising past the nav, so that a popup slides over it as the page scrolls |
| `galaxy.spec.js` | the galaxy fits its canvas, on a phone and on a small laptop | the galaxy opening cropped again. Every node must be on the canvas, and every label inside it, with no two overlapping. Until 2026-11 the galaxy opened at its layout's own size, which a phone showed only the middle third of, with category labels cut off at both edges; a 1366 × 650 window lost its top and bottom |
| | the galaxy is drawn again at its new size when the category row above it changes height | the galaxy being measured only when the window is resized or its tab is clicked. At 1920 × 1080 the row loses a line when the web font arrives, so until 2026-12 a `#galaxy` link could leave the galaxy drawn 35 px shorter than it was shown. Most clicks from its middle down then missed their node, and some opened another one. The test changes the row's height itself, and looks before the browser shows the frame, because resizing a canvas clears it |
| | a tap traces, a second tap opens, a tap on empty space clears | a phone losing the hover that explains the galaxy. The first tap must trace a node's connections and pin its tooltip without opening the drawer, the second must open it, and a tap on empty space must clear the choice. Until 2026-11 a tap opened the drawer at once |
| | the keyboard reaches every organization | the galaxy being mouse-only again. Its tree of organizations must hold one entry per category and one per entry in the data, Tab must reach it after ⌖, the arrow keys must open a category and move through it while the canvas shows the focus (`gxKbd`), and Enter must open the drawer, with focus back on the entry when it closes |
| | the search's results take the arrow keys and Enter | the galaxy search taking only a click again. The arrow keys must move through the results (`aria-activedescendant`, `aria-selected`) and Enter must pick one and lock its constellation |
| | the drawer's connections can be followed by keyboard | the drawer's "Connected to" entries going back to spans that take only a click, and focus going nowhere when a drawer reopened from inside itself is closed. Until 2026-11 it took the return point after the redraw had removed the button pressed, so focus fell to `<body>` |
| | a hidden category leaves the keyboard list | a category hidden with its button still taking Tab in the galaxy's tree, or Tab's place staying in it |
| | Ctrl + wheel zooms the galaxy by the distance scrolled, not by the number of events (Chromium only: the wheel goes through CDP) | a trackpad pinch zooming by how many events it sends again (#219). Until 2026-12, ten Ctrl + wheel events of −2 px zoomed the galaxy to 3.1×, while one −100 px mouse-wheel notch zooms it to 1.12× |
| `search.spec.js` | hyphens, plurals, and founders' words | the atlas's own spelling deciding what a founder finds again. "wet lab" must find LabCentral's "wet-lab", "women" must find January Ventures' "Woman-led", and a plural must match |
| | a need finds every entry that offers it | a search that doesn't read `offers`. "grant" missed 8 of the 17 entries offering grants until 2026-11. "gpu", "pilot", and "mentor" must each find every entry with that offer |
| | several words must all match | a short query turning into "any of these words". Each word may match anywhere in the entry |
| | a city finds every entry in it | a search that reads the address alone again. An address often names only a neighborhood or a campus, so until 2026-11 "Cambridge" missed the MIT-IBM lab and "Boston" the Kempner Institute. Each town that some address leaves out must find every entry in it, on its own and beside a need |
| | "statewide" finds every marked entry | the search going by the entry's own words alone. Until 2026-11 "statewide" found 2 of the 10 entries so marked. It, "state-wide", "across the state" and "anywhere in Massachusetts" must each find every marked entry, and beside a need every marked entry that offers it |
| | a region or a county finds every entry in its towns, by each of its names | a region going back to being words. Until 2027-01 "western massachusetts" found 2 of the 11 entries there, and "cape cod" a company whose name starts with "Code". Nothing from elsewhere may come with it, unless its own text names the region |
| | one word of a region's name doesn't bring in the region | "boston" finding everything in Greater Boston, or "south boston" the South Shore |
| | every town is in one county, and every region is made of real towns | a town left out of the counties in `index.html`, or a misspelled one: they must name the same towns as `scripts/towns.js`. Also a town dropped from a region, by a town and a count written out in the test for each region, so change those when you change a list. Skipped in a copy that empties the lists |
| | word starts, and short words whole | matching inside words. "robot" must find robotics, and "bu" must not match "built" |
| | a sentence finds the closest entries | a founder's sentence finding nothing, as every sentence did until 2026-11, or a list that doesn't say it is only the closest. The count must say so, the sort must read "Best match", and each card must show what it matched on |
| | no match, then Clear filters | a dead end. Clear filters must empty the search and bring every entry back |
| | words for what someone is doing | a word such as "find", "raise", or "firms" ruling entries out again. Until 2026-12 "find funding" showed one entry. Seven phrases, such as "find funding" and "vc firms", must each find exactly what the plain word does |
| | one word or two | "health care" and "healthcare" finding different entries, as they did until 2026-12, or "lab central" missing LabCentral. "mass ai hub" must still find the Massachusetts AI Hub first, though "mass" and "ai" also make MassAI's name |
| | a slip in a word | a one-letter slip finding nothing, as most did until 2026-12, or being corrected without the page saying so. "robtics" must find what "robotics" does and say "showing “robotics” for “robtics”". "police", "mental", "tumor", "inventors", "Acton", and "Bolton" are one slip from a word in the atlas, and "masks", "country", "store", "inland", and "spore" from a word in the name of a region or a county; all must be left alone |
| | a question keeps the word it is about | "startups in Boston" listing everything in Boston, or a long question coming down to the one or two entries that happen to say every word of it. "support for climate startups in Massachusetts" must find Greentown Labs, and when only a few match a long question the closest must follow, with the count saying so |
| | an organization's own name comes first | a change to the ranking that puts another entry above the one whose name was typed. It checks every entry's name on its own, and a full name and two short ones ("MLSC grants", "DIU") with and without another word |
| | the map's and the galaxy's boxes say what they searched for | the same slip corrected silently there, for a screen reader too, or the line that says so being picked as if it were a result |
| | the three boxes share the search | the map's or the galaxy's box going back to its own matching |
| | typed text stays out of the address | a founder's own sentence reaching a link, a server log, or an analytics beacon |
| `filters.spec.js` | a filter goes into the address, and a reload keeps it | filters that vanish on reload and can't be shared, as they did until 2026-11 |
| | a shared link sets every filter | a link losing a filter, or `?entry=` taking the filters with it when the drawer closes |
| | unknown values are ignored | a mistyped link breaking the page or setting a filter that doesn't exist |
| | the map shows what the Directory shows | the two views drifting apart. A need or a stage set in either must show in the other's controls, pins, and cards |
| | the Added list narrows the map and the Directory, and a link keeps it | the same for "Added": this month, or the last 3 or 6 months. Set above the map, it must leave the same organizations as pins and as cards, say how many in the map's note, go into the address (`?added=3`), survive a reload, and leave the address when set back to any time. The test works out the answer from the data and today's date, as the page does, and takes the shortest span that has anything in it; it skips if nothing was added in six months |
| | organizations here when the record began never count as added | the whole atlas wearing a filter. The first month in the data is when `added` began to be recorded, so its entries were on the map already (the What's new page reads it the same way). No span may count them, however far back it reaches |
| | a hidden category hides in both | the same for categories, which share one set too |
| | a need frames the pins it leaves | a filter leaving the Boston view looking empty when most of what it left is elsewhere. Clear filters must return to the chosen view and move the focus to the first filter |
| | a pin the filters hide can still be reached | a search or Show on map doing nothing because the pin is filtered out |
| | the headline figures open the Directory | a figure and its link disagreeing. Each link's set must be the count it shows |
| | on a phone, the map and the first card are on the first screen | the header filling a phone's first screen again (the map started 792 px down and the first card 1,428 px down, until 2026-11), or the sticky tabs going back to three rows |
| | the menu button has no gray box | the browser's default button background returning behind the white menu icon (1.15:1), on the atlas and on the events page, which lifts the header from it |
| | the hero's button | the hero promising an open application again. It said "Apply" while the residency page said applications had closed |
| `guard.spec.js` | WebKit's wording for a failed tile-host fetch is tolerated | the error guard failing a test over a blip on OpenFreeMap's server, which WebKit raises as an uncaught error in the page. It failed a WebKit test on 2026-11-09 and again on 2026-11-12, both times with nothing wrong in the atlas. The test throws that error in a page and passes only if the guard lets it through |
| | a tile-host request that fails is tolerated, however the engine reports it | the guard handling only an error made up for a test. The test aborts one request to the tile host and fetches it, so each engine reports the failure its own way: Chromium as a failed request, WebKit possibly as an error in the page as well. The test notes on the report whether WebKit raised one |
| | the error is recognized in the shape Playwright gives it | the guard reading the wrong part of the error again. Playwright cuts WebKit's text at the first colon, so the error's name is `Fetch API cannot load https` and its message only the rest of the address. A check of the message alone let the same failure through on 2026-11-15. The test builds the error that way and checks that it is recognized, and that a look-alike host, another host, and a real error that merely mentions the address in its stack are not |
| | the tolerance matches only that wording on that host | the exception swallowing a real error. The same wording for any other host, a look-alike host, other wordings for a failed fetch, the wording inside a longer message, and other errors must all still count |
| `nav.spec.js` | the tabs stay at the top of the window to the foot of every view, in five window sizes | the bar leaving one window down again. `html,body{height:100%}` made `<body>`, the bar's containing block, one window tall, so until 2026-11 the tabs were on screen for 0 to 5% of the Directory's length, and in an 844 × 390 window they never stuck at all. A tab must be what's really at its spot, so it can be clicked there |
| | in a short window, the tabs take one row | two rows taking over a quarter of a phone on its side: 107 px of 390, which left the map search's list short and no room for the map under the bar. Windows under 500 px tall take the phone's one row, and on a touch screen the bar and the map must fit the window. A taller window keeps the tabs' icons, so the rule can't spread |
| | a tab goes straight to the top of the page from the foot of any view | a tab going back to a glide. From the foot of the Directory, the page sat on the footer of the shorter Map for seconds behind the map's work before it set off. From the foot of the Map, scroll anchoring threw it to the foot of the Directory, and it glided up through all 14,000 px. `scrollY` must be 0 as the click returns, so this doesn't depend on how fast the machine is |
| | Shift + Tab up the Directory and the Journey never stops under the tabs | the keyboard's focus landing under the bar, which it did on up to 16 of 40 stops without `scroll-padding-top` |
| | the room kept for the tabs follows their height | a fixed number standing in for the bar's height, which depends on how it wraps: 66, 107, 115 or 50 px. The test wraps it by showing the shortlist's tab |
| | a headline figure opens the Directory right under the tabs, in four window sizes | the Directory's top going under the bar. A fixed `scroll-margin-top:64px` left the search box under a bar of two rows, by 21 to 29 px, until 2026-11 |
| | the tour keeps what it points at clear of its card | the room kept for the bar taking the middle of the window down, which moved what the tour points at into its card, by up to 50 px at 820 × 600 |
| | the what's-new banner scrolls away with the page | a sticky banner staying for the whole page behind the bar, and showing below it where it wraps |
| | the light theme's tabs keep their gold text readable over the dark footer band | the bar's ground going see-through again. At 90% its gold text read 3.9:1 over the footer band, which is under it at the foot of every view. The test works the ratio out from the page's own colors |
| `apply.spec.js` | an open application gets an Apply button | the apply link going missing, or 2 main buttons competing. Apply is the main button only while applications are open |
| | with no application page, the website stays the main button | an empty Apply button, or the drawer losing its main button |
| | every panel shows its Apply and website buttons without scrolling, on two phones and a laptop | the panel's main buttons sinking to its foot again. Until 2026-12 they were under the tags and the connections, and at 390 × 844 Apply was off the screen on 25 of the 26 panels that had it. The test opens every entry's panel: as it is on the smallest phone, and with a deadline and a note of the longest length allowed on the others, for a program that is open and for one that opens later |
| | a panel opens at its top, and saving from it leaves it where it was | a panel opening part-way down, past its buttons, because it kept the last one's scroll position; and ☆ Save, which redraws the panel, throwing its reader to the top |
| | Tab reaches Apply first, then the website, Save and Copy link | the keyboard's order drifting from the order on the screen |
| | a closed program says when to come back | a program between windows looking blank, or showing an Apply button for a form that's shut |
| | a program that opens later says when, and offers no Apply button yet | a window with its days known reading as open too early, or as closed. The line must give both days, the note and the link |
| | a program's opening day | an entry opening on the wrong day, or needing an edit to open at all. With the clock set, it must not be open the evening before in Boston, nor to a visitor in Tokyo that evening, and must be open just after midnight in Boston, also for a visitor in Honolulu where it is still the day before. A window that is over must show nothing |
| | a card says when a program opens, and the Open filter finds it only from that day | the filter promising applications nobody can send yet, or missing them once they open |
| | Compare says when a program opens | the Compare table and the entry disagreeing |
| | the validator refuses a window with no end | an entry that opens by itself and never closes, one that closes before it opens, or a day that doesn't exist reaching the page. The test runs `validate.js` on a copy of the data |
| | a funder's pitch page says it takes pitches | a cold pitch form reading like an open application, or losing its link |
| | a funder with a real application is open | an angel group's application being talked down to a pitch |
| | only a funder takes pitches | an accelerator's stray link appearing as a way to pitch |
| | the Open filter leaves out a funder that only takes pitches | the filter promising applications that don't exist |
| | Compare links a funder's pitch page | the Compare table and the entry disagreeing |
| | a deadline that has passed shows nothing | an expired date, or the note that described it, outliving the deadline |
| | a deadline's last day ends at midnight in Massachusetts | the page going by the UTC date again, which turns over at 7 PM in Boston (8 PM in summer): until 2026-11 a deadline stopped showing five hours before its day was out. With the clock set, a deadline must still show on its last evening in winter and in summer, and to a visitor in Tokyo, and must be gone after midnight in Boston, also for a visitor in Honolulu where it is still that day |
| | a funder's deadline that has passed doesn't turn into a pitch | an entry that needs updating claiming a way in |
| | Closing soon lists the nearest date first | the sort dropping dated deadlines below rolling ones, putting a program that hasn't opened above one that has, or leaving the address |
| `back.spec.js` | Back closes a panel, the shortlist, a checklist, Compare and Ask your own AI, and stays in the atlas | Back leaving the atlas from an open panel, as it did until 2026-12. Opening one must add exactly one step, Back must close it with the view and the filters as they were, and one more Back must leave |
| | ✕, Escape and the page beside a panel close it, and the next Back isn't wasted | a step staying behind with nothing open on it, so that Back seems to do nothing |
| | one Back brings the page back, however many organizations were opened from a panel | a step for each one, and a long walk out |
| | a panel opened from the shortlist takes over its step | a step taken out and another added in one click. The second would have no click behind it, and Chrome's Back button skips past a page that does that |
| | a panel opened the moment another closes stays open | the step back from the first one closing the second |
| | with Compare open over a panel, Escape closes Compare first and Back closes both | Escape closing the one underneath, or Back leaving one open |
| | on a phone, Compare's bar leaves the foot of a panel in reach | the bar, which stays at the foot of the window once an organization is picked, covering Show on map and Flag with no way to scroll them clear |
| | Forward opens it again, also after Compare was closed over a panel, or when a reload has reopened a shared shortlist; with nothing left to compare, it goes back to the page | Forward opening something else than Back closed, or landing on a step with nothing open |
| | from a link to a panel, a shortlist, a checklist or Ask, Back returns to the page with the link | the atlas holding on to someone who followed a link to it, or ✕ taking them out of it |
| | from a link to a panel, Back closes an organization opened from inside it, and saving adds no step | the same visitor leaving the atlas after they have started looking around |
| | after a reload, Back still closes the panel; a reload with the shortlist open leaves no wasted Back, and keeps the reader's place | the step and what is open on it coming apart in a reload; or the page stopping short of the reader's place, because leaving that step cut the browser's own scroll off |
| | a checklist that a reload has still to open again is called off by Back, before and after its file has loaded, by Escape, and by opening and closing a panel | the checklist coming up afterwards with no step of its own, so that the next Back leaves the atlas with it open |
| | a checklist from a link still comes after a panel was opened and closed | the same rule dropping the checklist that the visitor came for |
| | Back and ✕ leave the page where it is, before and after a reload, which keeps the reader's place | the browser scrolling the page to where it was when the panel opened, or, after a reload, gliding to an older place; or a reload starting from the top, if scrolling were never handed back to the browser |
| | Back, ✕, and Forward with nothing left to compare leave the page where it is when the browser has already moved it | the same move made in a jump, before the page hears of the step. Only Chromium does that, and only now and then, so the test does it, and runs only there |
| | Back doesn't return the page to where it was before a change of tab | the page being held at a place noted before a tab moved it to the top, when nothing has been drawn in between |
| | Show on map still shows the pin after Back and Forward, with and without a reload | the same scroll taking the page away from the map while it flies to the pin |
| | after a swipe back, the panel is gone at once | the panel sliding away a second time, after the phone's own animation. The test stands in for the swipe with the flag a browser sets for one; Safari on a real iPhone hasn't been checked |
| | tabs, filters and searches add no steps | Back walking through every letter typed into a search |
| `pathways.spec.js` | every pathway shows its steps in order | a pathway drifting from `data/pathways.yml`: a step out of order, a missing organization, an organization shown without its own reason, or one whose entry has a first move shown without it |
| | an organization in a step shows its first move under its reason | a pathway restating or dropping what the entry says to do. Two real entries get a known line and none, so writing a real one can't change the result |
| | a step lists its organizations by closing date, then by name | someone's place in a step becoming a judgment. Real entries get fixed statuses, so a deadline passing can't change the result |
| | a closed program says so in a step | a closed program reading like an open one, or like one with no information |
| | a funder that takes pitches says so in a step | a pathway hiding what the entry shows |
| | every pathway opens as a checklist, in the Journey's order | the checklist drifting from the pathway it came from: its title, lead, steps as headings, and organizations must be the Journey's, in the same order, for every pathway |
| | a checklist row says whether applications are open, and gives the first move | a checklist that names organizations and not what to do or by when. Real entries get known values, so a deadline passing can't change the result |
| | a step that points to the Directory is a row of the checklist | a step with no named organizations vanishing from the checklist. Its link must be the step's own |
| | Save all puts the checklist's organizations in the shortlist | opening a checklist saving something nobody asked for, or Save all swapping the checklist for a flat list |
| | a checklist's link names its pathway, opens over that pathway, and leaves the address when closed | a link that lists organizations and goes stale when the pathway changes, or an address that reopens a checklist someone closed. The share button must copy the pathway's page |
| | the button puts the checklist in the address | a reload losing the open checklist |
| | an unknown `?checklist=` | a stale or mistyped link opening an empty dialog, or staying in the address |
| | printed, a checklist keeps its steps, has a box beside each row, and says where it came from | the printout losing its headings or tick boxes, or a sheet of paper with no way back to the page |
| | a chosen pathway goes into the link | a shared pathway opening at the wrong one, or a link that keeps a pathway after a new stage is chosen or the Journey is left |
| | a link to a pathway opens at it, clear of the tabs, on four screens | the pathway someone came for being out of sight. The pathways start more than a screen down on a phone or a laptop, so until 2027-01 those showed the atlas's heading and not the pathway |
| | a link to a pathway is still at it once the fonts are in | the heading above getting shorter with its own font, which took the question under the tabs on a phone. It runs with the browser's scroll anchoring on and off, and is skipped when no font can be fetched |
| | once the fonts are in, the page leaves a reader who has moved on where they are | the same check pulling someone back up the page |
| | a link to a pathway leaves the page alone on a reload, on Back, and once the reader has scrolled | the page taking a reader away from where they were |
| | the Journey opens at its top when the link names no pathway, or one that's gone | every link to the Journey skipping its stages |
| | a link to a pathway that doesn't exist | a stale link breaking the Journey |
| | a pathway can be chosen by keyboard | the focus falling off the page when a pathway redraws |
| | an organization in a step opens its drawer | a step's organizations taking only a click, or closing the drawer losing the reader's place |
| | a step's Directory link lands on as many organizations as it says | the count on the link and the filtered list disagreeing |
| | an entry that doesn't exist never shows | an id reaching the page without resolving to an entry, in a copy of the atlas that removed one and skipped `validate.js`. A step left with nothing goes too |
| | the whole list still follows the pathways | the stage's full list going missing, or its count drifting from the data |
| | without `data/pathways.yml` | the Journey depending on the file. `deploy.yml` sends the page before `data/`, so a visitor can load a new page a moment before its file arrives |
| | the longest pathway fits a phone | a pathway forcing the page sideways at 390 px |
| `shortlist.spec.js` | `?list=` restores the shared list, and it survives | the d37a30c bug: opening an entry from a shared shortlist, closing it, or switching views rewrote the URL without `?list=`, so a reload or a forwarded link showed nothing. Also: viewing someone's list never writes it into your own saved stars |
| | a shortlist row carries the entry's first move | the printed checklist saying where an organization is and not what to do there. The line must show on screen and in print, and a row whose entry has none must show nothing |
| | a shortlist row says whether applications are open | a saved list that doesn't show what is open or what closes when. The words are the pathway card's, and a row says nothing where the atlas has no status |
| | a starred entry that has left the atlas | the header's star count saying one more than the list shows, after an organization someone starred is removed. Its star stays stored, in case the entry returns |
| | `?list=` of unknown ids | a stale list link breaking the page |
| `events.spec.js` | `/events/` loads and lists events | the events page breaking |
| | "→ on the atlas" link | the events page → atlas drawer hand-off |
| | the atlas names a host's event until three hours after it starts, as the events page does | the atlas showing an event that is over, as it did until Dec. 2026: for a day after the start its host's card said "event this week" and its panel "Hosting:", and the host's next event stayed hidden behind it. With the clock set, both pages read the same feed and must agree on what is still upcoming |
| | an event that runs past three hours stays on the events page and the atlas until it ends | a conference leaving both pages three hours into its first day, as it did until Dec. 2026, when the feed's end time was ignored. With the clock set at noon, events since Monday, since yesterday and since last night must stay listed under today, each with when it ends ("until Jan 14", "until midnight", "until 2:00 PM") in place of its start, and their hosts keep the card tag and the panel's "Hosting:" line; a five-hour event over a minute ago must be gone; an hour-long one over an hour ago keeps its three hours. At 12:30 AM, the conference and an event from 11 PM to 1 AM must move under the new day ("until 5:00 PM", "until 1:00 AM"), while one from 10 to 11:30 PM and one from 11 PM with no end keep their three hours under the day before, with their start times, and that day's heading must come first |
| | the events page lists every day it promises, with a link to each week | the page going back to the feed's first list, counted from Monday, so that a Sunday visitor saw four days. Also its last day being cut at the hour of the visit: with the clock set at noon, an event at 11 PM on the last day is listed and one after midnight waits. Weeks run Monday to Sunday in Boston: an event late on Sunday counts as this week's, one an hour later as next week's, and the counts add up to the events listed. A week's link must bring its day into view, also when its address is opened directly, where the browser looks for the day before the list is there. A single week gets no links |
| | the events page says where its list may fall short of the days it promises | the heading promising more days than the feed has: one from before Jan. 2027, with ten, one that missed a Monday refresh, or one that lost a source halfway. The page must name the last whole day, not the one on which a feed made at 7 AM runs out at 7 AM, must name none once that day has passed, and must say nothing when a refresh is only a few hours late |
| | a reload of the events page keeps the reader's place | the browser putting a reader back while the list is still loading and the page is short. After a week's link, a reload went to the end of the month on a phone and to the top on a laptop, and a reader who had gone back to the top was sent down to the week again. Also one visit's place moving another: a new visit whose feed failed, then reloaded, went to where the last one had ended |
| | late in the week, the atlas still names a host's event of the next seven days | an "event this week" tag missing late in the week, when those seven days run past the feed's `events` list and into `later` |
| | the weekly refresh keeps an event that is under way and leaves out one that is over | `scripts/fetch-events.js` keeping only events that had not started, as it did until Dec. 2026, so a conference under way on a Monday morning left every page when that week's feed shipped. The real script runs on a made-up Luma calendar with the clock set: a conference on its second day is kept, a half-hour talk that ended half an hour ago keeps its three hours, and a breakfast over for two hours is left out |
| | the weekly refresh keeps the later weeks apart, and reads Luma's feed to the end of them | the Monday Slack post counting events weeks away as being in the next days: `events` and `total` must stop where `window_days` says, with the rest in `later`, and `page_total` must be what the events page lists that morning. Also a busy month cut short: Luma gives its Boston feed in pages of about 22, and until Jan. 2027 the script stopped after 8. The real script runs on a made-up feed of one event every 12 hours, which takes 26 pages |
| | the weekly refresh tries a failed Luma page again, and says how far it got if that fails too | a month that loses its last weeks without a word. A page that fails twice and then answers must cost nothing. One that keeps failing, or a feed with more pages than the script reads, must lower `later_days` to the days read in full, down to 0, and leave `page_total` out. A plain refusal isn't asked again, and an answer that stalls halfway counts as a failure after 20 seconds: three such waits of five minutes each would outlast the job |
| | two events that link to their calendar's own page are both kept | Startup Boston's second event being dropped as a copy of its first. It gives its calendar's page as the link of every event it lists for someone else. Two copies of one event must still be one |
| | an event's host is an organization or left out, never "Personal" or a person | "Personal", Luma's name for a person's own calendar, shown as a host on the page and in the Slack post, as until Jan. 2027, or a person's name in its place. On the calendars the script follows, the host must be the calendar, or the organizer if it is an organization on the atlas, and the event must get its link to a host that is there. A web address must not be shown as the place. When an event is in Luma's Boston feeds and on a calendar the script follows, the copy from the Boston feeds must stay, because a calendar often gives no place, and it must take the other copy's host if it has none |
| | an event's place has its city, once | "100 Main St" with no city, as until Jan. 2027, or "The Langham, Boston, Boston, MA". In a place that starts with a number, a street named after a city doesn't count as naming it, and a web address isn't a place |
| | the days in `events-sources.json` reach the refresh and the page, and a slip in them is refused | a number of days typed in somewhere else. The page is rebuilt with other numbers and must show them, and a missing, misspelled or backwards pair must stop the script |
| | an AI Tinkerers event keeps its Boston time, in winter and in summer | an event listed too early. AI Tinkerers' text file gives Boston's clock time with no offset, and until Dec. 2026 `scripts/fetch-events.js` took every time in it for summer time, and a time with a bold label for 6:00 PM. An early copy would also sort first, replace the home page's right one and lose its end time. No wrong time is known to have been shown. It also catches an event in Cambridge shown in Boston: the site gives Boston as the city of every event, so the place has no city. The test runs the script on a made-up AI Tinkerers site, with the clock set, on a machine in another time zone |
| | without `events.json` | a missing feed leaving the page stuck on "Loading events…" |
| | events footer, no count | an organisation count coming back into the events footer. That page never loads the atlas data, so a count there could only go stale (it said "101 organizations" for months); `scripts/build-events-page.js` drops the clause, and the test fails if `#footCount` or an "N organizations" phrase reappears |
| | events footer, no curation date | the same for the curation month, which said "Curated June 2026" into October |
| | events footer, light theme | the footer band turning light with the page, which puts the white partner marks on a near-white ground (it did until 2026-11). The footer's ground, text and link colours must match the dark theme's |
| | faint text a step weaker than muted, dark and light theme | the page's two tiers of secondary text swapping places. `--faint` (the "refreshed" line, the sources line) is meant to read a step weaker than `--muted` (the standfirst, each event's time and details). #65 swapped them on 2026-10-30 and #69 put them back, and axe passed both ways, because both still cleared AA. Weaker means closer to the ground, darker on the dark page and lighter on the light one, so the test compares each tier's contrast with `--bg` in both themes, and keeps faint at 4.5:1 or more. With the dark `--faint` set back to #65's `#9ca3af`, only the dark-theme test fails (7.56:1 against muted's 7.37:1) |
| | events footer, Suggest an entry link | the link doing nothing. The footer is copied from `index.html`, where the link calls `suggestEntry()`, and this page has no such function, so a click only threw a `ReferenceError` (it did until 2026-11). `scripts/build-events-page.js` points it at the `suggest-entry.yml` form on `GH_REPO` instead, and the test fails on any other address or an `onclick` |
| | contribution links follow `GH_REPO` | a copy of this repository filing its issues on the one it was copied from. `scripts/build-events-page.js` takes the repository from `const GH_REPO` in `index.html`; until 2026-10-23 the page hardcoded `holzerjm/mass-ai-atlas` in three links. The test checks the wiring, not the value |
| | events footer's GitHub link follows `GH_REPO` | the same for the events page, which runs no atlas script, so `scripts/build-events-page.js` sets the link at build time. The test runs the generator on `index.html` with a different `GH_REPO` in a temporary folder and checks the footer it writes |
| `chrome.spec.js` | the atlas and the events page load nothing from the Tailwind CDN | the Play CDN coming back, with its console warning that it isn't meant for production. Until 2026-11 it built the site header's, menu's and footer's CSS in each visitor's browser. Those rules are now written out in `index.html` between the `TOA SITE CHROME CSS` markers, and `scripts/build-events-page.js` copies them. Each test in this file runs on both pages |
| | every class in the header, menu and footer has a rule | a class added to the chrome with nothing behind it. The test names each class with no rule; add its rule to that block, in Tailwind's order. A first attempt at writing the rules out left 54 of the page's 89 utility classes with none |
| | a laptop gets the nav, and a phone gets a menu that opens and closes | a rule losing its condition. Written as a plain rule, `lg:flex` showed the desktop nav on phones and `lg:hidden` hid the ☰ button, so the menu could never open; `group-hover:` is what grows a link's gold underline |
| | around 1024 px, where the nav comes in, the header's row holds its links and buttons | the site header making the page wider than the window. The nav comes in at 1024 px, an iPad on its side, and until 2026-11 its row was too narrow there: the logo, the 11 links, the LinkedIn icon and the theme button needed 998 px and the row had 960, so the theme button ended 6 px past the window's edge and the page scrolled sideways, in windows from 1024 to 1029 px wide. The links now sit 12 px apart from 1024 to 1099 px (`gap-3`) and 20 px apart from 1100 px (`min-[1100px]:gap-5`). The test loads each page at 1023, 1024, 1025 and 1100 px and checks that the nav still comes in at 1024 px, that the last button ends inside the row, and that the page is no wider than the window. It reads the row as well as the page because on the events page, whose text is narrower, the theme button ended 29 px past the row without reaching the window's edge. Headless Chromium draws no scrollbar. With the atlas's own 10 px scrollbar drawn, as a desktop browser draws it, the page was 16 px too wide at 1024 px, so the gaps leave room for a scrollbar of up to 17 px. The four widths are the ones the page's media queries see, which in Playwright's WebKit is 10 px less than the atlas's window (see the WebKit jobs under CI) |
| | the header follows the theme | the same for `dark:`. As a plain rule, `dark:text-gray-300` put light-gray nav text on the light theme's white header |
| `credits.spec.js` | one card per mapmaker | the credits page drifting from `data/credits.yml`: a missing card, a wrong handle link, a story that doesn't match, or a hand-typed count |
| | the timeline, oldest first | a milestone going missing or out of order |
| | a kind filter, and All | the filter hiding the wrong people, or All failing to bring everyone back |
| | no photo, real name, or LinkedIn link without consent | a card showing a GitHub photo, a real name, or a LinkedIn link that `data/credits.yml` doesn't opt in to with `photo: true`, `name`, or `linkedin`, or a LinkedIn link going to the wrong profile |
| | both footers link to the credits page | the events page's copy of the footer pointing one folder too deep. `scripts/build-events-page.js` rewrites that link |
| `ask.spec.js` | the Directory opens the dialog, and closing it puts the focus back | a dialog the keyboard can't leave, or one that loses the reader's place |
| | Tab stays inside the dialog | the keyboard walking the page behind it |
| | the prompt points at the file and carries the rules | a change dropping the rules that keep answers honest, such as "Don't answer from memory" |
| | what someone types goes into the prompt, and nowhere else | a founder's words reaching the address, storage, or the network |
| | a search already typed starts the situation | someone having to type their sentence twice |
| | the copy button copies the prompt as shown | the prompt copied differing from the prompt shown |
| | without clipboard access, the prompt shows selected | a browser that refuses the clipboard leaving the button dead |
| | `?ask=1` opens the dialog once | the dialog coming back on every reload |
| | a pathway offers it | the way in from the Journey going missing |
| | the dialog recommends attaching the data, offers a look at it, and states its limits | a founder left relying on a web tool that cuts or summarizes the file, or the privacy and accuracy notes going missing |
| | the dialog fits a phone | the dialog running off the screen at 390 px |
| | `atlas-ai.txt` lists every organization, A to Z | an entry missing, or the order depending on anything but the name |
| | it carries every pathway, with entries that exist | a pathway dropped, or a step naming something that isn't there |
| | it gives each pathway the link that opens it as a checklist | an assistant that starts from a pathway with no checklist link to hand over, or one that opens nothing because the page and the file disagree on its form |
| | it ends where it says it does | the last line or the count going missing, so an assistant couldn't tell it read only part |
| | it holds no instructions for an assistant | rules creeping into the file. They belong in the prompt a founder reads |
| | it shows the same application status as the page | the file and the page disagreeing about what's open |
| | it gives the day applications open while it is ahead, and not once it has come | a program that hasn't opened reading as open in someone's assistant. The file is read for weeks after the deploy that built it, so the line gives both days. The test builds it from a copy of the data |
| | it carries an entry's first move, and only where the entry has one | an assistant asked "what do I do first?" finding nothing and making it up, or a line appearing on an entry that has none. The file must also say how many entries have one |
| | it stays compact, under 250 KB | the file outgrowing what an assistant can take as an attachment. One web tool cut it when it was half that size, so the dialog recommends attaching it |
| | it says the town and who serves the whole state | an assistant holding only this file not knowing where a "Kendall Sq" address is, or that a state program serves founders far from its pin. A line must carry `town:` exactly when the address leaves the town out, and "serves all of Massachusetts" exactly on the marked entries |
| `health-report.spec.js` | a site that cuts the check off is one to open in a browser, and a dead one is still broken | the monthly report calling a working link broken. On Jan. 1, 2027 it listed 9 as broken, and all 9 worked: most of those sites had hung up because the check said it was Chrome 126. It must give its own name. The test makes the real connections, to a server of its own that hangs up and to one that has gone |
| | the Slack message names every link the report lists, each under its own heading | links missing from the message, which used to stop after 25 lines, or a blocked site listed as one that moved. Each section must also fit Slack's 3,000 characters, or Slack refuses the whole message |
| | a list too long for the Slack message says how many links it left out | a cut nobody can see |
| | a health report that is missing is said out loud, and the message needs no npm packages | a check that never finished reading as an all-clear, or no report at all in a month when `npm ci` failed |
| | the monthly health check posts that message, and cuts neither report itself | the workflow trimming the list again before the script sees it |
| | a report that Slack refuses is replaced by one line, and if that is refused too the run fails | a message that Slack refused, or never answered, counting as sent. The run would pass, the second chances on the 2nd and 3rd would skip, and the month would have no report. The test runs the workflow's own step, with a server of its own in Slack's place |
| `schedules.spec.js` | a cron minute field that ever fires at minute 0 is caught, however it is written | a schedule written as `0,17`, `*/15` or `*` slipping past the check below, which reads the minute field with this. `7/15` (minutes 7, 22, 37 and 52) must pass |
| | no workflow is scheduled at the start of an hour | a scheduled run GitHub drops: it says it may, when it is busy, above all at the start of an hour. Off the hour they still start hours late, sometimes the next day |
| | the monthly health check has second chances, and a gate that lets only one run post | a month with no report, or a late run that posts the report twice. On Dec. 2, 2026 one did: it was due the day before, and someone had run the check by hand in the meantime. The gate must read this workflow's own runs, leave its own run out, and go ahead when run by hand or when it can't tell |
| | the deploy also runs on the 1st, after the health check, so the KPI page moves to the new month | a month with no merge leaving the KPI page on last month's figures and forecast. The deploy must still run on a merge and by hand, skip a copy made from the template, build and upload `kpis/`, and post to Slack on a scheduled run only when it fails, saying it was the monthly run |
| `updates.spec.js` | every update, newest first | the page drifting from `data/updates.yml`, or a date out of order |
| | every Try it link lands inside the atlas | a `try` link pointing at something that isn't there. A pathway link must open that pathway, and a checklist link must open that checklist. A link to `e/` goes to a page the deploy builds, so the test builds those first. It opens each address once, with empty pictures and fonts in place of those on other sites: `page.goto` waits for them, so one that stalls used to hold the test until its time ran out. It leaves a page only once the page's own files have arrived, so that a missing one still fails the test |
| | a Try it link on the page opens what it says | the page building the wrong address from a `try` value |
| | new organizations by month, and where the record starts | the first month in `added` being counted as new. That month is when the field began, so 116 "new" organizations would be false |
| | a new organization's link opens its entry | a name on the page leading nowhere |
| | the atlas and the updates page point feed readers at the feed | a feed nobody can find: the `<link rel="alternate">` in both heads and the link on the page must name `updates/feed.xml` |
| | the feed is well-formed Atom, with an item for every update and every finished month | a feed a reader rejects. The browser's own XML parser reads the file built from the live data, so an unescaped `&` in a new line would fail here before it failed in someone's reader |
| | the updates show without the entries | one failed file blanking the page |
| | the page says so without the updates | a missing file leaving an empty page with no explanation |
| | the atlas loads as usual without the updates | the atlas depending on the file. `deploy.yml` sends the page before `data/` |
| | both footers link to the updates page | the events page's copy of the footer pointing one folder too deep |
| | the banner names the newest update, and shows once | a returning visitor seeing it on every visit, or not at all |
| | its link opens the updates page, and counts as reading it | the banner coming back after someone followed it |
| | a newer update beats last month's dismissal | a month saved before updates existed hiding a new one |
| | a shared shortlist link isn't interrupted | the banner covering what someone was sent to see |
| | a checklist link isn't interrupted either | the same, for a link to a pathway's checklist |
| | a first visit gets the tour | news about what changed reaching someone who hasn't seen any of it |
| | the tour mentions applying, and points at the pathways | the tour falling behind the page again. Its text is hand-written, so nothing else notices |
| | two presses on the tour's Next at once draw one step | a quick second press drawing two steps. The tour draws a step 180 ms after a press, and until 2026-11 a second press inside that time drew the skipped step first, with its title beside the next step's number, and left its target outlined until the next press. The page records the card each time it is drawn, because the second draw covers what the first one wrote |
| | closing the tour right after a press keeps it closed | a step asked for just before Skip or Esc drawing itself after the tour closed. Until 2026-11 that brought the card back reading "0 / 5", and Esc no longer closed it |
| | the tour without pathways | the Journey step pointing at nothing. It falls back to the stages |
| | the updates page fits a phone | a long name forcing the page sideways at 390 px |
| `kpis.spec.js` | the KPI page shows the run's figures in its four tiles | the page drifting from `kpis.json`. `kpis.json` is built at deploy and not in git, so the tests give the page a saved run, `tests/fixtures/kpis.json`, and read what they expect from that same file |
| | every chart draws every row of the run | a month end, a town, a need, a month of checks or a submission missing from its chart, or a chart with no text alternative for a screen reader |
| | the sentences say what the run says | a sentence quoting a figure the run doesn't hold |
| | the suggest link opens a new-entry issue in the repository the run names | a copy of the atlas sending suggestions to the repository it was copied from |
| | a run without git history or GitHub says so where each missing part would be, and draws the rest | an empty chart, or a dash with no reason, when the deploy couldn't read the history or GitHub |
| | a run on the weekly rota names the pace a week and a month, and says the share holds | the page still describing a monthly rota after the pace went weekly. The saved run predates it, so this test gives the page a copy with the weekly pace (`PER_WEEK` in `scripts/kpi.js`) |
| | no `kpis.json`: the page says the figures didn't load | empty tiles and charts with no word of why |
| | at 375 × 667 in both themes and at 1024 × 768, nothing runs off the side and no chart label covers another | a label cut off or printed over another. Text in a chart never wraps, so a narrow window is where it breaks: the review chart's time labels collided at 375 px until the page learned to leave one out |
| | each section wears one pair of The Open Accelerator's colors, in both themes | an off-palette color, or a section mixing pairs. Each section takes one bright and deep pair, the bright on the dark theme's Jet and the deep on the light theme's Putty |
| | both footers link to the KPI page | the events page's copy of the footer pointing one folder too deep. `scripts/build-events-page.js` rewrites that link |
| `atlas3d.spec.js` | 3D Lenses loads and puts every entry on the map | `atlas3d.html` breaking without anyone noticing: it is a page of its own, linked from the corner of the atlas map, and no other test loads it. Every entry must be either its own pin or a member of exactly one group, and the legend's three confidence rows must count every entry once |
| | an entry's card describes the atlas's record and links each signal to its line of data | the score being worded as a judgment of the organization again (the review of #79: it measures how complete the atlas's record is), and a signal's source link drifting off the entry. Every `entities.yml#L<n>` link on the card must land inside that entry's block |
| | a linked entry's card opens when the page is ready, without waiting for the terrain tiles | a link to an entry (`?entry=<id>`) waiting for the map's full load, which waits for every tile of the first view. Until Dec. 2026 it did, and a slow terrain tile held the card back past a test's 10 s wait in WebKit. The test holds the terrain tiles back for 20 s, and the card must still open |
| | an event the feed says an entry hosts shows as a fact | the events feed's `atlasId` being ignored, so an event an entry hosts is shown as an inferred name match |
| | an event that only names an entry shows as a guess and adds no points | a name match raising an entry's score as a hosted event does. The card must show the event, say it is a name match, and give it no points |
| | a shared pin counts against a record only when its own pin is approximate | two organizations at one address each losing 5 points for it, with a warning not to assume they are in one building, as they did until Dec. 2026. An exact pin must say nothing, whoever else is at the spot. An approximate pin that sits on others must still name them, say not to assume they are in one building, and lose 5 points |
| | a deadline's last day ends at midnight in Massachusetts | the page going by the UTC date again, as it did until Dec. 2026: from 7 PM in Boston (8 PM in summer) a card said a deadline had passed on its last evening, and took 10 points off. With the clock set to a winter and a summer evening in Boston, the same evening in Tokyo, and after midnight in Boston read in Honolulu, the day's deadline must be upcoming and the day before's passed |
| | an event's day on a card is the day in Boston | the card going by the visitor's own time zone again, as it did until Dec. 2026: an evening event in Boston showed a day late in Berlin or Tokyo, and the events page gave another day. Read in Boston, Tokyo and Honolulu, an event at 9 PM in winter, one at 11 PM in summer and one at 1 AM must each show the day it starts in Boston |
| | a card says when applications open until the day comes, then goes by the deadline | an opening day read as a deadline or as a doubt about the record. With the clock set to either side of midnight in Boston, a window with a closing day and one that stays open must each change that night |
| | a card lists and counts an event until three hours after it starts, as the events page does | the card going by the whole weekly feed again, as it did until Dec. 2026: events that were over stayed under "Upcoming events", and their host kept up to 10 points for them, until the next Monday's feed. With the clock set, the card and the events page read the same feed and must agree: one that started just under three hours ago shows on both, one just over on neither |
| | a card lists and counts an event until it ends, with the days it runs | a conference leaving the card, and its host losing the points for it, three hours into its first day, as it did until Dec. 2026. With the clock set, an event since Monday must stay listed and show "Jan 11 to Jan 14"; one from yesterday afternoon to midnight tonight must show "Jan 12 to Jan 13", since an end at midnight belongs to the day before; one from 10 PM to 1 AM keeps its one day; an hour-long event over an hour ago keeps its three hours; a five-hour event over a minute ago must be gone; and the host gets the most points, 10, for the four |
| | the stats count entries not re-checked for four months or more | the stats drifting from the map's fading and the card's "Not re-checked for months", as a row fixed to June 2026 would have |
| | the atlas map's link to 3D Lenses is clickable, at 1366 × 650 and 390 × 844 | the way to the page being lost or covered. It floats in the map's bottom-left corner because the nav's one row is full at laptop widths: as a sixth nav item it wrapped the nav onto a second row (61 px to 103 px) and moved everything under it. On a phone the map attribution wraps across the bottom edge, so the link sits above it |
| | an unknown `?entry=` id | a mistyped or retired id breaking the page |
| `share-pages.spec.js` | every organization has a page that names itself as the address to list, and never leaves by itself | search engines being told not to list them. Until 2026-12 each page sent everyone to the atlas at once and named `?entry=<id>` as its canonical address, and that page names the atlas's home. The deploy builds these pages, so the tests build them into a temporary folder and serve them at `e/` |
| | every organization's page shows what its panel shows, but for tags, places to meet, the month added and what goes by today's date | a field dropped from the page, or an offer's name changed in one place only |
| | an address names its town once, the title names it with the state, and an event's dates are left alone | "Harvard" standing alone, which reads as the university, a street called Boston Wharf Rd taken for the city, or a town landing after an event's dates |
| | no page repeats the panel's application line, which goes by today's date | a page saying applications are open after they closed, on an organization's page or a pathway's, or a pathway's step that says "the status shown here", which its page doesn't show. Every pathway page with an organization that may be taking applications must point to the checklist, which shows that. The pages are rebuilt only at a deploy. A date in an entry's own text does show, as it does in the panel, and needs an edit once it has passed |
| | every pathway has a page that names itself, with its steps in order and each organization's own words | a pathway's page drifting from `data/pathways.yml` or from the entries: a step or an organization missing or out of order, or a first move left out, a Directory link whose count or filters are wrong, or a link back that lands one folder off. Inside a step the organizations are in order of name |
| | an organization's page links to the pathways that list it, and to no others | a link left behind when an entry leaves a step |
| | a pathway's page opens the Founder Journey at it, its checklist, and the Directory it counts | a button that lands on the stage's first pathway, or a Directory link that opens a list of another length |
| | an organization's page stays put, and opens the atlas and its connections | a page that leaves before anyone can read it, or a button or link on it that goes nowhere |
| | a copied link goes to the organization's panel, and Back doesn't return to the page in between | Copy link losing its `#atlas`, which is all that tells a shared link from an address a search engine lists |
| | a checklist's copied link goes to the checklist, and Back doesn't return to the page in between | every checklist previewing under the atlas's own name again, as it did until 2027-01. The link is the pathway's page, and `#checklist` is what sends a reader on |
| | the list of every organization links to each one, and both footers link to the list | the list going back to being linked only from a `<noscript>`, as it was until 2026-12 |
| | the list of pathways links to each one, by stage, and both footers and the list of organizations link to it | the pathway pages having no way in. In the atlas a pathway opens from a button, which a search engine doesn't press |
| | the sitemap has every page once, and each names itself | a new page left out of the sitemap, or one whose canonical address is another page's |
| | every page names the same preview picture, and it is there at the size the tags give | one page keeping an old picture's name after the rest move to a new one, or a name with no file behind it. Until 2026-12 the picture was a 192 px icon on another site |
| | text from the data can't break out of a page | a quote or an ampersand in an entry or a pathway ending a tag's value early |
| | a copy of the atlas with no pathways gets no pages for them, and no link to them from the pages it has | `pathways.yml` set to `[]`, as the template allows, stopping the deploy or leaving dead links |
| | the validator keeps the address of the pathway pages free | an organization with the id `pathways`, whose page would be written over the list of pathways |
| | an organization's page, a pathway's page and the two lists pass axe and fit a phone, in both themes | the same faults the axe gate stops on the other pages |
| `deploy-filter.spec.js` | the deploy's path filter names every script that builds a file it uploads | a merge that changes only an exporter going green and deploying nothing, as #188 did: it changed `scripts/export-ai.js`, and the live `atlas-ai.txt` didn't change until the next deploy. The list covers the scripts the build steps run and the files they require |
| | the filter names no script the deploy doesn't build with | the list keeping a renamed or removed script, or a path that no longer exists |
| `deploy-cache.spec.js` | an entry with a new field reaches someone who has the last deploy's files, on the atlas and the 3D page | the page not loading after a deploy that adds a field. The server sends no caching rules for `data/`, and What's new refreshes `entities.yml` alone, so a browser could hold the old schema beside the new entries, and the old schema refuses a field it doesn't know. The test runs its own server, which sends the headers the live one does, and changes the files between two visits |
| `sync-to-site.spec.js` | the way to publish by hand (`scripts/sync-to-site.sh`), run on a copy of the repository: the folder it fills holds every file `deploy.yml` uploads and nothing else; it runs the same checks and builds; data that isn't valid, a file that isn't committed, or a folder inside the repository stops it before it copies anything | a fallback that is out of date on the day it is needed, as this one was until 2026-12-31: it left out the 3D page, the exports, the organization pages, the feed, and the credits, updates, events and KPI pages |
| `a11y.spec.js` | axe on each view | see below |
| | every allowlist entry is scoped | a `KNOWN_SERIOUS` entry with no `within`, which would tolerate its rule on every element of that page, including ones added later |
| | one banner, one main and one footer landmark, each told apart | the atlas page's landmarks going wrong again (#58). Until 2026-11 screen readers listed two contentinfo and two banner landmarks with nothing to tell them apart, and no main one, and its two `<nav>`s had no names. The views and the atlas's own footer now sit in `<main>`, so the TOA site footer is the page's one footer. The hero is a section named by the page's title, so the TOA site header is the one banner. Each `<nav>` has a name. axe rates the four rules moderate, which the gate reports without failing, so this test runs `landmark-no-duplicate-contentinfo`, `landmark-one-main`, `landmark-no-duplicate-banner` and `landmark-unique` on their own |
| | the events page's landmarks | the events page losing its main landmark again. Until 2026-11 its content was a `<div>`, so the page had no main landmark and its content sat outside every landmark. `scripts/build-events-page.js` now writes it as the page's `<main>`. The test runs `landmark-one-main`, `region`, `landmark-no-duplicate-banner`, `landmark-no-duplicate-contentinfo` and `landmark-unique` on the page with the events fixture |

### Rules every test gets for free

Every spec imports `test` from `tests/helpers/atlas.js`, which adds:

- **An error guard.** Any uncaught exception in the page fails the test. So does
  any failed request for a file this repo ships (same origin: `data/*.yml`,
  `map-style-dark.json`, `events/`). Failed *third-party* requests — map tiles,
  Google Fonts, the hot-linked TOA logo and favicon — are listed on the report
  but don't fail: they are outside this repo and CI's network makes them flaky.
  That tolerance doesn't hide a broken app: if a CDN *script* the page needs
  (Leaflet, MapLibre) fails to load, the app throws `L is not defined` and the
  first rule catches it.
  One uncaught error counts as a third-party failure too: WebKit's own wording
  for a failed fetch from the map's tile host, `Fetch API cannot load
  https://tiles.openfreemap.org/… due to access control checks.` Chromium only
  logs such a failure, but WebKit raises it in the page, and a blip on that
  server failed WebKit tests twice in a week (2026-11-09 and 2026-11-12). The
  guard matches that exact wording on that host only, so any other error still
  fails. It reads the first line of the error's stack, not only its message:
  Playwright cuts WebKit's text at the first colon, the one in `https:`, so the
  message holds just the rest of the address. A check of the message alone
  missed the same error on 2026-11-15.
- **A fixed events feed.** `events.json` is regenerated weekly and isn't in git,
  so every test gets a small feed dated relative to "now" instead (one event
  hosted by a real atlas entry, one not). A test can ask for
  `eventsFeed: "missing"` to get a 404.
- **No tour.** The first-visit tour starts 1.4 s after a plain page load and
  switches views, which would race other assertions, so it is marked as seen.
  `test.use({ firstVisit: true })` turns it back on. The what's-new banner is off the same way,
  because it arrives after load and moves the page down: `test.use({ newBanner: true })` turns it
  back on.

If a test fails because you changed that behaviour on purpose, change the test
in the same PR and say why in the commit message — the tests are the written
record of what shared links and counts promise.

Tests read the page's own globals by name (`DATA`, `markers`, `openDrawer`)
through `page.evaluate` — top-level `let`/`const` in `index.html`
are reachable that way, once `waitForApp(page)` has returned. `page.goto` alone
isn't enough: the app's script runs when its data has arrived, which can be later.
The Node side reads `data/*.yml` through the same shared loader the page uses
(`atlas-data.js`), exactly as `validate.js` does.

---

## The accessibility gate (axe)

`a11y.spec.js` runs [axe-core](https://github.com/dequelabs/axe-core) against
WCAG 2.0/2.1 A and AA rules on: the map, galaxy, journey and directory views,
an open entry drawer, a closed program's and a funder's drawer, the drawer of a program that
opens later, the drawer of an entry with a first move, Compare, a founder pathway with open and
closed programs, a pathway's checklist, a shared shortlist with a first move in it, the
first-visit tour card, the what's-new banner, the Ask your own AI dialog, the events page,
the credits page, the updates page and the KPI page, each in both the dark and the light theme; and the galaxy's keyboard
list and search with a category open and results showing, in the dark theme.

**Each scan waits for CSS transitions to end.** A scan that lands inside one measures
colours nobody is shown. A link to another view (`#galaxy`, `#journey`, `#directory`) takes
`.active` off the Map tab as the page loads: its background is dark at once, and its text
fades from black to grey over 180 ms, so part-way through it fails `color-contrast`. A fixed
300 ms pause outlasted the fade only while the browser kept drawing, and a transition moves
with the frames. In CI, WebKit's first test is the galaxy scan, on a cold start that draws
few frames, and it failed its first try on 8 runs of 9 on 2026-11-15 with that one node,
`button[data-view="map"]`. Chromium did the same under load, which this page put down to
GPU contention for a month. Slowing the tab's fade to 3 s makes the old scan fail the same
way on any machine, in the galaxy, journey and directory views. If a scan now times out with
"CSS transitions still running", the message lists them: something on the page is
transitioning without end.

The gate was set from what the pristine baseline (main @ 76cf38e) actually
produced:

- **Critical → always fails.** Critical issues can never be allowlisted.
- **Serious → fails unless allowlisted** in `KNOWN_SERIOUS` at the top of the
  file.
- **Moderate / minor → reported, not failed.** They appear as annotations on the
  test in the HTML report.

### The allowlist

Each `KNOWN_SERIOUS` entry names the axe rule, the one scan it is tolerated in,
the elements it is tolerated in (`within`: CSS selectors — a flagged node must
be, or sit inside, one of them), the date, and why. There are no rule-wide
entries (a test fails if one is added): the same rule anywhere else on that page
still fails, so a new colour-only link can't hide behind a known one. Region
selectors rather than axe's own `nth-child` selectors keep an unrelated edit
from breaking the gate.

**The allowlist has been empty since 2026-11-02.** The baseline had three entries,
all since fixed and removed: the events page's faint meta text (`color-contrast`)
and its colour-only links (`link-in-text-block`), both in October 2026, and the
first-visit tour's "1 / 5" step counter (`color-contrast`), in November 2026.

To **fix one**: fix the page, run `npx playwright test tests/a11y.spec.js`, and
the report shows "allowlist entry unused" naming each selector that no longer
has a flagged node — delete that selector, and the entry once none are left. A
partial fix shows up the same way. To **add one**: only for a serious issue you
have decided to ship with, scoped to the elements it affects, with a reason
someone else can act on. Never add a critical one; fix it instead.

### Found on the baseline

The first run against main @ 76cf38e failed on two real bugs, both fixed in
`index.html` in the same change that added the suite:

- **Critical, Directory view: `select-name`.** The founder-stage and sort
  `<select>`s had no accessible name, so a screen reader announced them as
  unlabelled combo boxes. Fixed with `aria-label`s.
- **`?entry=x#directory` opened nothing.** On load, switching to the `#view`
  ran `updateURL()`, which (no drawer open yet) deleted `?entry=` before it was
  read. `updateURL()` itself writes exactly that URL whenever a drawer is open
  in a non-map view, so any link copied from the address bar there was broken.
  Fixed by reading `?entry=` first.

**Light theme on atlas views: gated since 2026-11.** Until then the map, galaxy,
journey and directory views, the entry drawer and the shared shortlist were scanned in
the dark theme only. In the light theme each view failed 21 to 34 times:

- category colours used as text on white: the Directory's category chips and the
  Journey's group headings now use the category's ink, which darkens in light mode;
- the site footer's grey (Tailwind's gray-500, 4.08:1) on its dark band;
- the atlas footer's links, told apart from its text by colour alone, now underlined;
- the Directory's "Apply by" tags (4.43:1) and the shortlist's URLs (3.8:1).

The two footer faults were there in the dark theme as well. There the footer band has no
background of its own, so axe could not measure its contrast and reported nothing.
On the 2026-09-30 baseline the light theme had 19 serious `color-contrast` nodes on the
map and 207 in the Directory, before the category ink and other fixes in between.

The tour card's light scan came with its step-counter fix: the colour first proposed for
the counter passed in the dark theme and failed, at 2.61:1, in the light one.

---

## Script tests (`test/`)

`scripts/kpi.js`, the KPI summary the monthly health check posts, and `scripts/towns.js`,
the list of towns it counts by, have tests that need no browser and no network. Node's
built-in runner runs them in a few seconds:

```sh
node --test test/kpi.test.js test/build-kpis.test.js
node --test test/precheck.test.js
node --test test/feed.test.js test/digest.test.js
node --test test/slack-posts.test.js
```

Most of them hand small made-up inputs to the functions the script exports: the split by
town, the entries marked statewide and the ring around Boston City Hall, the freshness count and its forecast, re-checks
read from snapshots of the data, the review counts, and both renderings. One checks
`scripts/today.js`, the date in Massachusetts that a deadline is counted by, and that both pages
name the same time zone. A few check the
list itself and the validator's rule about a town: 351 names, a neighborhood refused, a
misspelling answered with the name that was meant. The rest run the script
itself: with GitHub left out, with no `gh` and no git at all, and from a saved result.
Those assert only what is true of any valid atlas, in a full clone or a shallow one, so
an edit to `data/` cannot fail them. In CI they run in the `validate` job, which makes
them part of the one required check.

`scripts/precheck.js`, the pre-check, has tests too. It takes its network from the caller, so these hand
it a fake one: what changed in a pull request, each of the five checks and when it runs (a change to a
tag alone has nothing for a machine), a network that doesn't answer (always a note, never a warning), an
address that isn't a plain public https page (never fetched), the Census Bureau's "1 Broadway" that is
really 1 Broadway Ct, a Boston address in a neighborhood with its own postal name (Charlestown, Allston,
South Boston) looked up there before Boston, where an answer outside the neighborhood's ZIP codes
doesn't count, the report's escaping (a pull request's words can't add a column, raw HTML or a log
command), and the script itself, run on a copy of the repository, which exits 0 whatever it meets.

`scripts/feed.js` and `scripts/digest.js`, the What's new feed and the monthly digest, have tests on
made-up data: the month the record starts left out, a month's organizations listed only once it is over,
ids that stay the same so a reader never sees an item twice, links that stay inside the atlas, escaping in
the feed and in Slack, the 30-day window for opening days and deadlines with both ends counted, a long month cut in Slack
with a count of what it left out, and the command line.

`test/slack-posts.test.js` runs the workflow steps that post to Slack, with a server of its own in Slack's
place that accepts, refuses or never answers: a deploy, a failed deploy, the server check, the KPIs and the
digest. A refused or unanswered message must be replaced by one line with a link to the run. If that is
refused too, the step must fail and the run's page must say so, without failing the run, so Slack can't
break a deploy. The two alerts must go out even when the checkout failed or the full message can't be made.
Every step that holds a Slack webhook is listed by name, so a new one that posts with plain `curl` fails the
test. It also runs the weekly events job's own check that refuses a refresh with all of Luma down, and its post,
whose days and counts must come from the file together, with no month's count when a source fell short. It needs
bash, curl, git and jq. GitHub's machines have them; Playwright's image has no jq, which is why this isn't
with the browser tests. The health report's own post is tested in `health-report.spec.js`.

---

## CI (`.github/workflows/validate.yml` and `e2e.yml`)

Two workflows run on every pull request, and **neither is path-filtered**. That is
deliberate: a path-filtered required status check never reports on a PR outside its
paths, and would block that PR forever. On pushes to `main`, **Validate atlas data** is
limited to `data/**`, `scripts/**`, `atlas-data.js`, `package.json`,
`package-lock.json`, `index.html` and `events/**`; **Browser tests** has no path filter
there either.

| Workflow | Job | What it does |
|---|---|---|
| Validate atlas data | `validate` | `node scripts/validate.js`; then `node scripts/lint-copy.js`, which fails if user-visible copy in `index.html`, `events/index.html`, `README.md` or `HACKATHON.md` hand-types an organisation count or a curation month; then `node scripts/build-events-page.js`, failing if the rebuilt `events/index.html` differs from the committed one (run that script and commit what it writes) or the generator can no longer run; then `node scripts/loader-version.js`, failing if the version in `index.html`'s or `atlas3d.html`'s `atlas-data.js?v=` no longer matches the file (run it with `--write` and commit the pages it updates); then `node --test test/kpi.test.js test/build-kpis.test.js`, the [script tests](#script-tests-test), `node --test test/precheck.test.js`, `node --test test/feed.test.js test/digest.test.js` and `node --test test/slack-posts.test.js`; then `node scripts/stale.js` as a freshness report, which is informational and never fails the build |
| Validate atlas data | `pre-check (advice only)` | On a pull request: `node scripts/precheck.js` on the entries it changes. It answers 5 of the 8 questions in MAINTAINING.md's checklist (the website, the pin, the town, a duplicate, the date), reads public websites and the Census Bureau's geocoder, and writes to the job summary. A warning also marks its line in `data/entities.yml`. `continue-on-error`, with a limit of 8 minutes, so it can't fail a build or hold up `validate` |
| Browser tests | `e2e (1 of 2)`, `e2e (2 of 2)`, `webkit, report only (1 of 2)`, `webkit, report only (2 of 2)` | Four jobs at once: each browser runs half the suite per job with `npm run test:e2e -- --shard=N/2`, with `ATLAS_BROWSER` set to `chromium` or `webkit`, inside Playwright's image (`mcr.microsoft.com/playwright`, both browsers and their system libraries built in, its tag kept equal to `@playwright/test`'s version); on failure each uploads `playwright-report/` as **playwright-report-1** or **-2**, or **playwright-report-webkit-1** or **-2**, kept 7 days |

**Only `validate` is a required status check** on `main`. Browser tests runs and reports
but gates nothing, on purpose — the comment at the top of `e2e.yml` says why, and what to
change to promote it.

**The WebKit jobs report only.** They run the same tests in WebKit, the engine Safari is
built on, at the same 1280x720 and 1x pixels as Chromium. Leave them out of the required
checks even if the Chromium ones are promoted: this is Playwright's own WebKit build on
Linux, not Safari, so a failure only there is a lead to check in a real Safari. The
first WebKit runs (2026-11-08) found nothing wrong with the atlas, and five test details
came out of them. A sixth, the last below, came with the header's row check on 2026-11-16:

- The copy-button test grants only `clipboard-read` in WebKit, which lets a click write to
  the clipboard and has no `clipboard-write` permission.
- The error guard also ignores WebKit's wording for a request cancelled by navigation.
- The popup check hit-tests only inside the visual viewport. In a phone-sized window,
  Playwright's WebKit paints the page's 10 px scrollbar over the window's right edge, where
  an iPhone shows only an overlay, and `elementFromPoint` finds nothing under it. A popup
  part that leaves the window still fails.
- The site menu's check measures to the same visible edge. With the atlas's 10 px scrollbar
  inside a 390 px window, WebKit's closed menu sits at 380, still out of sight. The events
  page has no custom scrollbar, so its menu sits at 390 in both browsers.
- The search-popup test measures every popup with Leaflet's 200 ms fade turned off. WebKit
  on CI was still removing the faded ones when the test went on, and its locator matched
  them all.
- The header's row check sizes its windows by what the page's media queries see. Playwright's
  WebKit takes the atlas's 10 px scrollbar off the window's width before its media queries
  read it, so the site nav comes in at a 1034 px window there, not at 1024. The test asks
  the page which width its queries match and opens each window that much wider. On the
  events page, which has no custom scrollbar, both browsers see the window's own width.

**Each Browser tests job has 25 minutes.** Each runs half the tests in one browser, about
5 minutes' worth in Chromium and 6 to 9 in WebKit, and Playwright's image already holds
both browsers, so no setup step installs them.
Until 2026-11 one did, and on some runners it took 8 to 10 minutes. A job that hits the
limit is cancelled, which is neither a pass nor a failure: count the `✓` lines in its log
to see how far it got, and add one browser's two counts for its whole suite.

CI retries a failed test twice (`retries: CI ? 2 : 0`). Locally it does not, so a flake
stays visible while you work.

A pull request from outside the TOA team lands with both workflows in `action_required`, and
so does every push to it after that (until 2026-12-07, only a contributor's first pull request
waited). The workflows don't run until a maintainer presses *Approve and run workflows* on the
PR's Checks tab, so "no checks reported" on such a PR is not a red build.
[MAINTAINING.md](../MAINTAINING.md#approving-its-checks) says what to look at before
approving.

To read a CI failure: open the run → Artifacts → download
**playwright-report** → unzip → `npx playwright show-report <folder>`. `trace:
"retain-on-failure"` puts a trace inside the report for each failed test, so it replays
step by step.

---

## The post-deploy check (`npm run verify:live`)

`rsync` exiting 0 only proves the origin server accepted the files. It doesn't
prove visitors get them: the files could land in the wrong directory, or a TOA
site deploy could be racing this one (the 2026-08-31 overwrite in
`PROJECT_STATE.md`).

`tests/deploy/verify-live.js` checks the live site, but only when you run it:
no workflow calls it. `deploy.yml` validates `data/` and builds the generated
files before it uploads anything, and never looks at the live site afterwards,
so a green deploy run, and the Slack message it sends, prove only that the
upload succeeded, not that visitors get the new files. Once a deploy run has
finished, run the check by hand (read-only GETs):

```sh
npm run verify:live                               # compares against this checkout
node tests/deploy/verify-live.js --timeout 20 data/entities.yml
```

A checkout of `main` should report `OK`; a branch with unmerged changes to the
files it compares will (correctly) report a mismatch. The script:

1. hashes (sha256) this checkout's `index.html`, `atlas-data.js`, the data and
   schema files in `data/`, `events/index.html`, `credits/index.html`, `updates/index.html` and
   `map-style-dark.json`
   (`DEFAULT_FILES` at the top of the script), or only the files you name;
2. fetches each from `https://the-open-accelerator.com/ecosystem/` through
   Cloudflare's proxy, with a cache-busting query
   (`?deploy-check=local-<attempt>-<time>`) and `no-cache` headers. The unique
   query means Cloudflare always asks the origin, so this checks what the
   origin serves, never an edge-cached copy (see "What it doesn't cover").
   `--base <url>` checks a different deployment instead, such as a copy's
   own site;
3. compares hashes, retrying the files that don't match yet with backoff
   (waits of 5, 10, 15, 20, 30, 40, 60 s — 3 minutes in all, within a 210 s
   budget that also counts the fetches);
4. prints one line per file and exits 1 unless every file matched. A file that
   doesn't match ends as either **mismatched** — the live site answered with
   other bytes, or 404/410 — or **could not check** — a network error,
   timeout, Cloudflare challenge, or 403/429/5xx, which says nothing either way
   about what visitors get.

**Cloudflare rewrites the HTML.** Its *Email Address Obfuscation* feature
replaces every `mailto:` link in the pages it serves with an encoded
`/cdn-cgi/l/email-protection#…` link and injects a decoder script. On
2026-09-30 the live `index.html` differed from `main` by exactly that and
nothing else, so a plain hash comparison would fail every time. The script
reverses that exact rewrite before hashing (the encoding is a one-byte XOR key);
any other difference still fails. If Cloudflare's features change and the
check starts failing on every run, look at a `diff` between the live file and
the local one before suspecting the deploy.

**One deploy at a time.** `deploy.yml` has a `concurrency` group,
`deploy-atlas`, so a deploy run that starts while another is in progress waits
for it instead of uploading alongside it, and a newer run never cancels one
that is running. GitHub keeps one waiting run per group, so a newer run
replaces a waiting one. That loses no change, since the newer run deploys a
later `main`, but the replaced push's commits are missing from the Slack
summary. The monthly scheduled run posts no summary at all, so a push it
replaces goes live without one. A deploy run normally takes about 20 seconds, and `timeout-minutes: 15`
stops one whose upload hangs, so it cannot hold the group, and every deploy
behind it, for GitHub's default limit of six hours.

**What it doesn't cover:**

- It checks only when someone runs it. A deploy that did not land, or a later
  overwrite (a TOA site deploy an hour afterwards), goes unnoticed until someone
  does. A step at the end of `deploy.yml` would catch the first, and a scheduled
  run of `npm run verify:live` against `main` would catch the second.
- `atlas.json`, `atlas.csv`, `atlas-ai.txt`, `sitemap.xml` and the pages under `/e/` are
  deployed but not compared.
- Edge-cached copies. The cache-busting query bypasses Cloudflare's cache on
  purpose, so the check sees the origin. On 2026-09-30 none of the plain URLs
  (`/ecosystem/`, `index.html`, `data/entities.yml`, `events/`, `map-style-dark.json`)
  was edge-cached (`cf-cache-status: DYNAMIC`), so visitors get the origin's
  copy too. If a Cloudflare cache rule ever starts caching them, a stale edge
  copy would go unnoticed here; purge the cache after deploys in that case.
  `atlas-data.js` is cached already: on 2026-11-02 Cloudflare served it from its
  edge (`cf-cache-status: HIT`, `Cache-Control: max-age=14400`), while every
  other file the check compares was `DYNAMIC`. Those are Cloudflare's zone
  defaults, about 2 hours at the edge and 4 in browsers, and the check, which
  bypasses the cache, would not see a stale copy. So `index.html` loads the
  loader as `atlas-data.js?v=<version>`, a short hash of the file that
  `scripts/loader-version.js` keeps current and CI checks. Cloudflare keys its
  cache on the query string, so a changed loader is a new address that neither
  Cloudflare nor a browser has cached. The plain `atlas-data.js` address can
  still be stale at the edge, but the page no longer requests it. This relies
  on the upload order: `deploy.yml` copies `atlas-data.js` and `index.html` in
  one `rsync` command, which sorts its file list, so the loader lands first.
  Uploading `index.html` first, in a command of its own, would let a visitor in
  the gap make Cloudflare cache the old loader under the new address.
