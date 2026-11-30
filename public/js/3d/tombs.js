// Procedural tombstones: one shape and colour per score band, spectral illumination on exorcism.
import * as THREE from "three";

/** @typedef {import("./layout.js").CryptLayout} CryptLayout */
/** @typedef {import("./layout.js").TombPlacement} TombPlacement */
/** @typedef {import("../model.js").BandId} BandId */

/** Colours follow the 2D badges (healthy green, aging orange, cursed blood red). */
export const BAND_STYLE = Object.freeze({
  healthy: { color: 0x3ddc84, emissive: 0x0b3d22, emissiveIntensity: 0.25 },
  aging: { color: 0xff9f1c, emissive: 0x4a2a00, emissiveIntensity: 0.35 },
  cursed: { color: 0xc1121f, emissive: 0x5a0008, emissiveIntensity: 0.9 },
});
export const EXORCISED_STYLE = Object.freeze({ color: 0x7dffb2, emissive: 0x7dffb2, emissiveIntensity: 1.4 });
const HOVER_LIFT = 0.12;

/**
 * @typedef {object} TombHandle
 * @property {TombPlacement} placement
 * @property {THREE.Group} group
 * @property {THREE.Mesh} stele the pickable mesh
 * @property {THREE.PointLight | null} halo set once exorcised
 */

/**
 * @typedef {object} TombField
 * @property {THREE.Group} group
 * @property {THREE.Mesh[]} pickables
 * @property {ReadonlyMap<string, TombHandle>} byPath
 * @property {(path: string) => boolean} illuminate
 * @property {(path: string) => boolean} isIlluminated
 * @property {(path: string | null) => void} highlight
 * @property {(time: number) => void} tick
 * @property {() => void} dispose
 */

/** Unit-height geometries with their base at y = 0; scaled per tombstone. */
function createGeometries() {
  /** @param {THREE.BufferGeometry} geometry */
  const grounded = (geometry) => geometry.translate(0, 0.5, 0);
  return {
    healthy: grounded(new THREE.BoxGeometry(1, 1, 0.28)),
    aging: grounded(new THREE.BoxGeometry(1, 1, 0.34)).rotateY(0.12),
    cursed: grounded(new THREE.CylinderGeometry(0.28, 0.55, 1, 4)).rotateY(Math.PI / 4),
    plinth: grounded(new THREE.BoxGeometry(1.35, 0.16, 0.7)),
  };
}

/**
 * @param {{ color: number, emissive: number, emissiveIntensity: number }} style
 * @returns {THREE.MeshStandardMaterial}
 */
const stoneMaterial = (style) => new THREE.MeshStandardMaterial({ ...style, roughness: 0.85, metalness: 0.05 });

/**
 * Builds every tombstone of a layout.
 * @param {CryptLayout} layout
 * @returns {TombField}
 */
export function buildTombs(layout) {
  const geometries = createGeometries();
  /** @type {Record<BandId, THREE.MeshStandardMaterial>} */
  const materials = { healthy: stoneMaterial(BAND_STYLE.healthy), aging: stoneMaterial(BAND_STYLE.aging), cursed: stoneMaterial(BAND_STYLE.cursed) };
  const plinthMaterial = new THREE.MeshStandardMaterial({ color: 0x2a3040, roughness: 1 });
  const glowMaterial = stoneMaterial(EXORCISED_STYLE);

  const group = new THREE.Group();
  group.name = "tombs";
  /** @type {Map<string, TombHandle>} */
  const byPath = new Map();
  /** @type {THREE.Mesh[]} */
  const pickables = [];

  for (const placement of layout.tombs) {
    const tomb = new THREE.Group();
    tomb.name = placement.path;
    tomb.position.set(placement.x, 0, placement.z);
    const plinth = new THREE.Mesh(geometries.plinth, plinthMaterial);
    plinth.scale.set(placement.width, 1, placement.width);
    const stele = new THREE.Mesh(geometries[placement.band], materials[placement.band]);
    stele.scale.set(placement.width, placement.height, placement.width);
    stele.position.y = 0.16;
    stele.rotation.z = placement.tilt;
    stele.userData = { path: placement.path };
    tomb.add(plinth, stele);
    group.add(tomb);
    pickables.push(stele);
    byPath.set(placement.path, { placement, group: tomb, stele, halo: null });
  }

  /** @type {string | null} */
  let hovered = null;

  return {
    group,
    pickables,
    byPath,
    illuminate(path) {
      const handle = byPath.get(path);
      if (handle === undefined) return false;
      if (handle.halo !== null) return true;
      handle.stele.material = glowMaterial;
      handle.halo = new THREE.PointLight(EXORCISED_STYLE.color, 8, 7, 1.5);
      handle.halo.position.y = handle.placement.height + 0.6;
      handle.group.add(handle.halo);
      return true;
    },
    isIlluminated: (path) => (byPath.get(path)?.halo ?? null) !== null,
    highlight(path) {
      if (path === hovered) return;
      if (hovered !== null) byPath.get(hovered)?.group.position.setY(0);
      hovered = path !== null && byPath.has(path) ? path : null;
      if (hovered !== null) byPath.get(hovered)?.group.position.setY(HOVER_LIFT);
    },
    tick(time) {
      glowMaterial.emissiveIntensity = EXORCISED_STYLE.emissiveIntensity * (0.75 + 0.25 * Math.sin(time / 400));
    },
    dispose() {
      for (const geometry of Object.values(geometries)) geometry.dispose();
      for (const material of [...Object.values(materials), plinthMaterial, glowMaterial]) material.dispose();
    },
  };
}
