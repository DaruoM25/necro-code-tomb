// The cursor candle: a flickering light carried above the ground point under the pointer.
import * as THREE from "three";
import { toNdc } from "./interaction.js";
import { TORCH_LIGHT } from "./lights.js";

export const TORCH = Object.freeze({
  /** Height of the flame above the ground point. */
  height: 1.2,
  /** Presence kept when the pointer is away (keyboard/touch users still carry a dim lantern). */
  idlePresence: 0.35,
  /** Seconds to fade fully in or out. */
  fadeSeconds: 0.4,
  /** Farther ground hits (near the horizon) are ignored. */
  maxReach: 120,
});

/**
 * Deterministic candle flicker, always within [0.82, 1].
 * @param {number} timeMs
 * @returns {number}
 */
export function flicker(timeMs) {
  const t = Number.isFinite(timeMs) ? timeMs : 0;
  return 0.91 + 0.05 * Math.sin(t * 0.011) + 0.03 * Math.sin(t * 0.023 + 1.7) + 0.01 * Math.sin(t * 0.051 + 0.4);
}

const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * Point of the ground (y = 0) seen under normalised device coordinates, or null.
 * @param {THREE.Camera} camera
 * @param {{ x: number, y: number }} ndc
 * @returns {{ x: number, z: number } | null}
 */
export function groundPoint(camera, ndc) {
  const raycaster = new THREE.Raycaster();
  camera.updateMatrixWorld();
  raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const hit = raycaster.ray.intersectPlane(GROUND, new THREE.Vector3());
  return hit === null || hit.distanceTo(raycaster.ray.origin) > TORCH.maxReach ? null : { x: hit.x, z: hit.z };
}

export const FLAME = Object.freeze({ core: 0xffd27a, glow: 0xff8a2a, coreRadius: 0.07, glowRadius: 0.32, glowOpacity: 0.35 });

/**
 * Visible candle flame carried by the cursor: a bright core and an additive halo.
 * @returns {{ group: THREE.Group, core: THREE.Mesh, glow: THREE.Mesh }}
 */
export function buildTorchFlame() {
  const core = new THREE.Mesh(new THREE.SphereGeometry(FLAME.coreRadius, 12, 8), new THREE.MeshBasicMaterial({ color: FLAME.core, transparent: true, fog: false }));
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(FLAME.glowRadius, 16, 12),
    new THREE.MeshBasicMaterial({ color: FLAME.glow, transparent: true, opacity: FLAME.glowOpacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  const group = new THREE.Group();
  group.name = "torch-flame";
  group.add(glow, core);
  return { group, core, glow };
}

/**
 * @typedef {object} Torch
 * @property {(point: { x: number, z: number } | null) => void} aim ground point under the pointer, null when it leaves
 * @property {(timeMs: number, dt: number, strength: number, fallback: { x: number, z: number }) => void} update
 * @property {() => { x: number, z: number }} position
 * @property {() => number} presence 0-1
 */

/**
 * @param {THREE.PointLight} light from the light pool
 * @param {{ reducedMotion?: boolean, flame?: ReturnType<typeof buildTorchFlame> }} [options] flame follows the light
 * @returns {Torch}
 */
export function createTorch(light, options = {}) {
  const reduced = options.reducedMotion === true;
  /** @type {{ x: number, z: number } | null} */
  let pointer = null;
  let presence = 0;
  let position = { x: 0, z: 0 };
  return {
    aim(point) {
      pointer = point;
    },
    update(timeMs, dt, strength, fallback) {
      const target = pointer === null ? TORCH.idlePresence : 1;
      const step = reduced ? 1 : Math.max(0, dt) / TORCH.fadeSeconds;
      presence = presence < target ? Math.min(target, presence + step) : Math.max(target, presence - step);
      position = pointer ?? fallback;
      light.position.set(position.x, TORCH.height, position.z);
      const s = Math.min(1, Math.max(0, strength));
      const k = reduced ? 1 : flicker(timeMs);
      light.intensity = TORCH_LIGHT.intensity * s * presence * k;
      const flame = options.flame;
      if (flame !== undefined) {
        const visible = s * presence;
        flame.group.position.set(position.x, TORCH.height, position.z);
        flame.group.visible = visible > 0.02;
        flame.group.scale.setScalar(0.8 + 0.2 * k);
        /** @type {THREE.MeshBasicMaterial} */ (flame.core.material).opacity = Math.min(1, visible * 1.2);
        /** @type {THREE.MeshBasicMaterial} */ (flame.glow.material).opacity = FLAME.glowOpacity * visible;
      }
    },
    position: () => position,
    presence: () => presence,
  };
}

/**
 * Feeds pointer moves on `canvas` to the torch. Returns a detach function.
 * @param {HTMLCanvasElement} canvas
 * @param {THREE.Camera} camera
 * @param {Torch} torch
 * @returns {() => void}
 */
export function attachTorch(canvas, camera, torch) {
  /** @param {PointerEvent} event */
  const move = (event) => {
    const ndc = toNdc(event.clientX, event.clientY, canvas.getBoundingClientRect());
    torch.aim(ndc === null ? null : groundPoint(camera, ndc));
  };
  const leave = () => torch.aim(null);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerleave", leave);
  return () => {
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerleave", leave);
  };
}
