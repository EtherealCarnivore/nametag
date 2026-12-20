const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadScripts, fakeEvent } = require("../helpers/extension.js");

// A page whose title observers fire the way a MutationObserver does.
function openPage({ title = "Page", saved, dataset = {} } = {}) {
  const observers = [];
  const timers = [];
  const onMessage = fakeEvent();
  let current = title;
  let writes = 0;
  const notify = () => observers.forEach((observer) => queueMicrotask(observer));

  loadScripts(["content.js"], {
    document: {
      documentElement: { dataset },
      head: {},
      get title() { return current; },
      set title(value) { current = value; writes += 1; notify(); },
    },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { observers.push(this.callback); }
    },
    setTimeout: (callback) => timers.push(callback),
    browser: {
      runtime: { onMessage, sendMessage: async () => saved },
    },
  });

  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    dataset,
    settle,
    title: () => current,
    writes: () => writes,
    observe: (callback) => observers.push(callback),
    setLabel: (label) => onMessage.emit({ type: "setLabel", label }),
    async pageSetsTitle(value) {
      current = value;
      notify();
      await settle();
      timers.splice(0).forEach((timer) => timer());
      await settle();
    },
    force(value) { if (current !== value) { current = value; writes += 1; notify(); } },
  };
}

test("leaves an unlabelled page alone", async () => {
  const page = openPage();
  await page.settle();
  await page.pageSetsTitle("Other");
  assert.equal(page.title(), "Other");
  assert.equal(page.writes(), 0);
});

test("applies a saved label on load", async () => {
  const page = openPage({ saved: { name: "Mine", marker: "🔴" } });
  await page.settle();
  assert.equal(page.title(), "🔴 Mine");
});

test("a name replaces later page titles", async () => {
  const page = openPage();
  await page.setLabel({ name: "Mine", marker: "" });
  await page.pageSetsTitle("Changed");
  assert.equal(page.title(), "Mine");
});

test("a marker alone follows the page title", async () => {
  const page = openPage();
  await page.setLabel({ name: "", marker: "🟢" });
  await page.pageSetsTitle("Changed");
  assert.equal(page.title(), "🟢 Changed");
});

test("does not double the marker when the page builds on our title", async () => {
  const page = openPage();
  await page.setLabel({ name: "", marker: "🟢" });
  await page.pageSetsTitle("🟢 Page (2)");
  assert.equal(page.title(), "🟢 Page (2)");
});

test("clearing the label restores the latest page title", async () => {
  const page = openPage();
  await page.setLabel({ name: "Mine", marker: "🔴" });
  await page.pageSetsTitle("Changed");
  await page.setLabel(null);
  assert.equal(page.title(), "Changed");
  assert.deepEqual(page.dataset, {});
});

test("recovers the page title after an extension reload", async () => {
  const page = openPage({
    title: "🔴 Mine",
    saved: { name: "Mine", marker: "🔴" },
    dataset: { tabLabelOriginal: "Page" },
  });
  await page.settle();
  await page.setLabel(null);
  assert.equal(page.title(), "Page");
});

test("handles an empty page title", async () => {
  const page = openPage({ title: "" });
  await page.setLabel({ name: "", marker: "🔴" });
  assert.equal(page.title(), "🔴");
});

test("a page that forces its title cannot trap the tab in a loop", async () => {
  const page = openPage();
  page.observe(() => {
    if (page.writes() > 50) throw new Error("endless title loop");
    page.force("Forced");
  });
  await page.setLabel({ name: "Mine", marker: "" });
  await page.settle();
  assert.ok(page.writes() <= 2, `${page.writes()} title writes without a pause`);
});
