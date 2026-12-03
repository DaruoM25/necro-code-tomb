// Runs a Bash script of the project portably (npm run clean:exorcisms). On Windows, plain
// `bash` is often WSL, which sees another Git configuration: use the Git for Windows Bash.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Bash executable to use.
 * @param platform `process.platform`
 * @param gitExecPath output of `git --exec-path` (e.g. C:/Program Files/Git/mingw64/libexec/git-core), or null
 * @param exists file existence check
 */
export function bashFor(platform: string, gitExecPath: string | null, exists: (path: string) => boolean): string {
  if (platform !== "win32" || gitExecPath === null) return "bash";
  const candidate = join(gitExecPath.trim(), "..", "..", "..", "bin", "bash.exe");
  return exists(candidate) ? candidate : "bash";
}

function gitExecPath(): string | null {
  try {
    return execFileSync("git", ["--exec-path"], { encoding: "utf8" });
  } catch {
    return null;
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  const [script, ...args] = process.argv.slice(2);
  if (script === undefined) {
    process.stderr.write("usage: node scripts/runBash.ts <script.sh> [args...]\n");
    process.exitCode = 2;
  } else {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const bash = bashFor(process.platform, process.platform === "win32" ? gitExecPath() : null, existsSync);
    const result = spawnSync(bash, [join(root, script), ...args], { stdio: "inherit", cwd: root });
    process.exitCode = result.status ?? 1;
  }
}
