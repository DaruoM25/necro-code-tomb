// WebGL scene of the crypt: renderer, camera, fog, lights and a pausable render loop.
import * as THREE from "three";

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
 * @property {THREE.PointLight[]} spectralLights
 * @property {(width: number, height: number) => void} resize
 * @property {(onFrame: (dt: number, time: number) => void) => void} start
 * @property {() => void} stop
 * @property {() => boolean} isRunning
 * @property {() => void} dispose
 */

export const CRYPT_COLORS = Object.freeze({ night: 0x07080c, ground: 0x10131b, ambient: 0x46506e, ectoplasm: 0x7dffb2, violet: 0x9b8cff });
export const FOG_DENSITY = 0.045;

/** @type {(canvas: HTMLCanvasElement) => RendererLike} */
const webglRenderer = (canvas) => new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });

/**
 * @param {THREE.Object3D} root
 */
function disposeTree(root) {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const geometry = /** @type {unknown} */ (node.geometry);
    if (geometry instanceof THREE.BufferGeometry) geometry.dispose();
    const material = /** @type {unknown} */ (node.material);
    for (const item of Array.isArray(material) ? /** @type {unknown[]} */ (material) : [material]) {
      if (item instanceof THREE.Material) item.dispose();
    }
  });
}

/**
 * Builds the crypt scene. Throws if WebGL is unavailable (the caller keeps the 2D view).
 * @param {SceneOptions} options
 * @returns {CryptScene}
 */
export function createScene(options) {
  const renderer = (options.rendererFactory ?? webglRenderer)(options.canvas);
  renderer.setPixelRatio(Math.min(options.pixelRatio ?? globalThis.devicePixelRatio ?? 1, 2));
  const requestFrame = options.requestFrame ?? ((callback) => globalThis.requestAnimationFrame(callback));
  const cancelFrame = options.cancelFrame ?? ((handle) => globalThis.cancelAnimationFrame(handle));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CRYPT_COLORS.night);
  scene.fog = new THREE.FogExp2(CRYPT_COLORS.night, FOG_DENSITY);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 250);

  scene.add(new THREE.AmbientLight(CRYPT_COLORS.ambient, 0.7));
  const moon = new THREE.DirectionalLight(0xb8c4ff, 0.35);
  moon.position.set(-8, 14, 6);
  scene.add(moon);
  const spectralLights = [
    new THREE.PointLight(CRYPT_COLORS.ectoplasm, 30, 40, 1.6),
    new THREE.PointLight(CRYPT_COLORS.violet, 24, 40, 1.6),
  ];
  spectralLights[0]?.position.set(-6, 4, -4);
  spectralLights[1]?.position.set(7, 5, 5);
  for (const light of spectralLights) scene.add(light);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(80, 48), new THREE.MeshStandardMaterial({ color: CRYPT_COLORS.ground, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.name = "ground";
  scene.add(ground);

  /** @type {number | null} */
  let handle = null;
  let previous = 0;
  /** @type {(dt: number, time: number) => void} */
  let frameCallback = () => undefined;

  /** @type {FrameRequestCallback} */
  const frame = (time) => {
    const dt = previous === 0 ? 1 / 60 : Math.min((time - previous) / 1000, 0.25);
    previous = time;
    if (options.reducedMotion !== true) {
      spectralLights.forEach((light, index) => {
        light.intensity = (index === 0 ? 30 : 24) * (0.8 + 0.2 * Math.sin(time / 900 + index * 2));
      });
    }
    frameCallback(dt, time);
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
    spectralLights,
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
      disposeTree(scene);
      renderer.dispose();
    },
  };
}
