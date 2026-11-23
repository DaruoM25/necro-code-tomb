import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 512 * 1024 * 1024;

/**
 * Runs the local git binary in `root`. Arguments are passed as an array and
 * never through a shell, so no value can be interpreted as a command.
 */
export async function git(root: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    "git",
    ["-C", root, "-c", "core.quotepath=false", ...args],
    { maxBuffer: MAX_BUFFER, encoding: "utf8" },
  );
  return stdout;
}

/** True when the git command exits with status 0. */
export async function gitSucceeds(root: string, args: readonly string[]): Promise<boolean> {
  try {
    await git(root, args);
    return true;
  } catch {
    return false;
  }
}
