import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
const DECLARATION_EXT = /\.d\.(?:ts|mts|cts)$/;
const IGNORED_DIRS: ReadonlySet<string> = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".kiro",
  // Third-party repositories cloned by audit.ps1 / audit.sh: never part of the host project's score.
  "audited-repos",
]);

/** Lists analyzable source files under `root` as sorted, POSIX-style relative paths. */
export async function listSourceFiles(root: string, dir = ""): Promise<string[]> {
  const entries = await readdir(join(root, dir), { withFileTypes: true });
  const found: string[] = [];
  for (const entry of entries) {
    const relative = dir === "" ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) found.push(...(await listSourceFiles(root, relative)));
    } else if (
      entry.isFile() &&
      SOURCE_EXT.test(entry.name) &&
      !DECLARATION_EXT.test(entry.name)
    ) {
      found.push(relative);
    }
  }
  return found.sort();
}

export async function readSource(root: string, relativePath: string): Promise<string> {
  return readFile(join(root, relativePath), "utf8");
}
