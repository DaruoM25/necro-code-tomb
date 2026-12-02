// Crypt floor: contrasted funeral flagstones (one InstancedMesh), lighter aisles,
// stone zone markers named after the project folders, jack-o'-lanterns at the aisle
// entrances, and drifting ground mist.
import * as THREE from "three";
import { createEpitaphSprite } from "./epitaphs.js";
import { PUMPKIN_LIGHT } from "./lights.js";
import { animateCarvings, buildPumpkin } from "./props.js";
import { PRESETS } from "./weather.js";
import { between } from "./random.js";

/** @typedef {import("./layout.js").CryptLayout} CryptLayout */
/** @typedef {import("./epitaphs.js").CanvasFactory} CanvasFactory */
/** @typedef {import("./weather.js").Weather} Weather */

/** The outer floor (same tone as the joints) runs far beyond the flagstones, so the fog swallows the ground long before any edge. */
export const GROUND = Object.freeze({ tile: 1, gap: 0.07, margin: 8, base: 0x1d1b20, aisle: 0x2e2a33, joint: 0x0e0c10, aisleHalfWidth: 1.1, outerFloorScale: 5 });
export const MIST = Object.freeze({ layers: [0.15, 0.45], maxOpacity: 0.07, color: 0xaab3cc });

/**
 * @param {number} x
 * @param {number} z
 * @param {CryptLayout["aisles"]} aisles
 * @returns {boolean}
 */
export function isAisleTile(x, z, aisles) {
  return aisles.some((aisle) => Math.abs(z - aisle.z) <= GROUND.aisleHalfWidth && x >= aisle.entranceX - 0.5 && x <= -aisle.entranceX + 0.5);
}

/**
 * Square grid of tile centres covering the crypt plus a margin.
 * @param {number} radius
 * @returns {{ x: number, z: number }[]}
 */
export function tileCentres(radius) {
  const extent = Math.ceil(radius + GROUND.margin);
  const centres = [];
  for (let x = -extent; x <= extent; x += GROUND.tile) for (let z = -extent; z <= extent; z += GROUND.tile) centres.push({ x, z });
  return centres;
}

/**
 * @typedef {object} Ground
 * @property {THREE.Group} group
 * @property {THREE.InstancedMesh} tiles
 * @property {THREE.Group[]} markers one per aisle
 * @property {THREE.Group[]} pumpkins one per aisle entrance
 * @property {THREE.Mesh[]} mist
 * @property {(timeMs: number, weather: Weather, reducedMotion: boolean) => void} tick
 */

/**
 * @param {CryptLayout} layout
 * @param {() => number} random
 * @param {CanvasFactory} canvasFactory
 * @param {readonly THREE.PointLight[]} [pumpkinLights] pool lights for the first pumpkins
 * @returns {Ground}
 */
export function buildGround(layout, random, canvasFactory, pumpkinLights = []) {
  const group = new THREE.Group();
  group.name = "ground";
  const centres = tileCentres(layout.radius);
  const extent = Math.ceil(layout.radius + GROUND.margin);

  const joints = new THREE.Mesh(new THREE.CircleGeometry(extent * GROUND.outerFloorScale, 64), new THREE.MeshLambertMaterial({ color: GROUND.joint }));
  joints.name = "outer-floor";
  joints.rotation.x = -Math.PI / 2;
  joints.position.y = -0.051;
  const size = GROUND.tile - GROUND.gap;
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(size, 0.05, size), new THREE.MeshLambertMaterial(), centres.length);
  tiles.name = "flagstones";
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  centres.forEach((c, i) => {
    matrix.makeTranslation(c.x, -0.025, c.z);
    tiles.setMatrixAt(i, matrix);
    colour.setHex(isAisleTile(c.x, c.z, layout.aisles) ? GROUND.aisle : GROUND.base).multiplyScalar(between(random, 0.8, 1.15));
    tiles.setColorAt(i, colour);
  });
  group.add(joints, tiles);

  const markerStone = new THREE.MeshLambertMaterial({ color: 0x3a4152 });
  const markers = layout.aisles.map((aisle) => {
    const marker = new THREE.Group();
    marker.name = `marker:${aisle.zone}`;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.95, 0.32), markerStone);
    post.position.y = 0.475;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.3, 4), markerStone);
    cap.position.y = 1.1;
    cap.rotation.y = Math.PI / 4;
    marker.add(post, cap);
    const count = layout.tombs.filter((t) => t.zone === aisle.zone).length;
    const label = createEpitaphSprite([`${aisle.zone}/`, `${count} sépulture${count > 1 ? "s" : ""}`], "#cfd6ff", canvasFactory);
    if (label !== null) {
      label.position.y = 1.65;
      marker.add(label);
    }
    marker.position.set(aisle.entranceX, 0, aisle.z);
    group.add(marker);
    return marker;
  });

  /** @type {THREE.MeshBasicMaterial[]} */
  const carvings = [];
  const pumpkins = layout.aisles.map((aisle, index) => {
    const pumpkin = buildPumpkin(random);
    const holder = new THREE.Group();
    holder.name = `pumpkin:${aisle.zone}`;
    holder.position.set(aisle.entranceX + 0.75, 0, aisle.z + 0.9);
    holder.add(pumpkin.group);
    group.add(holder);
    carvings.push(pumpkin.carving);
    pumpkinLights[index]?.position.set(holder.position.x, 0.45, holder.position.z + 0.35);
    return holder;
  });

  const mist = MIST.layers.map((height, index) => {
    const material = new THREE.MeshBasicMaterial({ color: MIST.color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const layer = new THREE.Mesh(new THREE.PlaneGeometry(extent * 2, extent * 2), material);
    layer.rotation.x = -Math.PI / 2;
    layer.position.y = height;
    layer.name = `mist-${index}`;
    group.add(layer);
    return layer;
  });

  return {
    group,
    tiles,
    markers,
    pumpkins,
    mist,
    tick(timeMs, weather, reducedMotion) {
      animateCarvings(carvings, timeMs, reducedMotion);
      pumpkinLights.slice(0, pumpkins.length).forEach((light, index) => {
        const glow = reducedMotion ? 1 : carvings[index]?.opacity ?? 1;
        light.intensity = PUMPKIN_LIGHT.intensity * (0.3 + 0.7 * weather.darkness) * glow;
      });
      const density = Math.min(1, weather.fog.density / PRESETS.night.fog.density);
      mist.forEach((layer, index) => {
        const material = /** @type {THREE.MeshBasicMaterial} */ (layer.material);
        material.opacity = MIST.maxOpacity * density;
        if (!reducedMotion) layer.position.x = Math.sin(timeMs / 9000 + index * 2.1) * 1.5;
      });
    },
  };
}
