// Added to a temporary copy of the extension and run as a background script,
// because WebDriver may not touch extension pages. BASE is the test server.
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const report = (result) => fetch(`${BASE}/report`, { method: "POST", body: JSON.stringify(result) });
  const check = (name, actual, expected) =>
    report({ name, ok: actual === expected, actual: String(actual), expected: String(expected) });

  async function until(read, expected) {
    let value;
    for (let i = 0; i < 50; i++) {
      value = await read();
      if (value === expected) break;
      await sleep(100);
    }
    return value;
  }
  const eventually = async (name, read, expected) => check(name, await until(read, expected), expected);

  async function open(path) {
    const { id } = await browser.tabs.create({ url: BASE + path });
    await until(async () => (await browser.tabs.get(id)).title, `Page ${path}`);
    await sleep(200);
    return id;
  }
  const title = async (id) => (await browser.tabs.get(id)).title;
  async function group(id) {
    const { groupId } = await browser.tabs.get(id);
    if (groupId < 0) return "none";
    const { title: name, color } = await browser.tabGroups.get(groupId);
    return `${name}/${color}`;
  }
  // The test page copies its URL hash into its title.
  async function pageSetsTitle(id, text) {
    const { url } = await browser.tabs.get(id);
    await browser.tabs.update(id, { url: `${url.split("#")[0]}#${encodeURIComponent(text)}` });
    await sleep(500);
  }
  async function popupView() {
    let view;
    await until(async () => {
      [view] = browser.extension.getViews({ type: "tab" });
      return Boolean(view?.document.getElementById("name")?.placeholder);
    }, true);
    await sleep(300);
    return view;
  }
  // Opens the toolbar popup's page in a background tab, so it targets the active one.
  async function withPopup(use) {
    const { id } = await browser.tabs.create({ url: "popup.html", active: false });
    const view = await popupView();
    view.close = () => {};
    await use((elementId) => view.document.getElementById(elementId), view);
    await browser.tabs.remove(id);
  }
  const submit = ({ name, marker, groupChoice, groupName = "", groupColor = "blue" }) =>
    withPopup(async ($, view) => {
      $("name").value = name;
      view.document.querySelector(`[name=marker][value="${marker}"]`).checked = true;
      if (groupChoice) {
        $("group").value = groupChoice;
        $("group").dispatchEvent(new view.Event("change"));
        $("group-name").value = groupName;
        $("group-color").value = groupColor;
      }
      $("form").requestSubmit();
      await sleep(700);
      await check("popup shows no error", $("error").textContent, "");
    });
  const select = async (...ids) => {
    const tabs = await Promise.all(ids.map((id) => browser.tabs.get(id)));
    await browser.tabs.highlight({ tabs: tabs.map((tab) => tab.index) });
    await sleep(300);
  };

  async function testSavedPages() {
    const search = await open("/search/League/One");
    const { id: sidebarTab } = await browser.tabs.create({ url: "sidebar.html", active: false });
    let view;
    await until(async () => {
      view = browser.extension.getViews({ type: "tab" }).find((v) => v.location.pathname === "/sidebar.html");
      return Boolean(view?.document.querySelector("[name=marker]"));
    }, true);
    await sleep(300);
    const $ = (id) => view.document.getElementById(id);
    const rows = () => [...view.document.querySelectorAll(".row")].map((row) => `${row.querySelector(".lead").textContent} ${row.querySelector(".text").textContent}`.trim()).join("|");
    const submitForm = async () => {
      $("form").requestSubmit();
      await sleep(400);
      await check("sidebar shows no error", $("error").textContent, "");
    };

    await check("sidebar starts empty", $("empty").hidden, false);
    $("save-tab").click();
    await eventually("sidebar offers the active tab", async () => $("name").value, "Page /search/League/One");
    $("name").value = "STAFF";
    view.document.querySelector('[name=marker][value="🔴"]').checked = true;
    $("folder").value = "new";
    $("folder").dispatchEvent(new view.Event("change"));
    $("new-folder-name").value = "Trade";
    await submitForm();
    await eventually("saving labels the tab", () => title(search), "🔴 STAFF");
    await eventually("sidebar lists the page", async () => rows(), "🔴 STAFF");
    await check("sidebar shows the folder", view.document.querySelector("summary .text").textContent, "Trade");

    const same = await browser.tabs.create({ url: `${BASE}/search/League/One` });
    await eventually("a new tab on the same search is labelled", () => title(same.id), "🔴 STAFF");
    const other = await open("/search/League/Two");
    await check("another search on the same site is not", await title(other), "Page /search/League/Two");

    await pageSetsTitle(other, "go:/search/League/One");
    await eventually("labels follow an address change without a page load", () => title(other), "🔴 STAFF");
    await pageSetsTitle(other, "go:/search/League/Three");
    await eventually("and go away again", async () => (await title(other)).includes("STAFF"), false);

    view.document.querySelector('[title="Edit STAFF"]').click();
    await eventually("editing fills the form", async () => $("name").value, "STAFF");
    $("name").value = "WAND";
    await submitForm();
    await eventually("edits reach open tabs", () => title(same.id), "🔴 WAND");

    const colourButton = () => view.document.querySelector('[title="Change the colour of WAND"]');
    colourButton().click();
    await eventually("the dot unfolds the colours", async () => view.document.querySelectorAll(".palette button").length, 8);
    view.document.querySelector('.palette [title="Blue"]').click();
    await eventually("one click recolours open tabs", () => title(same.id), "🔵 WAND");
    await eventually("and folds the colours away", async () => view.document.querySelector(".palette"), null);
    colourButton().click();
    await sleep(200);
    view.document.querySelector('.palette [title="None"]').click();
    await eventually("the colour can be removed", () => title(same.id), "WAND");
    colourButton().click();
    await sleep(200);
    view.document.querySelector('.palette [title="Red"]').click();
    await eventually("and set again", () => title(same.id), "🔴 WAND");

    await browser.tabs.update(other, { active: true });
    view.document.querySelector(".open").click();
    await eventually("clicking goes to an open tab", async () => {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      return tab.title;
    }, "🔴 WAND");

    view.document.querySelector('[title="Delete WAND"]').click();
    await eventually("deleting removes the label", () => title(search), "Page /search/League/One");
    await updateSaved((saved) => {
      saved.items.push({ id: "later", name: "Later", marker: "", url: "https://example.com/later", below: false, folderId: null });
      return saved;
    });
    await updateSaved((saved) => {
      const url = "https://www.pathofexile.com/trade/search/Standard/AbC";
      saved.items.push({ id: "trade", name: "Trade", marker: "", url, below: false, folderId: null });
      return saved;
    });
    const liveButtons = () => [...view.document.querySelectorAll('[title^="Search live"]')].map(({ title }) => title).join("|");
    await eventually("only trade searches can go live", async () => liveButtons(), "Search live for Trade");
    await updateSaved((saved) => ({ ...saved, items: saved.items.filter(({ id }) => id !== "trade") }));
    $("undo").click();
    await eventually("undo brings it back", () => title(search), "🔴 WAND");
    await eventually("undo keeps changes made after the delete", async () => rows(), "🔴 WAND|Later");
    await updateSaved((saved) => ({ ...saved, items: saved.items.filter(({ id }) => id !== "later") }));

    const choose = async (input, content, name) => {
      const data = new view.DataTransfer();
      data.items.add(new view.File([content], name, { type: name.endsWith(".svg") ? "image/svg+xml" : "" }));
      $(input).files = data.files;
      $(input).dispatchEvent(new view.Event("change"));
      await sleep(400);
    };
    const folderForm = async () => {
      view.document.querySelector('[title^="Edit folder"]').click();
      await sleep(100);
    };
    const saveFolder = async () => {
      $("folder-form").requestSubmit();
      await sleep(400);
    };
    await folderForm();
    await check("the list is out of reach while a form is open", $("browse").hidden, true);
    $("folder-name").value = "Crafting";
    view.document.querySelector("[name=icon][value=sword]").checked = true;
    await saveFolder();
    const [folder] = (await getSaved()).folders;
    await check("a folder can be renamed and given an icon", `${folder.name} ${folder.icon}`, "Crafting sword");
    await check("pages stay in a renamed folder", rows(), "🔴 WAND");

    await folderForm();
    $("delete-folder").click();
    await eventually("a folder is deleted with its pages", async () => rows(), "");
    $("undo").click();
    await eventually("and comes back with them", async () => view.document.querySelector("summary + .items .text")?.textContent, "WAND");

    await folderForm();
    await choose("image-file", "not an image", "broken.png");
    await check("rejects a file that is not an image", $("folder-error").textContent, "Firefox can't read this file as an image.");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>x</script><rect width="9" height="9" fill="red"/></svg>';
    await choose("image-file", svg, "mine.svg");
    await saveFolder();
    const custom = (await getSaved()).folders[0].icon;
    await check("a custom image is stored as a small PNG", custom.startsWith("data:image/png;base64,") && custom.length < 30_000, true);
    await check("and shown on the folder", view.document.querySelector("summary img").src === custom, true);

    const restore = (text) => choose("import-file", text, "backup.json");
    await restore("nonsense");
    await check("rejects a broken backup", $("notice-text").textContent, "This is not a Nametag backup file.");
    await restore(JSON.stringify({
      folders: [{ id: "x", name: "Crafting" }],
      items: [
        { name: "<img src=x>", marker: "🟢", url: `${BASE}/imported`, folderId: "x" },
        { name: "Bad", marker: "", url: "javascript:alert(1)", folderId: "x" },
      ],
    }));
    await check("restores only valid pages", $("notice-text").textContent, "Added 1 page from the backup.");
    await eventually("shows names as plain text", async () => rows(), "🔴 WAND|🟢 <img src=x>");

    view.document.querySelector(".open").textContent = "a very long name ".repeat(10);
    view.document.body.style.width = "260px";
    await check("a long name does not push the buttons out of the sidebar", view.document.body.scrollWidth <= 260, true);
    view.document.querySelector('.row [title^="Edit"]').click();
    await sleep(300);
    await check("nor does the form", view.document.body.scrollWidth <= 260, true);

    await browser.tabs.remove([sidebarTab, search, same.id, other]);
  }

  try {
    const a = await open("/a");
    await withPopup(($) => check("popup targets the active tab", $("name").placeholder, "Page /a"));

    await submit({ name: "  My   tab ", marker: "🔴", groupChoice: "new", groupName: "Work", groupColor: "purple" });
    await eventually("renames and marks", () => title(a), "🔴 My tab");
    await eventually("creates a group", () => group(a), "Work/purple");
    await pageSetsTitle(a, "changed");
    await eventually("name survives a page title change", () => title(a), "🔴 My tab");
    await browser.tabs.update(a, { url: `${BASE}/b` });
    await sleep(900);
    await eventually("name survives navigation", () => title(a), "🔴 My tab");
    await withPopup(($) => check("popup is prefilled", $("name").value + $("group-name").value, "My tabWork"));

    await submit({ name: "", marker: "🟢" });
    await eventually("marker alone keeps the page title", () => title(a), "🟢 Page /b");
    await pageSetsTitle(a, "(1) new");
    await eventually("marker follows the page title", () => title(a), "🟢 (1) new");
    await submit({ name: "", marker: "", groupChoice: "none" });
    await eventually("clears the label", () => title(a), "(1) new");
    await eventually("leaves the group", () => group(a), "none");

    await submit({ name: "Z", marker: "🔵" });
    await withPopup(async ($) => {
      $("reset").click();
      await sleep(500);
    });
    await eventually("reset restores the page title", () => title(a), "(1) new");

    const b = await open("/c");
    await select(a, b);
    await submit({ name: "", marker: "🟠", groupChoice: "new", groupName: "Multi", groupColor: "green" });
    await eventually("marks the first selected tab", () => title(a), "🟠 (1) new");
    await eventually("marks the second selected tab", () => title(b), "🟠 Page /c");
    await eventually("groups the selection", async () => `${await group(a)} ${await group(b)}`, "Multi/green Multi/green");

    await select(b);
    const clicked = await browser.tabs.get(a);
    await markTabs(clicked, "🟣");
    await eventually("menu colours only the clicked tab", async () => `${await title(a)}|${await title(b)}`, "🟣 (1) new|🟠 Page /c");

    await openDialog(clicked);
    const view = await popupView();
    const $ = (id) => view.document.getElementById(id);
    await check("dialog targets the clicked tab", $("name").placeholder, "🟣 (1) new");
    $("group").value = "new";
    $("group").dispatchEvent(new view.Event("change"));
    const root = view.document.documentElement;
    await eventually(
      "dialog fits its content",
      async () => root.scrollHeight <= view.innerHeight && root.scrollWidth <= view.innerWidth,
      true,
    );
    $("name").value = "Dialog";
    $("group-name").value = "G";
    $("form").requestSubmit();
    await eventually("dialog saves", async () => `${await title(a)} ${await group(a)}`, "🟣 Dialog G/blue");
    await eventually("dialog closes", async () => dialogId, null);

    await testSavedPages();

    const forced = await open("/forces-title");
    const limit = (promise) =>
      Promise.race([promise.then(() => "responsive"), sleep(4000).then(() => "frozen")]);
    await limit(saveLabel(forced, { name: "Mine", marker: "🔴" }));
    await sleep(500);
    await check(
      "a page that forces its title stays responsive",
      await limit(browser.tabs.sendMessage(forced, { type: "ping" })),
      "responsive",
    );
  } catch (error) {
    await report({ name: "scenario ran to the end", ok: false, actual: `${error}\n${error.stack}`, expected: "no error" });
  }
  await report({ done: true });
})();
