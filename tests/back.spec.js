/* The browser's Back button (see docs/testing.md). Until 2026-12 nothing that opens over the page was
   a step in the browser's history, so Back, which is how a phone gets out of a panel, left the
   atlas. Each test comes from another page, so leaving the atlas shows: Back lands on the credits. */
const { test, expect, DATA, waitForApp } = require("./helpers/atlas");

const [a, b] = DATA.filter(d => d.cat === "accel").map(d => d.id);
const linked = DATA.find(d => (d.links || []).some(id => DATA.some(o => o.id === id)));
const CHECKLIST = "spark-new-here";

const arrive = async (page, path = "#directory") => {
  await page.goto("./credits/");
  await page.goto("./" + path);
  await waitForApp(page);
};
// What is open over the page, by id: the panel, or one of the dialogs. Null when it's the page alone.
const isOpen = page => page.evaluate(() => { const el = openDialogEl(); return el && el.id; });
const steps = page => page.evaluate(() => history.length);
const param = (page, name) => new URL(page.url()).searchParams.get(name);
// Playwright's WebKit on Linux doesn't bring a page back to its place after a reload; Safari does.
const reloadKeepsPlace = async page => {
  const other = await page.context().newPage();
  await other.setViewportSize({ width: 390, height: 844 });
  await arrive(other, "");
  await other.evaluate(() => { scrollTo({ top: 150, behavior: "instant" }); return new Promise(r => requestAnimationFrame(() => setTimeout(r, 200))); });
  await other.reload();
  await waitForApp(other);
  await other.waitForTimeout(1000);
  const y = await other.evaluate(() => scrollY);
  await other.close();
  return Math.abs(y - 150) < 5;
};
const expectLeft = page => expect(page).toHaveURL(/\/credits\/$/);

// Everything that opens over the page, opened from the page.
const OPENERS = {
  "an organization's panel": ["drawer", page => page.evaluate(id => openDrawer(id), a)],
  "the shortlist": ["shortlistModal", page => page.evaluate(id => { toggleStar(id); openShortlist(); }, a)],
  "a checklist": ["shortlistModal", async page => {
    await page.waitForFunction(() => PATHWAYS.length > 0);
    await page.evaluate(id => openChecklist(id), CHECKLIST);
  }],
  "Compare": ["compareModal", page => page.evaluate(ids => { ids.forEach(toggleCompare); openCompare(); }, [a, b])],
  "Ask your own AI": ["askModal", page => page.evaluate(() => openAsk())],
};

for(const [what, [id, open]] of Object.entries(OPENERS)){
  test(`Back closes ${what} and stays in the atlas`, async ({ page }) => {
    await arrive(page, "?need=compute#directory");
    const before = await steps(page);
    await open(page);
    await expect.poll(() => isOpen(page)).toBe(id);
    expect(await steps(page), "it is one step").toBe(before + 1);
    await page.goBack();
    await expect.poll(() => isOpen(page)).toBeNull();
    await expect(page).toHaveURL(/\/\?need=compute#directory$/);   // the page is as it was
    await expect(page.locator("#view-directory")).toBeVisible();
    await page.goBack();
    await expectLeft(page);
  });

  // Closing it any other way goes back off the step too, or the next Back would do nothing.
  test(`Escape closes ${what}, and the next Back isn't wasted`, async ({ page }) => {
    await arrive(page);
    await open(page);
    await expect.poll(() => isOpen(page)).toBe(id);
    await page.keyboard.press("Escape");
    await expect.poll(() => isOpen(page)).toBeNull();
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    await page.goBack();
    await expectLeft(page);
  });
}

for(const [how, close] of [
  ["the ✕", page => page.locator("#drClose").click()],
  ["the page beside it", page => page.mouse.click(40, 400)],
])
  test(`${how} closes a panel, and the next Back isn't wasted`, async ({ page }) => {
    await arrive(page);
    await page.locator(".card-open").first().click();
    await expect.poll(() => isOpen(page)).toBe("drawer");
    await close(page);
    await expect.poll(() => isOpen(page)).toBeNull();
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    expect(param(page, "entry")).toBeNull();
    await expect(page.locator(".card-open").first()).toBeFocused();
    await page.goBack();
    await expectLeft(page);
  });

test("one Back brings the page back, however many organizations were opened from a panel", async ({ page }) => {
  await arrive(page);
  const before = await steps(page);
  await page.evaluate(id => openDrawer(id), linked.id);
  for(let i = 0; i < 3; i++){
    const was = await page.locator("#drName").textContent();
    await page.locator("#drBody button.chip").first().click();
    await expect(page.locator("#drName")).not.toHaveText(was);
  }
  expect(await steps(page)).toBe(before + 1);
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  expect(param(page, "entry")).toBeNull();
  await page.goBack();
  await expectLeft(page);
});

// A row closes the list and opens a panel in the same click, so the panel uses the step that is
// there. Going back for the one and adding a step for the other would leave the second to be added
// with no click behind it, and Chrome's Back button skips past a page that does that.
test("a panel opened from the shortlist takes over its step", async ({ page }) => {
  await arrive(page);
  const before = await steps(page);
  await OPENERS["the shortlist"][1](page);
  await page.evaluate(() => { window.moves = 0; addEventListener("popstate", () => window.moves++); });
  await page.locator("#slBody .sl-row a").first().click();
  await expect.poll(() => isOpen(page)).toBe("drawer");
  await page.waitForTimeout(300);   // long enough for a step back to land, if there were one
  expect(await page.evaluate(() => window.moves), "nothing moved through the history").toBe(0);
  expect(await steps(page)).toBe(before + 1);
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await expect(page).toHaveURL(/#directory$/);
  await page.goBack();
  await expectLeft(page);
});

test("a panel opened the moment another closes stays open, and Back closes it", async ({ page }) => {
  await arrive(page);
  await page.evaluate(id => openDrawer(id), a);
  // the step back is still on its way when the second one opens
  await page.evaluate(id => { closeDrawer(); return Promise.resolve().then(() => { openDrawer(id); }); }, b);
  await expect.poll(() => page.evaluate(() => steppingBack)).toBeNull();
  expect(await isOpen(page)).toBe("drawer");
  expect(param(page, "entry")).toBe(b);
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await expect(page).toHaveURL(/#directory$/);
});

// Compare's bar shows over an open panel, so both can be up. Escape takes them one at a time.
test("with Compare open over a panel, Escape closes Compare first and Back closes both", async ({ page }) => {
  await arrive(page);
  const open = () => page.locator("#cmpBarGo").click();
  await page.evaluate(ids => { ids.forEach(toggleCompare); openDrawer(ids[0]); }, [a, b]);
  await open();
  await expect.poll(() => isOpen(page)).toBe("compareModal");
  await page.keyboard.press("Escape");
  await expect.poll(() => isOpen(page)).toBe("drawer");
  await open();
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await page.goBack();
  await expectLeft(page);
});

// Compare's bar covered the foot of a phone's panel, where Flag is, and it couldn't scroll clear.
test("on a phone, Compare's bar leaves the foot of a panel in reach", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await arrive(page);
  await page.evaluate(([a, b]) => { toggleCompare(a); openDrawer(b); document.getElementById("drBody").scrollTop = 1e6; }, [a, b]);
  const [bar, flag] = [page.locator("#cmpBar"), page.locator("#drBody button", { hasText: "Flag" })];
  await expect(bar).toBeVisible();
  await expect.poll(async () => {
    const [top, foot] = [(await bar.boundingBox()).y, await flag.boundingBox()];
    return foot.y + foot.height <= top;
  }).toBe(true);
});

test("Forward opens a panel again after Compare was closed over it", async ({ page }) => {
  await arrive(page);
  await page.evaluate(ids => { ids.forEach(toggleCompare); openDrawer(ids[0]); openCompare(); }, [a, b]);
  await page.keyboard.press("Escape");
  await expect.poll(() => isOpen(page)).toBe("drawer");
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await page.goForward();
  await expect.poll(() => isOpen(page)).toBe("drawer");
  expect(param(page, "entry")).toBe(a);
});

// The list from the link is open again after the reload, with no step of its own.
test("Forward opens a panel again when a reload has reopened the shared shortlist", async ({ page }) => {
  await arrive(page, `?list=${a},${b}`);
  await expect.poll(() => isOpen(page)).toBe("shortlistModal");
  await page.locator("#slBody .sl-row a").first().click();
  await expect.poll(() => isOpen(page)).toBe("drawer");
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await page.reload();
  await waitForApp(page);
  await expect.poll(() => isOpen(page)).toBe("shortlistModal");
  await page.goForward();
  await expect.poll(() => isOpen(page)).toBe("drawer");
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await page.goBack();
  await expectLeft(page);
});

test("Forward opens it again", async ({ page }) => {
  await arrive(page);
  await page.evaluate(id => openDrawer(id), a);
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await page.goForward();
  await expect.poll(() => isOpen(page)).toBe("drawer");
  expect(param(page, "entry")).toBe(a);
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
});

test("Forward to a comparison with nothing left to compare goes back to the page", async ({ page }) => {
  await arrive(page);
  await OPENERS["Compare"][1](page);
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await page.evaluate(id => toggleCompare(id), a);
  await page.evaluate(() => history.forward());
  await expect.poll(() => page.evaluate(() => steppingBack || !!history.state)).toBe(false);
  expect(await isOpen(page)).toBeNull();
  await page.goBack();
  await expectLeft(page);
});

// What a link opens is the page someone came to, not a step inside the atlas.
for(const [what, path, id] of [
  ["a panel", `?entry=${a}`, "drawer"],
  ["a shared shortlist", `?list=${a},${b}`, "shortlistModal"],
  ["a checklist", `?checklist=${CHECKLIST}#journey`, "shortlistModal"],
  ["Ask your own AI", "?ask=1#journey", "askModal"],
])
  test(`from a link to ${what}, Back returns to the page with the link, before and after closing it`, async ({ page }) => {
    for(const closeFirst of [false, true]){
      await arrive(page, path);
      await expect.poll(() => isOpen(page)).toBe(id);
      if(closeFirst){
        await page.keyboard.press("Escape");
        await expect.poll(() => isOpen(page)).toBeNull();
      }
      await page.goBack();
      await expectLeft(page);
    }
  });

test("from a link to a panel, Back closes an organization opened from inside it, and saving adds no step", async ({ page }) => {
  await arrive(page, `?entry=${linked.id}`);
  const before = await steps(page);
  await page.locator("#drBody button", { hasText: "Save" }).click();
  await expect(page.locator("#drBody button", { hasText: "Saved" })).toBeVisible();
  expect(await steps(page)).toBe(before);
  await page.locator("#drBody button.chip").first().click();
  await expect(page.locator("#drName")).not.toHaveText(linked.name);
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await expect.poll(() => param(page, "entry")).toBeNull();
  await page.goBack();
  await expectLeft(page);
});

test("after a reload, Back still closes the panel", async ({ page }) => {
  await arrive(page);
  await page.evaluate(id => openDrawer(id), a);
  await page.reload();
  await waitForApp(page);
  await expect.poll(() => isOpen(page)).toBe("drawer");
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  await page.goBack();
  await expectLeft(page);
});

// A reload opens the checklist again half a second after its file has loaded. Leaving the step
// before that would bring the checklist up with none, and the next Back would leave the atlas.
for(const [how, loaded, leave] of [
  ["Back before its file has loaded", false, page => page.goBack()],
  ["Back in the half second after its file has loaded", true, page => page.evaluate(() => history.back())],
  ["Escape", false, page => page.keyboard.press("Escape")],
  ["opening and closing a panel", false, async page => { await page.evaluate(id => openDrawer(id), a); await page.locator("#drClose").click(); }],
]) test(`a checklist that a reload has still to open again is called off by ${how}`, async ({ page }) => {
  await arrive(page, "#journey");
  await OPENERS["a checklist"][1](page);
  await expect(page).toHaveURL(/checklist=/);
  let serve; const held = new Promise(r => { serve = r; });
  await page.route("**/data/pathways.yml", async route => { await held; await route.continue(); });
  await page.reload();
  await waitForApp(page);
  const loading = page.waitForFunction(() => PATHWAYS.length > 0, null, { polling: 20 });
  if(loaded){ serve(); await loading; }
  await leave(page);
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  serve();
  await loading;
  await page.waitForTimeout(800);   // past the half second
  expect(await isOpen(page)).toBeNull();
  expect(param(page, "checklist")).toBeNull();
  await page.goBack();
  await expectLeft(page);
});

// That checklist was the step's. One that a link asked for is the page's own.
test("a checklist from a link still comes after a panel was opened and closed", async ({ page }) => {
  let serve; const held = new Promise(r => { serve = r; });
  await page.route("**/data/pathways.yml", async route => { await held; await route.continue(); });
  await arrive(page, `?checklist=${CHECKLIST}#journey`);
  await page.evaluate(id => openDrawer(id), a);
  await page.locator("#drClose").click();
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  serve();
  await expect.poll(() => isOpen(page)).toBe("shortlistModal");
  await page.goBack();
  await expectLeft(page);
});

// The address doesn't name the shortlist, so a reload closes it. Its step has to go with it, and
// it goes while the browser is still bringing the reader's place back.
test("a reload with the shortlist open leaves no wasted Back, and keeps the reader's place", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await arrive(page, "");
  await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
  await OPENERS["the shortlist"][1](page);
  await page.reload();
  await waitForApp(page);
  if(await reloadKeepsPlace(page))
    await expect.poll(async () => Math.abs(await page.evaluate(() => scrollY) - 300)).toBeLessThan(5);
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  expect(await isOpen(page)).toBeNull();
  await page.goBack();
  await expectLeft(page);
});

// A step back makes a browser scroll the page to where it was when it left that step. After a
// reload, Chromium goes to an older place too, whatever it is asked, in a glide.
for(const [how, close] of [["Back", page => page.goBack()], ["the ✕", page => page.locator("#drClose").click()]])
  test(`${how} leaves the page where it is, before and after a reload, which keeps the reader's place`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await arrive(page, "");
    const y = () => page.evaluate(() => Math.round(scrollY));
    const to = top => page.evaluate(top => scrollTo({ top, behavior: "instant" }), top);
    await to(100);
    await page.evaluate(id => openDrawer(id), a);
    await to(300);   // the page behind a panel can be scrolled with the wheel
    const was = await y();
    expect(was).toBeGreaterThan(200);
    await close(page);
    await expect.poll(() => isOpen(page)).toBeNull();
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    await page.waitForTimeout(200);   // a browser's own scroll comes after the step
    expect(await y()).toBe(was);
    await to(200);
    await page.reload();
    await waitForApp(page);
    if(await reloadKeepsPlace(page)) await expect.poll(async () => Math.abs(await y() - 200)).toBeLessThan(5);
    await page.waitForFunction(() => new Promise(r => { const y = scrollY; setTimeout(() => r(scrollY === y), 150); }));   // the last of the glide
    await to(1000);
    await page.evaluate(id => openDrawer(id), a);
    await close(page);
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    await page.waitForTimeout(700);   // as long as a glide
    expect(await y()).toBe(1000);
  });

// Now and then Chromium has made that move before it says there was a step. This does it every time.
for(const [how, step] of [
  ["Back", page => page.goBack()],
  ["the ✕", page => page.locator("#drClose").click()],
  ["Forward, with nothing left to compare,", async page => {
    await page.goBack();
    await expect.poll(() => isOpen(page)).toBeNull();
    await page.evaluate(ids => { ids.forEach(toggleCompare); openCompare(); }, [a, b]);
    await page.keyboard.press("Escape");
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    await page.evaluate(ids => ids.forEach(toggleCompare), [a, b]);
    await page.evaluate(() => history.forward());
  }],
]) test(`${how} leaves the page where it is when the browser has already moved it`, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium moves the page on a step");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {   // before the page's own listener, as they run in the order they were added
    window.moves = 0;
    addEventListener("popstate", () => { moves++; scrollTo({ top: 900, behavior: "instant" }); });
  });
  await arrive(page, "");
  await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
  await page.evaluate(id => openDrawer(id), a);
  await expect.poll(() => page.evaluate(() => place)).toBe(300);
  await step(page);
  await expect.poll(() => page.evaluate(() => moves)).toBe(how.startsWith("Forward") ? 4 : 1);
  await expect.poll(() => isOpen(page)).toBeNull();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => scrollY)).toBe(300);
});

// On a slow phone, someone can change tab, open something and go back before the page is drawn again,
// which is when it hears that the tab moved it to the top.
test("Back doesn't return the page to where it was before a change of tab", async ({ page }) => {
  await arrive(page, "");
  await page.evaluate(() => scrollTo({ top: 600, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => place)).toBe(600);
  await page.evaluate(id => {
    switchView("directory");
    openDrawer(id);
    history.replaceState(null, "");
    dispatchEvent(new PopStateEvent("popstate", { state: null }));   // as Back would, with no frame in between
  }, a);
  expect(await isOpen(page)).toBeNull();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

// The same scroll would take the page away from the pin on its way there.
for(const reload of [false, true]) test(`Show on map still shows the pin after Back${reload ? ", a reload" : ""} and Forward`, async ({ page }) => {
  const down = () => page.evaluate(() => scrollTo({ top: 3000, behavior: "instant" }));
  await page.setViewportSize({ width: 390, height: 844 });
  await arrive(page);
  await down();
  await page.evaluate(id => openDrawer(id), a);
  await page.goBack();
  await expect.poll(() => isOpen(page)).toBeNull();
  if(reload){
    await page.reload();
    await waitForApp(page);
    await down();
  }
  await page.goForward();
  await expect.poll(() => isOpen(page)).toBe("drawer");
  await page.getByRole("button", { name: "Show on map" }).click();
  const popup = page.locator(".leaflet-popup-content");
  await expect(popup).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(600);   // the page's own scroll to the map has ended
  await expect(popup).toBeInViewport();
});

// Swiping back on a phone shows the page sliding in, and then tells the page about it.
test("after a swipe back, the panel is gone at once and doesn't slide away a second time", async ({ page }) => {
  await arrive(page);
  await page.evaluate(id => openDrawer(id), a);
  await expect.poll(() => page.evaluate(() => document.getElementById("drawer").getAnimations().length)).toBe(0);
  test.skip(!(await page.evaluate(() => "hasUAVisualTransition" in PopStateEvent.prototype)), "this browser doesn't say");
  expect(await page.evaluate(() => {
    history.replaceState(null, "");   // as on the step the swipe goes back to
    const e = new PopStateEvent("popstate", { state: null });
    Object.defineProperty(e, "hasUAVisualTransition", { value: true });
    dispatchEvent(e);
    return document.getElementById("drawer").getBoundingClientRect().left >= innerWidth;
  }), "off the screen in the same frame").toBe(true);
  await expect.poll(() => page.evaluate(() => document.body.classList.contains("swiped"))).toBe(false);
});

// A step is for something open. Everything else in the address still changes in place, so Back
// doesn't walk through every letter typed into a search.
test("tabs, filters and searches add no steps", async ({ page }) => {
  await arrive(page, "");
  const before = await steps(page);
  await page.locator('.tab[data-view="directory"]').click();
  await expect(page).toHaveURL(/#directory$/);
  await page.locator("#dirSearch").pressSequentially("robotics", { delay: 20 });
  await page.locator("#view-directory .need-chip").first().click();
  await expect(page).toHaveURL(/need=/);
  await page.locator('.tab[data-view="journey"]').click();
  await expect(page).toHaveURL(/#journey$/);
  expect(await steps(page)).toBe(before);
  await page.goBack();
  await expectLeft(page);
});
