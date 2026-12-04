// Debt autopsy: pure, deterministic diagnosis of a tombstone and the Kiro exorcism plan
// (as translatable messages, rendered by cards.js).
import { bandOf } from "./model.js";

/** @typedef {import("./model.js").Stele} Stele */
/** @typedef {import("./i18n.js").Message} Message */

export const AUTOPSY = Object.freeze({ criticalCC: 20, highCC: 10, moderateCC: 5, abandonedDays: 365, dormantDays: 90, largeLoc: 300, maxSlug: 100 });

/**
 * Branch / spec slug, identical to `slugify` in src/server/exorcise.ts (a test enforces it).
 * @param {string} filePath
 * @returns {string}
 */
export function slugify(filePath) {
  const slug = filePath
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, AUTOPSY.maxSlug)
    .replace(/-+$/, "");
  return slug === "" ? "file" : slug;
}

/**
 * @param {number} cc
 * @returns {Message}
 */
function complexityFinding(cc) {
  const level = cc >= AUTOPSY.criticalCC ? "critical" : cc >= AUTOPSY.highCC ? "high" : cc >= AUTOPSY.moderateCC ? "moderate" : "low";
  return { key: `finding.complexity.${level}`, params: { cc } };
}

/**
 * @param {number} days
 * @returns {Message}
 */
function inactivityFinding(days) {
  const level = days >= AUTOPSY.abandonedDays ? "abandoned" : days >= AUTOPSY.dormantDays ? "dormant" : "fresh";
  return { key: `finding.inactivity.${level}`, params: { days } };
}

/**
 * Concise architectural diagnosis, most severe concern first.
 * @param {Stele} file
 * @returns {Message[]}
 */
export function diagnose(file) {
  /** @type {Message[]} */
  const findings = [complexityFinding(file.maxCC), inactivityFinding(file.daysInactive)];
  findings.push({ key: file.hasTest ? "finding.test.covered" : "finding.test.missing" });
  if (typeof file.lines === "number" && file.lines >= AUTOPSY.largeLoc) findings.push({ key: "finding.size.large", params: { loc: file.lines } });
  return findings;
}

/**
 * What the exorcism ritual will produce (branch and EARS requirements spec), or why none is needed.
 * @param {Stele} file
 * @returns {Message}
 */
export function exorcismPlan(file) {
  if (bandOf(file.score) === "healthy") return { key: "plan.healthy" };
  const slug = slugify(file.path);
  return { key: "plan.exorcise", params: { branch: `exorcism/${slug}`, spec: `.kiro/specs/${slug}` } };
}
