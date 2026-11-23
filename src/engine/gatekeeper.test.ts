import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commitFiles, git, makeRepo, removeDir } from "../../tests/helpers/gitRepo.js";
import {
  GATE_POLICY,
  SPEC_CC_THRESHOLD,
  TEST_CC_THRESHOLD,
  checkStaged,
  evaluateSnapshot,
  formatReport,
  isGatedSource,
  mentionsPath,
  mirrorStem,
  type GateReport,
} from "./gatekeeper.js";
import { WHOLE_FILE, type LineRange, type StagedSnapshot } from "./stagedSnapshot.js";

/** An exported function `name` with exactly `cc` cyclomatic complexity. */
const fnWithCC = (name: string, cc: number): string =>
  `export function ${name}(a: number): number {\n${"  if (a) a++;\n".repeat(cc - 1)}  return a;\n}\n`;

const snapshot = (
  candidates: ReadonlyArray<{ path: string; content: string; touched?: readonly LineRange[] }>,
  supports: Readonly<Record<string, string>> = {},
): StagedSnapshot => ({
  candidates: candidates.map((c) => ({ path: c.path, content: c.content, touched: c.touched ?? WHOLE_FILE })),
  indexedPaths: [...candidates.map((c) => c.path), ...Object.keys(supports)].sort(),
  supportTexts: new Map(Object.entries(supports)),
});

const codes = (report: GateReport): string[] => report.violations.map((v) => `${v.code}:${v.functionName}`);

describe("file classification", () => {
  it.each([
    ["src/engine/a.ts", true], ["src/ui/view.tsx", true], ["lib/legacy.cjs", true],
    ["src/types.d.ts", false], ["src/a.test.ts", false], ["src/a.spec.tsx", false],
    ["vitest.config.ts", false], ["fixtures/cursed.ts", false], ["tests/helpers/x.ts", false],
    ["scripts/checkRules.ts", false], [".kiro/specs/x.ts", false], ["README.md", false],
  ])("isGatedSource(%s) = %s", (path, expected) => {
    expect(isGatedSource(path)).toBe(expected);
  });

  it("pairs a source and its mirror test through mirrorStem", () => {
    expect(mirrorStem("src/engine/gatekeeper.ts")).toBe("gatekeeper");
    expect(mirrorStem("tests/unit/gatekeeper.test.ts")).toBe("gatekeeper");
    expect(mirrorStem("src/a.spec.ts")).toBe("a");
  });

  it("GATE_POLICY reads only specs and the mirror tests of staged candidates", () => {
    expect(GATE_POLICY.isCandidate("src/a.ts")).toBe(true);
    expect(GATE_POLICY.isSupportFile("tests/a.test.ts", ["src/a.ts"])).toBe(true);
    expect(GATE_POLICY.isSupportFile("tests/b.test.ts", ["src/a.ts"])).toBe(false);
    expect(GATE_POLICY.isSupportFile(".kiro/specs/x/requirements.md", [])).toBe(true);
    expect(GATE_POLICY.isSupportFile(".kiro/specs/x/design.md", [])).toBe(false);
  });

  it("mentionsPath matches whole paths only", () => {
    expect(mentionsPath("Covers `src/a.ts`.", "src/a.ts")).toBe(true);
    expect(mentionsPath("Covers src/a.tsx", "src/a.ts")).toBe(false);
    expect(mentionsPath("Covers lib/src/a.ts", "src/a.ts")).toBe(false);
    expect(mentionsPath("Covers src/a(1).ts", "src/a(1).ts")).toBe(true);
  });
});

describe("evaluateSnapshot: passing cases", () => {
  it("passes when nothing is staged", () => {
    expect(evaluateSnapshot(snapshot([]))).toEqual({ checkedFiles: [], violations: [] });
  });

  it(`passes for functions below CC ${TEST_CC_THRESHOLD}, types and constants`, () => {
    const content = `${fnWithCC("simple", TEST_CC_THRESHOLD - 1)}export type T = { a: number };\nexport const K = 1;\n`;
    expect(evaluateSnapshot(snapshot([{ path: "src/a.ts", content }])).violations).toEqual([]);
  });

  it("passes for complex but non-exported functions", () => {
    const content = fnWithCC("hidden", 12).replace("export ", "");
    expect(evaluateSnapshot(snapshot([{ path: "src/a.ts", content }])).violations).toEqual([]);
  });

  it("passes when the mirror test references the function, even if staged in the same commit", () => {
    const report = evaluateSnapshot(
      snapshot([{ path: "src/a.ts", content: fnWithCC("parse", 8) }], { "tests/a.test.ts": "import { parse } from '../src/a.js';\nparse(1);\n" }),
    );
    expect(report).toEqual({ checkedFiles: ["src/a.ts"], violations: [] });
  });

  it("ignores complex functions the staged diff does not touch", () => {
    const content = `${fnWithCC("untouched", 9)}export const changed = 1;\n`;
    const lastLine = content.split("\n").length - 1;
    const report = evaluateSnapshot(snapshot([{ path: "src/a.ts", content, touched: [{ start: lastLine, end: lastLine }] }]));
    expect(report.violations).toEqual([]);
  });

  it(`passes a CC >= ${SPEC_CC_THRESHOLD} function covered by test and spec`, () => {
    const report = evaluateSnapshot(
      snapshot([{ path: "src/big.ts", content: fnWithCC("huge", SPEC_CC_THRESHOLD) }], {
        "src/big.test.ts": "huge(1);",
        ".kiro/specs/big/requirements.md": "WHEN src/big.ts receives input THEN it SHALL ...",
      }),
    );
    expect(report.violations).toEqual([]);
  });
});

describe("evaluateSnapshot: blocking cases", () => {
  it(`NO_MIRROR_TEST at exactly CC ${TEST_CC_THRESHOLD}`, () => {
    const report = evaluateSnapshot(snapshot([{ path: "src/a.ts", content: fnWithCC("risky", TEST_CC_THRESHOLD) }]));
    expect(report.violations).toEqual([
      {
        code: "NO_MIRROR_TEST",
        path: "src/a.ts",
        functionName: "risky",
        startLine: 1,
        endLine: TEST_CC_THRESHOLD + 2,
        cc: TEST_CC_THRESHOLD,
        message: "no a.test.ts or a.spec.ts is staged or tracked",
      },
    ]);
  });

  it("UNTESTED_FUNCTION when the mirror test only mentions the name in comments or strings", () => {
    const report = evaluateSnapshot(
      snapshot([{ path: "src/a.ts", content: fnWithCC("risky", 7) }], { "src/a.test.ts": "// risky\nit('risky', () => {});\n" }),
    );
    expect(codes(report)).toEqual(["UNTESTED_FUNCTION:risky"]);
    expect(report.violations[0]?.message).toBe('"risky" is never referenced in src/a.test.ts');
  });

  it("does not accept a test of another module as mirror", () => {
    const report = evaluateSnapshot(snapshot([{ path: "src/a.ts", content: fnWithCC("risky", 6) }], { "src/b.test.ts": "risky(1);" }));
    expect(codes(report)).toEqual(["NO_MIRROR_TEST:risky"]);
  });

  it(`MISSING_SPEC at exactly CC ${SPEC_CC_THRESHOLD}, independently of tests`, () => {
    const content = fnWithCC("huge", SPEC_CC_THRESHOLD);
    const tested = { "src/big.test.ts": "huge(1);", ".kiro/specs/other/requirements.md": "WHEN src/other.ts ..." };
    expect(codes(evaluateSnapshot(snapshot([{ path: "src/big.ts", content }], tested)))).toEqual(["MISSING_SPEC:huge"]);
    expect(codes(evaluateSnapshot(snapshot([{ path: "src/big.ts", content }])))).toEqual(["NO_MIRROR_TEST:huge", "MISSING_SPEC:huge"]);
    const below = fnWithCC("almost", SPEC_CC_THRESHOLD - 1);
    expect(codes(evaluateSnapshot(snapshot([{ path: "src/big.ts", content: below }], { "src/big.test.ts": "almost(1);" })))).toEqual([]);
  });

  it("requires a spec even for a non-exported CC >= 20 function", () => {
    const content = fnWithCC("internal", SPEC_CC_THRESHOLD + 3).replace("export ", "");
    expect(codes(evaluateSnapshot(snapshot([{ path: "src/a.ts", content }])))).toEqual(["MISSING_SPEC:internal"]);
  });

  it("reports deterministically sorted violations across files", () => {
    const report = evaluateSnapshot(
      snapshot([
        { path: "src/z.ts", content: fnWithCC("zeta", 6) },
        { path: "src/a.ts", content: `${fnWithCC("first", 6)}${fnWithCC("second", 6)}` },
      ]),
    );
    expect(report.violations.map((v) => `${v.path}:${v.functionName}`)).toEqual(["src/a.ts:first", "src/a.ts:second", "src/z.ts:zeta"]);
  });
});

describe("checkStaged (real Git index)", () => {
  it("audits staged files and reads their mirror test from the index", async () => {
    const repo = await makeRepo("necro-gk-");
    try {
      await commitFiles(repo, { "README.md": "# r\n" }, "2020-01-01T00:00:00Z");
      await writeFile(join(repo, "risky.ts"), fnWithCC("risky", 6));
      git(repo, ["add", "risky.ts"]);
      expect(codes(await checkStaged(repo))).toEqual(["NO_MIRROR_TEST:risky"]);
      await writeFile(join(repo, "risky.test.ts"), "risky(1);\n");
      git(repo, ["add", "risky.test.ts"]);
      expect(await checkStaged(repo)).toEqual({ checkedFiles: ["risky.ts"], violations: [] });
    } finally {
      await removeDir(repo);
    }
  });
});

describe("formatReport", () => {
  it("prints a one-line OK summary", () => {
    expect(formatReport({ checkedFiles: [], violations: [] })).toBe("necro check-staged: OK (0 files checked)\n");
    expect(formatReport({ checkedFiles: ["a.ts"], violations: [] })).toBe("necro check-staged: OK (1 file checked)\n");
  });

  it("groups violations by file and ends with a fix hint", () => {
    const report = evaluateSnapshot(snapshot([{ path: "src/a.ts", content: `${fnWithCC("f", 5)}${fnWithCC("g", 5)}` }]));
    const text = formatReport(report);
    expect(text.split("\n")[0]).toBe("necro check-staged: BLOCKED (2 violation(s) in 1 file(s) checked)");
    expect(text.match(/^ {2}src\/a\.ts$/gm)).toHaveLength(1);
    expect(text).toContain("    [NO_MIRROR_TEST] f (lines 1-7, CC 5): no a.test.ts or a.spec.ts is staged or tracked");
    expect(text.trimEnd().endsWith("(POST /exorcise).")).toBe(true);
    expect(/^[\x20-\x7e\n]*$/.test(text)).toBe(true);
  });
});
