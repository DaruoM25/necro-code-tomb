// Epitaphs: floating spectral sprites above steles, engravings on mausoleum pediments.
// Text is drawn with fillText on a 2D canvas (never parsed as HTML).
import * as THREE from "three";
import { fileNameOf } from "../model.js";

/** @typedef {import("../model.js").Stele} Stele */

/**
 * Minimal 2D context used to draw an epitaph (injectable in tests).
 * @typedef {Pick<CanvasRenderingContext2D, "font" | "fillStyle" | "textAlign" | "textBaseline" | "shadowColor" | "shadowBlur" | "clearRect" | "fillText">} EpitaphContext
 */
/** @typedef {{ width: number, height: number, getContext(id: "2d"): EpitaphContext | null }} EpitaphCanvas */
/** @typedef {() => EpitaphCanvas | null} CanvasFactory */

export const EPITAPH = Object.freeze({ maxChars: 22, width: 256, height: 64, revealNear: 3, revealFar: 7 });

/**
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
export const truncate = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/**
 * Language-neutral (textures are drawn once): file name and score; the band shows through the colour.
 * @param {Stele} file
 * @returns {[string, string]}
 */
export function epitaphLines(file) {
  return [truncate(fileNameOf(file.path), EPITAPH.maxChars), `Haunt ${file.score}/100`];
}

/**
 * Opacity of an epitaph: by day everything is legible; at night only the torch reveals it.
 * @param {number} distanceToTorch
 * @param {number} darkness 0 (day) to 1 (night)
 * @returns {number} 0-1
 */
export function revealOpacity(distanceToTorch, darkness) {
  const { revealNear, revealFar } = EPITAPH;
  const lit = distanceToTorch <= revealNear ? 1 : distanceToTorch >= revealFar ? 0 : (revealFar - distanceToTorch) / (revealFar - revealNear);
  const d = Math.min(1, Math.max(0, darkness));
  return 1 - d + d * lit;
}

/** @type {CanvasFactory} */
export const browserCanvas = () => (typeof document === "undefined" ? null : document.createElement("canvas"));

/**
 * Draws two centred lines of glowing text; null when no usable 2D context exists.
 * @param {readonly string[]} lines
 * @param {string} color CSS colour
 * @param {CanvasFactory} factory
 * @returns {THREE.CanvasTexture | null}
 */
export function drawEpitaph(lines, color, factory) {
  const canvas = factory();
  const ctx = canvas?.getContext("2d") ?? null;
  if (canvas === null || ctx === null || typeof ctx.fillText !== "function") return null;
  canvas.width = EPITAPH.width;
  canvas.height = EPITAPH.height;
  ctx.clearRect(0, 0, EPITAPH.width, EPITAPH.height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fillStyle = color;
  lines.forEach((line, index) => {
    ctx.font = index === 0 ? "bold 22px ui-monospace, Consolas, monospace" : "18px ui-monospace, Consolas, monospace";
    ctx.fillText(line, EPITAPH.width / 2, 20 + index * 26, EPITAPH.width - 12);
  });
  const texture = new THREE.CanvasTexture(/** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (canvas)));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Floating sprite (always faces the camera, fades in the fog).
 * @param {readonly string[]} lines
 * @param {string} color
 * @param {CanvasFactory} factory
 * @returns {THREE.Sprite | null}
 */
export function createEpitaphSprite(lines, color, factory) {
  const map = drawEpitaph(lines, color, factory);
  if (map === null) return null;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: true }));
  sprite.scale.set(2, 0.5, 1);
  sprite.name = "epitaph";
  return sprite;
}

/**
 * Engraving plane on a mausoleum pediment, lit by the scene (and thus by the torch).
 * @param {readonly string[]} lines
 * @param {string} color
 * @param {number} width
 * @param {CanvasFactory} factory
 * @returns {THREE.Mesh | null}
 */
export function createEngraving(lines, color, width, factory) {
  const map = drawEpitaph(lines, color, factory);
  if (map === null) return null;
  const material = new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4), material);
  plane.name = "engraving";
  return plane;
}

/**
 * Sets the opacity of a sprite or engraving material.
 * @param {THREE.Object3D} label
 * @param {number} opacity
 */
export function setLabelOpacity(label, opacity) {
  const material = /** @type {unknown} */ (label instanceof THREE.Sprite || label instanceof THREE.Mesh ? label.material : null);
  if (material instanceof THREE.Material) {
    material.opacity = opacity;
    label.visible = opacity > 0.02;
  }
}
