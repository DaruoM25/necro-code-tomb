import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { analyzeSource } from "../../src/engine/astAnalyzer.js";
import { analyzeFunctions } from "../../src/engine/functionRanges.js";

/** Random but valid source units covering every decision point kind. */
const unitArb = fc.oneof(
  fc.record({ kind: fc.constant("fn"), ifs: fc.nat(6), logic: fc.nat(4), loops: fc.nat(3) }),
  fc.record({ kind: fc.constant("arrow"), ternaries: fc.nat(5), coalesce: fc.nat(3) }),
  fc.record({ kind: fc.constant("method"), switches: fc.nat(4), tries: fc.nat(2) }),
  fc.record({ kind: fc.constant("nested"), outerIfs: fc.nat(3), innerIfs: fc.nat(5) }),
  fc.record({ kind: fc.constant("top"), ifs: fc.nat(4), whiles: fc.nat(2) }),
);
type Unit = typeof unitArb extends fc.Arbitrary<infer T> ? T : never;

const repeat = (snippet: string, times: number): string => snippet.repeat(times);

function render(unit: Unit, index: number): string {
  switch (unit.kind) {
    case "fn":
      return `export function f${index}(a: number, b: number) { ${repeat("if (a) { b++; } ", unit.ifs)}${repeat("a = a && b; ", unit.logic)}${repeat("for (const x of [a]) { b += x; } ", unit.loops)} return b; }`;
    case "arrow":
      return `export const g${index} = (a: number, b?: number) => { ${repeat("a = a ? 1 : 2; ", unit.ternaries)}${repeat("a = (b ?? a); ", unit.coalesce)} return a; };`;
    case "method":
      return `export class K${index} { run(a: number) { ${repeat("switch (a) { case 1: break; default: break; } ", unit.switches)}${repeat("try { a++; } catch { a--; } ", unit.tries)} return a; } }`;
    case "nested":
      return `function outer${index}(a: number) { ${repeat("if (a) { a++; } ", unit.outerIfs)} const inner = () => { ${repeat("if (a) { a--; } ", unit.innerIfs)} }; return inner; }`;
    default:
      return `${repeat("if (Math.random()) { console.log(1); } ", unit.ifs)}${repeat("while (Math.random() > 2) {} ", unit.whiles)}`;
  }
}

describe("analyzeFunctions is equivalent to analyzeSource (astAnalyzer.ts)", () => {
  it("same function count, maxCC and avgCC on arbitrary programs", () => {
    fc.assert(
      fc.property(fc.array(unitArb, { maxLength: 10 }), (units) => {
        const code = units.map(render).join("\n");
        const reference = analyzeSource("p.ts", code);
        const { functions, moduleCC } = analyzeFunctions("p.ts", code);
        const values = [...functions.map((f) => f.cc), ...(moduleCC > 0 ? [moduleCC] : [])];
        const max = values.reduce((a, b) => Math.max(a, b), 0);
        const avg = values.length === 0 ? 0 : Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
        return functions.length === reference.functionCount && max === reference.maxCC && avg === reference.avgCC;
      }),
      { numRuns: 400 },
    );
  });

  it("holds on the repository's own sources", async () => {
    const { readFile } = await import("node:fs/promises");
    for (const path of ["src/engine/astAnalyzer.ts", "src/engine/hauntScore.ts", "src/server/http.ts", "fixtures/cursedLegacySpaghetti.ts"]) {
      const text = await readFile(path, "utf8");
      const reference = analyzeSource(path, text);
      const { functions, moduleCC } = analyzeFunctions(path, text);
      const max = Math.max(moduleCC, ...functions.map((f) => f.cc), 0);
      expect([functions.length, max]).toEqual([reference.functionCount, reference.maxCC]);
    }
  });

  it("line ranges are well formed and ordered", () => {
    fc.assert(
      fc.property(fc.array(unitArb, { maxLength: 8 }), (units) => {
        const { functions } = analyzeFunctions("p.ts", units.map(render).join("\n"));
        return functions.every((f, i) => f.startLine >= 1 && f.endLine >= f.startLine && (i === 0 || (functions[i - 1]?.startLine ?? 0) <= f.startLine));
      }),
    );
  });
});
