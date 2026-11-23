import { git } from "./gitExec.js";

/** Inclusive 1-based line interval of the staged (post-commit) file. */
export interface LineRange {
  readonly start: number;
  readonly end: number;
}

/** A staged file as it will be committed: index content plus the lines the diff touches. */
export interface StagedSource {
  readonly path: string;
  readonly content: string;
  readonly touched: readonly LineRange[];
}

export interface StagedSnapshot {
  readonly candidates: readonly StagedSource[];
  /** Every path present in the index (tracked or newly staged). */
  readonly indexedPaths: readonly string[];
  /** Index content of the support files (mirror tests, specs) selected by the policy. */
  readonly supportTexts: ReadonlyMap<string, string>;
}

/** Decides which indexed files are read; keeps all I/O limited to what the gate needs. */
export interface SnapshotPolicy {
  isCandidate(path: string): boolean;
  isSupportFile(path: string, candidatePaths: readonly string[]): boolean;
}

export class StagedSnapshotError extends Error {}

/** Touched ranges of a newly added file: everything. */
export const WHOLE_FILE: readonly LineRange[] = [{ start: 1, end: Number.MAX_SAFE_INTEGER }];

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm;

/**
 * Extracts the post-image line ranges of a `git diff -U0` output. A pure deletion
 * (`+c,0`) touches the lines around the cut, so it yields `[c, c + 1]`.
 */
export function parseHunkRanges(diff: string): LineRange[] {
  const ranges: LineRange[] = [];
  for (const match of diff.matchAll(HUNK_HEADER)) {
    const start = Number(match[1]);
    const length = match[2] === undefined ? 1 : Number(match[2]);
    ranges.push(length === 0 ? { start, end: start + 1 } : { start, end: start + length - 1 });
  }
  return ranges;
}

/** Parses `git diff --name-status -z`: alternating status and path tokens. */
export function parseNameStatus(output: string): Array<{ status: string; path: string }> {
  const tokens = output.split("\0").filter((token) => token !== "");
  const entries: Array<{ status: string; path: string }> = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    entries.push({ status: tokens[i] ?? "", path: tokens[i + 1] ?? "" });
  }
  return entries;
}

const stagedBlob = (root: string, path: string): Promise<string> => git(root, ["show", `:${path}`]);

async function resolveTopLevel(root: string): Promise<string> {
  try {
    return (await git(root, ["rev-parse", "--show-toplevel"])).trim();
  } catch {
    throw new StagedSnapshotError(`Not a Git repository (or git is unavailable): ${root}`);
  }
}

async function touchedRanges(top: string, path: string, status: string): Promise<readonly LineRange[]> {
  if (status === "A") return WHOLE_FILE;
  const diff = await git(top, ["diff", "--cached", "-U0", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--", path]);
  return parseHunkRanges(diff);
}

/**
 * Reads what `git commit` would record: the index, never the working tree.
 * Renames are reported as add + delete so a renamed file counts as fully touched.
 */
export async function readStagedSnapshot(root: string, policy: SnapshotPolicy): Promise<StagedSnapshot> {
  const top = await resolveTopLevel(root);
  const staged = await git(top, ["diff", "--cached", "--name-status", "-z", "--diff-filter=AM", "--no-renames", "--no-ext-diff"]);
  const indexed = await git(top, ["ls-files", "--cached", "-z"]);
  const indexedPaths = [...new Set(indexed.split("\0").filter((path) => path !== ""))].sort();

  const candidates: StagedSource[] = [];
  for (const { status, path } of parseNameStatus(staged)) {
    if (!policy.isCandidate(path)) continue;
    candidates.push({ path, content: await stagedBlob(top, path), touched: await touchedRanges(top, path, status) });
  }
  candidates.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const candidatePaths = candidates.map((candidate) => candidate.path);
  const supportTexts = new Map<string, string>();
  for (const path of indexedPaths) {
    if (policy.isSupportFile(path, candidatePaths)) supportTexts.set(path, await stagedBlob(top, path));
  }
  return { candidates, indexedPaths, supportTexts };
}
