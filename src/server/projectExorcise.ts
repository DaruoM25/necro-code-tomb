/**
 * POST /api/exorcisms/run: the exorcism ritual on any project of the Crypt registry. The
 * branch and the Kiro spec are created inside the audited project's own repository, from
 * its registry state file; the internal project keeps using the daemon's repository.
 */
import { realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { git } from "../engine/gitExec.js";
import type { AppContext } from "./context.js";
import { exorcise, type ExorciseResult } from "./exorcise.js";
import { HttpError } from "./http.js";
import { resolveProjectDir } from "./projectPaths.js";
import { INTERNAL_ID, readRegistry } from "./projectRegistry.js";

export interface ProjectExorciseResult extends ExorciseResult {
  readonly projectId: string;
}

const samePath = async (a: string, b: string): Promise<boolean> => {
  const [ra, rb] = await Promise.all([realpath(a), realpath(b)]);
  return process.platform === "win32" ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
};

/**
 * A folder audited inside a bigger repository (e.g. a sub-folder of this installation)
 * must not get exorcised: switching branch there would move the whole enclosing repository.
 */
async function assertRepositoryRoot(dir: string, name: string): Promise<void> {
  let top: string;
  try {
    top = (await git(dir, ["rev-parse", "--show-toplevel"])).trim();
  } catch {
    throw new HttpError(409, "NOT_A_REPOSITORY", `${name} is not a Git repository any more; audit it again.`);
  }
  if (!(await samePath(top, dir))) {
    throw new HttpError(409, "NOT_REPOSITORY_ROOT", `${name} is a sub-folder of another Git repository; exorcise it from that repository.`);
  }
}

/** `root` holds public/ and audited-repos/ (the installation root). */
export async function exorciseProject(ctx: AppContext, root: string, projectId: string, filePath: string): Promise<ProjectExorciseResult> {
  if (projectId === INTERNAL_ID) return { projectId, ...(await exorcise(ctx, filePath)) };
  const publicDir = join(root, "public");
  const entry = (await readRegistry(publicDir)).find((candidate) => candidate.id === projectId);
  if (entry === undefined) throw new HttpError(404, "PROJECT_NOT_FOUND", `No audited project with id ${projectId}.`);
  const repoRoot = await resolveProjectDir(root, entry);
  await assertRepositoryRoot(repoRoot, entry.name);
  // Same ritual, same guards (clean tree, scanned file, no branch conflict), aimed at the target.
  const target: AppContext = { repoRoot, stateFile: resolve(publicDir, entry.file), lock: ctx.lock };
  return { projectId, ...(await exorcise(target, filePath)) };
}
