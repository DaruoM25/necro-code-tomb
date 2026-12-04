// DOM rendering of the 2D dashboard (banner, summary, zone filter, grid). Untrusted text
// (file paths, server messages) is only ever inserted with textContent, never parsed as HTML.
import { createStele, el } from "./cards.js";
import { t, translate } from "./i18n.js";
import { ALL_ZONES, bandOf } from "./model.js";

export { createStele } from "./cards.js";

/** @typedef {import("./model.js").Stele} Stele */
/** @typedef {import("./api.js").LoadedState} LoadedState */
/** @typedef {import("./api.js").ExorciseOutcome} ExorciseOutcome */
/** @typedef {import("./i18n.js").Message} Message */
/** @typedef {ReturnType<typeof import("./model.js").summarize>} Summary */

/**
 * @param {ParentNode} root
 * @param {string} selector
 * @returns {HTMLElement}
 */
export function required(root, selector) {
  const node = root.querySelector(selector);
  if (!(node instanceof HTMLElement)) throw new Error(`Missing dashboard element ${selector}`);
  return node;
}

/**
 * @param {HTMLElement} banner
 * @param {import("./api.js").ShownState} loaded
 * @param {boolean} [daemonOnline] an audited project can be exorcised while the daemon is online
 */
export function renderSource(banner, loaded, daemonOnline = false) {
  banner.removeAttribute("data-i18n");
  banner.dataset["source"] = loaded.source;
  banner.textContent =
    loaded.source === "daemon"
      ? t("banner.daemon")
      : loaded.source === "project"
        ? t(daemonOnline ? "banner.projectLive" : "banner.project", { name: loaded.project.name })
        : t("banner.fallback", { reason: translate(loaded.reason) });
}

/**
 * @param {HTMLElement} banner
 * @param {Message | string} message
 */
export function renderFatal(banner, message) {
  banner.removeAttribute("data-i18n");
  banner.dataset["source"] = "error";
  banner.textContent = typeof message === "string" ? message : translate(message);
}

/**
 * @param {ParentNode} root
 * @param {Summary} summary
 */
export function renderSummary(root, summary) {
  required(root, "#total-score").textContent = String(summary.totalScore);
  required(root, "#total-score").dataset["band"] = bandOf(summary.totalScore);
  required(root, "#file-count").textContent = String(summary.fileCount);
  required(root, "#mirror-ratio").textContent =
    summary.mirrorRatio === null ? "—" : t("stats.ratio", { ratio: summary.mirrorRatio, tested: summary.testedCount, total: summary.fileCount });
  required(root, "#repository").textContent = summary.repository;
  required(root, "#as-of").textContent = summary.asOf.slice(0, 10);
}

/**
 * Rebuilds the zone options, keeping the current selection when it still exists.
 * @param {HTMLSelectElement} select
 * @param {readonly string[]} zones
 */
export function renderZoneOptions(select, zones) {
  const doc = select.ownerDocument;
  const selected = select.value;
  const all = /** @type {HTMLOptionElement} */ (el(doc, "option", undefined, t("filters.allZones")));
  all.value = ALL_ZONES;
  const options = zones.map((zone) => {
    const option = /** @type {HTMLOptionElement} */ (el(doc, "option", undefined, zone));
    option.value = zone;
    return option;
  });
  select.replaceChildren(all, ...options);
  if (zones.includes(selected)) select.value = selected;
}

/**
 * @param {HTMLElement} grid
 * @param {readonly Stele[]} files
 * @param {{ canExorcise: boolean, exorcised?: ReadonlyMap<string, ExorciseOutcome> }} options
 */
export function renderGrid(grid, files, options) {
  const doc = grid.ownerDocument;
  if (files.length === 0) {
    grid.replaceChildren(el(doc, "p", "tomb-grid__empty", t("grid.empty")));
    return;
  }
  grid.replaceChildren(
    ...files.map((file) => createStele(doc, file, { canExorcise: options.canExorcise, exorcised: options.exorcised?.get(file.path) })),
  );
}
