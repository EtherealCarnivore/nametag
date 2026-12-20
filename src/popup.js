const NO_GROUP = browser.tabGroups.TAB_GROUP_ID_NONE;
// Set when opened as a window of its own rather than from the toolbar button.
const dialogTabId = new URLSearchParams(location.search).get("tab");

let target;
let selectedIds;
let initialMarker;
let groups;

function showGroupOptions() {
  const choice = $("group").value;
  $("group-options").hidden = choice === "none";
  const group = groups.find((g) => String(g.id) === choice);
  $("group-name").value = group?.title ?? "";
  $("group-color").value = group?.color ?? "blue";
}

async function load() {
  target = dialogTabId === null
    ? (await browser.tabs.query({ active: true, currentWindow: true }))[0]
    : await browser.tabs.get(Number(dialogTabId));
  selectedIds = await affectedTabIds(target);
  if (selectedIds.length > 1) {
    $("selection").textContent =
      `${selectedIds.length} tabs selected: colour and group changes apply to all, the name to one.`;
    $("selection").hidden = false;
  }

  initialMarker = (await getShownLabel(target))?.marker ?? "";
  $("name").value = (await getOwnLabel(target.id))?.name ?? "";
  $("name").placeholder = target.title;
  chooseMarker(initialMarker);

  groups = await browser.tabGroups.query({ windowId: target.windowId });
  for (const group of groups) {
    $("group").add(new Option(group.title || `Unnamed (${group.color})`, group.id), $("group").options.length - 1);
  }
  $("group").value = target.groupId === NO_GROUP ? "none" : String(target.groupId);
  showGroupOptions();
  $("name").focus();
}

async function saveGroup() {
  const choice = $("group").value;
  if (choice === "none") {
    if (target.groupId !== NO_GROUP) await browser.tabs.ungroup(selectedIds);
    return;
  }
  const groupId = await browser.tabs.group(
    choice === "new"
      ? { tabIds: selectedIds, createProperties: { windowId: target.windowId } }
      : { tabIds: selectedIds, groupId: Number(choice) },
  );
  await browser.tabGroups.update(groupId, {
    title: cleanText($("group-name").value),
    color: $("group-color").value,
  });
}

async function save() {
  const name = cleanText($("name").value);
  const marker = chosenMarker();
  let applied = await saveLabel(target.id, marker === initialMarker ? { name } : { name, marker });
  if (marker !== initialMarker) {
    for (const id of selectedIds) {
      if (id !== target.id) applied = (await saveLabel(id, { marker })) && applied;
    }
  }
  await saveGroup();
  if (!applied && (name || marker)) {
    throw new Error("Firefox doesn't let extensions change the title of this page. Grouping still works.");
  }
}

async function run(action) {
  $("error").hidden = true;
  try {
    await action();
    window.close();
  } catch (error) {
    $("error").textContent = error.message;
    $("error").hidden = false;
  }
}

$("group").addEventListener("change", showGroupOptions);
$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  run(save);
});
$("reset").addEventListener("click", () =>
  run(() => resetLabel(target.id)),
);

if (dialogTabId !== null) {
  document.body.classList.add("fluid");
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") window.close();
  });
  // Fit the window to its content, which grows with the group options.
  new ResizeObserver(() => {
    const height = outerHeight - innerHeight + document.body.offsetHeight;
    browser.windows.update(browser.windows.WINDOW_ID_CURRENT, { height });
  }).observe(document.body);
}

buildMarkerPicker();
load();
