// Shared by the popup and the sidebar.
const $ = (id) => document.getElementById(id);

function element(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

const markerFace = (marker) => element("span", { textContent: marker, className: marker ? "" : "none" });

function buildMarkerPicker() {
  for (const [marker, title] of Object.entries(MARKERS)) {
    const radio = element("input", { type: "radio", name: "marker", value: marker, ariaLabel: title });
    $("markers").append(element("label", { title }, radio, markerFace(marker)));
  }
}

const chosenMarker = () => document.querySelector("[name=marker]:checked").value;
function chooseMarker(marker) {
  document.querySelector(`[name=marker][value="${marker}"]`).checked = true;
}

// --- icons ---

function icon(shapes) {
  const create = (tag, attributes) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  };
  const svg = create("svg", { viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" });
  svg.append(...shapes.map(([tag, attributes]) => create(tag, attributes)));
  return svg;
}

// A folder's icon is the name of a built-in one or an image made by readIcon().
function folderIcon(value) {
  if (isCustomIcon(value)) return element("img", { className: "icon", src: value, alt: "" });
  return icon(FOLDER_ICONS[isFolderIcon(value) ? value : "folder"]);
}

const ICON_SIZE = 48;

// Redraws a chosen image as a small PNG, so that nothing else in the file is kept.
async function readIcon(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = element("img", { src: url });
    await image.decode();
    // An SVG without a size of its own reports 0.
    const width = image.naturalWidth || ICON_SIZE;
    const height = image.naturalHeight || ICON_SIZE;
    const scale = ICON_SIZE / Math.max(width, height);
    const canvas = element("canvas", { width: ICON_SIZE, height: ICON_SIZE });
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(
      image,
      (ICON_SIZE - width * scale) / 2, (ICON_SIZE - height * scale) / 2,
      width * scale, height * scale,
    );
    return canvas.toDataURL("image/png");
  } catch {
    throw new Error("Firefox can't read this file as an image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
