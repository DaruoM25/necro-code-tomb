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
 * @property {number} footprint ground diameter actually occupied (mausoleums are wider)
 * @property {number} height grows with the Haunt Score
 * @property {number} tilt signed lean in radians, magnitude grows with inactivity
 */

/**
 * @typedef {object} CryptLayout
 * @property {TombPlacement[]} tombs sorted by zone then path
 * @property {{ zone: string, z: number, entranceX: number }[]} aisles one per zone, with the x of its entrance (zone marker)
 * @property {number} radius distance from the origin enclosing every tombstone
 */

export const LAYOUT = Object.freeze({
  spacing: 3.2,
  perRow: 8,
  aisleGap: 1.8,
  minHeight: 0.8,
  maxHeight: 3.2,
  baseWidth: 0.9,
  extraWidth: 0.7,
  maxTilt: 0.35,
  tiltDays: 730,
  ccCap: 40,
  mausoleumScale: 1.3,
  /** Distance between the first tombstone of an aisle and its zone marker, in spacings. */
  entranceGap: 0.85,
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
 * Ground diameter of a tomb: mausoleums (cursed band) are wider than steles.
 * @param {BandId} band
 * @param {number} width
 * @returns {number}
 */
export function tombFootprint(band, width) {
  return band === "cursed" ? width * LAYOUT.mausoleumScale : width;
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
  /** @type {{ zone: string, z: number, entranceX: number }[]} */
  const aisles = [];
  let row = 0;
  for (const zone of [...zones.keys()].sort(byText)) {
    const members = zones.get(zone) ?? [];
    const z0 = row * LAYOUT.spacing + aisles.length * LAYOUT.aisleGap;
    const columns = Math.min(LAYOUT.perRow, members.length);
    aisles.push({ zone, z: z0, entranceX: (-(columns - 1) / 2 - LAYOUT.entranceGap) * LAYOUT.spacing });
    members.forEach((file, index) => {
      const column = index % LAYOUT.perRow;
      const band = bandOf(file.score);
      const width = tombWidth(file.maxCC);
      tombs.push({
        path: file.path,
        zone,
        band,
        score: file.score,
        x: (column - (columns - 1) / 2) * LAYOUT.spacing,
        z: z0 + Math.floor(index / LAYOUT.perRow) * LAYOUT.spacing,
        width,
        footprint: tombFootprint(band, width),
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
  const tombReach = tombs.reduce((max, tomb) => Math.max(max, Math.hypot(tomb.x, tomb.z) + tomb.footprint), 0);
  const radius = aisles.reduce((max, aisle) => Math.max(max, Math.hypot(aisle.entranceX, aisle.z) + 1), tombReach);
  return { tombs, aisles, radius };
}
