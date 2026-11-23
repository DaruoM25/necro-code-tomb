import { analyzeFunctions, collectIdentifiers, type FunctionInfo } from "./functionRanges.js";
import { readStagedSnapshot, type LineRange, type SnapshotPolicy, type StagedSnapshot } from "./stagedSnapshot.js";

/** A touched exported function at or above this CC must be referenced by its mirror test. */
export const TEST_CC_THRESHOLD = 5;
/** A touched function at or above this CC must be covered by an EARS spec. */
export const SPEC_CC_THRESHOLD = 20;

export type ViolationCode = "NO_MIRROR_TEST" | "UNTESTED_FUNCTION" | "MISSING_SPEC";

export interface GateViolation {
  readonly code: ViolationCode;
  readonly path: string;
  readonly functionName: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly cc: number;
  readonly message: string;
}

export interface GateReport {
  readonly checkedFiles: readonly string[];
  readonly violations: readonly GateViolation[];
}

const SOURCE_FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
const DECLARATION_FILE = /\.d\.(?:ts|mts|cts)$/;
const ANY_TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const MIRROR_TEST_FILE = /\.(?:test|spec)\.ts$/;
const SPEC_FILE = /^\.kiro\/specs\/.+\/requirements\.md$/;
const CONFIG_FILE = /(?:^|\/)[^/]*\.config\.[^/]+$/;
const EXEMPT_PREFIXES = ["fixtures/", "tests/", "scripts/", "docs/", "public/", "dist/", "coverage/", ".kiro/", "node_modules/"];

const basename = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** `src/engine/foo.ts` -> `foo`; the key that pairs a source with `foo.test.ts`. */
export function mirrorStem(path: string): string {
  return basename(path).replace(MIRROR_TEST_FILE, "").replace(/\.[^.]+$/, "");
}

/** True for production source files the gate audits. */
export function isGatedSource(path: string): boolean {
  return (
    SOURCE_FILE.test(path) &&
    !DECLARATION_FILE.test(path) &&
    !ANY_TEST_FILE.test(path) &&
    !CONFIG_FILE.test(path) &&
    !EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))
  );
}

export const isMirrorTest = (path: string): boolean => MIRROR_TEST_FILE.test(path);
export const isSpecFile = (path: string): boolean => SPEC_FILE.test(path);

/** Reads only the mirror tests of staged candidates, plus every spec. */
export const GATE_POLICY: SnapshotPolicy = {
  isCandidate: isGatedSource,
  isSupportFile: (path, candidatePaths) =>
    isSpecFile(path) || (isMirrorTest(path) && candidatePaths.some((candidate) => mirrorStem(candidate) === mirrorStem(path))),
};

const overlaps = (fn: FunctionInfo, ranges: readonly LineRange[]): boolean =>
  ranges.some((range) => fn.startLine <= range.end && range.start <= fn.endLine);

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when `text` mentions `path` as a whole token (so `a.ts` does not match `a.tsx`). */
export function mentionsPath(text: string, path: string): boolean {
  return new RegExp(`(?<![\\w./-])${escapeRegExp(path)}(?![\\w.-])`).test(text);
}

function violation(code: ViolationCode, path: string, fn: FunctionInfo, message: string): GateViolation {
  return { code, path, functionName: fn.name, startLine: fn.startLine, endLine: fn.endLine, cc: fn.cc, message };
}

function testViolation(path: string, fn: FunctionInfo, mirrors: readonly string[], ids: ReadonlySet<string>): GateViolation | null {
  if (!fn.exported || fn.cc < TEST_CC_THRESHOLD) return null;
  const stem = mirrorStem(path);
  if (mirrors.length === 0) {
    return violation("NO_MIRROR_TEST", path, fn, `no ${stem}.test.ts or ${stem}.spec.ts is staged or tracked`);
  }
  if (!ids.has(fn.name)) {
    return violation("UNTESTED_FUNCTION", path, fn, `"${fn.name}" is never referenced in ${mirrors.join(", ")}`);
  }
  return null;
}

function specViolation(path: string, fn: FunctionInfo, specTexts: readonly string[]): GateViolation | null {
  if (fn.cc < SPEC_CC_THRESHOLD || specTexts.some((text) => mentionsPath(text, path))) return null;
  return violation("MISSING_SPEC", path, fn, `CC >= ${SPEC_CC_THRESHOLD} requires a .kiro/specs/<name>/requirements.md that mentions ${path}`);
}

/** Pure decision function: same snapshot, same report. */
export function evaluateSnapshot(snapshot: StagedSnapshot): GateReport {
  const supports = [...snapshot.supportTexts.entries()];
  const specTexts = supports.filter(([path]) => isSpecFile(path)).map(([, text]) => text);
  const violations: GateViolation[] = [];

  for (const candidate of snapshot.candidates) {
    const stem = mirrorStem(candidate.path);
    const mirrors = supports.filter(([path]) => isMirrorTest(path) && mirrorStem(path) === stem);
    const ids = new Set(mirrors.flatMap(([path, text]) => [...collectIdentifiers(path, text)]));
    const mirrorPaths = mirrors.map(([path]) => path).sort();
    for (const fn of analyzeFunctions(candidate.path, candidate.content).functions) {
      if (!overlaps(fn, candidate.touched)) continue;
      const found = [testViolation(candidate.path, fn, mirrorPaths, ids), specViolation(candidate.path, fn, specTexts)];
      violations.push(...found.filter((v): v is GateViolation => v !== null));
    }
  }

  // Stable sort: within one function, the test rule is reported before the spec rule.
  violations.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.startLine - b.startLine));
  return { checkedFiles: snapshot.candidates.map((candidate) => candidate.path), violations };
}

/** Audits what `git commit` would record in the repository containing `root`. */
export async function checkStaged(root: string): Promise<GateReport> {
  return evaluateSnapshot(await readStagedSnapshot(root, GATE_POLICY));
}

/** Human-readable, deterministic, ASCII-only rendering of a report. */
export function formatReport(report: GateReport): string {
  const files = report.checkedFiles.length;
  if (report.violations.length === 0) {
    return `necro check-staged: OK (${files} file${files === 1 ? "" : "s"} checked)\n`;
  }
  const lines = [`necro check-staged: BLOCKED (${report.violations.length} violation(s) in ${files} file(s) checked)`];
  let current = "";
  for (const v of report.violations) {
    if (v.path !== current) lines.push("", `  ${v.path}`);
    current = v.path;
    lines.push(`    [${v.code}] ${v.functionName} (lines ${v.startLine}-${v.endLine}, CC ${v.cc}): ${v.message}`);
  }
  lines.push("", "Fix: stage the missing tests/specs, or run the exorcism ritual (POST /exorcise).");
  return `${lines.join("\n")}\n`;
}
