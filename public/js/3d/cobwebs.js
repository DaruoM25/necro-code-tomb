// Semi-transparent corner cobwebs: spokes and sagging rings drawn as line segments.
import * as THREE from "three";
import { between } from "./random.js";

/** @typedef {import("../model.js").Stele} Stele */

export const COBWEB = Object.freeze({ spokes: 7, rings: 4, opacity: 0.25, color: 0xdfe6f0, oldAfterDays: 365 });

/**
 * Cursed files always gather webs; other steles once untouched for over a year.
 * @param {Stele} file
 * @returns {boolean}
 */
export function needsCobweb(file) {
  return file.score >= 76 || file.daysInactive > COBWEB.oldAfterDays;
}

/**
 * Quarter-circle web anchored at the origin, spreading towards +x (or -x if flipped) and -y.
 * @param {number} size
 * @param {() => number} random
 * @param {boolean} flip
 * @returns {THREE.BufferGeometry}
 */
export function cobwebGeometry(size, random, flip) {
  const sign = flip ? -1 : 1;
  /** @type {{ x: number, y: number }[]} */
  const ends = [];
  for (let s = 0; s < COBWEB.spokes; s += 1) {
    const angle = -(s / (COBWEB.spokes - 1)) * (Math.PI / 2);
    const reach = size * between(random, 0.8, 1);
    ends.push({ x: sign * Math.cos(angle) * reach, y: Math.sin(angle) * reach });
  }
  /** @type {number[]} */
  const vertices = [];
  for (const end of ends) vertices.push(0, 0, 0, end.x, end.y, 0);
  for (let r = 1; r <= COBWEB.rings; r += 1) {
    const f = r / (COBWEB.rings + 0.5);
    for (let s = 0; s + 1 < ends.length; s += 1) {
      const a = ends[s] ?? { x: 0, y: 0 };
      const b = ends[s + 1] ?? { x: 0, y: 0 };
      const sag = 0.86;
      const mid = { x: ((a.x + b.x) / 2) * f * sag, y: ((a.y + b.y) / 2) * f * sag };
      vertices.push(a.x * f, a.y * f, 0, mid.x, mid.y, 0, mid.x, mid.y, 0, b.x * f, b.y * f, 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

/**
 * @param {number} size
 * @param {() => number} random
 * @param {boolean} flip
 * @returns {THREE.LineSegments}
 */
export function buildCobweb(size, random, flip) {
  const material = new THREE.LineBasicMaterial({ color: COBWEB.color, transparent: true, opacity: COBWEB.opacity, depthWrite: false });
  const web = new THREE.LineSegments(cobwebGeometry(size, random, flip), material);
  web.name = "cobweb";
  return web;
}
