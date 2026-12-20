const { test } = require("node:test");
const assert = require("node:assert");
const { loadScripts, fakeEvent } = require("../helpers/extension.js");

function start({ tabs, unreachable = [], items = [] }) {
  const labels = new Map();
  const sent = [];
  const menu = new Map();
  const windows = [];
  const removed = [];
  const events = {
    shown: fakeEvent(), clicked: fakeEvent(), command: fakeEvent(),
    message: fakeEvent(), windowRemoved: fakeEvent(), updated: fakeEvent(), stored: fakeEvent(),
  };
  const saved = { folders: [], items };
  let sidebarOpened = 0;
  const browser = {
    storage: { local: { get: async () => ({ saved }) }, onChanged: events.stored },
    sidebarAction: { open: () => { sidebarOpened += 1; } },
    sessions: {
      getTabValue: async (id) => labels.get(id),
      setTabValue: async (id, key, value) => labels.set(id, value),
      removeTabValue: async (id) => labels.delete(id),
    },
    tabs: {
      get: async (id) => tabs.find((tab) => tab.id === id),
      query: async ({ windowId, highlighted }) =>
        tabs.filter((tab) => (!highlighted || tab.highlighted) && (!windowId || tab.windowId === windowId)),
      onUpdated: events.updated,
      sendMessage: async (id, message) => {
        if (unreachable.includes(id)) throw new Error("no receiver");
        sent.push([id, message]);
      },
    },
    windows: {
      get: async () => ({ left: 100, top: 50, width: 1000, height: 800 }),
      create: async (options) => { windows.push(options); return { id: 900 + windows.length }; },
      remove: async (id) => removed.push(id),
      onRemoved: events.windowRemoved,
    },
    menus: {
      create: (item) => menu.set(item.id, { ...item }),
      update: (id, changes) => Object.assign(menu.get(id), changes),
      refresh() {},
      onShown: events.shown,
      onClicked: events.clicked,
    },
    commands: { onCommand: events.command },
    runtime: { onMessage: events.message, sendMessage: async () => {} },
  };
  const evaluate = loadScripts(["saved.js", "labels.js", "background.js"], { browser });
  return { labels, sent, menu, windows, removed, events, evaluate, sidebarOpened: () => sidebarOpened };
}

const tab = (id, extra = {}) =>
  ({ id, windowId: 1, url: "https://example.com/", highlighted: false, discarded: false, ...extra });

test("saves a label and tells the page", async () => {
  const app = start({ tabs: [tab(1)] });
  assert.equal(await app.evaluate(`saveLabel(1, { name: "Mine" })`), true);
  assert.deepEqual(app.labels.get(1), { name: "Mine" });
  assert.deepEqual(app.sent, [[1, { type: "setLabel", label: { name: "Mine", marker: "" } }]]);
});

test("changing the marker keeps the name", async () => {
  const app = start({ tabs: [tab(1)] });
  app.labels.set(1, { name: "Mine", marker: "🔴" });
  await app.evaluate(`saveLabel(1, { marker: "🟢" })`);
  assert.deepEqual(app.labels.get(1), { name: "Mine", marker: "🟢" });
});

test("an empty label is removed, not stored", async () => {
  const app = start({ tabs: [tab(1)] });
  app.labels.set(1, { name: "Mine", marker: "" });
  await app.evaluate(`saveLabel(1, { name: "" })`);
  assert.equal(app.labels.has(1), false);
});

test("reports protected pages but not unloaded tabs", async () => {
  const app = start({ tabs: [tab(1), tab(2, { discarded: true })], unreachable: [1, 2] });
  assert.equal(await app.evaluate(`saveLabel(1, { name: "x" })`), false);
  assert.equal(await app.evaluate(`saveLabel(2, { name: "x" })`), true);
});

test("a colour click applies to the selection only when the tab is part of it", async () => {
  const tabs = [tab(1, { highlighted: true }), tab(2, { highlighted: true }), tab(3)];
  const app = start({ tabs });
  await app.events.clicked.emit({ menuItemId: "marker-🔵" }, tabs[2]);
  await new Promise(setImmediate);
  assert.deepEqual([...app.labels.keys()], [3]);
  await app.events.clicked.emit({ menuItemId: "marker-🔵" }, tabs[0]);
  await new Promise(setImmediate);
  assert.deepEqual([...app.labels.keys()].sort(), [1, 2, 3]);
});

test("the menu ticks the current colour and is disabled on protected pages", async () => {
  const app = start({ tabs: [tab(1)] });
  app.labels.set(1, { marker: "🟡" });
  await app.events.shown.emit({ contexts: ["tab"] }, tab(1));
  assert.equal(app.menu.get("marker-🟡").checked, true);
  assert.equal(app.menu.get("marker-").checked, false);
  assert.equal(app.menu.get("marker-🟡").enabled, true);
  await app.events.shown.emit({ contexts: ["tab"] }, tab(1, { url: "about:config" }));
  assert.equal(app.menu.get("marker-🟡").enabled, false);
});

test("the dialog is centred and replaces an open one", async () => {
  const app = start({ tabs: [tab(1)] });
  await app.evaluate(`openDialog({ id: 1, windowId: 1 })`);
  const [first] = app.windows;
  assert.equal(first.left + first.width / 2, 600);
  assert.equal(first.url, "popup.html?tab=1");
  await app.evaluate(`openDialog({ id: 1, windowId: 1 })`);
  assert.deepEqual(app.removed, [901]);
});

test("a page can only read the label of its own tab", async () => {
  const app = start({ tabs: [tab(1), tab(2)] });
  app.labels.set(1, { name: "One" }).set(2, { name: "Two" });
  const [label] = await app.events.message.emit({ type: "getLabel", tabId: 2 }, { tab: tab(1) });
  assert.deepEqual(label, { name: "One", marker: "" });
});

const SEARCH = "https://www.pathofexile.com/trade/search/Covens/AbC123";
const searchItem = { id: "1", name: "Staff", marker: "🔴", url: SEARCH, below: false, folderId: null };

test("a tab showing a saved page gets its name and colour", async () => {
  const app = start({ tabs: [], items: [searchItem] });
  const ask = async (url) => (await app.events.message.emit({ type: "getLabel" }, { tab: tab(1, { url }) }))[0];
  assert.deepEqual(await ask(SEARCH), { name: "Staff", marker: "🔴" });
  assert.equal(await ask("https://www.pathofexile.com/trade/search/Covens/Other"), null);
});

test("a tab's own name and colour win over the saved page", async () => {
  const app = start({ tabs: [tab(1, { url: SEARCH })], items: [searchItem] });
  await app.evaluate(`saveLabel(1, { name: "Mine" })`);
  assert.deepEqual(app.sent.at(-1)[1].label, { name: "Mine", marker: "🔴" });
  await app.evaluate(`saveLabel(1, { marker: "" })`);
  assert.deepEqual(app.sent.at(-1)[1].label, { name: "Mine", marker: "" });
  await app.evaluate(`resetLabel(1)`);
  assert.deepEqual(app.sent.at(-1)[1].label, { name: "Staff", marker: "🔴" });
});

test("labels follow address changes and edits to the saved pages", async () => {
  const tabs = [tab(1, { url: SEARCH }), tab(2)];
  const app = start({ tabs, items: [searchItem] });
  await app.events.updated.emit(1, { url: SEARCH }, tabs[0]);
  assert.deepEqual(app.sent, [[1, { type: "setLabel", label: { name: "Staff", marker: "🔴" } }]]);
  await app.events.stored.emit();
  await new Promise(setImmediate);
  assert.deepEqual(app.sent.slice(1).map(([id]) => id).sort(), [1, 2]);
});

test("the tab picked in the menu goes to the sidebar of its own window, once", async () => {
  const app = start({ tabs: [tab(1)] });
  await app.events.clicked.emit({ menuItemId: "save" }, tab(1));
  assert.equal(app.sidebarOpened(), 1);
  const take = async (windowId) => (await app.events.message.emit({ type: "takeTabToSave", windowId }, {}))[0];
  assert.equal(await take(2), undefined);
  assert.equal(await take(1), 1);
  assert.equal(await take(1), undefined);
});
