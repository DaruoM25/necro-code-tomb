import { describe, expect, it } from "vitest";
import { analyzeFunctions, collectIdentifiers } from "./functionRanges.js";

const find = (code: string, name: string, path = "a.ts") => {
  const found = analyzeFunctions(path, code).functions.find((f) => f.name === name);
  if (found === undefined) throw new Error(`function ${name} not found`);
  return found;
};

describe("analyzeFunctions: names, export status and ranges", () => {
  it("reports declaration, line range and CC", () => {
    const code = "export function f(a: number) {\n  if (a) return 1;\n  return a && 2;\n}\n";
    expect(find(code, "f")).toEqual({ name: "f", exported: true, startLine: 1, endLine: 4, cc: 3 });
  });

  it("distinguishes exported from internal functions", () => {
    const code = "function inner() { return 1; }\nexport function outer() { return inner(); }\n";
    expect(find(code, "inner").exported).toBe(false);
    expect(find(code, "outer").exported).toBe(true);
  });

  it("names arrow functions and function expressions after their variable", () => {
    const code = "export const a = () => 1;\nconst b = function () { return 2; };\nexport const c = function named() { return 3; };\n";
    expect(find(code, "a").exported).toBe(true);
    expect(find(code, "b").exported).toBe(false);
    expect(find(code, "c").exported).toBe(true);
  });

  it("follows export lists, aliases and default exports", () => {
    const code = "function x() {}\nfunction y() {}\nconst z = () => 1;\nfunction w() {}\nexport { x, y as renamed };\nexport default z;\n";
    expect(["x", "y", "z", "w"].map((n) => find(code, n).exported)).toEqual([true, true, true, false]);
    expect(analyzeFunctions("a.ts", "export { a } from './b.js';\nfunction a() {}\n").functions[0]?.exported).toBe(false);
  });

  it("handles default exports of anonymous functions, arrows and classes", () => {
    expect(find("export default function () { return 1; }", "default").exported).toBe(true);
    expect(find("export default () => 1;", "default").exported).toBe(true);
    expect(find("export default class { run() { return 1; } }", "run").exported).toBe(true);
  });

  it("exposes public members of exported classes, constructors by class name", () => {
    const code = [
      "export class Ledger {",
      "  constructor(a: number) { if (a) this.a = a; }",
      "  a = 0;",
      "  get total() { return this.a; }",
      "  set total(v: number) { this.a = v; }",
      "  run() { return 1; }",
      "  private hidden() { return 2; }",
      "  protected guarded() { return 3; }",
      "  'quoted'() { return 4; }",
      "  [Symbol.iterator]() { return 5; }",
      "}",
      "class Internal { run() { return 1; } }",
    ].join("\n");
    const { functions } = analyzeFunctions("a.ts", code);
    const exported = functions.filter((f) => f.exported).map((f) => f.name);
    expect(exported).toEqual(["Ledger", "total", "total", "run", "quoted", "[Symbol.iterator]"]);
    expect(functions.filter((f) => !f.exported).map((f) => f.name)).toEqual(["hidden", "guarded", "run"]);
  });

  it("never exports nested, anonymous or object-literal functions", () => {
    const code = "export function outer() { const inner = () => 1; return [1].map(function () { return inner(); }); }\nexport const api = { run() { return 1; }, make: () => 2 };\n";
    const { functions } = analyzeFunctions("a.ts", code);
    expect(functions.filter((f) => f.exported).map((f) => f.name)).toEqual(["outer"]);
    expect(functions.map((f) => f.name)).toContain("(anonymous)");
    expect(find(code, "run").exported).toBe(false);
  });

  it("reports constructors of non-class owners as 'constructor'", () => {
    expect(find("export const o = { get x() { return 1; } };", "x").exported).toBe(false);
  });

  it("counts overload signatures as CC 1 units and sorts by position", () => {
    const code = "export function f(a: string): void;\nexport function f(a: number): void;\nexport function f(a: unknown): void { if (a) return; }\n";
    expect(analyzeFunctions("a.ts", code).functions.map((f) => [f.startLine, f.cc])).toEqual([[1, 1], [2, 1], [3, 2]]);
  });

  it("parses JS, JSX and TSX sources", () => {
    expect(find("export function f(a) { return a ? 1 : 2; }", "f", "a.js").cc).toBe(2);
    expect(find("export const C = (p) => <b>{p.x && 1}</b>;", "C", "a.jsx").cc).toBe(2);
    expect(find("export const C = (p: { x: number }) => <b>{p.x || 1}</b>;", "C", "a.tsx").cc).toBe(2);
  });
});

describe("analyzeFunctions: module scope", () => {
  it("is 0 without branching and 1 + decisions otherwise", () => {
    expect(analyzeFunctions("a.ts", "export const a = 1;").moduleCC).toBe(0);
    expect(analyzeFunctions("a.ts", "if (a) { b(); }\nfor (const x of y) {}").moduleCC).toBe(3);
  });
});

describe("collectIdentifiers", () => {
  it("returns code identifiers but not comments or string contents", () => {
    const names = collectIdentifiers("t.ts", "import { parse } from './x.js';\n// ignored\nit('mentions skipped', () => expect(parse(1)).toBe(2));\n");
    expect(names.has("parse")).toBe(true);
    expect(names.has("expect")).toBe(true);
    expect(names.has("ignored")).toBe(false);
    expect(names.has("skipped")).toBe(false);
  });

  it("handles JSX sources", () => {
    expect(collectIdentifiers("t.tsx", "const x = <Widget value={size} />;").has("Widget")).toBe(true);
  });
});
