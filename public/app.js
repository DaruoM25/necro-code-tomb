// Entry point of the 2D fallback dashboard: wires data, filters, ritual and view toggle.
import { loadState, postExorcise } from "./js/api.js";
import { attachExorcism } from "./js/exorcism.js";
import { ALL_ZONES, filterFiles, summarize, zonesOf } from "./js/model.js";
import { renderFatal, renderGrid, renderSource, renderSummary, renderZoneOptions, required } from "./js/view.js";

/** @typedef {import("./js/api.js").ApiOptions} ApiOptions */
/** @typedef {import("./js/api.js").LoadedState} LoadedState */
/** @typedef {import("./js/model.js").BandId} BandId */

/** @type {readonly BandId[]} */
const BAND_IDS = ["healthy", "aging", "cursed"];

/**
 * @param {ParentNode} root
 * @returns {{ zone: string, bands: Set<BandId> }}
 */
function readFilters(root) {
  const select = required(root, "#zone-filter");
  const zone = select instanceof HTMLSelectElement ? select.value || ALL_ZONES : ALL_ZONES;
  const checked = [...root.querySelectorAll('input[name="band"]:checked')]
    .map((input) => (input instanceof HTMLInputElement ? input.value : ""))
    .filter(/** @returns {value is BandId} */ (value) => BAND_IDS.some((id) => id === value));
  return { zone, bands: new Set(checked) };
}

/**
 * Switches between the 2D dashboard and the (future) 3D crypt.
 * @param {ParentNode} root
 */
function wireViewToggle(root) {
  const toggle = required(root, "#view-toggle");
  const view2d = required(root, "#view-2d");
  const view3d = required(root, "#view-3d");
  toggle.addEventListener("click", () => {
    const show3d = toggle.getAttribute("aria-pressed") !== "true";
    toggle.setAttribute("aria-pressed", String(show3d));
    toggle.textContent = show3d ? "Vue 2D" : "Vue 3D";
    view2d.hidden = show3d;
    view3d.hidden = !show3d;
  });
}

/**
 * Boots the dashboard inside `doc`. Resolves with the loaded state, or null on failure.
 * @param {Document} doc
 * @param {ApiOptions} [api]
 * @returns {Promise<LoadedState | null>}
 */
export async function boot(doc, api = {}) {
  const banner = required(doc, "#source-banner");
  const grid = required(doc, "#tomb-grid");
  const counter = required(doc, "#visible-count");
  const zoneSelect = required(doc, "#zone-filter");
  wireViewToggle(doc);

  /** @type {LoadedState} */
  let loaded;
  try {
    loaded = await loadState(api);
  } catch (error) {
    renderFatal(banner, error instanceof Error ? error.message : String(error));
    grid.replaceChildren();
    counter.textContent = "0";
    return null;
  }

  const { state } = loaded;
  const canExorcise = loaded.source === "daemon";
  renderSource(banner, loaded);
  renderSummary(doc, summarize(state));
  if (zoneSelect instanceof HTMLSelectElement) renderZoneOptions(zoneSelect, zonesOf(state.files));

  const refresh = () => {
    const visible = filterFiles(state.files, readFilters(doc));
    renderGrid(grid, visible, { canExorcise });
    counter.textContent = String(visible.length);
  };
  zoneSelect.addEventListener("change", refresh);
  for (const input of doc.querySelectorAll('input[name="band"]')) input.addEventListener("change", refresh);
  attachExorcism(grid, (filePath) => postExorcise(filePath, api));
  refresh();
  return loaded;
}

// Auto-start only on the real page (index.html sets data-necro-app="auto"), never in tests.
if (typeof document !== "undefined" && document.documentElement.dataset["necroApp"] === "auto") {
  void boot(document);
}
