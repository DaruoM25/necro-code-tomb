// Halloween props: grinning jack-o'-lanterns at the aisle entrances and instanced funeral candles.
import * as THREE from "three";
import { between } from "./random.js";

export const PUMPKIN = Object.freeze({ radius: 0.32, ribs: 8, ribDepth: 0.07, squash: 0.78 });
export const PROP_COLORS = Object.freeze({ pumpkin: 0xd9661a, stem: 0x4a3b1f, carving: 0xffc04d, wax: 0xe8dcc0, flame: 0xffb347 });

/**
 * Sphere with vertical ribs (pumpkin lobes) and a squashed height.
 * @param {number} radius
 * @param {number} ribs
 * @param {number} depth relative inward displacement of the grooves, 0-1
 * @returns {THREE.SphereGeometry}
 */
export function ribbedSphere(radius, ribs, depth) {
  const geometry = new THREE.SphereGeometry(radius, 24, 16);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const k = 1 - depth * (0.5 - 0.5 * Math.cos(ribs * Math.atan2(z, x)));
    position.setXYZ(i, x * k, position.getY(i) * PUMPKIN.squash, z * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * @param {readonly [number, number][]} points
 * @returns {THREE.ShapeGeometry}
 */
const flat = (points) => new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));

/**
 * Carved face (two triangle eyes and a zig-zag mouth) glowing from inside.
 * @param {THREE.Material} material
 * @returns {THREE.Mesh[]}
 */
function carvedFace(material) {
  const r = PUMPKIN.radius;
  const eye = flat([[-0.06, 0], [0.06, 0], [0, 0.08]]);
  const mouth = flat([[-0.14, 0.03], [-0.07, -0.01], [-0.03, 0.03], [0.03, -0.01], [0.07, 0.03], [0.14, 0], [0.07, -0.07], [-0.07, -0.07]]);
  const z = r * 0.97;
  /** @type {[THREE.ShapeGeometry, number, number][]} */
  const parts = [[eye, -0.1, 0.06], [eye, 0.1, 0.06], [mouth, 0, -0.06]];
  return parts.map(([geometry, x, y]) => {
    const feature = new THREE.Mesh(geometry, material);
    feature.position.set(x, y, z);
    return feature;
  });
}

/**
 * @typedef {object} Pumpkin
 * @property {THREE.Group} group
 * @property {THREE.MeshBasicMaterial} carving glowing face material (flickers)
 */

/**
 * @param {() => number} random
 * @returns {Pumpkin}
 */
export function buildPumpkin(random) {
  const carving = new THREE.MeshBasicMaterial({ color: PROP_COLORS.carving, transparent: true, side: THREE.DoubleSide });
  const body = new THREE.Mesh(ribbedSphere(PUMPKIN.radius, PUMPKIN.ribs, PUMPKIN.ribDepth), new THREE.MeshLambertMaterial({ color: PROP_COLORS.pumpkin, emissive: 0x3a1400 }));
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.12, 8), new THREE.MeshLambertMaterial({ color: PROP_COLORS.stem }));
  stem.position.y = PUMPKIN.radius * PUMPKIN.squash + 0.04;
  stem.rotation.z = between(random, -0.3, 0.3);
  const group = new THREE.Group();
  group.name = "pumpkin";
  group.add(body, stem, ...carvedFace(carving));
  group.position.y = PUMPKIN.radius * PUMPKIN.squash;
  group.rotation.y = between(random, -0.4, 0.4);
  return { group, carving };
}

/**
 * @typedef {object} CandleField
 * @property {THREE.Group} group
 * @property {THREE.InstancedMesh} wax
 * @property {THREE.InstancedMesh} flames
 * @property {(timeMs: number, reducedMotion: boolean) => void} tick flickers the flames (steady under reduced motion)
 */

/**
 * Every funeral candle of the crypt in two draw calls (instanced wax and flames).
 * @param {readonly { x: number, y: number, z: number }[]} spots world positions of the candle bases
 * @param {() => number} random
 * @returns {CandleField}
 */
export function buildCandles(spots, random) {
  const count = spots.length;
  const heights = spots.map(() => between(random, 0.14, 0.24));
  const wax = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.026, 0.04, 1, 10), new THREE.MeshLambertMaterial({ color: PROP_COLORS.wax }), count);
  const flames = new THREE.InstancedMesh(new THREE.ConeGeometry(0.018, 0.06, 8), new THREE.MeshBasicMaterial({ color: PROP_COLORS.flame, transparent: true, opacity: 0.95 }), count);
  wax.name = "candle-wax";
  flames.name = "candle-flames";
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  /** @param {number} i @param {number} k */
  const placeFlame = (i, k) => {
    const spot = spots[i] ?? { x: 0, y: 0, z: 0 };
    flames.setMatrixAt(i, matrix.compose(position.set(spot.x, spot.y + (heights[i] ?? 0) + 0.035, spot.z), rotation, scale.set(1, k, 1)));
  };
  spots.forEach((spot, i) => {
    const h = heights[i] ?? 0.2;
    wax.setMatrixAt(i, matrix.compose(position.set(spot.x, spot.y + h / 2, spot.z), rotation, scale.set(1, h, 1)));
    placeFlame(i, 1);
  });
  const group = new THREE.Group();
  group.name = "candles";
  group.add(wax, flames);
  return {
    group,
    wax,
    flames,
    tick(timeMs, reducedMotion) {
      for (let i = 0; i < count; i += 1) {
        placeFlame(i, reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(timeMs * 0.02 + i * 1.7) * Math.sin(timeMs * 0.007 + i));
      }
      flames.instanceMatrix.needsUpdate = true;
    },
  };
}

/**
 * Pumpkin carvings flicker like candle light inside the gourd; steady under reduced motion.
 * @param {readonly THREE.MeshBasicMaterial[]} carvings
 * @param {number} timeMs
 * @param {boolean} reducedMotion
 */
export function animateCarvings(carvings, timeMs, reducedMotion) {
  carvings.forEach((carving, index) => {
    carving.opacity = reducedMotion ? 1 : 0.78 + 0.22 * Math.abs(Math.sin(timeMs * 0.004 + index * 2.3));
  });
}
