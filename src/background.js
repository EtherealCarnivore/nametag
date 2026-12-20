const DIALOG_WIDTH = 380;
const DIALOG_HEIGHT = 360;
let dialogId = null;
// The tab chosen in the menu to be saved, until a sidebar picks it up.
let tabToSave = null;

async function openDialog(tab) {
  if (dialogId !== null) await browser.windows.remove(dialogId).catch(() => {});
  const parent = await browser.windows.get(tab.windowId);
  const position = {
    left: Math.round(parent.left + (parent.width - DIALOG_WIDTH) / 2),
    top: parent.top + 120,
  };
  const dialog = await browser.windows.create({
    type: "popup",
    url: `popup.html?tab=${tab.id}`,
    width: DIALOG_WIDTH,
    height: DIALOG_HEIGHT,
    allowScriptsToClose: true,
    ...position,
  });
  dialogId = dialog.id;
}

browser.windows.onRemoved.addListener((windowId) => {
  if (windowId === dialogId) dialogId = null;
});

function saveInSidebar(tab) {
  tabToSave = tab;
  // Must run synchronously: open() needs the click's user activation.
  browser.sidebarAction.open();
  // A sidebar that is already open won't load again, so tell it. If none is
  // listening yet, it asks by itself once it has loaded.
  browser.runtime.sendMessage({ type: "tabToSave" }).catch(() => {});
}

async function markTabs(tab, marker) {
  for (const id of await affectedTabIds(tab)) await saveLabel(id, { marker });
}

browser.menus.create({ id: "rename", title: "&Rename or group…", contexts: ["tab"] });
browser.menus.create({ id: "save", title: "&Save to sidebar…", contexts: ["tab"] });
browser.menus.create({ id: "separator", type: "separator", contexts: ["tab"] });
for (const [marker, title] of Object.entries(MARKERS)) {
  browser.menus.create({
    id: `marker-${marker}`,
    type: "radio",
    title: marker ? `${marker} ${title}` : "No colour",
    contexts: ["tab"],
  });
}

browser.menus.onShown.addListener(async (info, tab) => {
  if (!info.contexts.includes("tab")) return;
  const current = (await getShownLabel(tab))?.marker ?? "";
  const editable = /^(https?|file):/.test(tab.url);
  browser.menus.update("save", { enabled: /^https?:/.test(tab.url) });
  for (const marker of Object.keys(MARKERS)) {
    browser.menus.update(`marker-${marker}`, { checked: marker === current, enabled: editable });
  }
  browser.menus.refresh();
});

browser.menus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "rename") openDialog(tab);
  else if (info.menuItemId === "save") saveInSidebar(tab);
  else markTabs(tab, info.menuItemId.slice("marker-".length));
});

browser.commands.onCommand.addListener((command, tab) => openDialog(tab));

browser.runtime.onMessage.addListener((message, sender) => {
  if (message.type === "getLabel") return getShownLabel(sender.tab);
  if (message.type === "takeTabToSave" && tabToSave?.windowId === message.windowId) {
    const { id } = tabToSave;
    tabToSave = null;
    return Promise.resolve(id);
  }
});

// Sites such as the trade site change their address without loading a page.
browser.tabs.onUpdated.addListener((tabId, change, tab) => showLabel(tab), { properties: ["url"] });

browser.storage.onChanged.addListener(async () => {
  for (const tab of await browser.tabs.query({})) showLabel(tab);
});
