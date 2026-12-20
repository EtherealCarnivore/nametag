const NEW_FOLDER = "new";
const MAX_BACKUP_BYTES = 5_000_000;

let windowId;
// What the open form is about: the saved page being edited, if any, and the tab
// it came from, if any.
let editing = null;
let editingFolder = null;
let sourceTab = null;
// Reverses the last delete or import without touching later changes.
let undoChange = null;
// What to focus when the open form closes.
let returnTo = null;
let scrollPosition = 0;
// The saved page whose colours are unfolded in the list.
let choosingColourFor = null;
const closedFolders = new Set();

async function activeTab() {
  const [tab] = await browser.tabs.query({ active: true, windowId });
  return tab;
}

function showNotice(text, undo = null) {
  undoChange = undo;
  $("notice-text").textContent = text;
  $("undo").hidden = !undo;
  $("notice").hidden = false;
  if (undo) $("undo").focus();
}

// --- list ---

async function findOpenTab(item) {
  const tabs = await browser.tabs.query({ windowId });
  return tabs.find((tab) => pageAddress(tab.url) === pageAddress(item.url));
}

async function openItem(item, newTab = false) {
  const open = newTab ? undefined : await findOpenTab(item);
  if (open) await browser.tabs.update(open.id, { active: true });
  else await browser.tabs.create({ windowId, url: openingAddress(item.url), active: !newTab });
}

async function searchLive(item) {
  const { live } = tradeSearch(item.url);
  const open = await findOpenTab(item);
  if (!open) await browser.tabs.create({ windowId, url: live });
  // Loading a search that is already live would restart it.
  else await browser.tabs.update(open.id, open.url === live ? { active: true } : { active: true, url: live });
}

async function openAll(items) {
  const open = new Set((await browser.tabs.query({ windowId })).map((tab) => pageAddress(tab.url)));
  for (const item of items) {
    if (!open.has(pageAddress(item.url))) {
      await browser.tabs.create({ windowId, url: openingAddress(item.url), active: false });
    }
  }
}

// Deletes what matches and offers to put exactly that back.
async function deleteSaved(text, isFolder, isItem) {
  const before = await updateSaved((saved) => ({
    folders: saved.folders.filter((folder) => !isFolder(folder)),
    items: saved.items.filter((item) => !isItem(item)),
  }));
  showNotice(text, (saved) => {
    putBack(saved.folders, before.folders, isFolder);
    const known = new Set(saved.items.map((item) => pageAddress(item.url)));
    putBack(saved.items, before.items, (item) => isItem(item) && !known.has(pageAddress(item.url)));
    return saved;
  });
}

function putBack(list, before, wasDeleted) {
  before.forEach((entry, index) => {
    if (wasDeleted(entry)) list.splice(index, 0, entry);
  });
}

const deleteItem = (item) => deleteSaved(`Deleted “${item.name}”.`, () => false, ({ id }) => id === item.id);

function tool(name, title, id, onclick) {
  const button = element("button", { type: "button", className: "tool", title, ariaLabel: title, onclick }, icon(UI_ICONS[name]));
  button.dataset.key = `${name} ${id}`;
  return button;
}

function itemRow(item) {
  const choosing = item.id === choosingColourFor;
  const colour = element("button", {
    type: "button",
    className: "lead",
    title: `Change the colour of ${item.name}`,
    ariaLabel: `Change the colour of ${item.name}`,
    ariaExpanded: String(choosing),
    onclick: () => chooseColourFor(choosing ? null : item.id),
  }, markerFace(item.marker));
  colour.dataset.key = `colour ${item.id}`;
  const open = element("button", {
    type: "button",
    className: "open text",
    title: `${item.name}\n${item.url}`,
    textContent: item.name,
    onclick: (event) => openItem(item, event.ctrlKey || event.metaKey),
    onauxclick: (event) => { if (event.button === 1) openItem(item, true); },
  });
  open.dataset.key = `open ${item.id}`;
  const row = element(
    "div",
    { className: "row" },
    colour,
    open,
    ...(tradeSearch(item.url) ? [tool("zap", `Search live for ${item.name}`, item.id, () => searchLive(item))] : []),
    tool("pencil", `Edit ${item.name}`, item.id, () => editItem(item)),
    tool("trash", `Delete ${item.name}`, item.id, () => deleteItem(item)),
  );
  return element("div", {}, row, ...(choosing ? [palette(item)] : []));
}

function chooseColourFor(id) {
  choosingColourFor = id;
  return render();
}

function palette(item) {
  const choices = Object.entries(MARKERS).map(([marker, title]) => element("button", {
    type: "button",
    title,
    ariaLabel: title,
    ariaPressed: String(marker === item.marker),
    onclick: () => setColour(item, marker),
  }, markerFace(marker)));
  return element("div", {
    className: "palette",
    role: "group",
    ariaLabel: `Colour of ${item.name}`,
    onkeydown: async (event) => {
      if (event.key !== "Escape") return;
      await chooseColourFor(null);
      focusKey(`colour ${item.id}`);
    },
  }, ...choices);
}

async function setColour({ id }, marker) {
  choosingColourFor = null;
  await updateSaved((saved) => ({
    ...saved,
    items: saved.items.map((item) => (item.id === id ? { ...item, marker } : item)),
  }));
  await render();
  focusKey(`colour ${id}`);
}

function folderSection(folder, items) {
  // Buttons inside a summary would also toggle the folder.
  const only = (action) => (event) => { event.preventDefault(); action(); };
  const summary = element(
    "summary",
    {},
    icon(UI_ICONS["chevron-right"]),
    element("span", { className: "lead" }, folderIcon(folder.icon)),
    element("span", { className: "text", textContent: folder.name, title: folder.name }),
    element("span", { className: "count", textContent: items.length, title: `${items.length} saved` }),
    ...(items.length ? [tool("external-link", `Open all ${items.length} in ${folder.name}`, folder.id, only(() => openAll(items)))] : []),
    tool("pencil", `Edit folder ${folder.name}`, folder.id, only(() => openFolderForm(folder))),
  );
  summary.dataset.key = `open ${folder.id}`;
  return element(
    "details",
    {
      open: !closedFolders.has(folder.id),
      ontoggle: (event) => {
        if (event.target.open) closedFolders.delete(folder.id);
        else closedFolders.add(folder.id);
      },
    },
    summary,
    element(
      "div",
      { className: "items" },
      ...(items.length
        ? items.map(itemRow)
        : [element("p", { className: "hint", textContent: "Empty. Choose this folder when you save a page." })]),
    ),
  );
}

async function render() {
  const { folders, items } = await getSaved();
  // Rebuilding the list must not take the focus away from keyboard users.
  const focused = $("list").contains(document.activeElement) ? document.activeElement.dataset.key : null;
  $("list").replaceChildren(
    ...folders.map((folder) => folderSection(folder, items.filter((item) => item.folderId === folder.id))),
    ...items.filter((item) => !item.folderId).map(itemRow),
  );
  $("empty").hidden = folders.length + items.length > 0;
  if (focused) focusKey(focused);
}

function focusKey(key) {
  const target = document.querySelector(`[data-key="${CSS.escape(key)}"]`);
  (target ?? $("save-tab")).focus();
}

// --- forms ---

// Shows one of the two forms, or the list when there is none. The list is out of
// reach while a form is open, so that nothing changes underneath it.
function showForm(form) {
  const page = document.scrollingElement;
  if (form && !$("browse").hidden) scrollPosition = page.scrollTop;
  for (const id of ["form", "folder-form"]) $(id).hidden = id !== form;
  $("browse").hidden = Boolean(form);
  if (form) $("notice").hidden = true;
  page.scrollTop = form ? 0 : scrollPosition;
}

function updateHints() {
  $("new-folder").hidden = $("folder").value !== NEW_FOLDER;
  $("no-search").hidden = !isTradeWithoutSearch($("url").value);
}

async function openForm(title, { name, marker, url, below, folderId }) {
  $("form-title").textContent = title;
  const { folders } = await getSaved();
  $("folder").replaceChildren(
    new Option("No folder", ""),
    ...folders.map((folder) => new Option(folder.name, folder.id)),
    new Option("New folder…", NEW_FOLDER),
  );
  $("folder").value = folderId ?? "";
  $("new-folder-name").value = "";
  $("name").value = name;
  $("url").value = url;
  $("below").checked = below;
  chooseMarker(marker);
  updateHints();
  $("error").hidden = true;
  showForm("form");
  $("name").focus();
  $("name").select();
}

async function closeForm() {
  const focus = returnTo;
  returnTo = null;
  editing = null;
  editingFolder = null;
  sourceTab = null;
  showForm(null);
  await render();
  if (focus) focusKey(focus);
}

function editItem(item) {
  editing = item;
  sourceTab = null;
  returnTo = `pencil ${item.id}`;
  return openForm("Edit saved page", item);
}

async function saveTab(tab) {
  const address = pageAddress(tab.url);
  if (!address) {
    showNotice("Only web pages can be saved.");
    return;
  }
  const { items } = await getSaved();
  const label = await getShownLabel(tab);
  // Saving a page twice edits the first entry.
  editing = items.find((item) => pageAddress(item.url) === address) ?? null;
  sourceTab = tab;
  const title = label?.marker && tab.title.startsWith(label.marker)
    ? tab.title.slice(label.marker.length).trim()
    : tab.title;
  returnTo = "save-tab";
  await openForm(editing ? "Already saved: edit it" : "Save this tab", {
    url: openingAddress(tab.url), below: false, folderId: null,
    ...editing,
    // Every trade page has the same title, so it would be a useless name.
    name: label?.name || (isTradeSite(new URL(tab.url)) ? "" : title),
    marker: label?.marker ?? "",
  });
}

async function submit() {
  const address = parseWebAddress($("url").value.trim());
  const name = cleanText($("name").value);
  const folderName = cleanText($("new-folder-name").value);
  const choice = $("folder").value;
  if (!address) throw new Error("The address must start with http or https.");
  if (!name) throw new Error("Give it a name.");
  if (choice === NEW_FOLDER && !folderName) throw new Error("Give the new folder a name.");

  const item = {
    id: editing?.id ?? crypto.randomUUID(),
    name,
    marker: chosenMarker(),
    url: address.href,
    below: $("below").checked,
    folderId: choice || null,
  };
  await updateSaved((saved) => {
    const duplicate = saved.items.some(
      (other) => other.id !== item.id && pageAddress(other.url) === pageAddress(item.url),
    );
    if (duplicate) throw new Error("Another entry already has this address.");
    if (choice === NEW_FOLDER) {
      item.folderId = crypto.randomUUID();
      saved.folders.push({ id: item.folderId, name: folderName, icon: "folder" });
    }
    const index = saved.items.findIndex(({ id }) => id === item.id);
    if (index < 0) saved.items.push(item);
    else saved.items[index] = item;
    return saved;
  });
  // From now on the tab follows the saved page instead of its own label.
  if (sourceTab && findSaved([item], sourceTab.url)) await resetLabel(sourceTab.id);
  closeForm();
}

function buildIconPicker() {
  for (const name of Object.keys(FOLDER_ICONS)) addIconChoice(name, name.replace(/-\d+$/, "").replaceAll("-", " "));
}

function addIconChoice(value, title) {
  const radio = element("input", { type: "radio", name: "icon", value, ariaLabel: title });
  const choice = element("label", { title }, radio, element("span", {}, folderIcon(value)));
  if (isCustomIcon(value)) {
    document.querySelector("#icons .custom")?.remove();
    choice.className = "custom";
    $("icons").prepend(choice);
  } else {
    $("icons").append(choice);
  }
  return radio;
}

function openFolderForm(folder = null) {
  editingFolder = folder;
  returnTo = folder ? `pencil ${folder.id}` : "add-folder";
  $("folder-title").textContent = folder ? "Edit folder" : "New folder";
  $("delete-folder").hidden = !folder;
  $("delete-folder").textContent = "Delete folder and its pages";
  const chosen = isFolderIcon(folder?.icon) ? folder.icon : "folder";
  document.querySelector("#icons .custom")?.remove();
  if (isCustomIcon(chosen)) addIconChoice(chosen, "Your image");
  for (const radio of document.querySelectorAll("[name=icon]")) radio.checked = radio.value === chosen;
  $("folder-name").value = folder?.name ?? "";
  $("folder-error").hidden = true;
  showForm("folder-form");
  $("folder-name").focus();
}

async function submitFolder() {
  const name = cleanText($("folder-name").value);
  if (!name) throw new Error("Give the folder a name.");
  const chosen = document.querySelector("[name=icon]:checked").value;
  const folder = { id: editingFolder?.id ?? crypto.randomUUID(), name, icon: chosen };
  await updateSaved((saved) => {
    const index = saved.folders.findIndex(({ id }) => id === folder.id);
    if (index < 0) saved.folders.push(folder);
    else saved.folders[index] = folder;
    return saved;
  });
  closeForm();
}

async function deleteFolder() {
  const { id, name } = editingFolder;
  returnTo = null;
  await closeForm();
  await deleteSaved(
    `Deleted the folder “${name}” and its pages.`,
    (folder) => folder.id === id,
    (item) => item.folderId === id,
  );
}

// --- backup ---

async function exportBackup() {
  const text = JSON.stringify({ app: "nametag", ...(await getSaved()) }, null, 2);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  element("a", { href: url, download: `nametag-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function importBackup(file) {
  if (file.size > MAX_BACKUP_BYTES) throw new Error("This file is too large for a backup.");
  let backup;
  try {
    backup = JSON.parse(await file.text());
  } catch {
    throw new Error("This is not a Nametag backup file.");
  }
  const before = await updateSaved((saved) => mergeBackup(saved, backup));
  const old = new Set([...before.folders, ...before.items].map(({ id }) => id));
  const after = await getSaved();
  const added = new Set([...after.folders, ...after.items].map(({ id }) => id).filter((id) => !old.has(id)));
  if (!added.size) {
    showNotice("Everything in this file is already saved.");
    return;
  }
  const pages = after.items.length - before.items.length;
  showNotice(`Added ${pages} ${pages === 1 ? "page" : "pages"} from the backup.`, (saved) => ({
    folders: saved.folders.filter((folder) => !added.has(folder.id) || saved.items.some((item) => item.folderId === folder.id && !added.has(item.id))),
    items: saved.items.filter((item) => !added.has(item.id)),
  }));
}

// --- wiring ---

async function takeTabToSave() {
  const tabId = await browser.runtime.sendMessage({ type: "takeTabToSave", windowId });
  if (tabId !== undefined && tabId !== null) await saveTab(await browser.tabs.get(tabId));
}

$("save-tab").addEventListener("click", async () => saveTab(await activeTab()));
$("cancel").addEventListener("click", closeForm);
$("folder").addEventListener("change", () => {
  updateHints();
  if (!$("new-folder").hidden) $("new-folder-name").focus();
});
$("url").addEventListener("input", updateHints);
async function showErrors(id, action) {
  try {
    $(id).hidden = true;
    await action();
  } catch (error) {
    $(id).textContent = error.message;
    $(id).hidden = false;
  }
}
$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  showErrors("error", submit);
});
$("add-folder").addEventListener("click", () => openFolderForm());
$("folder-cancel").addEventListener("click", closeForm);
$("delete-folder").addEventListener("click", deleteFolder);
$("folder-form").addEventListener("submit", (event) => {
  event.preventDefault();
  showErrors("folder-error", submitFolder);
});
$("choose-image").addEventListener("click", () => $("image-file").click());
$("image-file").addEventListener("change", async ({ target }) => {
  const [file] = target.files;
  await showErrors("folder-error", async () => {
    if (file) addIconChoice(await readIcon(file), "Your image").checked = true;
  });
  target.value = "";
});
for (const form of ["form", "folder-form"]) {
  $(form).addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeForm();
  });
}
$("undo").addEventListener("click", async () => {
  await updateSaved(undoChange);
  $("notice").hidden = true;
  $("save-tab").focus();
});
$("export").addEventListener("click", exportBackup);
$("import").addEventListener("click", () => $("import-file").click());
$("import-file").addEventListener("change", async ({ target }) => {
  try {
    if (target.files[0]) await importBackup(target.files[0]);
  } catch (error) {
    showNotice(error.message);
  }
  target.value = "";
});

browser.storage.onChanged.addListener(render);
browser.runtime.onMessage.addListener((message) => {
  if (message.type === "tabToSave") takeTabToSave();
});

async function start() {
  buildMarkerPicker();
  buildIconPicker();
  for (const [id, name] of [
    ["save-tab", "plus"], ["add-folder", "folder-plus"], ["choose-image", "image-plus"],
    ["export", "download"], ["import", "upload"],
  ]) {
    $(id).prepend(icon(UI_ICONS[name]));
  }
  for (const id of ["save-tab", "add-folder"]) $(id).dataset.key = id;
  windowId = (await browser.windows.getCurrent()).id;
  await render();
  await takeTabToSave();
}
start();
