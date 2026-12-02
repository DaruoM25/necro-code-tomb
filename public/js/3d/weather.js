// Technical-debt weather: pure interpolation from a 0-100 score to sky, fog, light and torch strength.

/** @typedef {import("../model.js").Stele} Stele */

/**
 * @typedef {object} Weather
 * @property {number} sky background colour
 * @property {{ color: number, density: number }} fog FogExp2 settings
 * @property {{ color: number, intensity: number }} ambient
 * @property {{ color: number, intensity: number }} sun moonlight at night, sunlight by day
 * @property {number} spectral 0-1 strength of the ground-level spectral lights
 * @property {number} torch 0-1 strength of the cursor candle
 * @property {number} darkness 0 (full day) to 1 (black night)
 */

/**
 * Cursed code gets a blood-black night, aging code a misty dawn, nearly clean code a golden
 * dusk; only a crypt purified below 25 earns a clear azure-gold daybreak. The sky is always the fog colour,
 * so the ground melts into the horizon without a visible edge. Night keeps a faint
 * moonlight so silhouettes stay readable, and leaves the rest to the cursor torch.
 */
export const PRESETS = Object.freeze({
  day: { sky: 0xb8d4e8, fog: { color: 0xb8d4e8, density: 0.007 }, ambient: { color: 0xfff6e6, intensity: 0.75 }, sun: { color: 0xfff1cc, intensity: 1.8 }, spectral: 0, torch: 0, darkness: 0 },
  dusk: { sky: 0x6a4424, fog: { color: 0x6a4424, density: 0.022 }, ambient: { color: 0xffd2a0, intensity: 0.45 }, sun: { color: 0xffb54a, intensity: 1.6 }, spectral: 0.2, torch: 0.3, darkness: 0.2 },
  dawn: { sky: 0x221520, fog: { color: 0x221520, density: 0.038 }, ambient: { color: 0xc8a0b4, intensity: 0.2 }, sun: { color: 0xff9a6a, intensity: 0.32 }, spectral: 0.6, torch: 0.7, darkness: 0.65 },
  night: { sky: 0x060205, fog: { color: 0x060205, density: 0.05 }, ambient: { color: 0x2a1420, intensity: 0.05 }, sun: { color: 0x6a5a8a, intensity: 0.08 }, spectral: 1, torch: 1, darkness: 1 },
});

/** First score of the blood-black night: one cursed file is enough to bring it (see atmosphere.js). */
export const NIGHT_SCORE = 76;

/** Below this score the exorcised crypt basks in a clear azure-gold daylight. */
export const DAY_SCORE = 25;

/** Piecewise-linear knots: clear day below 25, golden dusk at 35, misty dawn at 55, black night from 76. */
const KNOTS = /** @type {const} */ ([
  [0, "day"],
  [DAY_SCORE - 1, "day"],
  [35, "dusk"],
  [55, "dawn"],
  [NIGHT_SCORE, "night"],
  [100, "night"],
]);

/**
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
const lerp = (a, b, t) => (t <= 0 ? a : t >= 1 ? b : a + (b - a) * t);

/**
 * Channel-wise RGB interpolation of two 0xRRGGBB colours.
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
export function lerpColor(a, b, t) {
  /** @param {number} shift */
  const channel = (shift) => Math.round(lerp((a >> shift) & 0xff, (b >> shift) & 0xff, t)) << shift;
  return channel(16) | channel(8) | channel(0);
}

/**
 * @param {Weather} a
 * @param {Weather} b
 * @param {number} t 0 gives `a`, 1 gives `b`
 * @returns {Weather}
 */
export function blendWeather(a, b, t) {
  return {
    sky: lerpColor(a.sky, b.sky, t),
    fog: { color: lerpColor(a.fog.color, b.fog.color, t), density: lerp(a.fog.density, b.fog.density, t) },
    ambient: { color: lerpColor(a.ambient.color, b.ambient.color, t), intensity: lerp(a.ambient.intensity, b.ambient.intensity, t) },
    sun: { color: lerpColor(a.sun.color, b.sun.color, t), intensity: lerp(a.sun.intensity, b.sun.intensity, t) },
    spectral: lerp(a.spectral, b.spectral, t),
    torch: lerp(a.torch, b.torch, t),
    darkness: lerp(a.darkness, b.darkness, t),
  };
}

/**
 * Weather for a debt score (clamped to 0-100), continuous everywhere.
 * @param {number} score
 * @returns {Weather}
 */
export function weatherFor(score) {
  const s = Math.min(100, Math.max(0, Number.isFinite(score) ? score : 100));
  for (let i = 1; i < KNOTS.length; i += 1) {
    const [x1, p1] = KNOTS[i] ?? KNOTS[0];
    const [x0, p0] = KNOTS[i - 1] ?? KNOTS[0];
    if (s <= x1) return blendWeather(PRESETS[p0], PRESETS[p1], x1 === x0 ? 0 : (s - x0) / (x1 - x0));
  }
  return blendWeather(PRESETS.night, PRESETS.night, 0);
}

/**
 * Session projection: line-weighted mean score where every file exorcised during the
 * session counts as purified (score 0). Never above the real weighted score.
 * @param {readonly Stele[]} files
 * @param {(path: string) => boolean} isExorcised
 * @returns {number} integer 0-100 (0 for an empty crypt)
 */
export function projectedScore(files, isExorcised) {
  let weighted = 0;
  let total = 0;
  for (const file of files) {
    const weight = typeof file.lines === "number" && file.lines > 0 ? file.lines : 1;
    weighted += (isExorcised(file.path) ? 0 : file.score) * weight;
    total += weight;
  }
  return total === 0 ? 0 : Math.round(weighted / total);
}

/**
 * Moves `current` towards `target` at a speed that covers the full 0-100 range in `duration` s.
 * @param {number} current
 * @param {number} target
 * @param {number} dt seconds
 * @param {number} duration seconds (0 = immediate)
 * @returns {number}
 */
export function approach(current, target, dt, duration) {
  if (duration <= 0) return target;
  const step = (100 / duration) * Math.max(0, dt);
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step);
}
