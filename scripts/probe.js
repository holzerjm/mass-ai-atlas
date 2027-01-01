/* One URL's health, the way the monthly link check reads it: ok, moved, blocked, broken, or an
 * error to retry. Used by scripts/linkcheck.js (every entry, monthly) and scripts/precheck.js (the
 * entries a pull request changes). Says what it is, and reads only the start of the page.
 *
 *   const { probe } = require("./probe");   await probe("https://example.org")
 *     -> { cls: "ok" | "moved" | "blocked" | "broken" | "error", note }
 *
 * Classifications:
 *   moved    2xx but the final URL is on a different domain
 *   blocked  403/429/503, or a host that refuses bots: needs a HUMAN look
 *   broken   404/410/other 4xx-5xx, or a parked domain (a for-sale or expired page served with a 200)
 *   error    a network error or a timeout; linkcheck.js retries it once, and then says whether it
 *            counts as broken or as one to open in a browser
 */
// Its own name, and no claim to be a browser. Until 2027 it said it was Chrome 126, and some sites
// turned that away: on Jan. 1, 2027 five hung up on it and a sixth answered HTTP 520, so 7 working
// links were reported as broken. With this name 6 of the 7 open, and the seventh asks for a
// browser. Tried side by side that day, 293 of the atlas's 310 links read as healthy with this name
// and 284 with the other.
const UA = "mass-ai-atlas-linkcheck/1.0";
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

// Hosts that have answered automated requests with something other than 403/429/503,
// so the status says nothing about the entry's URL. metacareers.com answered HTTP 400
// to every path, its own root and a nonsense path included, while this check said it was
// Chrome 126; in a real browser it loads fine. On Jan. 1, 2027 it opened with the name
// above, tried from one computer and not yet from GitHub. Drop it from here once a monthly
// run opens it too: while it is listed, a page that is really gone reads as blocked.
// Hosts that refuse automated requests outright — each verified by hand in a real
// browser, so a 403 or a dropped connection from them says nothing about the link.
// Listed so the monthly report does not cry wolf on entries we just checked.
const BOT_WALLED = new Set(["metacareers.com", "meta.com",
  "mitre.org", "analog.com", "evolv.com"]);

// A domain that no longer belongs to the organization still answers 200 on its own
// host, so status and redirects alone call it healthy. These are the page shapes that
// give one away, matched against the raw page before any script runs. The first is
// why this exists: www.aimlconference.com became GoDaddy's for-sale lander, a one-line
// script redirect to /lander, and was reported healthy every month from the day its
// entry was added until a sweep in a real browser found it for sale.
const PARKED = [
  [/window\.location\.href\s*=\s*["']\/lander["']/, "redirects to a for-sale lander"],
  [/<title>[^<]*\b(?:is for sale|domain (?:name )?(?:is )?for sale|buy this domain)\b/i, "for-sale page"],
  [/<title>[^<]*\b(?:website expired|domain (?:has )?expired|this site has expired)\b/i, "expired site"],
];

// The start of a page is enough to recognize a parked one (that lander is 114 bytes),
// and downloading every homepage in full each month would be a waste.
async function pageStart(res, limit = 65536) {
  if (!res.body) return "";
  const reader = res.body.getReader(), dec = new TextDecoder();
  let text = "";
  try {
    while (text.length < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      text += dec.decode(value, { stream: true });
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return text;
}

async function probe(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(url, { redirect: "follow", signal: ctl.signal,
      headers: { "User-Agent": UA, "Accept": "text/html,*/*" } });
    if ([403, 429, 503].includes(res.status)) return { cls: "blocked", note: `HTTP ${res.status}` };
    if (!res.ok && BOT_WALLED.has(host(url)))
      return { cls: "blocked", note: `HTTP ${res.status} — host refuses all bots` };
    if (!res.ok) return { cls: "broken", note: `HTTP ${res.status}` };
    if (host(res.url) && host(res.url) !== host(url)) return { cls: "moved", note: `now at ${res.url}` };
    // A body we could not read says nothing either way, so it stays ok rather than broken.
    const page = await pageStart(res).catch(() => "");
    const parked = PARKED.find(([re]) => re.test(page));
    if (parked) return { cls: "broken", note: `parked domain — ${parked[1]}` };
    return { cls: "ok" };
  } catch (e) {
    // Some bot walls drop the connection instead of answering 403, so the
    // allowance has to apply here too or the host still reports as broken.
    if (BOT_WALLED.has(host(url)))
      return { cls: "blocked", note: "connection refused — host refuses all bots" };
    return { cls: "error", note: e.name === "AbortError" ? "timeout" : (e.cause?.code || e.message) };
  } finally {
    clearTimeout(timer);   // only now: the 15s budget covers reading the page as well
  }
}

module.exports = { probe, host, UA };
