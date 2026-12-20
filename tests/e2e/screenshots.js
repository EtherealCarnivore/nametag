// Saves pictures of the real sidebar, with sample data, to screenshots/.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Builder } = require("selenium-webdriver");
const firefox = require("selenium-webdriver/firefox");

const ROOT = path.resolve(__dirname, "../..");
const OUTPUT = path.join(ROOT, "screenshots");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SEED = `
  const trade = "https://www.pathofexile.com/trade2/search/poe2/Standard/";
  const page = (name, marker, url, folderId = null) =>
    ({ id: crypto.randomUUID(), name, marker, url, below: false, folderId });
  setSaved({
    folders: [
      { id: "a", name: "Wand crafting", icon: "wand-sparkles" },
      { id: "b", name: "Live searches", icon: "bell" },
      { id: "c", name: "Work", icon: "folder" },
      { id: "d", name: "Next league", icon: "flag" },
    ],
    items: [
      page("Wand live search for alloy", "🔴", trade + "One/live", "a"),
      page("Wand bases, item level 82", "🟠", trade + "Two", "a"),
      page("Cluster jewels with eight passives and minion damage", "🟣", trade + "Three", "b"),
      page("Issue board", "", "https://example.com/board", "c"),
      page("Build guide", "🟢", "https://example.com/guide"),
      page("Crafting calculator", "", "https://example.com/craft"),
    ],
  });`;

const VIEWS = {
  list: "",
  "save-page": `document.querySelector('.row [title^="Edit"]').click()`,
  folder: `document.querySelector("#cancel").click(); document.querySelector('[title^="Edit folder"]').click()`,
  deleted: `document.querySelector("#folder-cancel").click(); document.querySelector('.row [title^="Delete"]').click()`,
  colours: `document.querySelector("#notice").hidden = true; document.querySelector("button.lead").click()`,
  narrow: `document.querySelector("#notice").hidden = true`,
  empty: `setSaved({ folders: [], items: [] }); document.querySelector("#notice").hidden = true`,
};

async function capture(theme, extension) {
  const options = new firefox.Options()
    .addArguments("-headless", "-no-remote", "-wait-for-browser")
    .setPreference("sidebar.position_start", false)
    .setPreference("ui.systemUsesDarkTheme", theme === "dark" ? 1 : 0)
    .setPreference("layout.css.prefers-color-scheme.content-override", theme === "dark" ? 0 : 1);
  if (process.env.FIREFOX_BINARY) options.setBinary(process.env.FIREFOX_BINARY);
  const driver = await new Builder()
    .forBrowser("firefox")
    .setFirefoxOptions(options)
    .setFirefoxService(
      new firefox.ServiceBuilder()
        .addArguments("--allow-system-access")
        .setEnvironment({ ...process.env, MOZ_HEADLESS: "1", MOZ_LAUNCHER_PROCESS: "0" }),
    )
    .build();
  try {
    await sleep(3000);
    await driver.installAddon(extension, true);
    await sleep(1500);
    await driver.setContext("chrome");
    await driver.executeScript(`
      const id = [...SidebarController.sidebars.keys()].find((key) => key.includes("etherealcarnivore"));
      SidebarController.show(id);`);
    await sleep(2000);
    for (const [name, action] of Object.entries(VIEWS)) {
      await driver.executeScript(`
        const browser = SidebarController.browser.contentDocument.getElementById("webext-panels-browser");
        browser.messageManager.loadFrameScript("data:," + encodeURIComponent(
          "content.eval(" + JSON.stringify(arguments[0]) + ")"), false);`, action);
      await driver.executeScript(`document.getElementById("sidebar-box").style.width = arguments[0]`, name === "narrow" ? "220px" : "340px");
      await sleep(700);
      const sidebar = await driver.findElement({ id: "sidebar-box" });
      fs.writeFileSync(path.join(OUTPUT, `${name}-${theme}.png`), Buffer.from(await sidebar.takeScreenshot(), "base64"));
    }
  } finally {
    await driver.quit();
  }
}

(async () => {
  const extension = fs.mkdtempSync(path.join(os.tmpdir(), "nametag-shots-"));
  try {
    fs.rmSync(OUTPUT, { recursive: true, force: true });
    fs.mkdirSync(OUTPUT);
    fs.cpSync(path.join(ROOT, "src"), extension, { recursive: true });
    fs.writeFileSync(path.join(extension, "seed.js"), SEED);
    const file = path.join(extension, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    manifest.background.scripts.push("seed.js");
    // Lets this script drive the page; only in the temporary copy.
    manifest.content_security_policy = "script-src 'self' 'unsafe-eval'; object-src 'none'";
    fs.writeFileSync(file, JSON.stringify(manifest));
    for (const theme of ["dark", "light"]) await capture(theme, extension);
    console.log(fs.readdirSync(OUTPUT).join("\n"));
  } finally {
    fs.rmSync(extension, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
