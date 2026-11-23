import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitScanError, parseGitLog, scanGit } from "../../src/engine/gitScanner.js";
import { commitFiles, makeRepo, removeDir } from "../helpers/gitRepo.js";

const RS = "\u001e";
const US = "\u001f";

describe("parseGitLog", () => {
  it("aggregates last commit, commit count and distinct authors per file", () => {
    const log = [
      `${RS}300${US}Bob@x.io\n\na.ts\nb.ts\n`,
      `${RS}200${US}ann@x.io\n\na.ts\n`,
      `${RS}100${US}bob@X.io\n\na.ts\n`,
    ].join("");
    const stats = parseGitLog(log);
    expect(stats.get("a.ts")).toEqual({ path: "a.ts", lastCommitEpoch: 300, commitCount: 3, authorCount: 2 });
    expect(stats.get("b.ts")).toMatchObject({ commitCount: 1, authorCount: 1 });
  });

  it("returns an empty map for empty output and ignores malformed records", () => {
    expect(parseGitLog("").size).toBe(0);
    expect(parseGitLog(`${RS}not-a-number${US}x@y.z\n\na.ts\n`).size).toBe(0);
  });
});

describe("scanGit on a real repository", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await makeRepo("necro-git-");
    await commitFiles(dir, { "sub/a.ts": "export const a = 1;\n" }, "2020-01-01T00:00:00Z");
    await commitFiles(dir, { "sub/a.ts": "export const a = 2;\n" }, "2021-01-01T00:00:00Z");
  });
  afterAll(async () => {
    await removeDir(dir);
  });

  it("reads history with the local git binary", async () => {
    const snapshot = await scanGit(dir);
    expect(snapshot.headEpoch).toBe(1_609_459_200);
    expect(snapshot.files.get("sub/a.ts")).toMatchObject({
      lastCommitEpoch: 1_609_459_200,
      commitCount: 2,
      authorCount: 1,
    });
  });

  it("returns an empty snapshot for a repository without commit", async () => {
    const empty = await makeRepo("necro-nocommit-");
    try {
      expect(await scanGit(empty)).toEqual({ headEpoch: null, files: new Map() });
    } finally {
      await removeDir(empty);
    }
  });

  it("rejects a directory that is not a repository", async () => {
    const plain = await makeRepo("necro-plain-");
    await removeDir(`${plain}/.git`);
    try {
      await expect(scanGit(plain)).rejects.toBeInstanceOf(GitScanError);
    } finally {
      await removeDir(plain);
    }
  });
});
