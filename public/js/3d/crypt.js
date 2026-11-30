// Entry point of the 3D crypt, lazily imported by app.js on the first switch to 3D.
import { applyInput, cameraPosition, initialOrbit, LIMITS, stepCamera } from "./controls.js";
import { attachControls } from "./input.js";
import { attachInteraction } from "./interaction.js";
import { placeTombs } from "./layout.js";
import { createScene } from "./scene.js";
import { buildTombs } from "./tombs.js";

/** @typedef {import("../model.js").TombState} TombState */
/** @typedef {import("../api.js").ExorciseOutcome} ExorciseOutcome */
/** @typedef {import("../exorcism.js").Exorcist} Exorcist */
/** @typedef {import("./scene.js").SceneOptions} SceneOptions */

/**
 * @typedef {object} CryptOptions
 * @property {TombState} state
 * @property {boolean} canExorcise
 * @property {Exorcist} exorcise
 * @property {(path: string) => ExorciseOutcome | undefined} exorcisedOutcome shared with the 2D view
 * @property {(outcome: ExorciseOutcome) => void} onExorcised
 * @property {SceneOptions["rendererFactory"]} [rendererFactory]
 * @property {SceneOptions["requestFrame"]} [requestFrame]
 * @property {SceneOptions["cancelFrame"]} [cancelFrame]
 * @property {boolean} [reducedMotion]
 */

/**
 * @typedef {object} CryptHandle
 * @property {HTMLCanvasElement} canvas
 * @property {() => void} show starts the render loop
 * @property {() => void} hide pauses it (no GPU work while the 2D view is shown)
 * @property {(path: string) => boolean} illuminate
 * @property {() => void} dispose
 */

/**
 * @param {Document} doc
 * @param {string} tag
 * @param {string} className
 * @returns {HTMLElement}
 */
const element = (doc, tag, className) => Object.assign(doc.createElement(tag), { className });

/**
 * Mounts the crypt in `container`. Throws when WebGL cannot start, leaving the
 * container untouched so the caller can show a fallback message.
 * @param {HTMLElement} container
 * @param {CryptOptions} options
 * @returns {CryptHandle}
 */
export function mountCrypt(container, options) {
  const doc = container.ownerDocument;
  const reducedMotion = options.reducedMotion ?? doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const canvas = /** @type {HTMLCanvasElement} */ (element(doc, "canvas", "crypt-canvas"));
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "Crypte 3D : glisser pour tourner, molette pour zoomer, flèches pour se déplacer, clic sur une stèle pour l'inspecter");

  /** @type {SceneOptions} */
  const sceneOptions = { canvas, reducedMotion };
  if (options.rendererFactory !== undefined) sceneOptions.rendererFactory = options.rendererFactory;
  if (options.requestFrame !== undefined) sceneOptions.requestFrame = options.requestFrame;
  if (options.cancelFrame !== undefined) sceneOptions.cancelFrame = options.cancelFrame;
  const crypt = createScene(sceneOptions);

  const layout = placeTombs(options.state.files);
  const tombs = buildTombs(layout);
  crypt.scene.add(tombs.group);
  for (const file of options.state.files) if (options.exorcisedOutcome(file.path)?.ok === true) tombs.illuminate(file.path);

  const tooltip = element(doc, "div", "crypt-tooltip");
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  const panel = element(doc, "aside", "crypt-panel");
  panel.setAttribute("aria-label", "Détails de la stèle");
  panel.hidden = true;
  container.replaceChildren(canvas, tooltip, panel);

  const targetRadius = Math.max(layout.radius, 6);
  let orbit = initialOrbit(Math.min(LIMITS.distanceMax, targetRadius * 1.6 + 6));
  const place = () => {
    const position = cameraPosition(orbit);
    crypt.camera.position.set(position.x, position.y, position.z);
    crypt.camera.lookAt(orbit.targetX, 0, orbit.targetZ);
  };
  place();
  const detachControls = attachControls(canvas, (input) => {
    orbit = applyInput(orbit, input, { reducedMotion, targetRadius });
    if (reducedMotion) place();
  });
  const detachInteraction = attachInteraction({
    canvas,
    tooltip,
    panel,
    camera: crypt.camera,
    tombs,
    files: new Map(options.state.files.map((file) => [file.path, file])),
    canExorcise: options.canExorcise,
    exorcise: options.exorcise,
    exorcisedOutcome: options.exorcisedOutcome,
    onExorcised: (outcome) => {
      if (outcome.ok) tombs.illuminate(outcome.filePath);
      options.onExorcised(outcome);
    },
  });

  const resize = () => crypt.resize(container.clientWidth, container.clientHeight);
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  observer?.observe(container);

  return {
    canvas,
    show() {
      resize();
      crypt.start((dt, time) => {
        orbit = stepCamera(orbit, dt, { targetRadius });
        place();
        if (!reducedMotion) tombs.tick(time);
      });
    },
    hide: () => crypt.stop(),
    illuminate: (path) => tombs.illuminate(path),
    dispose() {
      observer?.disconnect();
      detachControls();
      detachInteraction();
      tombs.dispose();
      crypt.dispose();
      container.replaceChildren();
    },
  };
}
