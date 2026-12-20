// The page's own title is kept on the root element so that it survives an
// extension reload, when document.title already holds our label.
const root = document.documentElement;
let label = null;
let refreshTimer = null;

function compose(original) {
  return `${label.marker || ""} ${label.name || original}`.trim();
}

function refresh() {
  if (!label) return;

  const known = root.dataset.tabLabelOriginal;
  if (known === undefined || document.title !== compose(known)) {
    // The page set a new title. Drop our marker if it built on the old one.
    let original = document.title;
    if (label.marker && original.startsWith(label.marker)) {
      original = original.slice(label.marker.length).trim();
    }
    root.dataset.tabLabelOriginal = original;
  }

  const wanted = compose(root.dataset.tabLabelOriginal);
  if (document.title !== wanted) document.title = wanted;
}

// Delayed so that a page which keeps forcing its own title can't trap the tab
// in an endless loop with us.
function scheduleRefresh() {
  refreshTimer ??= setTimeout(() => {
    refreshTimer = null;
    refresh();
  }, 100);
}

function setLabel(next) {
  if (label?.name === next?.name && label?.marker === next?.marker) return;
  const original = root.dataset.tabLabelOriginal;
  if (label && original !== undefined) {
    document.title = original;
    delete root.dataset.tabLabelOriginal;
  }
  label = next || null;
  refresh();
}

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "setLabel") setLabel(message.label);
});

if (document.head) {
  new MutationObserver(scheduleRefresh).observe(document.head, {
    childList: true,
    characterData: true,
    subtree: true,
  });
}

browser.runtime.sendMessage({ type: "getLabel" }).then((saved) => {
  if (saved && !label) {
    label = saved;
    refresh();
  }
});
