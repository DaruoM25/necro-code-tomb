// WebGL scene of the crypt: renderer, camera, weather-driven sky/fog/lights, fixed light pool
// and a pausable render loop.
import * as THREE from "three";
import { GROUND_LIGHT, createLightPool } from "./lights.js";
import { weatherForRatio } from "./weather.js";

/** @typedef {import("./lights.js").LightPool} LightPool */
/** @typedef {import("./weather.js").Weather} Weather */

/**
 * Subset of THREE.WebGLRenderer used here; injectable so tests run without a GPU.
 * @typedef {object} RendererLike
 * @property {(ratio: number) => void} setPixelRatio
 * @property {(width: number, height: number, updateStyle?: boolean) => void} setSize
 * @property {(scene: THREE.Scene, camera: THREE.Camera) => void} render
 * @property {() => void} dispose
 */

/**
 * @typedef {object} SceneOptions
 * @property {HTMLCanvasElement} canvas
 * @property {(canvas: HTMLCanvasElement) => RendererLike} [rendererFactory]
 * @property {(callback: FrameRequestCallback) => number} [requestFrame]
 * @property {(handle: number) => void} [cancelFrame]
 * @property {boolean} [reducedMotion]
 * @property {number} [pixelRatio]
 */

/**
 * @typedef {object} CryptScene
 * @property {THREE.Scene} scene
 * @property {THREE.PerspectiveCamera} camera
 * @property {LightPool} pool every point light of the crypt, created once
 * @property {THREE.AmbientLight} ambient
 * @property {THREE.DirectionalLight} sun moonlight at night, sunlight by day
 * @property {(weather: Weather) => void} applyWeather
 * @property {(width: number, height: number) => void} resize
 * @property {(onFrame: (dt: number, time: number) => void) => void} start
 * @property {() => void} stop
 * @property {() => boolean} isRunning
 * @property {() => void} dispose
 */

/** @type {(canvas: HTMLCanvasElement) => RendererLike} */
const webglRenderer = (canvas) => new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });

/**
 * Frees every geometry and material under `root` (each once).
 * @param {THREE.Object3D} root
 */
export function disposeObject(root) {
  /** @type {Set<{ dispose(): void }>} */
  const disposables = new Set();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh || node instanceof THREE.Sprite || node instanceof THREE.LineSegments)) return;
    const geometry = /** @type {unknown} */ (node.geometry);
    if (geometry instanceof THREE.BufferGeometry) disposables.add(geometry);
    const material = /** @type {unknown} */ (node.material);
    for (const item of Array.isArray(material) ? /** @type {unknown[]} */ (material) : [material]) {
      if (item instanceof THREE.Material) disposables.add(item);
    }
  });
  for (const item of disposables) item.dispose();
}

/**
 * Builds the crypt scene. Throws if WebGL is unavailable (the caller keeps the 2D view).
 * @param {SceneOptions} options
 * @returns {CryptScene}
 */
export function createScene(options) {
  const renderer = (options.rendererFactory ?? webglRenderer)(options.canvas);
  renderer.setPixelRatio(Math.min(options.pixelRatio ?? globalThis.devicePixelRatio ?? 1, 1.5));
  const requestFrame = options.requestFrame ?? ((callback) => globalThis.requestAnimationFrame(callback));
  const cancelFrame = options.cancelFrame ?? ((handle) => globalThis.cancelAnimationFrame(handle));
  const reduced = options.reducedMotion === true;

  const scene = new THREE.Scene();
  const background = new THREE.Color();
  scene.background = background;
  const fog = new THREE.FogExp2(0x000000, 0.05);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 250);
  const ambient = new THREE.AmbientLight(0xffffff, 0);
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  // Low on the horizon: a raking light that draws long shadows of relief on steles and flagstones.
  sun.position.set(-18, 7, 6);
  scene.add(ambient, sun);
  const pool = createLightPool(scene);

  let spectral = 0;
  const pulseGround = (/** @type {number} */ time) => {
    pool.ground.forEach((light, index) => {
      const pulse = reduced ? 1 : 0.75 + 0.25 * Math.sin(time / 1100 + index * 1.9);
      light.intensity = GROUND_LIGHT.intensity * spectral * pulse;
    });
  };
  /** @param {Weather} weather */
  const applyWeather = (weather) => {
    background.setHex(weather.sky);
    fog.color.setHex(weather.fog.color);
    fog.density = weather.fog.density;
    ambient.color.setHex(weather.ambient.color);
    ambient.intensity = weather.ambient.intensity;
    sun.color.setHex(weather.sun.color);
    sun.intensity = weather.sun.intensity;
    spectral = weather.spectral;
  };
  applyWeather(weatherForRatio(0));
  pulseGround(0);

  /** @type {number | null} */
  let handle = null;
  let previous = 0;
  /** @type {(dt: number, time: number) => void} */
  let frameCallback = () => undefined;

  /** @type {FrameRequestCallback} */
  const frame = (time) => {
    const dt = previous === 0 ? 1 / 60 : Math.min((time - previous) / 1000, 0.25);
    previous = time;
    frameCallback(dt, time);
    pulseGround(time);
    renderer.render(scene, camera);
    handle = requestFrame(frame);
  };

  const stop = () => {
    if (handle !== null) cancelFrame(handle);
    handle = null;
    previous = 0;
  };

  return {
    scene,
    camera,
    pool,
    ambient,
    sun,
    applyWeather,
    resize(width, height) {
      if (width <= 0 || height <= 0) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    start(onFrame) {
      frameCallback = onFrame;
      if (handle === null) handle = requestFrame(frame);
    },
    stop,
    isRunning: () => handle !== null,
    dispose() {
      stop();
      disposeObject(scene);
      renderer.dispose();
    },
  };
}
