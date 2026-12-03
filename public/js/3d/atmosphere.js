// Session weather driven by the purification stepper: every cursed or aging tomb exorcised
// raises the purified share of threats and brightens the crypt one regular step, smoothly;
// the last one locks a clear daybreak. The label states the steps, the real score and the projection.
import { t } from "../i18n.js";
import { NIGHT_SCORE, approach, projectedScore, purification, weatherForRatio } from "./weather.js";

/** @typedef {import("../model.js").Stele} Stele */
/** @typedef {import("./weather.js").Weather} Weather */

/** Seconds for the sky to cross the whole purification range (0 to 100 %). */
export const TRANSITION_SECONDS = 3;

/**
 * @typedef {object} Atmosphere
 * @property {() => void} refresh recompute after an exorcism
 * @property {(dt: number) => Weather} step advance the transition by dt seconds
 * @property {() => number} target purified share of threats the sky is heading to, 0-100 %
 * @property {() => number} current purified share currently shown by the sky, 0-100 %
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
  const purifiedPercent = () => purification(options.files, options.isExorcised).ratio * 100;
  let target = purifiedPercent();
  let current = target;
  return {
    refresh() {
      target = purifiedPercent();
      if (options.reducedMotion) current = target;
    },
    step(dt) {
      current = approach(current, target, dt, options.reducedMotion ? 0 : TRANSITION_SECONDS);
      return weatherForRatio(current / 100);
    },
    target: () => target,
    current: () => current,
    projection,
    cursedLeft,
    describe() {
      const left = cursedLeft();
      const steps = purification(options.files, options.isExorcised);
      const parts = left > 0 ? [t("weather.night"), t("weather.cursedLeft", { n: left })] : [t(steps.ratio >= 1 ? "weather.day" : "weather.dawn")];
      if (steps.total > 0) parts.push(t("weather.purified", { done: steps.exorcised, total: steps.total }));
      parts.push(t("weather.real", { score: options.totalScore }));
      const projected = projection();
      if (projected < options.totalScore) parts.push(t("weather.projection", { score: projected }));
      return parts.join(" · ");
    },
  };
}
