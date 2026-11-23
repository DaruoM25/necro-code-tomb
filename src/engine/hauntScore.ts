import type { FileComplexity, FileGitStats, FileHaunt, HauntBreakdown } from "./types.js";

/**
 * Official Haunt Score formula (pure, offline, deterministic):
 *   Haunt_Score = 0.40 * f(Age) + 0.35 * g(Complexity) + 0.25 * Test_Penalty
 */
export const WEIGHTS = { age: 0.4, complexity: 0.35, testPenalty: 0.25 } as const;

const SECONDS_PER_DAY = 86_400;
const TEST_FILE = /\.(?:test|spec)\.ts$/;
const SOURCE_STEM = /\.[^./]+$/;

/** f(Age) = min(100, (daysInactive / 365) * 50); saturates at 730 days. */
export function ageScore(daysInactive: number): number {
  return Math.min(100, (Math.max(0, daysInactive) / 365) * 50);
}

/** g(Complexity) = min(100, maxCC * 5); saturates at CC >= 20. */
export function complexityScore(maxCC: number): number {
  return Math.min(100, Math.max(0, maxCC) * 5);
}

/** Test_Penalty = 100 without a mirror test file, 0 otherwise. */
export function testPenalty(hasTest: boolean): number {
  return hasTest ? 0 : 100;
}

/** Weighted sum rounded to an integer, always within [0, 100]. */
export function combine(breakdown: HauntBreakdown): number {
  const raw =
    WEIGHTS.age * breakdown.age +
    WEIGHTS.complexity * breakdown.complexity +
    WEIGHTS.testPenalty * breakdown.testPenalty;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path);
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Stems of every `<stem>.test.ts` / `<stem>.spec.ts` found in `paths`. */
export function buildTestIndex(paths: readonly string[]): ReadonlySet<string> {
  const stems = new Set<string>();
  for (const path of paths) {
    if (isTestFile(path)) stems.add(basename(path).replace(TEST_FILE, ""));
  }
  return stems;
}

/** A source file is covered when a test file with the same stem exists in the tree. */
export function hasMirrorTest(path: string, testIndex: ReadonlySet<string>): boolean {
  return testIndex.has(basename(path).replace(SOURCE_STEM, ""));
}

/** Days elapsed between the last commit and `asOfEpoch`; 0 when unknown. */
export function daysInactive(git: FileGitStats | undefined, asOfEpoch: number): number {
  if (git === undefined) return 0;
  return Math.max(0, (asOfEpoch - git.lastCommitEpoch) / SECONDS_PER_DAY);
}

export function computeFileHaunt(
  complexity: FileComplexity,
  git: FileGitStats | undefined,
  hasTest: boolean,
  asOfEpoch: number,
): FileHaunt {
  const days = daysInactive(git, asOfEpoch);
  const breakdown: HauntBreakdown = {
    age: ageScore(days),
    complexity: complexityScore(complexity.maxCC),
    testPenalty: testPenalty(hasTest),
  };
  return {
    path: complexity.path,
    score: combine(breakdown),
    daysInactive: Math.floor(days),
    maxCC: complexity.maxCC,
    avgCC: complexity.avgCC,
    functionCount: complexity.functionCount,
    lines: complexity.lines,
    commitCount: git?.commitCount ?? 0,
    authorCount: git?.authorCount ?? 0,
    hasTest,
    breakdown,
  };
}

/** Repository score: mean of file scores weighted by line count (integer 0-100). */
export function repositoryScore(files: readonly FileHaunt[]): number {
  const totalLines = files.reduce((sum, file) => sum + file.lines, 0);
  if (totalLines === 0) return 0;
  const weighted = files.reduce((sum, file) => sum + file.score * file.lines, 0);
  return Math.round(weighted / totalLines);
}
