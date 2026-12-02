// Pure view-model logic of the 2D dashboard: no DOM, no network, deterministic.

/**
 * Subset of a necro-state.json file entry used by the dashboard.
 * @typedef {object} Stele
 * @property {string} path
 * @property {number} score
 * @property {number} daysInactive
 * @property {number} maxCC
 * @property {boolean} hasTest
 * @property {number} [lines] line count, used to weight the weather projection
 */

/**
 * Subset of necro-state.json used by the dashboard.
 * @typedef {object} TombState
 * @property {string} asOf
 * @property {string} repository
 * @property {number} totalScore
 * @property {{ fileCount: number, untestedCount: number }} summary
 * @property {Stele[]} files
 */

/** @typedef {"healthy" | "aging" | "cursed"} BandId */

/**
 * @typedef {object} Band
 * @property {BandId} id
 * @property {string} label
 * @property {number} min
 * @property {number} max
 */

/** Continuous score ranges approved for Phase 3.1. */
export const BANDS = /** @type {const} */ ([
  { id: "healthy", label: "Sain", min: 0, max: 34 },
  { id: "aging", label: "Vieillissant", min: 35, max: 75 },
  { id: "cursed", label: "Maudit", min: 76, max: 100 },
]);

/** Files at or above this score can be exorcised. */
export const EXORCISM_THRESHOLD = 35;
export const ROOT_ZONE = "(racine)";
export const ALL_ZONES = "all";

/**
 * @param {number} score
 * @returns {BandId}
 */
export function bandOf(score) {
  if (score < 35) return "healthy";
  return score <= 75 ? "aging" : "cursed";
}

/**
 * @param {BandId} id
 * @returns {string}
 */
export function bandLabel(id) {
  return BANDS.find((band) => band.id === id)?.label ?? id;
}

/**
 * @param {Stele} file
 * @returns {boolean}
 */
export function isExorcisable(file) {
  return file.score >= EXORCISM_THRESHOLD;
}

/**
 * First directory of a POSIX path, or the root zone for top-level files.
 * @param {string} path
 * @returns {string}
 */
export function zoneOf(path) {
  const slash = path.indexOf("/");
  return slash <= 0 ? ROOT_ZONE : path.slice(0, slash);
}

/**
 * @param {string} path
 * @returns {string}
 */
export function fileNameOf(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * @param {readonly Stele[]} files
 * @returns {string[]} sorted, unique zones
 */
export function zonesOf(files) {
  return [...new Set(files.map((file) => zoneOf(file.path)))].sort();
}

/**
 * @param {TombState} state
 * @returns {{ totalScore: number, fileCount: number, testedCount: number, mirrorRatio: number | null, asOf: string, repository: string }}
 */
export function summarize(state) {
  const { fileCount, untestedCount } = state.summary;
  const testedCount = Math.max(0, fileCount - untestedCount);
  return {
    totalScore: state.totalScore,
    fileCount,
    testedCount,
    mirrorRatio: fileCount === 0 ? null : Math.round((testedCount / fileCount) * 100),
    asOf: state.asOf,
    repository: state.repository,
  };
}

/**
 * @typedef {object} Filters
 * @property {string} zone ALL_ZONES or one zone name
 * @property {ReadonlySet<BandId>} bands visible bands
 */

/**
 * Applies the filters and sorts by score (descending), then path.
 * @param {readonly Stele[]} files
 * @param {Filters} filters
 * @returns {Stele[]}
 */
export function filterFiles(files, filters) {
  return files
    .filter((file) => filters.zone === ALL_ZONES || zoneOf(file.path) === filters.zone)
    .filter((file) => filters.bands.has(bandOf(file.score)))
    .sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @param {number} [max]
 * @returns {boolean}
 */
const isCount = (value, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;

/**
 * @param {unknown} value
 * @returns {value is Stele}
 */
function isStele(value) {
  return (
    isRecord(value) &&
    typeof value["path"] === "string" &&
    value["path"] !== "" &&
    isCount(value["score"], 100) &&
    isCount(value["daysInactive"]) &&
    isCount(value["maxCC"]) &&
    typeof value["hasTest"] === "boolean"
  );
}

/**
 * Light runtime guard of the fields the dashboard renders.
 * @param {unknown} value
 * @returns {value is TombState}
 */
export function isTombState(value) {
  if (!isRecord(value)) return false;
  const { summary, files } = value;
  return (
    typeof value["asOf"] === "string" &&
    typeof value["repository"] === "string" &&
    isCount(value["totalScore"], 100) &&
    isRecord(summary) &&
    isCount(summary["fileCount"]) &&
    isCount(summary["untestedCount"]) &&
    Array.isArray(files) &&
    files.every(isStele)
  );
}
