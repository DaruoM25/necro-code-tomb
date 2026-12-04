// A living cursor flame: teardrop lathe geometry, organic irregular pulsation between warm
// yellow and amber, and a soft radial halo always facing the camera.
import * as THREE from "three";

export const FLAME = Object.freeze({
  warm: 0xffd36b,
  amber: 0xff8a1f,
  core: 0xfff2c4,
  height: 0.42,
  radius: 0.09,
  haloRadius: 0.6,
  haloOpacity: 0.55,
});

/**
 * @typedef {object} FlameState
 * @property {number} intensity light multiplier, 0.7-1.1
 * @property {number} warmth 0 (warm yellow) to 1 (amber)
 * @property {number} stretch vertical stretch of the flame, 0.85-1.2
 * @property {number} swayX lean of the tip, about -0.06..0.06
 * @property {number} swayZ
 */

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Deterministic organic flicker: incommensurate oscillations plus rare gusts that make
 * the flame dip, so the rhythm never looks periodic.
 * @param {number} timeMs
 * @returns {FlameState}
 */
export function flameState(timeMs) {
  const t = (Number.isFinite(timeMs) ? timeMs : 0) / 1000;
  const shiver = 0.5 * Math.sin(t * 7.3) + 0.3 * Math.sin(t * 13.1 + 1.3) + 0.2 * Math.sin(t * 23.7 + 0.7);
  const gust = Math.max(0, Math.sin(t * 0.9 + 2.1)) ** 8;
  return {
    intensity: clamp(0.92 + 0.12 * shiver - 0.2 * gust, 0.7, 1.1),
    warmth: clamp(0.5 + 0.35 * Math.sin(t * 3.1 + 0.4) + 0.15 * shiver, 0, 1),
    stretch: clamp(1 + 0.1 * shiver + 0.08 * Math.sin(t * 17.9) - 0.1 * gust, 0.85, 1.2),
    swayX: 0.04 * Math.sin(t * 2.3) + 0.02 * Math.sin(t * 5.7 + 0.3),
    swayZ: 0.04 * Math.sin(t * 1.9 + 1) + 0.02 * Math.sin(t * 6.1),
  };
}

/** Steady flame for prefers-reduced-motion. */
export const STEADY_FLAME = Object.freeze({ intensity: 1, warmth: 0.5, stretch: 1, swayX: 0, swayZ: 0 });

/**
 * @param {number} warmth 0-1
 * @param {THREE.Color} target
 * @returns {THREE.Color}
 */
export function flameColor(warmth, target) {
  return target.setHex(FLAME.warm).lerp(new THREE.Color(FLAME.amber), clamp(warmth, 0, 1));
}

/**
 * Teardrop profile for a LatheGeometry: rounded belly, pointed tip.
 * @param {number} height
 * @param {number} radius
 * @param {number} [segments]
 * @returns {THREE.Vector2[]}
 */
export function flameProfile(height, radius, segments = 12) {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const u = i / segments;
    return new THREE.Vector2(radius * Math.sin(Math.PI * u ** 0.55), u * height);
  });
}

/** Disc whose vertex alpha fades from the centre to the rim: a soft glow without texture. */
function softHalo() {
  const geometry = new THREE.CircleGeometry(FLAME.haloRadius, 32);
  const position = geometry.getAttribute("position");
  const colours = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i += 1) {
    const r = Math.hypot(position.getX(i), position.getY(i)) / FLAME.haloRadius;
    colours.set([1, 0.62, 0.22, (1 - r) ** 2], i * 4);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 4));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: FLAME.haloOpacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  return new THREE.Mesh(geometry, material);
}

/**
 * @typedef {object} TorchFlame
 * @property {THREE.Group} group
 * @property {THREE.Mesh} outer amber flame body
 * @property {THREE.Mesh} core pale inner flame
 * @property {THREE.Mesh} halo soft glow
 * @property {(state: FlameState, visibility: number, camera: THREE.Camera | null) => void} animate
 */

/** @returns {TorchFlame} */
export function buildTorchFlame() {
  const basic = (/** @type {number} */ color, /** @type {number} */ opacity) =>
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
  const outer = new THREE.Mesh(new THREE.LatheGeometry(flameProfile(FLAME.height, FLAME.radius), 16), basic(FLAME.amber, 0.85));
  const core = new THREE.Mesh(new THREE.LatheGeometry(flameProfile(FLAME.height * 0.55, FLAME.radius * 0.5), 12), basic(FLAME.core, 0.95));
  core.position.y = 0.015;
  const halo = softHalo();
  halo.position.y = FLAME.height * 0.35;
  const body = new THREE.Group();
  body.add(outer, core);
  body.position.y = -FLAME.height * 0.3;
  const group = new THREE.Group();
  group.name = "torch-flame";
  group.add(halo, body);
  const tint = new THREE.Color();
  return {
    group,
    outer,
    core,
    halo,
    animate(state, visibility, camera) {
      const v = clamp(visibility, 0, 1);
      group.visible = v > 0.02;
      body.scale.set(1 - 0.35 * (state.stretch - 1), state.stretch, 1 - 0.35 * (state.stretch - 1));
      body.rotation.set(state.swayZ * 3, 0, -state.swayX * 3);
      /** @type {THREE.MeshBasicMaterial} */ (outer.material).color.copy(flameColor(state.warmth, tint));
      /** @type {THREE.MeshBasicMaterial} */ (outer.material).opacity = 0.85 * v;
      /** @type {THREE.MeshBasicMaterial} */ (core.material).opacity = 0.95 * v;
      /** @type {THREE.MeshBasicMaterial} */ (halo.material).opacity = FLAME.haloOpacity * v * state.intensity;
      if (camera !== null) halo.quaternion.copy(camera.quaternion);
    },
  };
}
