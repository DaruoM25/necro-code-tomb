// Procedural steles: arched headstones on a plinth with a ledger slab (healthy files),
// chipped, cracked and askew vaults (aging files).
import * as THREE from "three";
import { between } from "./random.js";

/** @typedef {import("./layout.js").TombPlacement} TombPlacement */

/**
 * @typedef {object} TombMaterials
 * @property {THREE.Material} stone band-coloured stone
 * @property {THREE.Material} plinth dark base stone
 * @property {THREE.Material} dark cracks, door recesses
 * @property {THREE.Material} glow inner glow (mausoleum door)
 */

/**
 * @typedef {object} TombModel
 * @property {THREE.Group} group
 * @property {THREE.Mesh[]} parts visible meshes (recoloured on exorcism)
 * @property {number} top height of the highest point
 * @property {{ x: number, y: number, z: number }[]} candleSpots
 * @property {THREE.Object3D} webParent object the cobwebs hang from (so they follow a leaning stone)
 * @property {{ x: number, y: number, z: number, flip: boolean }[]} webSpots in webParent coordinates
 * @property {{ y: number, z: number, width: number } | null} pediment engraving area (mausoleums only)
 */

export const HEADSTONE = Object.freeze({ depth: 0.18, plinthHeight: 0.16, slabLength: 1.2, arcSegments: 10 });

/**
 * Outline of an arched stele whose base is centred on the origin. Chips pull arc
 * points towards the arc centre, notching the silhouette.
 * @param {number} width
 * @param {number} height must be at least width / 2
 * @param {readonly { index: number, depth: number }[]} [chips] index in 1..arcSegments-1, depth in 0..1
 * @returns {THREE.Vector2[]}
 */
export function archOutline(width, height, chips = []) {
  const r = width / 2;
  const shoulder = Math.max(0, height - r);
  const arc = [];
  for (let i = 1; i < HEADSTONE.arcSegments; i += 1) {
    const angle = (i / HEADSTONE.arcSegments) * Math.PI;
    const chip = chips.find((c) => c.index === i);
    const k = chip === undefined ? 1 : 1 - Math.min(0.9, Math.max(0, chip.depth));
    arc.push(new THREE.Vector2(r * Math.cos(angle) * k, shoulder + r * Math.sin(angle) * k));
  }
  return [new THREE.Vector2(-r, 0), new THREE.Vector2(r, 0), new THREE.Vector2(r, shoulder), ...arc, new THREE.Vector2(-r, shoulder)];
}

/**
 * @param {THREE.Vector2[]} outline
 * @param {number} depth
 * @returns {THREE.ExtrudeGeometry} centred on z
 */
function carve(outline, depth) {
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(outline), {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 1,
    curveSegments: 1,
  });
  return geometry.translate(0, 0, -depth / 2);
}

/**
 * @param {THREE.BufferGeometry} geometry
 * @param {THREE.Material} material
 * @param {[number, number, number]} position
 * @returns {THREE.Mesh}
 */
function mesh(geometry, material, position) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...position);
  return m;
}

/**
 * Zig-zag crack of thin dark grooves on the front face of a stone.
 * @param {THREE.Material} material
 * @param {number} width
 * @param {number} height
 * @param {() => number} random
 * @returns {THREE.Mesh[]}
 */
function crackGrooves(material, width, height, random) {
  const grooves = [];
  let x = between(random, -width * 0.2, width * 0.2);
  let y = height * between(random, 0.75, 0.9);
  for (let i = 0; i < 3; i += 1) {
    const length = height * between(random, 0.16, 0.24);
    const angle = (i % 2 === 0 ? 1 : -1) * between(random, 0.35, 0.7);
    const groove = mesh(new THREE.BoxGeometry(0.018, length, 0.012), material, [x, y - length / 2, HEADSTONE.depth / 2 + 0.03]);
    groove.rotation.z = angle;
    grooves.push(groove);
    x += Math.sin(angle) * length;
    y -= Math.cos(angle) * length;
  }
  return grooves;
}

/**
 * Builds a healthy (arched, ledger slab) or aging (chipped, cracked, askew) stele.
 * @param {TombPlacement} placement
 * @param {TombMaterials} materials
 * @param {() => number} random seeded by the file path
 * @returns {TombModel}
 */
export function buildHeadstone(placement, materials, random) {
  const aging = placement.band === "aging";
  const { depth, plinthHeight, slabLength } = HEADSTONE;
  const width = placement.width * 0.75;
  const height = Math.max(placement.height - plinthHeight, width * 0.6);
  const chips = aging
    ? [{ index: 1 + Math.floor(random() * 3), depth: between(random, 0.12, 0.22) }, { index: 6 + Math.floor(random() * 3), depth: between(random, 0.05, 0.15) }]
    : [];

  const stone = mesh(carve(archOutline(width, height, chips), depth), materials.stone, [0, plinthHeight, 0]);
  stone.rotation.z = placement.tilt;
  if (aging) stone.rotation.y = between(random, -0.18, 0.18);
  const plinth = mesh(new THREE.BoxGeometry(width * 1.3, plinthHeight, depth * 2.6), materials.plinth, [0, plinthHeight / 2, 0]);
  const slabZ = depth * 1.3 + slabLength / 2;
  const slabs = aging
    ? [-1, 1].map((side) => {
        const half = mesh(new THREE.BoxGeometry(width * 1.15, 0.07, slabLength / 2 - 0.03), materials.plinth, [0, 0.035, slabZ + side * (slabLength / 4)]);
        half.rotation.y = side * between(random, 0.02, 0.07);
        return half;
      })
    : [mesh(new THREE.BoxGeometry(width * 1.15, 0.07, slabLength), materials.plinth, [0, 0.035, slabZ])];
  const grooves = aging ? crackGrooves(materials.dark, width, height, random) : [];
  for (const groove of grooves) stone.add(groove);

  const group = new THREE.Group();
  group.add(plinth, stone, ...slabs);
  return {
    group,
    parts: [plinth, stone, ...slabs, ...grooves],
    top: plinthHeight + height,
    candleSpots: [-1, 1].map((side) => ({ x: side * width * 0.52, y: plinthHeight, z: depth * 1.05 })),
    webParent: stone,
    webSpots: [{ x: -width / 2, y: height * 0.72, z: depth / 2 + 0.035, flip: false }],
    pediment: null,
  };
}
