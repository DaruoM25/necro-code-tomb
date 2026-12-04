// Raycasting on the tombstones: hover tooltip, click details panel and exorcism ritual.
import * as THREE from "three";
import { createAutopsy } from "../cards.js";
import { runRitual } from "../exorcism.js";
import { t } from "../i18n.js";
import { bandLabel, bandOf, fileNameOf, zoneOf } from "../model.js";

/** @typedef {import("../model.js").Stele} Stele */
/** @typedef {import("../exorcism.js").Exorcist} Exorcist */
/** @typedef {import("./tombs.js").TombField} TombField */
/** @typedef {import("../api.js").ExorciseOutcome} ExorciseOutcome */

/** Pointer travel (px) above which a press is a camera drag, not a click. */
export const CLICK_TOLERANCE = 5;

/**
 * @param {number} clientX
 * @param {number} clientY
 * @param {{ left: number, top: number, width: number, height: number }} rect
 * @returns {{ x: number, y: number } | null} normalised device coordinates, or null outside
 */
export function toNdc(clientX, clientY, rect) {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = ((clientX - rect.left) / rect.width) * 2 - 1;
  const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
  return Math.abs(x) <= 1 && Math.abs(y) <= 1 ? { x, y } : null;
}

/**
 * @param {THREE.Camera} camera
 * @param {readonly THREE.Object3D[]} pickables
 * @returns {(ndc: { x: number, y: number }) => string | null} path of the nearest tombstone hit
 */
export function createPicker(camera, pickables) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  return (ndc) => {
    // World matrices are normally refreshed by the renderer; refresh them here so
    // picking is exact even before the first frame.
    camera.updateMatrixWorld();
    for (const object of pickables) object.updateWorldMatrix(true, false);
    pointer.set(ndc.x, ndc.y);
    raycaster.setFromCamera(pointer, camera);
    for (const hit of raycaster.intersectObjects([...pickables], false)) {
      const path = /** @type {unknown} */ (hit.object.userData["path"]);
      if (typeof path === "string") return path;
    }
    return null;
  };
}

/**
 * @param {Stele} file
 * @returns {string[]}
 */
export function tooltipLines(file) {
  const band = bandOf(file.score);
  return [
    fileNameOf(file.path),
    t("tooltip.score", { score: file.score, band: bandLabel(band) }),
    t("tooltip.metrics", { zone: zoneOf(file.path), days: file.daysInactive, cc: file.maxCC }),
    t("tooltip.mirror", { status: file.hasTest ? t("autopsy.covered") : t("autopsy.missing") }),
  ];
}

/**
 * @typedef {object} InteractionOptions
 * @property {HTMLCanvasElement} canvas
 * @property {HTMLElement} tooltip
 * @property {HTMLElement} panel
 * @property {THREE.Camera} camera
 * @property {TombField} tombs
 * @property {ReadonlyMap<string, Stele>} files
 * @property {boolean} canExorcise
 * @property {Exorcist} exorcise
 * @property {(path: string) => ExorciseOutcome | undefined} exorcisedOutcome
 * @property {(outcome: ExorciseOutcome) => void} onExorcised
 */

/**
 * Wires pointer events of the canvas. Returns a detach function.
 * @param {InteractionOptions} options
 * @returns {() => void}
 */
export function attachInteraction(options) {
  const { canvas, tooltip, panel, tombs, files } = options;
  const doc = canvas.ownerDocument;
  const pick = createPicker(options.camera, tombs.pickables);
  /** @type {{ x: number, y: number } | null} */
  let pressedAt = null;

  /** @param {PointerEvent | MouseEvent} event */
  const pathAt = (event) => {
    const ndc = toNdc(event.clientX, event.clientY, canvas.getBoundingClientRect());
    return ndc === null ? null : pick(ndc);
  };

  const hideTooltip = () => {
    tooltip.hidden = true;
    tombs.highlight(null);
    canvas.style.cursor = "";
  };

  /** @param {PointerEvent} event */
  const onMove = (event) => {
    const path = pathAt(event);
    const file = path === null ? undefined : files.get(path);
    if (file === undefined) return hideTooltip();
    tombs.highlight(file.path);
    canvas.style.cursor = "pointer";
    tooltip.dataset["band"] = bandOf(file.score);
    tooltip.dataset["exorcised"] = String(tombs.isIlluminated(file.path));
    tooltip.replaceChildren(...tooltipLines(file).map((line) => Object.assign(doc.createElement("p"), { textContent: line })));
    tooltip.style.left = `${event.offsetX + 14}px`;
    tooltip.style.top = `${event.offsetY + 14}px`;
    tooltip.hidden = false;
  };

  const closePanel = () => {
    panel.hidden = true;
    panel.replaceChildren();
  };

  /** @param {Stele} file */
  const openPanel = (file) => {
    const card = createAutopsy(doc, file, { canExorcise: options.canExorcise, exorcised: options.exorcisedOutcome(file.path) });
    const close = Object.assign(doc.createElement("button"), { type: "button", className: "crypt-panel__close", textContent: t("crypt.close") });
    close.addEventListener("click", closePanel);
    const button = card.querySelector('button[data-action="exorcise"]');
    if (button instanceof HTMLButtonElement) {
      button.addEventListener("click", () => {
        if (button.disabled) return;
        void runRitual(card, button, options.exorcise).then((outcome) => {
          if (outcome.ok) options.onExorcised(outcome);
        });
      });
    }
    panel.replaceChildren(close, card);
    panel.hidden = false;
  };

  /** @param {PointerEvent} event */
  const onDown = (event) => (pressedAt = { x: event.clientX, y: event.clientY });
  /** @param {MouseEvent} event */
  const onClick = (event) => {
    const dragged = pressedAt !== null && Math.hypot(event.clientX - pressedAt.x, event.clientY - pressedAt.y) > CLICK_TOLERANCE;
    pressedAt = null;
    if (dragged) return;
    const path = pathAt(event);
    const file = path === null ? undefined : files.get(path);
    if (file !== undefined) openPanel(file);
  };
  /** @param {KeyboardEvent} event */
  const onKey = (event) => {
    if (event.key === "Escape") closePanel();
  };

  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", hideTooltip);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("click", onClick);
  doc.addEventListener("keydown", onKey);
  return () => {
    closePanel();
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerleave", hideTooltip);
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("click", onClick);
    doc.removeEventListener("keydown", onKey);
    closePanel();
  };
}
