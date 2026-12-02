// Procedural gothic mausoleum for cursed files: stepped base, four columns, cornice,
// triangular pediment (where the epitaph is engraved), a glowing door and glowing slits.
// The stone is dark granite; red only ever comes from the glowing openings and the halo.
import * as THREE from "three";

/** @typedef {import("./layout.js").TombPlacement} TombPlacement */
/** @typedef {import("./headstones.js").TombMaterials} TombMaterials */
/** @typedef {import("./headstones.js").TombModel} TombModel */

export const MAUSOLEUM = Object.freeze({ stepHeight: 0.12, corniceHeight: 0.1, pedimentRatio: 0.32, minBody: 0.6 });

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
 * Triangular prism: the pediment, base on y = 0, centred on x and z.
 * @param {number} width
 * @param {number} height
 * @param {number} depth
 * @returns {THREE.ExtrudeGeometry}
 */
export function pedimentGeometry(width, height, depth) {
  const shape = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(0, height)]);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

/**
 * Builds a mausoleum whose total height matches `placement.height` (never below
 * a minimal body) and whose width matches `placement.footprint`.
 * @param {TombPlacement} placement
 * @param {TombMaterials} materials
 * @returns {TombModel}
 */
export function buildMausoleum(placement, materials) {
  const { stepHeight, corniceHeight, pedimentRatio, minBody } = MAUSOLEUM;
  const width = placement.footprint;
  const depth = width * 0.85;
  const pedimentHeight = width * pedimentRatio;
  const base = stepHeight * 2;
  const body = Math.max(minBody, placement.height - base - corniceHeight - pedimentHeight);
  const corniceY = base + body;
  const front = depth * 0.45;

  const lower = mesh(new THREE.BoxGeometry(width * 1.1, stepHeight, depth * 1.1), materials.plinth, [0, stepHeight / 2, 0]);
  const upper = mesh(new THREE.BoxGeometry(width, stepHeight, depth), materials.plinth, [0, stepHeight * 1.5, 0]);
  const cella = mesh(new THREE.BoxGeometry(width * 0.8, body, depth * 0.75), materials.stone, [0, base + body / 2, -depth * 0.05]);
  const columnGeometry = new THREE.CylinderGeometry(width * 0.05, width * 0.06, body, 10);
  const columns = [-0.42, -0.14, 0.14, 0.42].map((x) => mesh(columnGeometry, materials.stone, [x * width, base + body / 2, front * 0.95]));
  const cornice = mesh(new THREE.BoxGeometry(width * 0.98, corniceHeight, depth * 0.98), materials.stone, [0, corniceY + corniceHeight / 2, 0]);
  const pediment = mesh(pedimentGeometry(width * 0.96, pedimentHeight, depth * 0.9), materials.stone, [0, corniceY + corniceHeight, 0]);
  const doorHeight = body * 0.62;
  const door = mesh(new THREE.BoxGeometry(width * 0.24, doorHeight, 0.04), materials.dark, [0, base + doorHeight / 2, depth * 0.325 + 0.02]);
  const doorGlow = mesh(new THREE.PlaneGeometry(width * 0.2, doorHeight * 0.92), materials.glow, [0, base + doorHeight / 2, depth * 0.325 + 0.045]);
  doorGlow.name = "door-glow";
  const slits = [-1, 1].map((side) => {
    const slit = mesh(new THREE.PlaneGeometry(width * 0.035, body * 0.34), materials.glow, [side * width * 0.24, base + body * 0.58, depth * 0.325 + 0.03]);
    slit.name = "slit-glow";
    return slit;
  });

  const group = new THREE.Group();
  group.add(lower, upper, cella, ...columns, cornice, pediment, door, doorGlow, ...slits);
  const webY = corniceY - 0.02;
  return {
    group,
    parts: [lower, upper, cella, ...columns, cornice, pediment, door, doorGlow, ...slits],
    top: corniceY + corniceHeight + pedimentHeight,
    candleSpots: [-1, 1].map((side) => ({ x: side * width * 0.5, y: base, z: depth * 0.52 })),
    webParent: group,
    webSpots: [
      { x: -width * 0.42, y: webY, z: front, flip: false },
      { x: width * 0.42, y: webY, z: front, flip: true },
    ],
    pediment: { y: corniceY + corniceHeight + pedimentHeight * 0.36, z: depth * 0.45 + 0.012, width: width * 0.62 },
  };
}
