// Shared by the background script, the popup and the sidebar.
const MARKERS = {
  "": "None",
  "🔴": "Red",
  "🟠": "Orange",
  "🟡": "Yellow",
  "🟢": "Green",
  "🔵": "Blue",
  "🟣": "Purple",
  "🟤": "Brown",
};

// The label given to this one tab by hand.
const getOwnLabel = (tabId) => browser.sessions.getTabValue(tabId, "label");

// What the tab shows: its own label first, then that of the saved page. An own
// marker of "" means the colour was removed on purpose.
async function getShownLabel(tab) {
  const [own, saved] = await Promise.all([getOwnLabel(tab.id), getSaved()]);
  const item = findSaved(saved.items, tab.url);
  const name = own?.name || item?.name || "";
  const marker = own?.marker ?? item?.marker ?? "";
  return name || marker ? { name, marker } : null;
}

// Returns false if Firefox doesn't let extensions touch the tab's page.
async function showLabel(tab) {
  try {
    await browser.tabs.sendMessage(tab.id, { type: "setLabel", label: await getShownLabel(tab) });
    return true;
  } catch {
    // Unloaded tabs pick the label up when they load; protected pages never do.
    return tab.discarded;
  }
}

async function saveLabel(tabId, changes) {
  const tab = await browser.tabs.get(tabId);
  const label = { ...(await getOwnLabel(tabId)), ...changes };
  const hidesSavedMarker =
    label.marker === "" && Boolean(findSaved((await getSaved()).items, tab.url)?.marker);
  if (label.name || label.marker || hidesSavedMarker) {
    await browser.sessions.setTabValue(tabId, "label", label);
  } else {
    await browser.sessions.removeTabValue(tabId, "label");
  }
  return showLabel(tab);
}

async function resetLabel(tabId) {
  await browser.sessions.removeTabValue(tabId, "label");
  return showLabel(await browser.tabs.get(tabId));
}

// Like Firefox's own tab menu: act on the selection if the tab is part of it.
async function affectedTabIds(tab) {
  const highlighted = await browser.tabs.query({ highlighted: true, windowId: tab.windowId });
  const ids = highlighted.map((t) => t.id);
  return ids.includes(tab.id) ? ids : [tab.id];
}
