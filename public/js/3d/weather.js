// Purification stepper: pure interpolation from the share of exorcised threats (cursed and
// aging tombs) to sky, fog, light and torch strength. Every exorcism brightens the crypt.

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
 * The two ends of the purification: a dark night-blue crypt while every threat is alive,
 * a clear azure-gold daybreak once the last one is exorcised. The sky is always the fog
 * colour, so the ground melts into the horizon without a visible edge.
 */
export const PRESETS = Object.freeze({
  night: { sky: 0x0f172a, fog: { color: 0x0f172a, density: 0.022 }, ambient: { color: 0x8a9ac0, intensity: 0.25 }, sun: { color: 0x9aaad0, intensity: 0.35 }, spectral: 1, torch: 1, darkness: 1 },
  day: { sky: 0xb8d4e8, fog: { color: 0xb8d4e8, density: 0.007 }, ambient: { color: 0xfff6e6, intensity: 0.75 }, sun: { color: 0xfff1cc, intensity: 1.8 }, spectral: 0, torch: 0, darkness: 0 },
});

/** Sky and fog colour stops: night blue, then slate, then the azure-gold daybreak. */
export const SKY_STOPS = /** @type {const} */ ([
  [0, 0x0f172a],
  [0.35, 0x1e293b],
  [1, 0xb8d4e8],
]);

/** First score of a cursed tomb. */
export const NIGHT_SCORE = 76;
/** First score of a threat (aging or cursed), the score from which a tomb can be exorcised. */
export const THREAT_SCORE = 35;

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
 * Sky colour along the stops for a purification ratio.
 * @param {number} ratio 0-1
 * @returns {number}
 */
export function skyColor(ratio) {
  for (let i = 1; i < SKY_STOPS.length; i += 1) {
    const [x1, c1] = SKY_STOPS[i] ?? SKY_STOPS[0];
    const [x0, c0] = SKY_STOPS[i - 1] ?? SKY_STOPS[0];
    if (ratio <= x1) return lerpColor(c0, c1, (ratio - x0) / (x1 - x0));
  }
  return PRESETS.day.sky;
}

/**
 * Weather for a purification ratio (clamped to 0-1, invalid = 0), continuous everywhere;
 * locked on the clear daybreak, spectral glows off, once every threat is exorcised.
 * @param {number} ratio
 * @returns {Weather}
 */
export function weatherForRatio(ratio) {
  const r = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  if (r >= 1) return blendWeather(PRESETS.day, PRESETS.day, 0);
  const weather = blendWeather(PRESETS.night, PRESETS.day, r);
  const sky = skyColor(r);
  return { ...weather, sky, fog: { color: sky, density: weather.fog.density } };
}

/**
 * Threat counts: cursed and aging tombs of the crypt, and how many were exorcised.
 * @param {readonly Stele[]} files
 * @param {(path: string) => boolean} isExorcised
 * @returns {{ total: number, exorcised: number, ratio: number }} ratio 1 when there is no threat
 */
export function purification(files, isExorcised) {
  const threats = files.filter((file) => file.score >= THREAT_SCORE);
  const exorcised = threats.filter((file) => isExorcised(file.path)).length;
  return { total: threats.length, exorcised, ratio: threats.length === 0 ? 1 : exorcised / threats.length };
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
