import { combine, repositoryScore } from "./hauntScore.js";
import { SCHEMA_VERSION, type FileHaunt, type NecroState } from "./types.js";

type Dict = Readonly<Record<string, unknown>>;

const INTEGER_FIELDS = ["daysInactive", "maxCC", "functionCount", "lines", "commitCount", "authorCount"];

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isScore(value: unknown): value is number {
  return isNonNegativeInteger(value) && value <= 100;
}

function isSubScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

/** Narrows to a FileHaunt and verifies its score is the formula applied to its breakdown. */
function isFileHaunt(value: unknown): value is FileHaunt {
  if (!isDict(value)) return false;
  const b = value["breakdown"];
  if (!isDict(b)) return false;
  if (
    typeof value["path"] !== "string" ||
    value["path"] === "" ||
    typeof value["hasTest"] !== "boolean" ||
    !isScore(value["score"]) ||
    !INTEGER_FIELDS.every((key) => isNonNegativeInteger(value[key])) ||
    typeof value["avgCC"] !== "number" ||
    !Number.isFinite(value["avgCC"]) ||
    value["avgCC"] < 0
  ) {
    return false;
  }
  const { age, complexity, testPenalty } = b;
  if (!isSubScore(age) || !isSubScore(complexity) || (testPenalty !== 0 && testPenalty !== 100)) {
    return false;
  }
  return (
    testPenalty === (value["hasTest"] ? 0 : 100) &&
    value["score"] === combine({ age, complexity, testPenalty })
  );
}

function summaryMatches(summary: Dict, files: readonly FileHaunt[]): boolean {
  return (
    summary["fileCount"] === files.length &&
    summary["totalLines"] === files.reduce((sum, f) => sum + f.lines, 0) &&
    summary["untestedCount"] === files.filter((f) => !f.hasTest).length &&
    summary["maxScore"] === files.reduce((max, f) => Math.max(max, f.score), 0)
  );
}

/**
 * Runtime check that a parsed JSON value matches the necro-state.json contract
 * and is internally consistent (scores, summary and totals recomputable).
 */
export function isNecroState(value: unknown): value is NecroState {
  if (!isDict(value)) return false;
  const { summary, files, asOf } = value;
  if (!isDict(summary) || !Array.isArray(files) || !files.every(isFileHaunt)) return false;
  const typed: readonly FileHaunt[] = files;
  return (
    value["schemaVersion"] === SCHEMA_VERSION &&
    typeof asOf === "string" &&
    !Number.isNaN(Date.parse(asOf)) &&
    typeof value["repository"] === "string" &&
    isScore(value["totalScore"]) &&
    summaryMatches(summary, typed) &&
    value["totalScore"] === repositoryScore(typed)
  );
}
