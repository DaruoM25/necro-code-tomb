// Entry point of the 3D crypt, lazily imported by app.js on the first switch to 3D.
import { applyInput, cameraPosition, initialOrbit, LIMITS, stepCamera } from "./controls.js";
import { attachControls } from "./input.js";
import { onLanguageChange, t } from "../i18n.js";
import { createAtmosphere } from "./atmosphere.js";
import { browserCanvas } from "./epitaphs.js";
import { buildGround } from "./ground.js";
import { attachInteraction } from "./interaction.js";
import { spreadGroundLights } from "./lights.js";
import { seededRandom } from "./random.js";
import { placeTombs } from "./layout.js";
import { createScene } from "./scene.js";
import { buildTorchFlame } from "./flame.js";
import { attachTorch, createTorch } from "./torch.js";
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
 * @property {import("./epitaphs.js").CanvasFactory} [canvasFactory] canvas used to draw epitaphs (injectable in tests)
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
  canvas.setAttribute("aria-label", t("crypt.canvas"));

  /** @type {SceneOptions} */
  const sceneOptions = { canvas, reducedMotion };
  if (options.rendererFactory !== undefined) sceneOptions.rendererFactory = options.rendererFactory;
  if (options.requestFrame !== undefined) sceneOptions.requestFrame = options.requestFrame;
  if (options.cancelFrame !== undefined) sceneOptions.cancelFrame = options.cancelFrame;
  const crypt = createScene(sceneOptions);

  const files = options.state.files;
  const canvasFactory = options.canvasFactory ?? browserCanvas;
  const layout = placeTombs(files);
  const tombs = buildTombs(layout, { files: new Map(files.map((file) => [file.path, file])), pool: crypt.pool, canvasFactory });
  const ground = buildGround(layout, seededRandom(`ground:${options.state.repository}`), canvasFactory, crypt.pool.pumpkins);
  spreadGroundLights(crypt.pool.ground, layout.aisles);
  crypt.scene.add(ground.group, tombs.group);
  for (const file of files) if (options.exorcisedOutcome(file.path)?.ok === true) tombs.illuminate(file.path);
  const atmosphere = createAtmosphere({ files, totalScore: options.state.totalScore, isExorcised: tombs.isIlluminated, reducedMotion });
  const flame = buildTorchFlame();
  crypt.scene.add(flame.group);
  const torch = createTorch(crypt.pool.torch, { reducedMotion, flame, camera: crypt.camera });

  const tooltip = element(doc, "div", "crypt-tooltip");
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  const panel = element(doc, "aside", "crypt-panel");
  panel.setAttribute("aria-label", t("crypt.panel"));
  panel.hidden = true;
  const weatherLabel = element(doc, "p", "crypt-weather");
  weatherLabel.setAttribute("role", "status");
  weatherLabel.setAttribute("aria-live", "polite");
  const describeSky = () => (weatherLabel.textContent = atmosphere.describe());
  describeSky();
  container.replaceChildren(canvas, tooltip, panel, weatherLabel);
  const stopTranslating = onLanguageChange(() => {
    canvas.setAttribute("aria-label", t("crypt.canvas"));
    panel.setAttribute("aria-label", t("crypt.panel"));
    panel.hidden = true;
    panel.replaceChildren();
    tooltip.hidden = true;
    describeSky();
  });
  /** @param {string} path */
  const purify = (path) => {
    const lit = tombs.illuminate(path);
    atmosphere.refresh();
    describeSky();
    return lit;
  };

  const targetRadius = Math.max(layout.radius, 6);
  // Close enough that the nearest tombs stand out of the night fog.
  let orbit = initialOrbit(Math.min(LIMITS.distanceMax, targetRadius * 0.95 + 6));
  const place = () => {
    const position = cameraPosition(orbit);
    crypt.camera.position.set(position.x, position.y, position.z);
    crypt.camera.lookAt(orbit.targetX, 0, orbit.targetZ);
  };
  place();
  /** @param {number} dt @param {number} time */
  const animate = (dt, time) => {
    const weather = atmosphere.step(dt);
    crypt.applyWeather(weather);
    torch.update(time, dt, weather.torch, { x: orbit.targetX, z: orbit.targetZ });
    tombs.tick(time, { torch: torch.position(), darkness: weather.darkness, reducedMotion });
    ground.tick(time, weather, reducedMotion);
  };
  animate(0, 0);
  const detachTorch = attachTorch(canvas, crypt.camera, torch);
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
    files: new Map(files.map((file) => [file.path, file])),
    canExorcise: options.canExorcise,
    exorcise: options.exorcise,
    exorcisedOutcome: options.exorcisedOutcome,
    onExorcised: (outcome) => {
      if (outcome.ok) purify(outcome.filePath);
      options.onExorcised(outcome);
    },
  });

  // Size from the canvas box (fixed by CSS), only when it really changes: sizing from the
  // container let the renderer grow its own parent, an endless ResizeObserver loop.
  let size = { width: 0, height: 0 };
  const resize = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === size.width && height === size.height) return;
    size = { width, height };
    crypt.resize(width, height);
  };
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  observer?.observe(container);

  return {
    canvas,
    show() {
      resize();
      crypt.start((dt, time) => {
        orbit = stepCamera(orbit, dt, { targetRadius });
        place();
        animate(dt, time);
      });
    },
    hide: () => crypt.stop(),
    illuminate: purify,
    dispose() {
      observer?.disconnect();
      stopTranslating();
      detachControls();
      detachTorch();
      detachInteraction();
      tombs.dispose();
      crypt.dispose();
      container.replaceChildren();
    },
  };
}
