// Entry point of the dashboard: wires data, filters, ritual, shared exorcism state, the 2D/3D
// toggle, the project selector of the Crypt registry and the exhumation modal.
import { NoDataError, loadState, postExorcise } from "./js/api.js";
import { loadCryptModule, wireViewToggle } from "./js/cryptSwitch.js";
import { wireDisinter } from "./js/disinter.js";
import { attachExorcism } from "./js/exorcism.js";
import { wireExhume } from "./js/exhume.js";
import { onLanguageChange } from "./js/i18n.js";
import { wireLanguageSwitch } from "./js/language.js";
import { ALL_ZONES, filterFiles, summarize, zonesOf } from "./js/model.js";
import { wireProjectPicker } from "./js/projectPicker.js";
import { INTERNAL_ID, fetchRegistry, loadProject, postAudit, postProjectExorcise, postRemoveProject, upsertEntry } from "./js/projects.js";
import { renderFatal, renderGrid, renderSource, renderSummary, renderZoneOptions, required } from "./js/view.js";

/** @typedef {import("./js/api.js").ApiOptions} ApiOptions */
/** @typedef {import("./js/api.js").LoadedState} LoadedState */
/** @typedef {import("./js/api.js").ShownState} ShownState */
/** @typedef {import("./js/api.js").ExorciseOutcome} ExorciseOutcome */
/** @typedef {import("./js/model.js").BandId} BandId */
/** @typedef {import("./js/projects.js").ProjectEntry} ProjectEntry */
/** @typedef {import("./js/cryptSwitch.js").CryptLoader} CryptLoader */
/** @typedef {import("./js/cryptSwitch.js").CryptSwitch} CryptSwitch */
/** @typedef {import("./js/3d/crypt.js").CryptOptions} CryptOptions */

/**
 * Test seams: the crypt loader and rendering hooks (fake renderer, frame scheduler).
 * @typedef {object} BootDeps
 * @property {CryptLoader} [loadCrypt]
 * @property {Pick<CryptOptions, "rendererFactory" | "requestFrame" | "cancelFrame" | "reducedMotion">} [crypt]
 * @property {(message: string) => boolean} [confirm] replaces window.confirm (disinter confirmation)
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
 * Boots the dashboard inside `doc`. Resolves with the live state (null on failure) and the 2D/3D switch.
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
  /** Exorcisms of this session, per project, shared by the 2D grid and the 3D crypt. */
  /** @type {Map<string, Map<string, ExorciseOutcome>>} */
  const sessions = new Map();
  /** @type {Map<string, ExorciseOutcome>} */
  let exorcised = new Map();
  /** @type {ShownState | null} */
  let shown = null;
  /** @type {LoadedState | null} */
  let live = null;
  /** @type {ProjectEntry[]} */
  let registry = [];
  /** Audited projects are exorcised inside their own repository. */
  /** @param {string} filePath */
  const exorcise = (filePath) => (shown?.source === "project" ? postProjectExorcise(shown.project.id, filePath, api) : postExorcise(filePath, api));
  /** Every project can be exorcised while the daemon is online (never from the offline snapshot). */
  const canExorcise = () => live?.source === "daemon" && shown !== null && shown.source !== "fallback";

  const view = wireViewToggle(doc, {
    load: deps.loadCrypt ?? loadCryptModule,
    mountOptions: () =>
      shown === null
        ? null
        : {
            ...deps.crypt,
            state: shown.state,
            canExorcise: canExorcise(),
            exorcise,
            exorcisedOutcome: (path) => exorcised.get(path),
            onExorcised: (outcome) => {
              if (!outcome.ok) return;
              exorcised.set(outcome.filePath, outcome);
              refresh();
            },
          },
  });

  const refresh = () => {
    if (shown === null) return;
    const visible = filterFiles(shown.state.files, readFilters(doc));
    renderGrid(grid, visible, { canExorcise: canExorcise(), exorcised });
    counter.textContent = String(visible.length);
  };
  const renderHeader = () => {
    if (shown === null) return;
    renderSource(banner, shown, live?.source === "daemon");
    renderSummary(doc, summarize(shown.state));
    if (zoneSelect instanceof HTMLSelectElement) renderZoneOptions(zoneSelect, zonesOf(shown.state.files));
  };
  const disinter = wireDisinter(doc, {
    enabled: () => live?.source === "daemon",
    confirm: deps.confirm ?? ((message) => doc.defaultView?.confirm(message) ?? false),
    remove: (id) => postRemoveProject(id, api),
    onRemoved: (projects, removedId) => {
      registry = projects;
      sessions.delete(removedId);
      picker.set(registry, INTERNAL_ID);
      if (live !== null) display(live);
    },
    onFailed: (message) => renderFatal(banner, message),
  });
  /** Shows a project everywhere (header, 2D grid, rebuilt 3D crypt), without reloading the page. */
  /** @param {ShownState} next */
  const display = (next) => {
    shown = next;
    const key = next.source === "project" ? next.project.id : INTERNAL_ID;
    exorcised = sessions.get(key) ?? /** @type {Map<string, ExorciseOutcome>} */ (new Map());
    sessions.set(key, exorcised);
    disinter.show(next.source === "project" ? next.project : null);
    renderHeader();
    refresh();
    view.reset();
  };

  zoneSelect.addEventListener("change", refresh);
  for (const input of doc.querySelectorAll('input[name="band"]')) input.addEventListener("change", refresh);
  attachExorcism(grid, exorcise, (outcome) => {
    if (!outcome.ok) return;
    exorcised.set(outcome.filePath, outcome);
    view.illuminate(outcome.filePath);
  });

  /** @type {import("./js/i18n.js").Message | string | null} */
  let fatal = null;
  onLanguageChange(() => {
    if (shown === null && fatal !== null) renderFatal(banner, fatal);
    renderHeader();
    refresh();
  });

  const picker = wireProjectPicker(doc, (id) => {
    const previous = shown?.source === "project" ? shown.project.id : INTERNAL_ID;
    if (id === INTERNAL_ID) {
      if (live !== null) display(live);
      return;
    }
    const project = registry.find((entry) => entry.id === id);
    if (project === undefined) return;
    loadProject(project, api).then(display, (error) => {
      picker.select(previous);
      renderFatal(banner, { key: "project.loadFailed", params: { name: project.name, reason: error instanceof Error ? error.message : String(error) } });
    });
  });

  try {
    live = await loadState(api);
  } catch (error) {
    fatal = error instanceof NoDataError ? error.detail : error instanceof Error ? error.message : String(error);
    renderFatal(banner, fatal);
    grid.replaceChildren();
    counter.textContent = "0";
  }

  wireExhume(doc, {
    enabled: live?.source === "daemon",
    audit: (source) => postAudit(source, api),
    onExhumed: ({ project, state }) => {
      registry = upsertEntry(registry, project);
      picker.set(registry, project.id);
      display({ source: "project", state, project });
    },
  });
  registry = await fetchRegistry(api);
  picker.set(registry, INTERNAL_ID, live?.state.repository ?? null);
  // Also mounts the crypt if the user switched to 3D before the state arrived.
  if (live !== null) display(live);
  return { loaded: live, view };
}

// Auto-start only on the real page (index.html sets data-necro-app="auto"), never in tests.
if (typeof document !== "undefined" && document.documentElement.dataset["necroApp"] === "auto") {
  void boot(document);
}
