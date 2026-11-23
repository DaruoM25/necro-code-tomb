import { describe, expect, it } from "vitest";
import { analyzeSource } from "../../src/engine/astAnalyzer.js";

describe("analyzeSource", () => {
  it("counts a straight-line function as CC 1", () => {
    const result = analyzeSource("a.ts", "export function f(a: number) { return a + 1; }\n");
    expect(result).toMatchObject({ functionCount: 1, maxCC: 1, avgCC: 1, lines: 1 });
  });

  it("counts every decision point", () => {
    const code = `
function f(a: number, b: number | null) {
  if (a > 0 && b) { return 1; }
  for (let i = 0; i < a; i++) { if (i % 2 || b) continue; }
  while (a--) {}
  switch (a) { case 1: break; case 2: break; default: break; }
  try { a = 1; } catch { a = 2; }
  return a ? (b ?? 1) : 0;
}`;
    // 1 + if, &&, for, if, ||, while, case, case, catch, ?:, ?? = 12
    expect(analyzeSource("a.ts", code).maxCC).toBe(12);
  });

  it("counts nested functions separately from their parent", () => {
    const code = "function outer(a: number) { const inner = () => (a ? 1 : 2); return inner(); }";
    const result = analyzeSource("a.ts", code);
    expect(result.functionCount).toBe(2);
    expect(result.maxCC).toBe(2);
    expect(result.avgCC).toBe(1.5);
  });

  it("counts branching at module scope and parses JS and TSX", () => {
    expect(analyzeSource("s.js", "if (process.argv[2]) { run(); }").maxCC).toBe(2);
    expect(analyzeSource("c.tsx", "export const C = () => <div>{1 ? 'a' : 'b'}</div>;").maxCC).toBe(2);
  });

  it("parses JSX sources", () => {
    expect(analyzeSource("c.jsx", "export const C = (p) => <b>{p.x && 1}</b>;").maxCC).toBe(2);
  });

  it("returns zeros for an empty file", () => {
    expect(analyzeSource("e.ts", "")).toMatchObject({ lines: 0, functionCount: 0, maxCC: 0, avgCC: 0 });
  });
});
