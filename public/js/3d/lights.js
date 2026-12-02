// Fixed light pool: every light exists from the first frame, so Three.js never has to
// recompile its shaders when a halo appears or the torch fades; lights only change intensity.
import * as THREE from "three";

// Kept small on purpose: Three.js evaluates every point light in every pixel, even at
// intensity 0. 8 lights keep the crypt fluid on integrated GPUs.
export const POOL_SIZES = Object.freeze({ ground: 2, pumpkins: 2, halos: 3 });
// Wide reach and gentle decay: a soft diffuse pool that reveals the relief of flagstones and steles.
export const TORCH_LIGHT = Object.freeze({ color: 0xffa040, intensity: 30, distance: 16, decay: 1.2 });
export const GROUND_LIGHT = Object.freeze({ colors: [0x8a0f1a, 0x5a2a8a], intensity: 5, distance: 11, height: 0.3 });
export const PUMPKIN_LIGHT = Object.freeze({ color: 0xff8a1f, intensity: 3, distance: 4.5, decay: 1.8 });

/**
 * @typedef {object} LightPool
 * @property {THREE.PointLight} torch the cursor candle
 * @property {THREE.PointLight[]} ground spectral lights at ground level
 * @property {THREE.PointLight[]} pumpkins jack-o'-lantern glows
 * @property {THREE.PointLight[]} halos mausoleum and exorcism halos
 * @property {(color: number, intensity: number, position: { x: number, y: number, z: number }) => THREE.PointLight | null} claimHalo
 * @property {(light: THREE.PointLight) => void} releaseHalo
 * @property {() => THREE.PointLight[]} all
 */

/**
 * @param {number} color
 * @param {number} distance
 * @param {number} decay
 * @param {string} name
 * @returns {THREE.PointLight}
 */
function dormant(color, distance, decay, name) {
  const light = new THREE.PointLight(color, 0, distance, decay);
  light.name = name;
  return light;
}

/**
 * Spreads the ground-level spectral lights over the aisles (alternating sides), just above the flagstones.
 * @param {readonly THREE.PointLight[]} lights
 * @param {readonly { z: number, entranceX: number }[]} aisles
 */
export function spreadGroundLights(lights, aisles) {
  lights.forEach((light, index) => {
    const aisle = aisles.length === 0 ? { z: 0, entranceX: -4 } : aisles[index % aisles.length] ?? { z: 0, entranceX: -4 };
    const side = Math.floor(index / Math.max(1, aisles.length)) % 2 === 0 ? 1 : -1;
    light.position.set(side * aisle.entranceX * 0.5, GROUND_LIGHT.height, aisle.z + side * 0.9);
  });
}

/**
 * Creates the whole pool, switched off, and adds it to `parent`.
 * @param {THREE.Object3D} parent
 * @returns {LightPool}
 */
export function createLightPool(parent) {
  const torch = dormant(TORCH_LIGHT.color, TORCH_LIGHT.distance, TORCH_LIGHT.decay, "torch");
  const ground = Array.from({ length: POOL_SIZES.ground }, (_, i) =>
    dormant(GROUND_LIGHT.colors[i % GROUND_LIGHT.colors.length] ?? 0x7dffb2, GROUND_LIGHT.distance, 1.4, `ground-${i}`),
  );
  const pumpkins = Array.from({ length: POOL_SIZES.pumpkins }, (_, i) => dormant(PUMPKIN_LIGHT.color, PUMPKIN_LIGHT.distance, PUMPKIN_LIGHT.decay, `pumpkin-${i}`));
  const halos = Array.from({ length: POOL_SIZES.halos }, (_, i) => dormant(0xffffff, 7, 1.5, `halo-${i}`));
  const all = [torch, ...ground, ...pumpkins, ...halos];
  for (const light of all) parent.add(light);

  /** @type {Set<THREE.PointLight>} */
  const claimed = new Set();
  return {
    torch,
    ground,
    pumpkins,
    halos,
    claimHalo(color, intensity, position) {
      const light = halos.find((candidate) => !claimed.has(candidate));
      if (light === undefined) return null;
      claimed.add(light);
      light.color.setHex(color);
      light.intensity = intensity;
      light.position.set(position.x, position.y, position.z);
      return light;
    },
    releaseHalo(light) {
      claimed.delete(light);
      light.intensity = 0;
    },
    all: () => [...all],
  };
}
