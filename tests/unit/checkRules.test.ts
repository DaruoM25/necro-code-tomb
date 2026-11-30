import { describe, expect, it } from "vitest";
import { checkRules, checkSource, MAX_LINES } from "../../scripts/checkRules.js";

describe("checkSource", () => {
  it("flags files above 200 lines", () => {
    const text = "const a = 1;\n".repeat(MAX_LINES + 1);
    expect(checkSource("big.ts", text)).toEqual([`big.ts: ${MAX_LINES + 1} lines (max ${MAX_LINES})`]);
    expect(checkSource("ok.ts", "const a = 1;\n".repeat(MAX_LINES))).toEqual([]);
  });

  it("flags every kind of any usage but not look-alikes", () => {
    const text = [
      "const a: any = 1;",
      "const b = a as any;",
      "const c = <any>a;",
      "const d: Array<any> = [];",
      "const anyone = 'any';",
      "// any in a comment",
    ].join("\n");
    const lines = checkSource("x.ts", text).map((v) => v.split(":")[1]);
    expect(lines).toEqual(["1", "2", "3", "4"]);
  });
});

describe("browser JavaScript (JSDoc types)", () => {
  it("flags {any} and {*} JSDoc types, but not look-alikes or plain comments", () => {
    const text = [
      "/** @type {any} */",
      "let a;",
      "/** @param {Array<any>} list */",
      "/** @returns {*} */",
      "/** @param {company} c @param {string} anyName */",
      "// {any} in a line comment is not JSDoc",
      "const s = '{any}';",
    ].join("\n");
    expect(checkSource("public/x.js", text).map((v) => v.split(":")[1])).toEqual(["1", "3", "4"]);
  });

  it("applies the line limit to JavaScript too", () => {
    expect(checkSource("public/big.js", "let a;\n".repeat(MAX_LINES + 1))).toEqual([`public/big.js: ${MAX_LINES + 1} lines (max ${MAX_LINES})`]);
  });
});

describe("repository compliance", () => {
  it("has no file over 200 lines and no any in src/, tests/ and scripts/", async () => {
    expect(await checkRules(process.cwd())).toEqual([]);
  });
});
