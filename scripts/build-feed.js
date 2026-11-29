#!/usr/bin/env node
/* Writes updates/feed.xml: What's new as an Atom feed, so a feed reader can follow the atlas.
 * The deploy runs this and uploads it with the rest of updates/; the file is gitignored, like
 * atlas.json. The items come from scripts/feed.js: each line of data/updates.yml, and each
 * finished month's new organizations.
 *
 * Usage: node scripts/build-feed.js [outfile]      (default updates/feed.xml; "-" prints it)
 */
const fs = require("fs");
const path = require("path");
const { loadData, loadUpdates } = require("./load-data");
const today = require("./today");
const { items, atom } = require("./feed");

const { CATS, DATA } = loadData();
const list = items({ updates: loadUpdates() || [], entries: DATA, cats: CATS, today: today() });
const out = atom(list);

const arg = process.argv[2] || path.join(__dirname, "..", "updates", "feed.xml");
if (arg === "-") process.stdout.write(out);
else {
  fs.writeFileSync(arg, out);
  const joined = list.filter(it => it.kind === "joined").length;
  console.log(`Wrote ${list.length} items (${list.length - joined} updates, ${joined} months of new organizations) -> ${path.relative(process.cwd(), arg)}`);
}
