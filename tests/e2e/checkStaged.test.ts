import { execFileSync, spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { commitFiles, git, makeRepo, removeDir } from "../helpers/gitRepo.js";

const PROJECT = resolve(".");
const CLI = join(PROJECT, "dist/cli/index.js");
const HOOK = join(PROJECT, "scripts/gateHook.ts");
const RISKY = `export function risky(a: number): number {\n${"  if (a) a++;\n".repeat(6)}  return a;\n}\n`;

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const necro = (cwd: string, ...args: string[]): Run => {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

const hook = (payload: unknown): Run => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", HOOK], {
    cwd: PROJECT,
    input: JSON.stringify(payload),
    encoding: "utf8",
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

describe("necro check-staged (compiled CLI, real repositories)", () => {
  let repo = "";
  beforeAll(() => {
    execFileSync(process.execPath, [join(PROJECT, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.build.json"], { cwd: PROJECT });
  }, 120_000);
  beforeEach(async () => {
    if (repo !== "") await removeDir(repo);
    repo = await makeRepo("necro-gate-e2e-");
    await commitFiles(repo, { "README.md": "# r\n" }, "2020-01-01T00:00:00Z");
  });
  afterAll(async () => {
    await removeDir(repo);
  });

  it("exit 0 with an OK line on stdout when nothing is staged", () => {
    const run = necro(repo, "check-staged");
    expect(run).toEqual({ status: 0, stdout: "necro check-staged: OK (0 files checked)\n", stderr: "" });
  });

  it("exit 1 with the report on stderr for an untested complex function", async () => {
    await writeFile(join(repo, "risky.ts"), RISKY);
    git(repo, ["add", "risky.ts"]);
    const run = necro(repo, "check-staged");
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("[NO_MIRROR_TEST] risky (lines 1-9, CC 7)");
  });

  it("exit 0 once the mirror test is staged, and judges the index not the working tree", async () => {
    await writeFile(join(repo, "risky.ts"), RISKY);
    await writeFile(join(repo, "risky.test.ts"), "import { risky } from './risky.js';\nrisky(1);\n");
    git(repo, ["add", "."]);
    await writeFile(join(repo, "risky.test.ts"), "// emptied but not staged\n");
    expect(necro(repo, "check-staged", ".").status).toBe(0);
  });

  it("fails closed with GATE_ERROR outside a Git repository", async () => {
    const plain = await makeRepo("necro-gate-plain-");
    await removeDir(join(plain, ".git"));
    try {
      const run = necro(plain, "check-staged");
      expect(run.status).toBe(1);
      expect(run.stderr).toMatch(/^necro: GATE_ERROR: Not a Git repository/);
    } finally {
      await removeDir(plain);
    }
  });

  it("exit 2 for usage errors", () => {
    expect(necro(repo, "check-staged", "--bogus").status).toBe(2);
    expect(necro(repo, "unknown").status).toBe(2);
  });

  it("hook adapter: lets non-commit shell calls through and blocks a violating commit", async () => {
    await writeFile(join(repo, "risky.ts"), RISKY);
    git(repo, ["add", "risky.ts"]);
    const base = { hook_event_name: "PreToolUse", cwd: repo, tool_name: "execute_pwsh" };
    expect(hook({ ...base, tool_input: { command: "git status" } })).toMatchObject({ status: 0, stdout: "", stderr: "" });
    const blocked = hook({ ...base, tool_input: { command: "git commit -m 'feat: risky'" } });
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toContain("[NO_MIRROR_TEST] risky");
    expect(git(repo, ["log", "--oneline"]).trim().split("\n")).toHaveLength(1);
  }, 60_000);

  it("hook adapter: forwards exit 0 for a compliant commit", async () => {
    await writeFile(join(repo, "calm.ts"), "export const calm = 1;\n");
    git(repo, ["add", "calm.ts"]);
    const run = hook({ hook_event_name: "PreToolUse", cwd: PROJECT, tool_name: "execute_pwsh", tool_input: { command: "git commit -m x", cwd: repo } });
    expect(run).toMatchObject({ status: 0, stdout: "necro check-staged: OK (1 file checked)\n" });
  }, 60_000);
});
