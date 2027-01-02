/* How many days ahead the events reach, from `days` in events-sources.json: the one place to change it.
   After a change to `page`, run node scripts/build-events-page.js and commit the page it writes. */
const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "..", "events-sources.json");
const { slack, page } = JSON.parse(fs.readFileSync(FILE, "utf8")).days || {};
for (const [name, n] of Object.entries({ slack, page }))
  if (!Number.isInteger(n) || n < 1 || n > 90) throw new Error(`events-sources.json: days.${name} must be a whole number from 1 to 90, not ${JSON.stringify(n)}`);
if (page < slack) throw new Error(`events-sources.json: days.page (${page}) can't be less than days.slack (${slack}), because the Slack post sends people to the page for the full list`);

module.exports = {
  SLACK_DAYS: slack,      // the feed's `events` list: the Monday Slack post, and the 3D page
  PAGE_DAYS: page,        // the events page, counted from the moment someone opens it
  // What the weekly refresh asks for: 7 days more, so the page is still full just before the next
  // refresh, and one more, because a refresh at 7 AM sees only the morning of its last day.
  FETCH_DAYS: page + 8,
};
