import { git, gitSucceeds } from "./gitExec.js";
import type { FileGitStats, GitSnapshot } from "./types.js";

const RECORD_SEP = "\u001e";
const FIELD_SEP = "\u001f";

export class GitScanError extends Error {}
interface MutableStats {
  lastCommitEpoch: number;
  commitCount: number;
  authors: Set<string>;
}

/**
 * Parses the output of
 * `git log --name-only --format=%x1e%ct%x1f%ae`. Each record is a header line
 * (epoch, author e-mail) followed by the changed file names.
 */
export function parseGitLog(output: string): Map<string, FileGitStats> {
  const acc = new Map<string, MutableStats>();
  for (const record of output.split(RECORD_SEP)) {
    const [header = "", ...names] = record.split("\n");
    const [epochText = "", author = ""] = header.split(FIELD_SEP);
    const epoch = Number.parseInt(epochText, 10);
    if (!Number.isFinite(epoch)) continue;
    for (const raw of names) {
      const path = raw.trim();
      if (path === "") continue;
      const entry = acc.get(path) ?? {
        lastCommitEpoch: epoch,
        commitCount: 0,
        authors: new Set<string>(),
      };
      entry.lastCommitEpoch = Math.max(entry.lastCommitEpoch, epoch);
      entry.commitCount += 1;
      entry.authors.add(author.toLowerCase());
      acc.set(path, entry);
    }
  }
  const result = new Map<string, FileGitStats>();
  for (const [path, e] of acc) {
    result.set(path, {
      path,
      lastCommitEpoch: e.lastCommitEpoch,
      commitCount: e.commitCount,
      authorCount: e.authors.size,
    });
  }
  return result;
}

/** Scans the Git history under `root` using the local git binary only. */
export async function scanGit(root: string): Promise<GitSnapshot> {
  if (!(await gitSucceeds(root, ["rev-parse", "--is-inside-work-tree"]))) {
    throw new GitScanError(`Not a Git repository (or git is unavailable): ${root}`);
  }
  if (!(await gitSucceeds(root, ["rev-parse", "--verify", "HEAD"]))) {
    return { headEpoch: null, files: new Map() };
  }
  const head = await git(root, ["log", "-1", "--format=%ct"]);
  const log = await git(root, [
    "log",
    "--no-renames",
    "--relative",
    "--name-only",
    `--format=${RECORD_SEP}%ct${FIELD_SEP}%ae`,
    "--",
    ".",
  ]);
  return { headEpoch: Number.parseInt(head.trim(), 10), files: parseGitLog(log) };
}
