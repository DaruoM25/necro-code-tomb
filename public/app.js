// Entry point of the dashboard: wires data, filters, ritual, shared exorcism state and the 2D/3D toggle.
import { NoDataError, loadState, postExorcise } from "./js/api.js";
import { loadCryptModule, wireViewToggle } from "./js/cryptSwitch.js";
import { attachExorcism } from "./js/exorcism.js";
import { onLanguageChange } from "./js/i18n.js";
import { wireLanguageSwitch } from "./js/language.js";
import { ALL_ZONES, filterFiles, summarize, zonesOf } from "./js/model.js";
import { renderFatal, renderGrid, renderSource, renderSummary, renderZoneOptions, required } from "./js/view.js";

/** @typedef {import("./js/api.js").ApiOptions} ApiOptions */
/** @typedef {import("./js/api.js").LoadedState} LoadedState */
/** @typedef {import("./js/api.js").ExorciseOutcome} ExorciseOutcome */
/** @typedef {import("./js/model.js").BandId} BandId */
/** @typedef {import("./js/cryptSwitch.js").CryptLoader} CryptLoader */
/** @typedef {import("./js/cryptSwitch.js").CryptSwitch} CryptSwitch */
/** @typedef {import("./js/3d/crypt.js").CryptOptions} CryptOptions */

/**
 * Test seams: the crypt loader and rendering hooks (fake renderer, frame scheduler).
 * @typedef {object} BootDeps
 * @property {CryptLoader} [loadCrypt]
 * @property {Pick<CryptOptions, "rendererFactory" | "requestFrame" | "cancelFrame" | "reducedMotion">} [crypt]
 */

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
 * Boots the dashboard inside `doc`. Resolves with the loaded state (null on failure)
 * and the 2D/3D switch.
 * @param {Document} doc
 * @param {ApiOptions} [api]
 * @param {BootDeps} [deps]
 * @returns {Promise<{ loaded: LoadedState | null, view: CryptSwitch }>}
 */
export async function boot(doc, api = {}, deps = {}) {
  const banner = required(doc, "#source-banner");
  const grid = required(doc, "#tomb-grid");
  const counter = required(doc, "#visible-count");
  const zoneSelect = required(doc, "#zone-filter");
  wireLanguageSwitch(doc);
  /** Exorcisms of this session, shared by the 2D grid and the 3D crypt. */
  /** @type {Map<string, ExorciseOutcome>} */
  const exorcised = new Map();
  /** @type {LoadedState | null} */
  let loaded = null;
  let refresh = () => undefined;
  /** @param {string} filePath */
  const exorcise = (filePath) => postExorcise(filePath, api);

  const view = wireViewToggle(doc, {
    load: deps.loadCrypt ?? loadCryptModule,
    mountOptions: () =>
      loaded === null
        ? null
        : {
            ...deps.crypt,
            state: loaded.state,
            canExorcise: loaded.source === "daemon",
            exorcise,
            exorcisedOutcome: (path) => exorcised.get(path),
            onExorcised: (outcome) => {
              if (!outcome.ok) return;
              exorcised.set(outcome.filePath, outcome);
              refresh();
            },
          },
  });

  try {
    loaded = await loadState(api);
  } catch (error) {
    const fatal = error instanceof NoDataError ? error.detail : error instanceof Error ? error.message : String(error);
    renderFatal(banner, fatal);
    onLanguageChange(() => renderFatal(banner, fatal));
    grid.replaceChildren();
    counter.textContent = "0";
    return { loaded: null, view };
  }

  const { state } = loaded;
  const canExorcise = loaded.source === "daemon";
  renderSource(banner, loaded);
  renderSummary(doc, summarize(state));
  if (zoneSelect instanceof HTMLSelectElement) renderZoneOptions(zoneSelect, zonesOf(state.files));

  refresh = () => {
    const visible = filterFiles(state.files, readFilters(doc));
    renderGrid(grid, visible, { canExorcise, exorcised });
    counter.textContent = String(visible.length);
  };
  zoneSelect.addEventListener("change", refresh);
  for (const input of doc.querySelectorAll('input[name="band"]')) input.addEventListener("change", refresh);
  attachExorcism(grid, exorcise, (outcome) => {
    if (!outcome.ok) return;
    exorcised.set(outcome.filePath, outcome);
    view.illuminate(outcome.filePath);
  });
  refresh();
  const current = loaded;
  onLanguageChange(() => {
    renderSource(banner, current);
    renderSummary(doc, summarize(state));
    if (zoneSelect instanceof HTMLSelectElement) renderZoneOptions(zoneSelect, zonesOf(state.files));
    refresh();
  });
  // The user may have switched to 3D before the state arrived.
  view.retry();
  return { loaded, view };
}

// Auto-start only on the real page (index.html sets data-necro-app="auto"), never in tests.
if (typeof document !== "undefined" && document.documentElement.dataset["necroApp"] === "auto") {
  void boot(document);
}
