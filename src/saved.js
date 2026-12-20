// Saved pages: an address with a name, a colour and optionally a folder.
// A tab showing a saved page gets that name and colour by itself.
const MAX_SAVED = 2000;

const getSaved = async () =>
  (await browser.storage.local.get("saved")).saved ?? { folders: [], items: [] };
const setSaved = (saved) => browser.storage.local.set({ saved });

// Applies a change and returns the state before it, so it can be undone.
async function updateSaved(change) {
  const before = await getSaved();
  await setSaved(change(structuredClone(before)));
  return before;
}

function parseWebAddress(text) {
  try {
    const url = new URL(text);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

const isTradeSite = (url) => /(^|\.)pathofexile\.com$/.test(url.hostname);

// The part of an address that identifies a page. A live trade search is the
// same search, and a #fragment only counts when the site uses it as a path.
function pageAddress(text) {
  const url = parseWebAddress(text);
  if (!url) return null;
  let path = url.pathname.replace(/\/+$/, "");
  if (isTradeSite(url)) path = path.replace(/^(\/trade2?\/search\/.+)\/live$/, "$1");
  const fragment = url.hash.startsWith("#/") ? url.hash : "";
  return url.origin + path + url.search + fragment;
}

// True on the trade site before a search has been run: its address would
// stand for the whole league instead of one search.
function isTradeWithoutSearch(text) {
  const url = parseWebAddress(text);
  if (!url || !isTradeSite(url)) return false;
  const [section, kind, ...rest] = url.pathname.split("/").filter(Boolean);
  if (!/^trade2?$/.test(section)) return false;
  if (["poe2", "xbox", "sony"].includes(rest[0])) rest.shift();
  return !kind || rest.filter((part) => part !== "live").length < 2;
}

// The two addresses of one trade search: its results, and waiting for new ones.
function tradeSearch(text) {
  const url = parseWebAddress(text);
  if (!url || isTradeWithoutSearch(text) || !isTradeSite(url) || !/^\/trade2?\/search\//.test(url.pathname)) return null;
  url.pathname = url.pathname.replace(/\/+$/, "").replace(/\/live$/, "");
  const results = url.href;
  url.pathname += "/live";
  return { results, live: url.href };
}

// A live search only shows items listed from then on, so open the results.
const openingAddress = (text) => tradeSearch(text)?.results ?? text;

// An exact match wins, then the most specific entry that covers pages below it.
function findSaved(items, text) {
  const address = pageAddress(text);
  if (!address) return undefined;
  let best;
  let bestLength = -1;
  for (const item of items) {
    const saved = pageAddress(item.url);
    if (saved === address) return item;
    if (!item.below || !saved) continue;
    const base = saved.split(/[?#]/)[0];
    const covers = address === base || ["/", "?", "#"].some((next) => address.startsWith(base + next));
    if (covers && base.length > bestLength) {
      best = item;
      bestLength = base.length;
    }
  }
  return best;
}

const cleanText = (text) => (typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 200) : "");

// Custom icons are stored as small PNG images. Nothing else may be used as an
// image, because backup files come from outside.
const isCustomIcon = (value) =>
  typeof value === "string" && value.length < 30_000 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value);
const isFolderIcon = (value) => isCustomIcon(value) || Object.hasOwn(FOLDER_ICONS, value);

// Adds the entries of a backup file. The file is untrusted: only known fields
// with valid values are taken over, and pages that are already saved are skipped.
function mergeBackup(saved, backup) {
  if (!Array.isArray(backup?.folders) || !Array.isArray(backup?.items)) {
    throw new Error("This is not a Nametag backup file.");
  }
  const known = new Set(saved.items.map((item) => pageAddress(item.url)));
  const folderIds = new Map();
  for (const folder of backup.folders) {
    const name = cleanText(folder?.name);
    if (!name) continue;
    let existing = saved.folders.find((other) => other.name === name);
    if (!existing) {
      existing = { id: crypto.randomUUID(), name, icon: isFolderIcon(folder.icon) ? folder.icon : "folder" };
      saved.folders.push(existing);
    }
    folderIds.set(folder.id, existing.id);
  }
  for (const item of backup.items) {
    const name = cleanText(item?.name);
    const address = pageAddress(item?.url);
    if (!name || !address || known.has(address)) continue;
    known.add(address);
    saved.items.push({
      id: crypto.randomUUID(),
      name,
      marker: Object.hasOwn(MARKERS, item.marker) ? item.marker : "",
      url: new URL(item.url).href,
      below: item.below === true,
      folderId: folderIds.get(item.folderId) ?? null,
    });
  }
  if (saved.items.length > MAX_SAVED || saved.folders.length > MAX_SAVED) {
    throw new Error(`Nametag can hold up to ${MAX_SAVED} saved pages.`);
  }
  return saved;
}
