import fc from "fast-check";
import { describe, it } from "vitest";
import { SPEC_CC_THRESHOLD, TEST_CC_THRESHOLD, evaluateSnapshot, type GateReport } from "../../src/engine/gatekeeper.js";
import { WHOLE_FILE, type StagedSnapshot } from "../../src/engine/stagedSnapshot.js";

/** A generated module: one exported function per entry, with a known CC. */
const fileArb = fc.record({
  stem: fc.constantFrom("alpha", "beta", "gamma", "delta"),
  functions: fc.array(fc.record({ cc: fc.integer({ min: 1, max: 26 }), exported: fc.boolean() }), { minLength: 1, maxLength: 4 }),
  mirror: fc.constantFrom("none", "references", "unrelated"),
  spec: fc.boolean(),
});
type GenFile = typeof fileArb extends fc.Arbitrary<infer T> ? T : never;

const render = (file: GenFile): string =>
  file.functions
    .map((f, i) => `${f.exported ? "export " : ""}function ${file.stem}${i}(a: number) {\n${"  if (a) a++;\n".repeat(f.cc - 1)}  return a;\n}\n`)
    .join("");

/** De-duplicates stems so each generated file maps to exactly one path. */
function toSnapshot(files: readonly GenFile[]): StagedSnapshot {
  const unique = [...new Map(files.map((f) => [f.stem, f])).values()];
  const supports = new Map<string, string>();
  for (const f of unique) {
    if (f.mirror === "references") supports.set(`tests/${f.stem}.test.ts`, f.functions.map((_, i) => `${f.stem}${i}(1);`).join("\n"));
    if (f.mirror === "unrelated") supports.set(`tests/${f.stem}.test.ts`, "// nothing to see\n");
    if (f.spec) supports.set(`.kiro/specs/${f.stem}/requirements.md`, `WHEN src/${f.stem}.ts runs THEN it SHALL work.`);
  }
  return {
    candidates: unique.map((f) => ({ path: `src/${f.stem}.ts`, content: render(f), touched: WHOLE_FILE })),
    indexedPaths: [],
    supportTexts: supports,
  };
}

/** Independent reference model of the three blocking rules. */
function model(files: readonly GenFile[]): string[] {
  const unique = [...new Map(files.map((f) => [f.stem, f])).values()].sort((a, b) => (a.stem < b.stem ? -1 : 1));
  return unique.flatMap((f) =>
    f.functions.flatMap((fn, i) => {
      const out: string[] = [];
      if (fn.exported && fn.cc >= TEST_CC_THRESHOLD && f.mirror === "none") out.push(`NO_MIRROR_TEST:${f.stem}${i}`);
      if (fn.exported && fn.cc >= TEST_CC_THRESHOLD && f.mirror === "unrelated") out.push(`UNTESTED_FUNCTION:${f.stem}${i}`);
      if (fn.cc >= SPEC_CC_THRESHOLD && !f.spec) out.push(`MISSING_SPEC:${f.stem}${i}`);
      return out;
    }),
  );
}

const keys = (report: GateReport): string[] => report.violations.map((v) => `${v.code}:${v.functionName}`);
const filesArb = fc.array(fileArb, { maxLength: 5 });

describe("gatekeeper properties", () => {
  it("matches the reference model of the blocking rules", () => {
    fc.assert(fc.property(filesArb, (files) => JSON.stringify(keys(evaluateSnapshot(toSnapshot(files)))) === JSON.stringify(model(files))), {
      numRuns: 300,
    });
  });

  it("is deterministic and independent of candidate order", () => {
    fc.assert(
      fc.property(filesArb, (files) => {
        const snap = toSnapshot(files);
        const reversed: StagedSnapshot = { ...snap, candidates: [...snap.candidates].reverse() };
        return JSON.stringify(evaluateSnapshot(snap).violations) === JSON.stringify(evaluateSnapshot(reversed).violations);
      }),
    );
  });

  it("adding tests or specs never adds a violation (monotonic relief)", () => {
    fc.assert(
      fc.property(filesArb, (files) => {
        const before = evaluateSnapshot(toSnapshot(files)).violations.length;
        const relieved = files.map((f) => ({ ...f, mirror: "references" as const, spec: true }));
        return evaluateSnapshot(toSnapshot(relieved)).violations.length <= before && model(relieved).length === 0;
      }),
    );
  });

  it("an untouched file never produces a violation", () => {
    fc.assert(
      fc.property(filesArb, (files) => {
        const snap = toSnapshot(files);
        const untouched: StagedSnapshot = { ...snap, candidates: snap.candidates.map((c) => ({ ...c, touched: [] })) };
        return evaluateSnapshot(untouched).violations.length === 0;
      }),
    );
  });
});
