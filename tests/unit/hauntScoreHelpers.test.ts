import { describe, expect, it } from "vitest";
import {
  buildTestIndex,
  daysInactive,
  hasMirrorTest,
  isTestFile,
  repositoryScore,
} from "../../src/engine/hauntScore.js";
import type { FileHaunt } from "../../src/engine/types.js";

describe("test-file detection", () => {
  it("recognizes only .test.ts and .spec.ts", () => {
    expect(isTestFile("a/b.test.ts")).toBe(true);
    expect(isTestFile("b.spec.ts")).toBe(true);
    expect(isTestFile("b.ts")).toBe(false);
    expect(isTestFile("b.test.js")).toBe(false);
    expect(isTestFile("contest.ts")).toBe(false);
  });

  it("mirrors a source file to a test with the same stem anywhere in the tree", () => {
    const index = buildTestIndex(["src/foo.ts", "tests/foo.test.ts", "src/bar.ts", "src/baz.spec.ts"]);
    expect(hasMirrorTest("src/foo.ts", index)).toBe(true);
    expect(hasMirrorTest("src/legacy/baz.js", index)).toBe(true);
    expect(hasMirrorTest("src/bar.ts", index)).toBe(false);
  });
});

describe("daysInactive", () => {
  it("is 0 without Git stats and never negative", () => {
    expect(daysInactive(undefined, 1_000_000)).toBe(0);
    const stats = { path: "a.ts", lastCommitEpoch: 2_000, commitCount: 1, authorCount: 1 };
    expect(daysInactive(stats, 1_000)).toBe(0);
    expect(daysInactive(stats, 2_000 + 86_400 * 10)).toBe(10);
  });
});

describe("repositoryScore", () => {
  const file = (score: number, lines: number): FileHaunt => ({
    path: "x.ts", score, daysInactive: 0, maxCC: 0, avgCC: 0, functionCount: 0, lines,
    commitCount: 0, authorCount: 0, hasTest: true, breakdown: { age: 0, complexity: 0, testPenalty: 0 },
  });

  it("weights file scores by line count", () => {
    expect(repositoryScore([file(100, 100), file(0, 300)])).toBe(25);
  });

  it("is 0 for no files or no lines", () => {
    expect(repositoryScore([])).toBe(0);
    expect(repositoryScore([file(80, 0)])).toBe(0);
  });
});
