import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  WEIGHTS,
  ageScore,
  combine,
  complexityScore,
  computeFileHaunt,
  repositoryScore,
  testPenalty,
} from "../../src/engine/hauntScore.js";
import type { FileComplexity, FileGitStats } from "../../src/engine/types.js";

const DAY = 86_400;
const complexity = (maxCC: number, lines = 100): FileComplexity => ({
  path: "a.ts",
  lines,
  functionCount: 1,
  maxCC,
  avgCC: maxCC,
});
const git = (lastCommitEpoch: number): FileGitStats => ({
  path: "a.ts",
  lastCommitEpoch,
  commitCount: 3,
  authorCount: 1,
});

describe("Haunt Score formula (examples)", () => {
  it("uses the official weights summing to 1", () => {
    expect(WEIGHTS.age + WEIGHTS.complexity + WEIGHTS.testPenalty).toBeCloseTo(1, 12);
  });

  it("f(Age) saturates at 730 days", () => {
    expect(ageScore(0)).toBe(0);
    expect(ageScore(365)).toBe(50);
    expect(ageScore(730)).toBe(100);
    expect(ageScore(5000)).toBe(100);
  });

  it("g(Complexity) saturates at CC 20", () => {
    expect(complexityScore(4)).toBe(20);
    expect(complexityScore(20)).toBe(100);
    expect(complexityScore(99)).toBe(100);
  });

  it("applies the test penalty only without a mirror test", () => {
    expect(testPenalty(false)).toBe(100);
    expect(testPenalty(true)).toBe(0);
  });

  it("computes 0.40*50 + 0.35*40 + 0.25*100 = 59 for a known file", () => {
    const asOf = 1_000 * DAY;
    const haunt = computeFileHaunt(complexity(8), git(asOf - 365 * DAY), false, asOf);
    expect(haunt.score).toBe(59);
    expect(haunt.daysInactive).toBe(365);
  });

  it("is 0 for a fresh, simple, tested file and 100 for the worst case", () => {
    const asOf = 2_000 * DAY;
    expect(computeFileHaunt(complexity(0), git(asOf), true, asOf).score).toBe(0);
    expect(computeFileHaunt(complexity(50), git(asOf - 900 * DAY), false, asOf).score).toBe(100);
  });
});

describe("Haunt Score properties", () => {
  const days = fc.double({ min: -10, max: 100_000, noNaN: true });
  const cc = fc.integer({ min: 0, max: 500 });

  it("is always an integer within [0, 100]", () => {
    fc.assert(
      fc.property(days, cc, fc.boolean(), (d, c, t) => {
        const score = combine({
          age: ageScore(d),
          complexity: complexityScore(c),
          testPenalty: testPenalty(t),
        });
        return Number.isInteger(score) && score >= 0 && score <= 100;
      }),
    );
  });

  it("is deterministic: same input, same output", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5_000 }), cc, fc.boolean(), (d, c, t) => {
        const asOf = 10_000 * DAY;
        const run = () => computeFileHaunt(complexity(c), git(asOf - d * DAY), t, asOf);
        return JSON.stringify(run()) === JSON.stringify(run());
      }),
    );
  });

  it("is monotonic in age and complexity", () => {
    fc.assert(
      fc.property(days, days, cc, cc, fc.boolean(), (d1, d2, c1, c2, t) => {
        const score = (d: number, c: number) =>
          combine({ age: ageScore(d), complexity: complexityScore(c), testPenalty: testPenalty(t) });
        return score(Math.max(d1, d2), Math.max(c1, c2)) >= score(Math.min(d1, d2), Math.min(c1, c2));
      }),
    );
  });

  it("never lets a missing test lower the score", () => {
    fc.assert(
      fc.property(days, cc, (d, c) => {
        const base = { age: ageScore(d), complexity: complexityScore(c) };
        return (
          combine({ ...base, testPenalty: testPenalty(false) }) >=
          combine({ ...base, testPenalty: testPenalty(true) })
        );
      }),
    );
  });

  it("repository score stays within [0, 100]", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ score: fc.integer({ min: 0, max: 100 }), lines: fc.nat(5_000) }), { maxLength: 20 }),
        (items) => {
          const files = items.map((item) => ({
            ...computeFileHaunt(complexity(0, item.lines), undefined, true, 0),
            score: item.score,
          }));
          const total = repositoryScore(files);
          return total >= 0 && total <= 100;
        },
      ),
    );
  });
});
