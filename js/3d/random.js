// Deterministic pseudo-randomness: the same file path always yields the same chips, cracks and tones.

/**
 * 32-bit FNV-1a hash of a string.
 * @param {string} text
 * @returns {number} unsigned 32-bit integer
 */
export function hashString(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Mulberry32 generator seeded by `seed`; every value lies in [0, 1).
 * @param {string} seed
 * @returns {() => number}
 */
export function seededRandom(seed) {
  let state = hashString(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {() => number} random
 * @param {number} min
 * @param {number} max
 * @returns {number} uniform value in [min, max)
 */
export function between(random, min, max) {
  return min + random() * (max - min);
}
