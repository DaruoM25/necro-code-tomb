import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { git, gitSucceeds } from "../engine/gitExec.js";
import type { FileHaunt } from "../engine/types.js";
import { loadState, type AppContext } from "./context.js";
import { HttpError } from "./http.js";

const SPECS_DIR = ".kiro/specs";
const BRANCH_PREFIX = "exorcism/";
const MAX_SLUG_LENGTH = 100;

export interface ExorciseResult {
  readonly filePath: string;
  readonly branch: string;
  readonly specDir: string;
}

/** `src/engine/legacy.ts` -> `src-engine-legacy-ts` (safe for a Git ref and a folder name). */
export function slugify(filePath: string): string {
  const slug = filePath
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, "");
  return slug === "" ? "file" : slug;
}

/** Paths whose changes do not make the tree "dirty": our own outputs. */
function ignoredPaths(ctx: AppContext): string[] {
  const ignored = [SPECS_DIR];
  const stateRelative = relative(ctx.repoRoot, ctx.stateFile).split("\\").join("/");
  if (stateRelative !== "" && !stateRelative.startsWith("..") && !isAbsolute(stateRelative)) {
    ignored.push(stateRelative);
  }
  return ignored;
}

/** Clean = no staged, modified or untracked file, except the files NecroSpec writes itself. */
export async function isWorkingTreeClean(ctx: AppContext): Promise<boolean> {
  const excludes = ignoredPaths(ctx).map((path) => `:(exclude)${path}`);
  const status = await git(ctx.repoRoot, ["status", "--porcelain", "--", ".", ...excludes]);
  return status.trim() === "";
}

function targetDescriptor(file: FileHaunt, asOf: string): string {
  const { path, score, maxCC, daysInactive, hasTest, breakdown } = file;
  return `${JSON.stringify({ filePath: path, stateAsOf: asOf, score, maxCC, daysInactive, hasTest, breakdown }, null, 2)}\n`;
}

/**
 * Creates the local branch `exorcism/<slug>`, checks it out and prepares
 * `.kiro/specs/<slug>/target.json`. Never pushes anything.
 */
export async function exorcise(ctx: AppContext, filePath: string): Promise<ExorciseResult> {
  const state = await loadState(ctx.stateFile);
  const file = state?.files.find((candidate) => candidate.path === filePath);
  if (state === null || file === undefined) {
    const reason = state === null ? "No necro-state.json found. Run POST /scan first." : `${filePath} is not in necro-state.json.`;
    throw new HttpError(404, "FILE_NOT_FOUND", reason);
  }
  if (!(await gitSucceeds(ctx.repoRoot, ["rev-parse", "--verify", "HEAD"]))) {
    throw new HttpError(409, "NO_COMMIT", "The repository has no commit to branch from.");
  }
  if (!(await isWorkingTreeClean(ctx))) {
    throw new HttpError(409, "DIRTY_WORKING_TREE", "Working tree is not clean; commit or stash your changes.");
  }

  const slug = slugify(filePath);
  const branch = `${BRANCH_PREFIX}${slug}`;
  if (await gitSucceeds(ctx.repoRoot, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) {
    throw new HttpError(409, "BRANCH_CONFLICT", `Branch ${branch} already exists.`);
  }

  const specDir = `${SPECS_DIR}/${slug}`;
  const descriptor = join(ctx.repoRoot, specDir, "target.json");
  await mkdir(dirname(descriptor), { recursive: true });
  await writeFile(descriptor, targetDescriptor(file, state.asOf), "utf8");
  try {
    await git(ctx.repoRoot, ["switch", "-c", branch]);
  } catch (error) {
    await rm(descriptor, { force: true });
    throw error;
  }
  return { filePath, branch, specDir };
}
