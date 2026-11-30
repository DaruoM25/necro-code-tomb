// Pure, deterministic placement and sizing of the 3D tombstones (no Three.js, no DOM).
import { bandOf, zoneOf } from "../model.js";

/** @typedef {import("../model.js").Stele} Stele */
/** @typedef {import("../model.js").BandId} BandId */

/**
 * @typedef {object} TombPlacement
 * @property {string} path
 * @property {string} zone
 * @property {BandId} band
 * @property {number} score
 * @property {number} x
 * @property {number} z
 * @property {number} width base width, grows with maxCC
 * @property {number} height grows with the Haunt Score
 * @property {number} tilt signed lean in radians, magnitude grows with inactivity
 */

/**
 * @typedef {object} CryptLayout
 * @property {TombPlacement[]} tombs sorted by zone then path
 * @property {{ zone: string, z: number }[]} aisles one per zone, in display order
 * @property {number} radius distance from the origin enclosing every tombstone
 */

export const LAYOUT = Object.freeze({
  spacing: 2.6,
  perRow: 8,
  aisleGap: 1.8,
  minHeight: 0.8,
  maxHeight: 3.2,
  baseWidth: 0.9,
  extraWidth: 0.7,
  maxTilt: 0.35,
  tiltDays: 730,
  ccCap: 40,
});

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * @param {number} score 0-100
 * @returns {number}
 */
export function tombHeight(score) {
  return LAYOUT.minHeight + (clamp(score, 0, 100) / 100) * (LAYOUT.maxHeight - LAYOUT.minHeight);
}

/**
 * @param {number} maxCC
 * @returns {number}
 */
export function tombWidth(maxCC) {
  return LAYOUT.baseWidth + (clamp(maxCC, 0, LAYOUT.ccCap) / LAYOUT.ccCap) * LAYOUT.extraWidth;
}

/**
 * Lean of a tombstone: magnitude from inactivity, direction alternating by position.
 * @param {number} daysInactive
 * @param {number} index position in its aisle
 * @returns {number}
 */
export function tombTilt(daysInactive, index) {
  const magnitude = (clamp(daysInactive, 0, LAYOUT.tiltDays) / LAYOUT.tiltDays) * LAYOUT.maxTilt;
  return index % 2 === 0 ? magnitude : -magnitude;
}

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Places every file: one aisle per zone (sorted), files sorted by path, wrapped
 * into rows of `perRow`; the whole crypt is centred on the origin.
 * @param {readonly Stele[]} files
 * @returns {CryptLayout}
 */
export function placeTombs(files) {
  /** @type {Map<string, Stele[]>} */
  const zones = new Map();
  for (const file of [...files].sort((a, b) => byText(a.path, b.path))) {
    const zone = zoneOf(file.path);
    zones.set(zone, [...(zones.get(zone) ?? []), file]);
  }

  /** @type {TombPlacement[]} */
  const tombs = [];
  /** @type {{ zone: string, z: number }[]} */
  const aisles = [];
  let row = 0;
  for (const zone of [...zones.keys()].sort(byText)) {
    const members = zones.get(zone) ?? [];
    const z0 = row * LAYOUT.spacing + aisles.length * LAYOUT.aisleGap;
    aisles.push({ zone, z: z0 });
    members.forEach((file, index) => {
      const column = index % LAYOUT.perRow;
      const columns = Math.min(LAYOUT.perRow, members.length);
      tombs.push({
        path: file.path,
        zone,
        band: bandOf(file.score),
        score: file.score,
        x: (column - (columns - 1) / 2) * LAYOUT.spacing,
        z: z0 + Math.floor(index / LAYOUT.perRow) * LAYOUT.spacing,
        width: tombWidth(file.maxCC),
        height: tombHeight(file.score),
        tilt: tombTilt(file.daysInactive, index),
      });
    });
    row += Math.ceil(members.length / LAYOUT.perRow);
  }

  const zs = tombs.map((tomb) => tomb.z);
  const shift = zs.length === 0 ? 0 : (Math.min(...zs) + Math.max(...zs)) / 2;
  for (const tomb of tombs) tomb.z -= shift;
  for (const aisle of aisles) aisle.z -= shift;
  const radius = tombs.reduce((max, tomb) => Math.max(max, Math.hypot(tomb.x, tomb.z) + tomb.width), 0);
  return { tombs, aisles, radius };
}
