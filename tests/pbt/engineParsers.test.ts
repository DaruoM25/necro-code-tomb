import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { analyzeSource } from "../../src/engine/astAnalyzer.js";
import { parseGitLog } from "../../src/engine/gitScanner.js";

const RS = "\u001e";
const US = "\u001f";

describe("analyzeSource properties", () => {
  it("n sequential ifs in one function give CC n + 1", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), (n) => {
        const body = Array.from({ length: n }, (_, i) => `if (a === ${i}) { a++; }`).join("\n");
        const result = analyzeSource("p.ts", `function f(a: number) {\n${body}\n}`);
        return result.maxCC === n + 1 && result.functionCount === 1;
      }),
    );
  });

  it("n independent functions yield n functions, each with CC 1", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), (n) => {
        const code = Array.from({ length: n }, (_, i) => `function f${i}() { return ${i}; }`).join("\n");
        const result = analyzeSource("p.ts", code);
        return result.functionCount === n && result.maxCC === 1 && result.avgCC === 1;
      }),
    );
  });

  it("is deterministic and never reports maxCC below avgCC", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 20 }), fc.integer({ min: 1, max: 5 }), (ifs, fns) => {
        const fn = (k: number) => `function g${k}(a: number) { ${"if (a) {}".repeat(ifs * (k + 1))} }`;
        const code = Array.from({ length: fns }, (_, k) => fn(k)).join("\n");
        const a = analyzeSource("p.ts", code);
        return JSON.stringify(a) === JSON.stringify(analyzeSource("p.ts", code)) && a.maxCC >= a.avgCC;
      }),
    );
  });
});

describe("parseGitLog properties", () => {
  const commitArb = fc.record({
    epoch: fc.integer({ min: 1, max: 2_000_000_000 }),
    author: fc.constantFrom("a@x.io", "b@x.io", "c@x.io"),
    files: fc.uniqueArray(fc.constantFrom("a.ts", "b.ts", "c.ts", "d/e.ts"), { minLength: 1 }),
  });

  it("matches a reference model for count, last commit and distinct authors", () => {
    fc.assert(
      fc.property(fc.array(commitArb, { maxLength: 30 }), (commits) => {
        const log = commits.map((c) => `${RS}${c.epoch}${US}${c.author}\n\n${c.files.join("\n")}\n`).join("");
        const stats = parseGitLog(log);
        const touched = new Set(commits.flatMap((c) => c.files));
        if (stats.size !== touched.size) return false;
        return [...touched].every((file) => {
          const own = commits.filter((c) => c.files.includes(file));
          const s = stats.get(file);
          return (
            s !== undefined &&
            s.commitCount === own.length &&
            s.lastCommitEpoch === Math.max(...own.map((c) => c.epoch)) &&
            s.authorCount === new Set(own.map((c) => c.author)).size &&
            s.authorCount <= s.commitCount
          );
        });
      }),
    );
  });

  it("never throws on arbitrary text", () => {
    fc.assert(fc.property(fc.string(), (text) => parseGitLog(text) instanceof Map));
    expect(parseGitLog("garbage").size).toBe(0);
  });
});
