/* "Ask your own AI": the dialog that writes a prompt for someone's own assistant, and
   atlas-ai.txt, the file that prompt points at. See docs/testing.md. */
const { test, expect, ROOT, ATLAS, DATA, byId, runOnCopy, waitForApp } = require("./helpers/atlas");
const fs = require("fs");
const os = require("os");
const path = require("path");
const yaml = require("js-yaml");
const { execFileSync } = require("child_process");

const dialog = page => page.locator("#askModal");
const openFromDirectory = async page => {
  await page.goto("./#directory");
  await waitForApp(page);
  await page.locator("#askOpen").click();
  await expect(dialog(page)).toBeVisible();
};
const prompt = page => page.locator("#askPrompt").textContent();

test("the Directory opens the dialog, and closing it puts the focus back", async ({ page }) => {
  await page.goto("./#directory");
  await waitForApp(page);
  await page.locator("#askOpen").focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expect(page.locator("#askSituation")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator("#askOpen")).toBeFocused();
});

test("Tab stays inside the dialog", async ({ page }) => {
  await openFromDirectory(page);
  for(let i = 0; i < 12; i++){
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement.closest("#askModal"))).toBe(true);
  }
});

test("the prompt points at the file, carries the rules, and says what day it is", async ({ page, baseURL }) => {
  await openFromDirectory(page);
  const text = await prompt(page);
  expect(text).toContain(new URL("atlas-ai.txt", baseURL).href);
  expect(text).toContain("Recommend only organizations in the file");
  expect(text).toContain("Don't answer from memory");
  expect(text).toContain("End of file");
  expect(text).toContain("If I attached a copy, read that instead");
  expect(text).toContain("If you can only get part of it, or a summary, tell me and ask me to attach it");
  expect(text).toContain("don't favor an organization because of who sponsors or runs the atlas");
  expect(text).toContain(`Today is ${new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}.`);
  expect(text).toContain("My situation: [Describe your stage");
});

test("what someone types goes into the prompt, and nowhere else", async ({ page }) => {
  const sent = [];
  page.on("request", r => sent.push(r.url() + " " + (r.postData() || "")));
  await openFromDirectory(page);
  const words = "stealth radiology triage pilot in Worcester";
  await page.locator("#askSituation").fill(words);
  expect(await prompt(page)).toContain(`My situation: ${words}`);
  await page.keyboard.press("Escape");
  expect(page.url()).not.toContain("radiology");
  expect(sent.join(" ")).not.toContain("radiology");
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain("radiology");
});

test("a search already typed in the Directory starts the situation", async ({ page }) => {
  await page.goto("./#directory");
  await waitForApp(page);
  await page.locator("#dirSearch").fill("we need gpu time for a robotics startup");
  // The search redraws the cards 220 ms after typing stops, and that redraw lengthens the count
  // and shows "Clear filters" in the button's row, which moves the button about 300 px right.
  // A click aimed before then lands on the count's text, and the dialog never opens.
  await expect(page.locator(".dir-count-row .filter-clear")).toBeVisible();
  await page.locator("#askOpen").click();
  await expect(page.locator("#askSituation")).toHaveValue("we need gpu time for a robotics startup");
  expect(await prompt(page)).toContain("My situation: we need gpu time for a robotics startup");
});

test("the copy button copies the prompt as shown", async ({ page, context, baseURL, browserName }) => {
  // Reading the prompt back needs "clipboard-read". Chromium also needs "clipboard-write";
  // WebKit lets a click write without it, and Playwright's WebKit rejects that permission.
  const permissions = browserName === "webkit" ? ["clipboard-read"] : ["clipboard-read", "clipboard-write"];
  await context.grantPermissions(permissions, { origin: new URL(baseURL).origin });
  await openFromDirectory(page);
  await page.locator("#askSituation").fill("two of us in Worcester");
  await page.locator("#askCopy").click();
  await expect(page.locator("#askCopy")).toHaveText("✓ Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await prompt(page));
  await expect(page.locator("#askCopy")).toHaveText("Copy the prompt", { timeout: 4000 });
});

test("without clipboard access, the prompt shows selected, ready to copy by hand", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) } });
  });
  await openFromDirectory(page);
  await page.locator("#askCopy").click();
  await expect(page.locator("#askRules")).toHaveAttribute("open", "");
  await expect(page.locator("#askCopy")).toContainText("Ctrl+C");
  expect(await page.evaluate(() => getSelection().toString())).toContain("Help me find what I need");
});

test("?ask=1 opens the dialog once, and closing it drops that from the address", async ({ page }) => {
  await page.goto("./?ask=1#directory");
  await waitForApp(page);
  await expect(dialog(page)).toBeVisible();
  await page.locator("#askModal .sl-x").click();
  await expect(dialog(page)).toBeHidden();
  await expect(page).not.toHaveURL(/ask=1/);
});

test("a pathway offers it to someone it doesn't fit", async ({ page }) => {
  await page.goto("./#journey");
  await waitForApp(page);
  await page.locator(".pw-note a").click();
  await expect(dialog(page)).toBeVisible();
});

test("the dialog recommends attaching the data, offers a look at it, and states its limits", async ({ page }) => {
  await openFromDirectory(page);
  await expect(dialog(page)).toContainText("For the fullest answer, attach the data file");
  await expect(dialog(page)).toContainText("What you type stays in this browser until you paste it");
  await expect(dialog(page)).toContainText("Answers come from your assistant, not the atlas");
  await expect(page.locator('#askModal a.btn[download][href="atlas-ai.txt"]')).toHaveText("Download the data");
  await expect(page.locator('#askModal a[target="_blank"][href="atlas-ai.txt"]')).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the dialog fits the screen", async ({ page }) => {
    await openFromDirectory(page);
    const box = await page.locator("#askModal .modal-card").boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // the card scrolls, so something too wide would hide inside it instead of moving the page
    expect(await page.locator("#askModal .modal-card").evaluate(c => c.scrollWidth <= c.clientWidth)).toBe(true);
  });
});

// The generated file. It isn't in git, so build it here from the data under test.
test.describe("atlas-ai.txt", () => {
  let text;
  const PATHWAYS = yaml.load(fs.readFileSync(path.join(ROOT, "data", "pathways.yml"), "utf8"), { schema: yaml.CORE_SCHEMA }) || [];
  test.beforeAll(() => {
    const out = path.join(os.tmpdir(), `atlas-ai-${process.pid}.txt`);
    execFileSync("node", [path.join(ROOT, "scripts", "export-ai.js"), out], { stdio: "ignore" });
    text = fs.readFileSync(out, "utf8");
    fs.unlinkSync(out);
  });

  test("lists every organization once, A to Z, with its id and verified month", () => {
    const heads = [...text.matchAll(/^### (.+) \[([a-z0-9-]+)\]$/gm)].map(m => m[2]);
    expect(heads.length).toBe(DATA.length);
    expect(heads).toEqual([...DATA].sort((a, b) => a.name.localeCompare(b.name)).map(d => d.id));
    for(const d of DATA) if(d.lastVerified) expect(text).toContain(`verified ${d.lastVerified}`);
  });

  test("carries every pathway, with entries that exist", () => {
    for(const p of PATHWAYS){
      expect(text).toContain(p.title);
      expect(text).toContain(p.lead);
    }
    for(const m of text.matchAll(/Organizations: ([a-z0-9, -]+)\./g))
      for(const id of m[1].split(", ")) expect(byId[id], id).toBeTruthy();
  });

  // A pathway's checklist is a page of its own, so the file hands out its link. The page makes that
  // link itself (checklistUrl), so the two must agree on the form, and the link must name a pathway.
  test("gives each pathway the link that opens it as a checklist, as the page makes it", async ({ page }) => {
    await page.goto("./");
    await waitForApp(page);
    const made = await page.evaluate(() => checklistUrl("some-pathway"));
    const form = made.slice(made.indexOf("?"));
    expect(form).toBe("?checklist=some-pathway#journey");
    const site = text.match(/^Source: (\S+) \(/m)[1];   // the file's own address, which a copy of the atlas changes
    for(const p of PATHWAYS)
      expect(text, p.id).toContain(`\nChecklist: ${site}${form.replace("some-pathway", p.id)}\n`);
    expect(text.match(/^Checklist: /gm)).toHaveLength(PATHWAYS.length);
    const head = text.slice(0, text.indexOf("## Pathways"));
    expect(head).toContain('"Checklist:" under a pathway is the link that opens it on the atlas as a list');
  });

  test("says how many it holds, and ends where it says it does", () => {
    expect(text).toContain(`${DATA.length} organizations and ${PATHWAYS.length} pathways`);
    expect(text.trimEnd().endsWith("\nEnd of file")).toBe(true);
    expect(text).toContain('The last line of this file is "End of file"');
  });

  // The rules belong in the prompt the founder reads, so the file has to stay data.
  test("holds no instructions for an assistant", () => {
    const head = text.slice(0, text.indexOf("## Pathways"));
    expect(head).not.toMatch(/\b(you must|you should|ignore|assistant|instructions?|recommend|always|never)\b/i);
  });

  test("shows the same application status as the page", () => {
    const today = require(path.join(ROOT, "scripts", "today"))();   // the date in Massachusetts, as the page and the file take it
    const block = id => text.split(/^### /m).find(b => b.includes(`[${id}]`));
    const rolling = DATA.find(d => d.applyBy === "rolling" && !(d.applyFrom > today));
    expect(block(rolling.id)).toContain("Applications: open, rolling");
    const closed = DATA.find(d => !d.applyBy && d.applyNote);
    expect(block(closed.id)).toContain(`Applications: closed (${closed.applyNote})`);
    const dated = DATA.find(d => d.applyBy && d.applyBy !== "rolling" && d.applyBy >= today && !(d.applyFrom > today));
    if(dated) expect(block(dated.id)).toContain(`Applications: apply by ${dated.applyBy}`);
    const pitch = DATA.find(d => ["vc", "angel"].includes(d.cat) && d.applyUrl && !d.applyBy && !d.applyNote);
    if(pitch) expect(block(pitch.id)).toContain(`Applications: takes pitches. Pitch at ${pitch.applyUrl}`);
    const none = DATA.find(d => !d.applyBy && !d.applyNote && !d.applyUrl);
    expect(block(none.id)).not.toContain("Applications:");
  });

  // The file is built at a deploy and read for weeks, so a window that opens later gives both its
  // days. No real entry may have one on a given day, so this builds the file from a changed copy.
  test("gives the day applications open while it is ahead, and not once it has come", () => {
    const [a, b, c] = DATA.filter(d => d.cat === "accel").map(d => d.id);
    const out = path.join(os.tmpdir(), `atlas-ai-opens-${process.pid}.txt`);
    const { status, out: said } = runOnCopy("export-ai.js", {
      [a]: ["applyFrom: '2099-01-04'", "applyBy: '2099-01-14'", "applyNote: Spring cohort", "applyUrl: https://example.org/apply"],
      [b]: ["applyFrom: '2099-01-04'", "applyBy: rolling"],
      [c]: ["applyFrom: '2020-01-04'", "applyBy: '2099-01-14'"],
    }, [out]);
    expect(status, said).toBe(0);
    const made = fs.readFileSync(out, "utf8");
    fs.unlinkSync(out);
    const line = id => made.split(/^### /m).find(x => x.includes(`[${id}]`)).split("\n").find(l => l.startsWith("Applications: "));
    expect(line(a)).toBe("Applications: opens 2099-01-04, apply by 2099-01-14 (Spring cohort). Apply at https://example.org/apply");
    expect(line(b)).toBe("Applications: opens 2099-01-04, then rolling.");
    expect(line(c)).toBe("Applications: apply by 2099-01-14.");
    expect(made.slice(0, made.indexOf("## Pathways"))).toContain('"opens" gives the day applications start');
  });

  // Someone's assistant has only this file. An address often names a neighborhood, a campus or no
  // fixed place, and a pin says nothing about whom an organization serves, so both go on the line.
  test("says which town an entry is in when its address doesn't, and which entries serve the whole state", () => {
    const line = d => text.split(/^### /m).find(b => b.includes(`[${d.id}]`)).split("\n")[1];
    const named = d => d.loc.toLowerCase().includes(d.town.toLowerCase());
    for(const d of DATA){
      if(named(d)) expect(line(d), d.id).not.toContain(" · town: ");
      else expect(line(d), d.id).toContain(` · town: ${d.town} · `);
      if(d.statewide) expect(line(d), d.id).toContain(" · serves all of Massachusetts");
      else expect(line(d), d.id).not.toContain("serves all of Massachusetts");
    }
    expect(DATA.some(d => !named(d)) && DATA.some(d => d.statewide), "the data has neither case, so this test proves nothing").toBe(true);
    const head = text.slice(0, text.indexOf("## Pathways"));
    expect(head).toContain('"town:" gives the city or town');
    expect(head).toContain('"serves all of Massachusetts" marks');
  });

  // "What do I do first?" is what someone asks an assistant next, and an assistant with no answer
  // in the file makes one up. The line is the organization's own way in, so the file carries it
  // where an entry has one, says nothing where it has none, and says how many have one.
  test("carries an entry's first move, and only where the entry has one", () => {
    const block = d => text.split(/^### /m).find(b => b.includes(`[${d.id}]`));
    for(const d of DATA){
      if(d.firstMove) expect(block(d), d.id).toContain(`\nFirst move: ${d.firstMove}\n`);
      else expect(block(d), d.id).not.toContain("First move:");
    }
    const head = text.slice(0, text.indexOf("## Pathways"));
    expect(head).toContain(`"First move:" is the first thing a founder does to get in`);
    expect(head).toContain(`${DATA.filter(d => d.firstMove).length} of the ${DATA.length} have one so far`);
  });

  // About 65,000 tokens, which an assistant can still take as an attachment with room to answer.
  // The limit was 200 KB until 2026-12, at 238 organizations. Entries added since 2026-10 average
  // about 1,150 bytes, so this holds to about 290. Raising it is a decision: MAINTAINING.md, "Ask
  // your own AI", has the reasons.
  test("stays compact", () => {
    expect(Buffer.byteLength(text)).toBeLessThan(250 * 1024);
  });
});
