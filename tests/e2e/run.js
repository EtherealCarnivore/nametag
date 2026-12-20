// Runs the extension in a real, headless Firefox with a throwaway profile.
// FIREFOX_BINARY selects a specific Firefox; otherwise the installed one is used.
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Builder } = require("selenium-webdriver");
const firefox = require("selenium-webdriver/firefox");

const ROOT = path.resolve(__dirname, "../..");
const MARKERS = ["🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "🟤"];
const TIMEOUT = 90_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let failures = 0;
let passes = 0;
function record({ name, ok, actual, expected }) {
  if (ok) passes += 1;
  else failures += 1;
  console.log(ok ? `PASS ${name}` : `FAIL ${name}\n     got  ${actual}\n     want ${expected}`);
}

const PAGE_SCRIPT = `
  onhashchange = () => {
    const text = decodeURIComponent(location.hash.slice(1));
    if (text.startsWith("go:")) history.pushState(null, "", text.slice(3));
    else document.title = text;
  };
  if (location.pathname === "/forces-title") {
    new MutationObserver(() => { if (document.title !== "Forced") document.title = "Forced"; })
      .observe(document.head, { childList: true, subtree: true, characterData: true });
  }`;

function startServer(onDone) {
  const server = http.createServer((request, response) => {
    if (request.url === "/report") {
      response.setHeader("Access-Control-Allow-Origin", "*");
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        response.end();
        const result = JSON.parse(body);
        if (result.done) onDone();
        else record(result);
      });
      return;
    }
    const name = decodeURIComponent(request.url);
    const title = name.startsWith("/marker/") ? `${name.slice("/marker/".length)} Tab` : `Page ${name}`;
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(`<!doctype html><title>${title}</title><script>${PAGE_SCRIPT}</script>`);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function buildTestExtension(directory, base) {
  fs.cpSync(path.join(ROOT, "src"), directory, { recursive: true });
  const manifestFile = path.join(directory, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  manifest.background.scripts.push("scenario.js");
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const scenario = fs.readFileSync(path.join(__dirname, "scenario.js"), "utf8");
  fs.writeFileSync(path.join(directory, "scenario.js"), `const BASE = ${JSON.stringify(base)};\n${scenario}`);
}

async function checkTabColours(driver, base) {
  for (const marker of MARKERS) {
    await driver.switchTo().newWindow("tab");
    await driver.get(`${base}/marker/${encodeURIComponent(marker)}`);
  }
  await sleep(500);
  await driver.setContext("chrome");
  const colours = await driver.executeScript(`
    return [...document.querySelectorAll(".tabbrowser-tab")].map((tab) => [
      tab.getAttribute("label"),
      getComputedStyle(tab.querySelector(".tab-background")).backgroundColor,
    ]);`);
  await driver.setContext("content");
  const marked = colours.filter(([label]) => label.endsWith(" Tab")).map(([, colour]) => colour);
  const distinct = new Set(marked.filter((colour) => colour !== "rgba(0, 0, 0, 0)")).size;
  record({
    name: "userChrome.css gives every marker its own tab colour",
    ok: distinct === MARKERS.length, actual: JSON.stringify(colours), expected: `${MARKERS.length} colours`,
  });
}

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "nametag-e2e-"));
  let finish;
  const finished = new Promise((resolve) => { finish = resolve; });
  const server = await startServer(finish);
  const base = `http://127.0.0.1:${server.address().port}`;

  const extension = path.join(work, "extension");
  const profile = path.join(work, "profile");
  buildTestExtension(extension, base);
  fs.mkdirSync(path.join(profile, "chrome"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "userChrome.css"), path.join(profile, "chrome/userChrome.css"));

  const options = new firefox.Options()
    .addArguments("-headless", "-no-remote", "-wait-for-browser")
    .setProfile(profile)
    .setPreference("toolkit.legacyUserProfileCustomizations.stylesheets", true);
  if (process.env.FIREFOX_BINARY) options.setBinary(process.env.FIREFOX_BINARY);

  let driver;
  let timer;
  try {
    driver = await new Builder()
      .forBrowser("firefox")
      .setFirefoxOptions(options)
      .setFirefoxService(
        new firefox.ServiceBuilder()
          .addArguments("--allow-system-access")
          .setEnvironment({ ...process.env, MOZ_HEADLESS: "1", MOZ_LAUNCHER_PROCESS: "0" }),
      )
      .build();
    console.log(`Firefox ${(await driver.getCapabilities()).getBrowserVersion()}`);
    // Firefox may replace its first tab while starting.
    await sleep(3000);
    await driver.switchTo().window((await driver.getAllWindowHandles())[0]);

    await checkTabColours(driver, base);
    await driver.installAddon(extension, true);
    await Promise.race([
      finished,
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("the scenario did not finish in time")), TIMEOUT);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await driver?.quit();
    server.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

main()
  .catch((error) => {
    failures += 1;
    console.error(error);
  })
  .finally(() => {
    console.log(`${passes} passed, ${failures} failed`);
    process.exit(failures ? 1 : 0);
  });
