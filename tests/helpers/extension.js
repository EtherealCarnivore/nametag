const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(ROOT, "src");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

// Runs extension scripts together in one scope, as Firefox does. The returned
// function evaluates an expression in that scope.
function loadScripts(files, globals) {
  const context = vm.createContext({ console, URL, URLSearchParams, crypto, structuredClone, ...globals });
  for (const file of files) vm.runInContext(read(`src/${file}`), context, { filename: file });
  return (expression) => vm.runInContext(expression, context);
}

function fakeEvent() {
  const listeners = [];
  return {
    addListener: (listener) => listeners.push(listener),
    emit: (...args) => Promise.all(listeners.map((listener) => listener(...args))),
  };
}

module.exports = { ROOT, SRC, read, loadScripts, fakeEvent };
