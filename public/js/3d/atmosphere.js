// Session weather: blood-black night as long as one cursed tomb remains; once every cursed
// tomb is exorcised, the sky follows the projected score towards a misty dawn, then a
// golden dusk. The interface label always states the real score and the projection.
import { bandOf } from "../model.js";
import { NIGHT_SCORE, approach, projectedScore, weatherFor } from "./weather.js";

/** @typedef {import("../model.js").Stele} Stele */
/** @typedef {import("./weather.js").Weather} Weather */

/** Seconds for the sky to cross the whole 0-100 range. */
export const TRANSITION_SECONDS = 3;

const SKY_NAMES = Object.freeze({ cursed: "Nuit noire de sang", aging: "Aube brumeuse", healthy: "Crépuscule doré" });

/**
 * @typedef {object} Atmosphere
 * @property {() => void} refresh recompute after an exorcism
 * @property {(dt: number) => Weather} step advance the transition by dt seconds
 * @property {() => number} target score the sky is heading to (100 while a cursed tomb remains)
 * @property {() => number} current score currently shown by the sky
 * @property {() => number} projection projected debt score after this session's exorcisms
 * @property {() => number} cursedLeft cursed tombs not exorcised yet
 * @property {() => string} describe label text for the interface
 */

/**
 * @param {{ files: readonly Stele[], totalScore: number, isExorcised: (path: string) => boolean, reducedMotion: boolean }} options
 * @returns {Atmosphere}
 */
export function createAtmosphere(options) {
  // Anchored on the official score: only this session's purification is subtracted.
  const baseline = projectedScore(options.files, () => false);
  const projection = () => Math.max(0, options.totalScore - (baseline - projectedScore(options.files, options.isExorcised)));
  const cursedLeft = () => options.files.filter((file) => file.score >= NIGHT_SCORE && !options.isExorcised(file.path)).length;
  const skyScore = () => (cursedLeft() > 0 ? 100 : Math.min(NIGHT_SCORE - 1, projection()));
  let target = skyScore();
  let current = target;
  return {
    refresh() {
      target = skyScore();
      if (options.reducedMotion) current = target;
    },
    step(dt) {
      current = approach(current, target, dt, options.reducedMotion ? 0 : TRANSITION_SECONDS);
      return weatherFor(current);
    },
    target: () => target,
    current: () => current,
    projection,
    cursedLeft,
    describe() {
      const left = cursedLeft();
      const projected = projection();
      const parts =
        left > 0
          ? [SKY_NAMES.cursed, `${left} tombe${left > 1 ? "s" : ""} maudite${left > 1 ? "s" : ""} à exorciser`]
          : [SKY_NAMES[bandOf(projected) === "cursed" ? "aging" : bandOf(projected)]];
      parts.push(`Haunt Score réel ${options.totalScore}`);
      if (projected < options.totalScore) parts.push(`Projection après exorcismes : ${projected}`);
      return parts.join(" · ");
    },
  };
}
