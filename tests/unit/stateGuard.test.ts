import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeFileHaunt } from "../../src/engine/hauntScore.js";
import { buildState } from "../../src/engine/stateExporter.js";
import { isNecroState } from "../../src/engine/stateGuard.js";
import type { FileHaunt, NecroState } from "../../src/engine/types.js";

const AS_OF = 1_800_000_000;
const haunt = (path: string, maxCC: number, hasTest: boolean): FileHaunt =>
  computeFileHaunt(
    { path, lines: 50, functionCount: 1, maxCC, avgCC: maxCC },
    { path, lastCommitEpoch: AS_OF - 400 * 86_400, commitCount: 4, authorCount: 2 },
    hasTest,
    AS_OF,
  );

const base: NecroState = buildState("repo", AS_OF, [haunt("a.ts", 8, false), haunt("b.ts", 2, true)]);
const firstFile = base.files[0] as FileHaunt;

/** Replaces the first file with a patched copy; `undefined` removes the value. */
const patchFile = (patch: Record<string, unknown>): unknown => ({
  ...base,
  files: [{ ...firstFile, ...patch }, ...base.files.slice(1)],
});
const patchBreakdown = (patch: Record<string, unknown>): unknown =>
  patchFile({ breakdown: { ...firstFile.breakdown, ...patch } });
const patchSummary = (patch: Record<string, unknown>): unknown => ({
  ...base,
  summary: { ...base.summary, ...patch },
});

const corruptions: ReadonlyArray<readonly [string, unknown]> = [
  ["wrong schemaVersion", { ...base, schemaVersion: "0.0.1" }],
  ["missing schemaVersion", { ...base, schemaVersion: undefined }],
  ["invalid asOf", { ...base, asOf: "not a date" }],
  ["non-string repository", { ...base, repository: 42 }],
  ["totalScore above 100", { ...base, totalScore: 101 }],
  ["negative totalScore", { ...base, totalScore: -1 }],
  ["fractional totalScore", { ...base, totalScore: 50.5 }],
  ["totalScore not matching files", { ...base, totalScore: (base.totalScore + 7) % 101 }],
  ["null summary", { ...base, summary: null }],
  ["fileCount mismatch", patchSummary({ fileCount: 3 })],
  ["totalLines mismatch", patchSummary({ totalLines: 1 })],
  ["untestedCount mismatch", patchSummary({ untestedCount: 0 })],
  ["maxScore mismatch", patchSummary({ maxScore: 100 })],
  ["files is not an array", { ...base, files: "none" }],
  ["file is null", { ...base, files: [null] }],
  ["score above 100", patchFile({ score: 101 })],
  ["negative score", patchFile({ score: -1 })],
  ["fractional score", patchFile({ score: 3.5 })],
  ["score tampered", patchFile({ score: (firstFile.score + 1) % 101 })],
  ["empty path", patchFile({ path: "" })],
  ["negative lines", patchFile({ lines: -1 })],
  ["fractional commitCount", patchFile({ commitCount: 1.5 })],
  ["string maxCC", patchFile({ maxCC: "8" })],
  ["missing authorCount", patchFile({ authorCount: undefined })],
  ["negative avgCC", patchFile({ avgCC: -2 })],
  ["hasTest not boolean", patchFile({ hasTest: "yes" })],
  ["hasTest contradicts penalty", patchFile({ hasTest: true })],
  ["null breakdown", patchFile({ breakdown: null })],
  ["breakdown age above 100", patchBreakdown({ age: 101 })],
  ["breakdown age NaN", patchBreakdown({ age: Number.NaN })],
  ["breakdown testPenalty 50", patchBreakdown({ testPenalty: 50 })],
  ["breakdown complexity negative", patchBreakdown({ complexity: -5 })],
];

describe("isNecroState", () => {
  it("accepts a genuine state, also after a JSON round trip", () => {
    expect(isNecroState(base)).toBe(true);
    expect(isNecroState(JSON.parse(JSON.stringify(base)) as unknown)).toBe(true);
  });

  it("accepts an empty repository", () => {
    expect(isNecroState(buildState("empty", AS_OF, []))).toBe(true);
  });

  it.each(corruptions)("rejects: %s", (_name, state) => {
    expect(isNecroState(state)).toBe(false);
  });

  it.each([null, undefined, 42, "state", [], true])("rejects non-object value %j", (value) => {
    expect(isNecroState(value)).toBe(false);
  });

  it("rejects arbitrary JSON values (property)", () => {
    fc.assert(fc.property(fc.anything(), (value) => !isNecroState(value)));
  });
});
