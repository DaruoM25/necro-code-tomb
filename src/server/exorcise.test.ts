import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computeFileHaunt } from "../engine/hauntScore.js";
import { buildState, writeState } from "../engine/stateExporter.js";
import { commitFiles, git, makeRepo, removeDir } from "../../tests/helpers/gitRepo.js";
import { OperationLock, type AppContext } from "./context.js";
import { exorcise, isWorkingTreeClean } from "./exorcise.js";

const AS_OF = 1_800_000_000;
const stateWith = (path: string) =>
  buildState("repo", AS_OF, [
    computeFileHaunt({ path, lines: 10, functionCount: 1, maxCC: 4, avgCC: 4 }, undefined, false, AS_OF),
  ]);

describe("exorcise (direct, without HTTP)", () => {
  let repo = "";
  let ctx: AppContext;

  beforeAll(async () => {
    repo = await makeRepo("necro-exo-");
    ctx = { repoRoot: repo, stateFile: join(repo, "public", "necro-state.json"), lock: new OperationLock() };
    await writeState(ctx.stateFile, stateWith("src/a.ts"));
  });
  afterAll(async () => {
    await removeDir(repo);
  });

  it("409 NO_COMMIT on a repository without any commit", async () => {
    await expect(exorcise(ctx, "src/a.ts")).rejects.toMatchObject({ status: 409, code: "NO_COMMIT" });
  });

  it("treats only our own outputs as ignorable when checking cleanliness", async () => {
    await commitFiles(repo, { "src/a.ts": "export const a = 1;\n" }, "2020-01-01T00:00:00Z");
    // public/necro-state.json is untracked but written by NecroSpec itself.
    expect(await isWorkingTreeClean(ctx)).toBe(true);
    await writeFile(join(repo, "stray.txt"), "x");
    expect(await isWorkingTreeClean(ctx)).toBe(false);
    await removeDir(join(repo, "stray.txt"));
  });

  it("rolls back the spec file and leaves the repo untouched when the branch cannot be created", async () => {
    // A plain file named `exorcism` makes any `exorcism/<slug>` ref impossible.
    await writeFile(join(repo, ".git", "refs", "heads", "exorcism"), "0".repeat(40));
    const before = git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
    await expect(exorcise(ctx, "src/a.ts")).rejects.toBeInstanceOf(Error);
    await expect(access(join(repo, ".kiro", "specs", "src-a-ts", "target.json"))).rejects.toThrow();
    await expect(access(join(repo, ".kiro", "specs", "src-a-ts", "requirements.md"))).rejects.toThrow();
    expect(git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).trim()).toBe(before);
    await removeDir(join(repo, ".git", "refs", "heads", "exorcism"));
  });

  it("keeps the working branch history intact on success and never overwrites an existing spec", async () => {
    const head = git(repo, ["rev-parse", "HEAD"]).trim();
    await mkdir(join(repo, ".kiro", "specs", "src-a-ts"), { recursive: true });
    const refined = "# Refined by Kiro\n- WHEN x THEN the system SHALL y.\n";
    await writeFile(join(repo, ".kiro", "specs", "src-a-ts", "requirements.md"), refined);
    const result = await exorcise(ctx, "src/a.ts");
    expect(result.branch).toBe("exorcism/src-a-ts");
    expect(git(repo, ["rev-parse", "HEAD"]).trim()).toBe(head);
    expect(await readFile(join(repo, ".kiro", "specs", "src-a-ts", "requirements.md"), "utf8")).toBe(refined);
    await access(join(repo, ".kiro", "specs", "src-a-ts", "target.json"));
  });
});
