import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commitFiles, git, makeRepo, removeDir } from "../../tests/helpers/gitRepo.js";
import {
  StagedSnapshotError,
  WHOLE_FILE,
  parseHunkRanges,
  parseNameStatus,
  readStagedSnapshot,
  type SnapshotPolicy,
} from "./stagedSnapshot.js";

const policy: SnapshotPolicy = {
  isCandidate: (path) => path.endsWith(".ts") && !path.endsWith(".test.ts"),
  isSupportFile: (path) => path.endsWith(".test.ts"),
};

describe("parseHunkRanges", () => {
  it("reads added, replaced and single-line hunks", () => {
    const diff = "diff --git a/a.ts b/a.ts\n@@ -3,0 +4,2 @@ ctx\n+x\n+y\n@@ -10,2 +12 @@\n-a\n-b\n+c\n";
    expect(parseHunkRanges(diff)).toEqual([{ start: 4, end: 5 }, { start: 12, end: 12 }]);
  });

  it("maps a pure deletion to the two lines around the cut", () => {
    expect(parseHunkRanges("@@ -5,3 +4,0 @@\n-a\n-b\n-c\n")).toEqual([{ start: 4, end: 5 }]);
  });

  it("returns nothing without hunks and never produces an inverted range (property)", () => {
    expect(parseHunkRanges("")).toEqual([]);
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.nat(500), fc.nat(40)), { maxLength: 8 }), (hunks) => {
        const diff = hunks.map(([c, d]) => `@@ -1,1 +${c},${d} @@\n`).join("");
        const ranges = parseHunkRanges(diff);
        return ranges.length === hunks.length && ranges.every((r) => r.end >= r.start);
      }),
    );
  });
});

describe("parseNameStatus", () => {
  it("pairs status and path tokens, including unusual names", () => {
    expect(parseNameStatus("A\0src/a b.ts\0M\0src/é.ts\0")).toEqual([
      { status: "A", path: "src/a b.ts" },
      { status: "M", path: "src/é.ts" },
    ]);
    expect(parseNameStatus("")).toEqual([]);
  });
});

describe("readStagedSnapshot on a temporary repository", () => {
  let repo = "";
  beforeEach(async () => {
    repo = await makeRepo("necro-stage-");
    await commitFiles(repo, { "src/a.ts": "line1\nline2\nline3\nline4\n", "src/a.test.ts": "// t\n" }, "2020-01-01T00:00:00Z");
  });
  afterEach(async () => {
    await removeDir(repo);
  });

  it("reads index content, not the working tree, and the staged diff ranges", async () => {
    await writeFile(join(repo, "src/a.ts"), "line1\nCHANGED\nline3\nline4\n");
    git(repo, ["add", "src/a.ts"]);
    await writeFile(join(repo, "src/a.ts"), "unstaged garbage\n");
    const snapshot = await readStagedSnapshot(repo, policy);
    expect(snapshot.candidates).toEqual([{ path: "src/a.ts", content: "line1\nCHANGED\nline3\nline4\n", touched: [{ start: 2, end: 2 }] }]);
    expect(snapshot.supportTexts.get("src/a.test.ts")).toBe("// t\n");
    expect(snapshot.indexedPaths).toEqual(["src/a.test.ts", "src/a.ts"]);
  });

  it("treats an added file as wholly touched and lists staged-only support files", async () => {
    await writeFile(join(repo, "src/b.ts"), "export const b = 1;\n");
    await writeFile(join(repo, "src/b.test.ts"), "// b\n");
    git(repo, ["add", "."]);
    const snapshot = await readStagedSnapshot(repo, policy);
    expect(snapshot.candidates.map((c) => [c.path, c.touched])).toEqual([["src/b.ts", WHOLE_FILE]]);
    expect(snapshot.supportTexts.has("src/b.test.ts")).toBe(true);
  });

  it("ignores deleted files, unstaged changes and files the policy rejects", async () => {
    await rm(join(repo, "src/a.ts"));
    git(repo, ["rm", "-q", "--cached", "src/a.ts"]);
    await writeFile(join(repo, "notes.md"), "# n\n");
    git(repo, ["add", "notes.md"]);
    await writeFile(join(repo, "src/a.test.ts"), "// unstaged\n");
    const snapshot = await readStagedSnapshot(repo, policy);
    expect(snapshot.candidates).toEqual([]);
  });

  it("reports a rename as a fully touched new path", async () => {
    await rename(join(repo, "src/a.ts"), join(repo, "src/renamed.ts"));
    git(repo, ["add", "-A"]);
    const snapshot = await readStagedSnapshot(repo, policy);
    expect(snapshot.candidates.map((c) => [c.path, c.touched])).toEqual([["src/renamed.ts", WHOLE_FILE]]);
  });

  it("handles names with spaces and accents", async () => {
    await mkdir(join(repo, "src/dossier é"), { recursive: true });
    await writeFile(join(repo, "src/dossier é/mon fichier.ts"), "export const x = 1;\n");
    git(repo, ["add", "."]);
    const snapshot = await readStagedSnapshot(repo, policy);
    expect(snapshot.candidates.map((c) => c.path)).toEqual(["src/dossier é/mon fichier.ts"]);
  });

  it("works from a sub-directory and on the very first commit", async () => {
    const fresh = await makeRepo("necro-first-");
    try {
      await mkdir(join(fresh, "src"), { recursive: true });
      await writeFile(join(fresh, "src/first.ts"), "export const f = 1;\n");
      git(fresh, ["add", "."]);
      const snapshot = await readStagedSnapshot(join(fresh, "src"), policy);
      expect(snapshot.candidates.map((c) => c.path)).toEqual(["src/first.ts"]);
    } finally {
      await removeDir(fresh);
    }
  });

  it("sorts several candidates by path", async () => {
    for (const name of ["src/z.ts", "src/b.ts", "src/m.ts"]) await writeFile(join(repo, name), "export const v = 1;\n");
    git(repo, ["add", "."]);
    const snapshot = await readStagedSnapshot(repo, policy);
    expect(snapshot.candidates.map((c) => c.path)).toEqual(["src/b.ts", "src/m.ts", "src/z.ts"]);
  });

  it("returns an empty snapshot when nothing is staged", async () => {
    expect(await readStagedSnapshot(repo, policy)).toMatchObject({ candidates: [] });
  });

  it("fails clearly outside a Git repository", async () => {
    const plain = await makeRepo("necro-nogit-");
    await removeDir(join(plain, ".git"));
    try {
      await expect(readStagedSnapshot(plain, policy)).rejects.toBeInstanceOf(StagedSnapshotError);
    } finally {
      await removeDir(plain);
    }
  });
});
