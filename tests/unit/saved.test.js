const { test } = require("node:test");
const assert = require("node:assert");
const { loadScripts } = require("../helpers/extension.js");

const evaluate = loadScripts(["saved.js", "labels.js", "icons.js"], { browser: {} });
const { pageAddress, isTradeWithoutSearch, tradeSearch, openingAddress, findSaved, mergeBackup } = evaluate(
  "({ pageAddress, isTradeWithoutSearch, tradeSearch, openingAddress, findSaved, mergeBackup })",
);

const TRADE = "https://www.pathofexile.com/trade";
const item = (name, url, below = false) => ({ name, url, below, marker: "" });

test("a saved search matches that search only", () => {
  const items = [item("Staff", `${TRADE}/search/Covens/AbC123`)];
  const name = (url) => findSaved(items, url)?.name;
  assert.equal(name(`${TRADE}/search/Covens/AbC123`), "Staff");
  assert.equal(name(`${TRADE}/search/Covens/AbC123/live`), "Staff");
  assert.equal(name(`${TRADE}/search/Covens/AbC123/`), "Staff");
  assert.equal(name(`${TRADE}/search/Covens/abc123`), undefined);
  assert.equal(name(`${TRADE}/search/Covens/Other`), undefined);
  assert.equal(name(`${TRADE}/search/Covens`), undefined);
  assert.equal(name("https://www.pathofexile.com/"), undefined);
  assert.equal(name(`https://evil.example/trade/search/Covens/AbC123`), undefined);
});

test("PoE 2 and bulk exchange searches are told apart too", () => {
  const items = [
    item("Two", "https://www.pathofexile.com/trade2/search/poe2/Standard/XyZ"),
    item("Bulk", `${TRADE}/exchange/Covens/H4sIAAAA`),
  ];
  assert.equal(findSaved(items, "https://www.pathofexile.com/trade2/search/poe2/Standard/XyZ/live").name, "Two");
  assert.equal(findSaved(items, `${TRADE}/exchange/Covens/H4sIAAAA`).name, "Bulk");
  assert.equal(findSaved(items, `${TRADE}/exchange/Covens/H4sIBBBB`), undefined);
});

test("query strings identify a page, plain fragments do not", () => {
  const items = [item("Cats", "https://example.com/find?q=cats")];
  assert.equal(findSaved(items, "https://example.com/find?q=cats#top").name, "Cats");
  assert.equal(findSaved(items, "https://example.com/find?q=dogs"), undefined);
  assert.notEqual(pageAddress("https://example.com/#/a"), pageAddress("https://example.com/#/b"));
});

test("covering pages below an address stops at a path boundary", () => {
  const items = [item("Docs", "https://example.com/docs", true)];
  assert.equal(findSaved(items, "https://example.com/docs/a/b").name, "Docs");
  assert.equal(findSaved(items, "https://example.com/docs?x=1").name, "Docs");
  assert.equal(findSaved(items, "https://example.com/docs-old"), undefined);
  assert.equal(findSaved([item("Site", "https://example.com", true)], "https://example.com.evil.org/"), undefined);
});

test("an exact match wins, then the most specific one", () => {
  const items = [
    item("Site", "https://example.com/", true),
    item("Docs", "https://example.com/docs", true),
    item("Page", "https://example.com/docs/a"),
  ];
  assert.equal(findSaved(items, "https://example.com/docs/a").name, "Page");
  assert.equal(findSaved(items, "https://example.com/docs/b").name, "Docs");
  assert.equal(findSaved(items, "https://example.com/other").name, "Site");
});

test("only web addresses count", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,x", "file:///c:/x", "about:config", "", undefined]) {
    assert.equal(pageAddress(url), null, url);
  }
});

test("recognises trade pages that have no search yet", () => {
  for (const path of ["/trade", "/trade/search/Covens", "/trade/exchange/Covens", "/trade2/search/poe2/Standard"]) {
    assert.equal(isTradeWithoutSearch(`https://www.pathofexile.com${path}`), true, path);
  }
  for (const path of ["/trade/search/Covens/AbC", "/trade2/search/poe2/Standard/XyZ", "/forum"]) {
    assert.equal(isTradeWithoutSearch(`https://www.pathofexile.com${path}`), false, path);
  }
  assert.equal(isTradeWithoutSearch("https://example.com/trade"), false);
});

test("a trade search opens its results, also when it was saved live", () => {
  const search = "https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/H4sIAAAA";
  for (const url of [search, `${search}/`, `${search}/live`]) {
    assert.equal(openingAddress(url), search);
    assert.equal(tradeSearch(url).live, `${search}/live`);
  }
});

test("other pages have no live search and open as they are", () => {
  for (const url of [
    "https://example.com/live", "https://example.com/trade/search/Standard/AbC/live",
    `${TRADE}/exchange/Covens/H4sIAAAA`, `${TRADE}/search/Covens`,
  ]) {
    assert.equal(tradeSearch(url), null, url);
    assert.equal(openingAddress(url), url);
  }
});

test("restoring a backup keeps existing pages and reuses folders", () => {
  const saved = {
    folders: [{ id: "f1", name: "Trade" }],
    items: [{ ...item("Mine", "https://example.com/a"), id: "1", folderId: "f1" }],
  };
  const merged = mergeBackup(saved, {
    folders: [{ id: "other", name: "Trade" }, { id: "g", name: "Work" }],
    items: [
      { ...item("Theirs", "https://example.com/a"), folderId: "other" },
      { ...item("New", "https://example.com/b"), folderId: "other" },
    ],
  });
  assert.deepEqual(merged.folders.map(({ name }) => name), ["Trade", "Work"]);
  assert.deepEqual(merged.items.map(({ name, folderId }) => [name, folderId]), [["Mine", "f1"], ["New", "f1"]]);
});

test("restoring a backup keeps folder icons only if they are safe", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const icons = ["sword", png, "constructor", "data:image/svg+xml;base64,AAAA", `${png}" onerror="x`, undefined];
  const { folders } = mergeBackup({ folders: [], items: [] }, {
    folders: icons.map((icon, index) => ({ id: index, name: `F${index}`, icon })),
    items: [],
  });
  assert.deepEqual(folders.map(({ icon }) => icon), ["sword", png, "folder", "folder", "folder", "folder"]);
});

test("restoring a backup drops anything invalid or unknown", () => {
  const { items } = mergeBackup({ folders: [], items: [] }, {
    folders: [null, { id: "x" }],
    items: [
      null,
      item("Script", "javascript:alert(1)"),
      item("", "https://example.com/unnamed"),
      { name: " A \n B ", url: "https://example.com/ok", marker: "toString", below: "yes", folderId: "x", extra: 1 },
    ],
  });
  assert.equal(items.length, 1);
  const { id, ...rest } = items[0];
  assert.deepEqual(rest, { name: "A B", marker: "", url: "https://example.com/ok", below: false, folderId: null });
  for (const bad of [null, [], {}, { folders: {}, items: [] }]) {
    assert.throws(() => mergeBackup({ folders: [], items: [] }, bad), /not a Nametag backup/);
  }
});
