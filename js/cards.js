// Tombstone cards (2D grid) and the detailed autopsy report (3D inspection panel).
// Untrusted text (file paths) is only ever inserted with textContent.
import { diagnose, exorcismPlan } from "./autopsy.js";
import { markExorcised } from "./exorcism.js";
import { t, translate } from "./i18n.js";
import { bandLabel, bandOf, fileNameOf, isExorcisable, zoneOf } from "./model.js";

/** @typedef {import("./model.js").Stele} Stele */
/** @typedef {import("./api.js").ExorciseOutcome} ExorciseOutcome */
/** @typedef {{ canExorcise: boolean, exorcised?: ExorciseOutcome | undefined }} SteleOptions */

/**
 * @param {Document} doc
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
export function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {Document} doc
 * @param {string} term
 * @param {string} value
 * @returns {HTMLElement[]}
 */
const metric = (doc, term, value) => [el(doc, "dt", undefined, term), el(doc, "dd", undefined, value)];

/**
 * Shared shell of a card or report: band classes, path, badge, ritual action and status.
 * @param {Document} doc
 * @param {string} tag
 * @param {string} extraClass
 * @param {Stele} file
 * @returns {HTMLElement}
 */
function shell(doc, tag, extraClass, file) {
  const band = bandOf(file.score);
  const card = el(doc, tag, `stele stele--${band}${extraClass}`);
  card.dataset["path"] = file.path;
  card.dataset["band"] = band;
  return card;
}

/**
 * @param {Document} doc
 * @param {Stele} file
 * @returns {HTMLElement}
 */
function badge(doc, file) {
  const band = bandOf(file.score);
  const node = el(doc, "span", `badge badge--${band}`, `${file.score} · ${bandLabel(band)}`);
  node.setAttribute("aria-label", t("card.badgeAria", { score: file.score, band: bandLabel(band) }));
  return node;
}

/**
 * @param {Document} doc
 * @param {Stele} file
 * @param {SteleOptions} options
 * @returns {HTMLElement}
 */
function actionFor(doc, file, options) {
  if (!isExorcisable(file)) return el(doc, "span", "stele__safe", t("card.safe"));
  const button = /** @type {HTMLButtonElement} */ (el(doc, "button", "stele__exorcise", t("card.exorcise")));
  button.type = "button";
  button.dataset["action"] = "exorcise";
  button.disabled = !options.canExorcise;
  if (!options.canExorcise) button.title = t("card.offline");
  return button;
}

/**
 * Appends the ritual action and live status, restoring a previous exorcism if any.
 * @param {Document} doc
 * @param {HTMLElement} card
 * @param {Stele} file
 * @param {SteleOptions} options
 */
function finish(doc, card, file, options) {
  const action = actionFor(doc, file, options);
  const status = el(doc, "p", "stele__status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  card.append(action, status);
  if (options.exorcised?.ok === true) markExorcised(card, action instanceof HTMLButtonElement ? action : null, options.exorcised);
}

/**
 * One tombstone card of the 2D grid.
 * @param {Document} doc
 * @param {Stele} file
 * @param {SteleOptions} options `exorcised` restores the result of a previous ritual
 * @returns {HTMLElement}
 */
export function createStele(doc, file, options) {
  const card = shell(doc, "article", "", file);
  const title = el(doc, "h3", "stele__name", fileNameOf(file.path));
  title.title = file.path;
  const metrics = el(doc, "dl", "stele__metrics");
  metrics.append(
    ...metric(doc, t("card.zone"), zoneOf(file.path)),
    ...metric(doc, t("card.inactivity"), t("card.days", { n: file.daysInactive })),
    ...metric(doc, "maxCC", String(file.maxCC)),
    ...metric(doc, t("card.mirror"), file.hasTest ? t("card.yes") : t("card.no")),
  );
  card.append(badge(doc, file), title, el(doc, "p", "stele__path", file.path), metrics);
  finish(doc, card, file, options);
  return card;
}

/**
 * Coloured Haunt Score gauge (width = score %, colour = band).
 * @param {Document} doc
 * @param {Stele} file
 * @returns {HTMLElement}
 */
function gauge(doc, file) {
  const track = el(doc, "div", `gauge gauge--${bandOf(file.score)}`);
  track.setAttribute("role", "meter");
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", "100");
  track.setAttribute("aria-valuenow", String(file.score));
  track.setAttribute("aria-label", t("autopsy.score"));
  const fill = el(doc, "div", "gauge__fill");
  fill.style.width = `${Math.min(100, Math.max(0, file.score))}%`;
  track.append(fill);
  return track;
}

/**
 * Detailed autopsy report shown in the 3D inspection panel.
 * @param {Document} doc
 * @param {Stele} file
 * @param {SteleOptions} options
 * @returns {HTMLElement}
 */
export function createAutopsy(doc, file, options) {
  const report = shell(doc, "article", " autopsy", file);
  const title = el(doc, "h3", "stele__name", fileNameOf(file.path));
  const facts = el(doc, "dl", "stele__metrics");
  facts.append(...metric(doc, t("autopsy.path"), file.path), ...metric(doc, t("autopsy.zone"), zoneOf(file.path)));
  const score = el(doc, "div", "autopsy__score");
  score.append(el(doc, "span", "autopsy__label", t("autopsy.score")), badge(doc, file), gauge(doc, file));
  const metrics = el(doc, "dl", "stele__metrics");
  metrics.append(
    ...metric(doc, t("autopsy.days"), String(file.daysInactive)),
    ...metric(doc, t("autopsy.maxCC"), String(file.maxCC)),
    ...metric(doc, t("autopsy.loc"), typeof file.lines === "number" ? String(file.lines) : t("autopsy.unknown")),
    ...metric(doc, t("autopsy.mirror"), file.hasTest ? t("autopsy.covered") : t("autopsy.missing")),
  );
  const debt = el(doc, "ul", "autopsy__findings");
  debt.append(...diagnose(file).map((finding) => el(doc, "li", undefined, translate(finding))));
  report.append(
    el(doc, "p", "autopsy__kicker", t("autopsy.title")),
    title,
    facts,
    score,
    metrics,
    el(doc, "h4", "autopsy__heading", t("autopsy.debt")),
    debt,
    el(doc, "h4", "autopsy__heading", t("autopsy.plan")),
    el(doc, "p", "autopsy__plan", translate(exorcismPlan(file))),
  );
  finish(doc, report, file, options);
  return report;
}
