// Rules about how the extension is built. A failure here means a change widened
// what it can do or broke a boundary: change the rule only on purpose.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, SRC, read, loadScripts } = require("../helpers/extension.js");

const manifest = JSON.parse(read("src/manifest.json"));
const pkg = JSON.parse(read("package.json"));
const files = fs.readdirSync(SRC).filter((file) => !file.startsWith("."));
const scripts = files.filter((file) => file.endsWith(".js"));

test("permissions are exactly the approved ones", () => {
  assert.deepEqual([...manifest.permissions].sort(), ["menus", "sessions", "storage", "tabGroups", "tabs"]);
  for (const key of ["optional_permissions", "host_permissions", "optional_host_permissions"]) {
    assert.equal(manifest[key], undefined, key);
  }
});

test("the manifest exposes nothing to pages or other extensions", () => {
  for (const key of ["externally_connectable", "web_accessible_resources", "content_security_policy"]) {
    assert.equal(manifest[key], undefined, key);
  }
  assert.equal(manifest.browser_specific_settings.gecko.update_url, undefined);
  assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions, { required: ["none"] });
});

test("shortcuts do not collide with the letters of Firefox's menu bar", () => {
  // Alt plus these opens File, Edit, View, History, Bookmarks, Profiles, Tools
  // and Help on Windows and Linux, with or without Shift.
  for (const [name, { suggested_key: key }] of Object.entries(manifest.commands)) {
    assert.doesNotMatch(key.default, /^Alt\+(Shift\+)?[FEVSBPTH]$/, name);
  }
});

test("only content.js runs inside web pages", () => {
  assert.deepEqual(manifest.content_scripts.flatMap((entry) => entry.js), ["content.js"]);
  assert.equal(manifest.content_scripts.some((entry) => entry.world === "MAIN"), false);
});

test("content.js only talks to the extension, never to privileged APIs", () => {
  const used = new Set(read("src/content.js").match(/browser\.\w+(\.\w+)?/g));
  assert.deepEqual([...used].sort(), ["browser.runtime.onMessage", "browser.runtime.sendMessage"]);
});

test("each kind of data is stored through one file", () => {
  const users = (api) => scripts.filter((file) => read(`src/${file}`).includes(api));
  assert.deepEqual(users("browser.sessions"), ["labels.js"]);
  assert.deepEqual(users("browser.storage.local"), ["saved.js"]);
  assert.deepEqual(users("browser.storage.sync"), []);
});

test("no code injection, network access or external messaging", () => {
  const forbidden =
    /innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment|\beval\(|new Function|executeScript|\bimport\(|\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|onMessageExternal|onConnectExternal|nativeMessaging|postMessage|wrappedJSObject|cloneInto|exportFunction/;
  for (const file of scripts) {
    assert.doesNotMatch(read(`src/${file}`), forbidden, file);
  }
});

test("nothing is loaded from the internet", () => {
  for (const file of files) {
    const text = read(`src/${file}`).replaceAll("http://www.w3.org/2000/svg", "");
    assert.doesNotMatch(text, /https?:\/\/|["'(]\/\/\w/, file);
  }
});

test("pages have no inline code and only reference packaged files", () => {
  for (const page of files.filter((file) => file.endsWith(".html"))) {
    const html = read(`src/${page}`);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)|\son\w+=|javascript:/i, page);
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(files.includes(ref), ref);
  }
});

test("only known file types are packaged", () => {
  for (const file of files) assert.match(file, /\.(js|html|css|svg|json)$|^ICONS-LICENSE\.txt$/);
});

test("ships no dependencies and pins the development ones", () => {
  assert.equal(pkg.dependencies, undefined);
  for (const [name, version] of Object.entries(pkg.devDependencies)) {
    assert.match(version, /^\d+\.\d+\.\d+$/, name);
  }
});

test("package.json and the manifest agree on the version", () => {
  assert.equal(pkg.version, manifest.version);
});

test("userChrome.css styles exactly the markers the extension offers", () => {
  const evaluate = loadScripts(["saved.js", "labels.js"], { browser: {} });
  const markers = Object.keys(evaluate("MARKERS")).filter(Boolean).sort();
  const styled = [...read("userChrome.css").matchAll(/&\[label\^="(.+?)"\] \{ --mark/gu)].map((match) => match[1]);
  assert.deepEqual(styled.sort(), markers);
});

test("workflows pin every action to a commit", () => {
  const directory = path.join(ROOT, ".github/workflows");
  for (const file of fs.readdirSync(directory)) {
    for (const [, ref] of read(`.github/workflows/${file}`).matchAll(/uses:\s*(\S+)/g)) {
      assert.match(ref, /@[0-9a-f]{40}$/, `${file}: ${ref}`);
    }
  }
});
