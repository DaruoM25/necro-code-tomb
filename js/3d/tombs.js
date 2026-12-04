// Tomb field: builds every sepulture (stele or mausoleum), its candles, cobwebs, epitaph,
// halo and click box, and drives hover, spectral illumination and torch-revealed epitaphs.
import * as THREE from "three";
import { buildCobweb, needsCobweb } from "./cobwebs.js";
import { browserCanvas, createEngraving, createEpitaphSprite, epitaphLines, revealOpacity, setLabelOpacity } from "./epitaphs.js";
import { buildHeadstone } from "./headstones.js";
import { buildMausoleum } from "./mausoleum.js";
import { buildCandles } from "./props.js";
import { seededRandom } from "./random.js";
import { disposeObject } from "./scene.js";

/** @typedef {import("./layout.js").CryptLayout} CryptLayout */
/** @typedef {import("./headstones.js").TombModel} TombModel */
/** @typedef {import("./lights.js").LightPool} LightPool */
/** @typedef {import("./epitaphs.js").CanvasFactory} CanvasFactory */
/** @typedef {import("../model.js").Stele} Stele */
/** @typedef {import("../model.js").BandId} BandId */

/**
 * Funeral stone: mossy (healthy), ochre and weathered (aging), dark aged granite (cursed).
 * The red of cursed tombs is never paint: it only comes from their halo, door and slits.
 * Epitaph colours keep the 2D badge codes (green, orange, blood red).
 */
export const BAND_STYLE = Object.freeze({
  healthy: { color: 0x5f7666, emissive: 0x0b2a18, emissiveIntensity: 0.15, label: "#7dffb2" },
  aging: { color: 0x7d6a4c, emissive: 0x2a1600, emissiveIntensity: 0.15, label: "#ffb347" },
  cursed: { color: 0x3a3a40, emissive: 0x000000, emissiveIntensity: 0, label: "#ff4d5a" },
});
export const EXORCISED_STYLE = Object.freeze({ color: 0x7dffb2, emissive: 0x7dffb2, emissiveIntensity: 1.4 });
export const HALO = Object.freeze({ cursed: 0x8b0a12, cursedIntensity: 6, exorcised: 0x7dffb2, exorcisedIntensity: 6, reservedForExorcism: 1 });
const HOVER_LIFT = 0.12;

/**
 * @typedef {object} TombHandle
 * @property {import("./layout.js").TombPlacement} placement
 * @property {THREE.Group} group
 * @property {TombModel} model
 * @property {THREE.Mesh} hitBox invisible click target
 * @property {THREE.Object3D | null} label floating sprite or pediment engraving
 * @property {THREE.PointLight | null} halo
 * @property {boolean} exorcised
 */

/**
 * @typedef {object} TombField
 * @property {THREE.Group} group
 * @property {THREE.Mesh[]} pickables one hit box per tomb
 * @property {ReadonlyMap<string, TombHandle>} byPath
 * @property {import("./props.js").CandleField} candles every candle, instanced
 * @property {(path: string) => boolean} illuminate
 * @property {(path: string) => boolean} isIlluminated
 * @property {(path: string | null) => void} highlight
 * @property {(timeMs: number, env: { torch: { x: number, z: number }, darkness: number, reducedMotion: boolean }) => void} tick
 * @property {() => void} dispose
 */

/**
 * @param {{ color: number, emissive: number, emissiveIntensity: number }} style
 * @returns {THREE.MeshLambertMaterial}
 */
const stone = (style) => new THREE.MeshLambertMaterial({ color: style.color, emissive: style.emissive, emissiveIntensity: style.emissiveIntensity });

/**
 * @param {CryptLayout} layout
 * @param {{ files: ReadonlyMap<string, Stele>, pool: LightPool, canvasFactory?: CanvasFactory }} options
 * @returns {TombField}
 */
export function buildTombs(layout, options) {
  const canvasFactory = options.canvasFactory ?? browserCanvas;
  const shared = {
    plinth: new THREE.MeshLambertMaterial({ color: 0x2a2f3a }),
    dark: new THREE.MeshLambertMaterial({ color: 0x050506 }),
    glow: new THREE.MeshBasicMaterial({ color: 0x9a0d16 }),
  };
  /** @type {Record<BandId, THREE.MeshLambertMaterial>} */
  const stones = { healthy: stone(BAND_STYLE.healthy), aging: stone(BAND_STYLE.aging), cursed: stone(BAND_STYLE.cursed) };
  const spectral = stone(EXORCISED_STYLE);
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const group = new THREE.Group();
  group.name = "tombs";
  /** @type {Map<string, TombHandle>} */
  const byPath = new Map();
  /** @type {{ x: number, y: number, z: number }[]} */
  const candleSpots = [];

  for (const placement of layout.tombs) {
    const random = seededRandom(placement.path);
    const materials = { ...shared, stone: stones[placement.band] };
    const model = placement.band === "cursed" ? buildMausoleum(placement, materials) : buildHeadstone(placement, materials, random);
    const tomb = new THREE.Group();
    tomb.name = placement.path;
    tomb.position.set(placement.x, 0, placement.z);
    tomb.add(model.group);
    for (const spot of model.candleSpots) candleSpots.push({ x: placement.x + spot.x, y: spot.y, z: placement.z + spot.z });
    const file = options.files.get(placement.path);
    if (file !== undefined && needsCobweb(file)) {
      for (const spot of model.webSpots) {
        const web = buildCobweb(0.3 + placement.width * 0.15, random, spot.flip);
        web.position.set(spot.x, spot.y, spot.z);
        model.webParent.add(web);
      }
    }
    /** @type {THREE.Object3D | null} */
    let label = null;
    if (file !== undefined) {
      const lines = epitaphLines(file);
      const color = BAND_STYLE[placement.band].label;
      label = model.pediment === null ? createEpitaphSprite(lines, color, canvasFactory) : createEngraving(lines, color, model.pediment.width, canvasFactory);
      if (label !== null && model.pediment !== null) label.position.set(0, model.pediment.y, model.pediment.z);
      if (label !== null && model.pediment === null) label.position.set(0, model.top + 0.45, 0);
      if (label !== null) model.group.add(label);
    }
    const hitBox = new THREE.Mesh(new THREE.BoxGeometry(placement.footprint, model.top, placement.footprint), hidden);
    hitBox.position.y = model.top / 2;
    hitBox.userData = { path: placement.path };
    hitBox.name = "hit-box";
    tomb.add(hitBox);
    group.add(tomb);
    byPath.set(placement.path, { placement, group: tomb, model, hitBox, label, halo: null, exorcised: false });
  }

  const candles = buildCandles(candleSpots, seededRandom("candles"));
  group.add(candles.group);

  const halosForMausoleums = options.pool.halos.length - HALO.reservedForExorcism;
  [...byPath.values()]
    .filter((h) => h.placement.band === "cursed")
    .sort((a, b) => b.placement.score - a.placement.score || (a.placement.path < b.placement.path ? -1 : 1))
    .slice(0, Math.max(0, halosForMausoleums))
    .forEach((h) => {
      h.halo = options.pool.claimHalo(HALO.cursed, HALO.cursedIntensity, { x: h.placement.x, y: h.model.top * 0.4, z: h.placement.z + h.placement.footprint * 0.6 });
    });

  /** @type {string | null} */
  let hovered = null;
  return {
    group,
    pickables: [...byPath.values()].map((h) => h.hitBox),
    byPath,
    candles,
    illuminate(path) {
      const handle = byPath.get(path);
      if (handle === undefined) return false;
      if (handle.exorcised) return true;
      handle.exorcised = true;
      for (const part of handle.model.parts) part.material = spectral;
      const at = { x: handle.placement.x, y: handle.model.top + 0.6, z: handle.placement.z };
      if (handle.halo !== null) {
        handle.halo.color.setHex(HALO.exorcised);
        handle.halo.intensity = HALO.exorcisedIntensity;
        handle.halo.position.set(at.x, at.y, at.z);
      } else {
        handle.halo = options.pool.claimHalo(HALO.exorcised, HALO.exorcisedIntensity, at);
      }
      return true;
    },
    isIlluminated: (path) => byPath.get(path)?.exorcised ?? false,
    highlight(path) {
      if (path === hovered) return;
      if (hovered !== null) byPath.get(hovered)?.group.position.setY(0);
      hovered = path !== null && byPath.has(path) ? path : null;
      if (hovered !== null) byPath.get(hovered)?.group.position.setY(HOVER_LIFT);
    },
    tick(timeMs, env) {
      spectral.emissiveIntensity = EXORCISED_STYLE.emissiveIntensity * (env.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(timeMs / 400));
      candles.tick(timeMs, env.reducedMotion);
      for (const handle of byPath.values()) {
        if (handle.label === null) continue;
        const distance = Math.hypot(handle.placement.x - env.torch.x, handle.placement.z - env.torch.z);
        setLabelOpacity(handle.label, handle.exorcised ? 1 : revealOpacity(distance, env.darkness));
      }
    },
    dispose() {
      disposeObject(group);
      // Materials not attached to any mesh any more (swapped out on exorcism).
      for (const material of [...Object.values(shared), ...Object.values(stones), spectral, hidden]) material.dispose();
    },
  };
}
