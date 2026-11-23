import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const BASE_CONFIG = [
  "-c", "user.name=Necro Test",
  "-c", "user.email=test@necro.local",
  "-c", "core.autocrlf=false",
  "-c", "core.safecrlf=false",
  "-c", "commit.gpgsign=false",
];

/** Runs git in `dir`; `isoDate` back-dates author and committer. */
export function git(dir: string, args: readonly string[], isoDate = "2020-01-01T00:00:00Z"): string {
  return execFileSync("git", ["-C", dir, ...BASE_CONFIG, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_AUTHOR_DATE: isoDate, GIT_COMMITTER_DATE: isoDate },
  });
}

export async function makeRepo(prefix = "necro-"): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  git(dir, ["init", "-q"]);
  return dir;
}

/** Writes `files` (relative path -> content) and commits them at `isoDate`. */
export async function commitFiles(
  dir: string,
  files: Readonly<Record<string, string>>,
  isoDate: string,
): Promise<void> {
  for (const [relative, content] of Object.entries(files)) {
    const target = join(dir, relative);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  git(dir, ["add", "."], isoDate);
  git(dir, ["commit", "-q", "-m", `commit ${isoDate}`], isoDate);
}

export async function removeDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}
