// DOM rendering of the 2D dashboard. Untrusted text (file paths, server messages)
// is only ever inserted with textContent, never parsed as HTML.
import { markExorcised } from "./exorcism.js";
import { ALL_ZONES, bandLabel, bandOf, fileNameOf, isExorcisable, zoneOf } from "./model.js";

/** @typedef {import("./model.js").Stele} Stele */
/** @typedef {import("./api.js").LoadedState} LoadedState */
/** @typedef {ReturnType<typeof import("./model.js").summarize>} Summary */
/** @typedef {import("./api.js").ExorciseOutcome} ExorciseOutcome */
/** @typedef {{ canExorcise: boolean, exorcised?: ExorciseOutcome | undefined }} SteleOptions */

/**
 * @param {Document} doc
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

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
 * @param {LoadedState} loaded
 */
export function renderSource(banner, loaded) {
  banner.dataset["source"] = loaded.source;
  banner.textContent =
    loaded.source === "daemon"
      ? "Démon en ligne : 127.0.0.1:3030 (exorcismes actifs)"
      : `Mode hors ligne (lecture seule) : ${loaded.reason}. Données de necro-state.json.`;
}

/**
 * @param {HTMLElement} banner
 * @param {string} message
 */
export function renderFatal(banner, message) {
  banner.dataset["source"] = "error";
  banner.textContent = message;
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
    summary.mirrorRatio === null ? "—" : `${summary.mirrorRatio} % (${summary.testedCount}/${summary.fileCount})`;
  required(root, "#repository").textContent = summary.repository;
  required(root, "#as-of").textContent = summary.asOf.slice(0, 10);
}

/**
 * @param {HTMLSelectElement} select
 * @param {readonly string[]} zones
 */
export function renderZoneOptions(select, zones) {
  const doc = select.ownerDocument;
  const all = /** @type {HTMLOptionElement} */ (el(doc, "option", undefined, "Toutes les zones"));
  all.value = ALL_ZONES;
  const options = zones.map((zone) => {
    const option = /** @type {HTMLOptionElement} */ (el(doc, "option", undefined, zone));
    option.value = zone;
    return option;
  });
  select.replaceChildren(all, ...options);
}

/**
 * @param {Document} doc
 * @param {string} term
 * @param {string} value
 * @returns {HTMLElement[]}
 */
const metric = (doc, term, value) => [el(doc, "dt", undefined, term), el(doc, "dd", undefined, value)];

/**
 * One tombstone card.
 * @param {Document} doc
 * @param {Stele} file
 * @param {SteleOptions} options `exorcised` restores the result of a previous ritual
 * @returns {HTMLElement}
 */
export function createStele(doc, file, options) {
  const band = bandOf(file.score);
  const card = el(doc, "article", `stele stele--${band}`);
  card.dataset["path"] = file.path;
  card.dataset["band"] = band;

  const badge = el(doc, "span", `badge badge--${band}`, `${file.score} · ${bandLabel(band)}`);
  badge.setAttribute("aria-label", `Haunt Score ${file.score} sur 100, ${bandLabel(band)}`);
  const title = el(doc, "h3", "stele__name", fileNameOf(file.path));
  title.title = file.path;
  const metrics = el(doc, "dl", "stele__metrics");
  metrics.append(
    ...metric(doc, "Zone", zoneOf(file.path)),
    ...metric(doc, "Inactivité", `${file.daysInactive} j`),
    ...metric(doc, "maxCC", String(file.maxCC)),
    ...metric(doc, "Test miroir", file.hasTest ? "oui" : "non"),
  );
  const status = el(doc, "p", "stele__status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const action = actionFor(doc, file, options);
  card.append(badge, title, el(doc, "p", "stele__path", file.path), metrics, action, status);
  if (options.exorcised?.ok === true) markExorcised(card, action instanceof HTMLButtonElement ? action : null, options.exorcised);
  return card;
}

/**
 * @param {Document} doc
 * @param {Stele} file
 * @param {SteleOptions} options
 * @returns {HTMLElement}
 */
function actionFor(doc, file, options) {
  if (!isExorcisable(file)) return el(doc, "span", "stele__safe", "Périmètre sain");
  const button = /** @type {HTMLButtonElement} */ (el(doc, "button", "stele__exorcise", "Exorciser"));
  button.type = "button";
  button.dataset["action"] = "exorcise";
  button.disabled = !options.canExorcise;
  if (!options.canExorcise) button.title = "Démon hors ligne : lancez npm run server";
  return button;
}

/**
 * @param {HTMLElement} grid
 * @param {readonly Stele[]} files
 * @param {{ canExorcise: boolean, exorcised?: ReadonlyMap<string, ExorciseOutcome> }} options
 */
export function renderGrid(grid, files, options) {
  const doc = grid.ownerDocument;
  if (files.length === 0) {
    grid.replaceChildren(el(doc, "p", "tomb-grid__empty", "Aucune stèle ne correspond aux filtres."));
    return;
  }
  grid.replaceChildren(
    ...files.map((file) => createStele(doc, file, { canExorcise: options.canExorcise, exorcised: options.exorcised?.get(file.path) })),
  );
}
