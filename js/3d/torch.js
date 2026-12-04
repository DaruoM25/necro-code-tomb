// The cursor torch: a living flame and its warm diffuse light carried above the ground point under the pointer.
import * as THREE from "three";
import { STEADY_FLAME, flameColor, flameState } from "./flame.js";
import { toNdc } from "./interaction.js";
import { TORCH_LIGHT } from "./lights.js";

/** @typedef {import("./flame.js").TorchFlame} TorchFlame */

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

/**
 * @typedef {object} Torch
 * @property {(point: { x: number, z: number } | null) => void} aim ground point under the pointer, null when it leaves
 * @property {(timeMs: number, dt: number, strength: number, fallback: { x: number, z: number }) => void} update
 * @property {() => { x: number, z: number }} position
 * @property {() => number} presence 0-1
 */

/**
 * @param {THREE.PointLight} light from the light pool
 * @param {{ reducedMotion?: boolean, flame?: TorchFlame, camera?: THREE.Camera }} [options] flame follows the light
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
      const state = reduced ? STEADY_FLAME : flameState(timeMs);
      light.intensity = TORCH_LIGHT.intensity * s * presence * state.intensity;
      flameColor(state.warmth, light.color);
      const flame = options.flame;
      if (flame !== undefined) {
        flame.group.position.set(position.x, TORCH.height, position.z);
        flame.animate(state, s * presence, options.camera ?? null);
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
