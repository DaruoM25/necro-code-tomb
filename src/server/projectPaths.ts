/**
 * Where each audited project lives on disk. Kept in `audited-repos/paths.json`, outside
 * `public/`, so the static dashboard never publishes local absolute paths.
 */
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { HttpError } from "./http.js";
import type { ProjectEntry } from "./projectRegistry.js";

const STATE_SUFFIX = ".necro-state.json";

export const pathsFileOf = (root: string): string => join(root, "audited-repos", "paths.json");

async function readPaths(root: string): Promise<Record<string, string>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(pathsFileOf(root), "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((pair): pair is [string, string] => typeof pair[1] === "string"));
  } catch {
    return {};
  }
}

async function writePaths(root: string, paths: Readonly<Record<string, string>>): Promise<void> {
  const file = pathsFileOf(root);
  await mkdir(join(root, "audited-repos"), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(paths, null, 2)}\n`, "utf8");
  await rename(temp, file);
}

export async function rememberProjectPath(root: string, id: string, dir: string): Promise<void> {
  await writePaths(root, { ...(await readPaths(root)), [id]: dir });
}

export async function forgetProjectPath(root: string, id: string): Promise<void> {
  const paths = await readPaths(root);
  if (!(id in paths)) return;
  await writePaths(root, Object.fromEntries(Object.entries(paths).filter(([key]) => key !== id)));
}

async function isGitDir(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory() && (await stat(join(dir, ".git"))).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Absolute directory of an audited project: the path recorded at audit time, or (projects
 * interred before paths were recorded) its clone `audited-repos/<name>`.
 */
export async function resolveProjectDir(root: string, entry: ProjectEntry): Promise<string> {
  const recorded = (await readPaths(root))[entry.id];
  if (recorded !== undefined) {
    if (await isDirectory(recorded)) return recorded;
    throw new HttpError(409, "PROJECT_PATH_UNKNOWN", `The folder of ${entry.name} no longer exists; audit it again.`);
  }
  const clone = join(root, "audited-repos", basename(entry.file, STATE_SUFFIX));
  if (await isGitDir(clone)) return clone;
  throw new HttpError(409, "PROJECT_PATH_UNKNOWN", `The folder of ${entry.name} is unknown; audit it again to enable exorcisms.`);
}

async function isDirectory(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}
