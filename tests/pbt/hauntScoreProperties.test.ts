import fc from "fast-check";
import { describe, it } from "vitest";
import { combine, computeFileHaunt } from "../../src/engine/hauntScore.js";
import { isNecroState } from "../../src/engine/stateGuard.js";
import { buildState } from "../../src/engine/stateExporter.js";
import type { FileComplexity, FileGitStats, FileHaunt } from "../../src/engine/types.js";

/** Full-pipeline properties on computeFileHaunt (complexity + git + test -> score). */
const DAY = 86_400;
const AS_OF = 20_000 * DAY;

const complexityArb = fc.record({
  path: fc.constant("f.ts"),
  lines: fc.integer({ min: 0, max: 100_000 }),
  functionCount: fc.integer({ min: 0, max: 1_000 }),
  maxCC: fc.integer({ min: 0, max: 1_000 }),
  avgCC: fc.double({ min: 0, max: 1_000, noNaN: true }),
});
const daysArb = fc.integer({ min: 0, max: 20_000 });
const gitFor = (days: number): FileGitStats => ({
  path: "f.ts",
  lastCommitEpoch: AS_OF - days * DAY,
  commitCount: 1,
  authorCount: 1,
});
const score = (cx: FileComplexity, days: number, hasTest: boolean): number =>
  computeFileHaunt(cx, gitFor(days), hasTest, AS_OF).score;

describe("computeFileHaunt properties", () => {
  it("BOUNDS: score is an integer in [0, 100] and sub-scores in [0, 100]", () => {
    fc.assert(
      fc.property(complexityArb, daysArb, fc.boolean(), (cx, days, hasTest) => {
        const haunt = computeFileHaunt(cx, gitFor(days), hasTest, AS_OF);
        const { age, complexity, testPenalty } = haunt.breakdown;
        return (
          Number.isInteger(haunt.score) &&
          haunt.score >= 0 &&
          haunt.score <= 100 &&
          [age, complexity, testPenalty].every((v) => v >= 0 && v <= 100)
        );
      }),
      { numRuns: 500 },
    );
  });

  it("IDEMPOTENCE: identical inputs always produce identical output", () => {
    fc.assert(
      fc.property(complexityArb, daysArb, fc.boolean(), (cx, days, hasTest) => {
        const a = computeFileHaunt(cx, gitFor(days), hasTest, AS_OF);
        const b = computeFileHaunt(cx, gitFor(days), hasTest, AS_OF);
        return JSON.stringify(a) === JSON.stringify(b) && combine(a.breakdown) === a.score;
      }),
    );
  });

  it("MONOTONICITY (inactivity): more inactive days never lowers the score", () => {
    fc.assert(
      fc.property(complexityArb, daysArb, daysArb, fc.boolean(), (cx, d1, d2, hasTest) => {
        const [low, high] = d1 <= d2 ? [d1, d2] : [d2, d1];
        return score(cx, low, hasTest) <= score(cx, high, hasTest);
      }),
      { numRuns: 500 },
    );
  });

  it("MONOTONICITY (complexity): higher maxCC never lowers the score", () => {
    fc.assert(
      fc.property(complexityArb, fc.integer({ min: 0, max: 1_000 }), daysArb, fc.boolean(), (cx, other, days, hasTest) => {
        const [low, high] = cx.maxCC <= other ? [cx.maxCC, other] : [other, cx.maxCC];
        return score({ ...cx, maxCC: low }, days, hasTest) <= score({ ...cx, maxCC: high }, days, hasTest);
      }),
      { numRuns: 500 },
    );
  });

  it("an uncommitted file (no Git stats) is never penalized for age", () => {
    fc.assert(
      fc.property(complexityArb, fc.boolean(), (cx, hasTest) => {
        return computeFileHaunt(cx, undefined, hasTest, AS_OF).breakdown.age === 0;
      }),
    );
  });
});

describe("state integrity properties", () => {
  const fileArb: fc.Arbitrary<FileHaunt> = fc
    .tuple(complexityArb, daysArb, fc.boolean(), fc.stringMatching(/^[a-z]{1,8}$/))
    .map(([cx, days, hasTest, name]) => ({
      ...computeFileHaunt({ ...cx, path: `${name}.ts` }, gitFor(days), hasTest, AS_OF),
    }));

  it("every state built from computed files is accepted by the guard", () => {
    fc.assert(
      fc.property(fc.array(fileArb, { maxLength: 15 }), (files) => {
        return isNecroState(JSON.parse(JSON.stringify(buildState("r", AS_OF, files))) as unknown);
      }),
    );
  });

  it("tampering with any file score makes the guard reject the state", () => {
    fc.assert(
      fc.property(fc.array(fileArb, { minLength: 1, maxLength: 10 }), fc.nat(), (files, pick) => {
        const state = buildState("r", AS_OF, files);
        const index = pick % state.files.length;
        const target = state.files[index];
        if (target === undefined) return true;
        const forged = { ...target, score: (target.score + 1) % 101 };
        const files2 = state.files.map((f, i) => (i === index ? forged : f));
        return !isNecroState({ ...state, files: files2 });
      }),
    );
  });
});
