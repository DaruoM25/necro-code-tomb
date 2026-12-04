import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commitFiles, git, makeRepo, removeDir } from "../../tests/helpers/gitRepo.js";
import { postJson } from "../../tests/helpers/httpClient.js";
import { expectConforms, expectError } from "../../tests/helpers/openapi.js";
import { buildState } from "../engine/stateExporter.js";
import { pathsFileOf } from "./projectPaths.js";
import { INTERNAL_ID, interProject } from "./projectRegistry.js";
import { startServer, type RunningServer } from "./server.js";

const LEGACY = `export function f(a: number) {\n  ${Array.from({ length: 8 }, (_, i) => `if (a === ${i}) return ${i};`).join("\n  ")}\n  return -1;\n}\n`;
const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);
const branchOf = (dir: string): string => git(dir, ["branch", "--show-current"]).trim();

describe("POST /api/exorcisms/run (exorcism inside an audited project's own repository)", () => {
  let root = "";
  let daemonRepo = "";
  let external = "";
  let nested = "";
  let projectId = "";
  let running: RunningServer;
  const failures: unknown[] = [];
  const run = (body: unknown) => postJson(running.port, "/api/exorcisms/run", body);
  const audit = async (source: string): Promise<string> => {
    const res = await postJson(running.port, "/api/audit", { source });
    expect(res.status).toBe(201);
    return (res.json as { project: { id: string } }).project.id;
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "necro-xorc-root-"));
    daemonRepo = await makeRepo("necro-xorc-daemon-");
    await commitFiles(daemonRepo, { "src/own.ts": LEGACY }, "2020-01-01T00:00:00Z");
    external = await makeRepo("necro-xorc-ext-");
    await commitFiles(external, { "src/legacy.ts": LEGACY, "src/ok.ts": "export const ok = 1;\n" }, "2020-01-01T00:00:00Z");
    nested = await makeRepo("necro-xorc-outer-");
    await commitFiles(nested, { "inner/src/x.ts": LEGACY }, "2020-01-01T00:00:00Z");
    running = await startServer({ repoRoot: daemonRepo, auditRoot: root, port: 0, onError: (e) => failures.push(e) });
    projectId = await audit(external);
  });
  afterAll(async () => {
    await running.close();
    for (const dir of [root, daemonRepo, external, nested]) await removeDir(dir);
    expect(failures).toEqual([]);
  });

  it("201: creates the branch and the Kiro spec inside the external project, never in the daemon's repository", async () => {
    const res = await run({ projectId, filePath: "src/legacy.ts" });
    expect(res.status).toBe(201);
    expectConforms("ProjectExorciseResult", res.json);
    expect(res.json).toEqual({ projectId, filePath: "src/legacy.ts", branch: "exorcism/src-legacy-ts", specDir: ".kiro/specs/src-legacy-ts" });
    expect(branchOf(external)).toBe("exorcism/src-legacy-ts");
    const target: unknown = JSON.parse(await readFile(join(external, ".kiro", "specs", "src-legacy-ts", "target.json"), "utf8"));
    expect(target).toMatchObject({ filePath: "src/legacy.ts" });
    expect(await readFile(join(external, ".kiro", "specs", "src-legacy-ts", "requirements.md"), "utf8")).toContain("EARS");
    expect(branchOf(daemonRepo)).not.toMatch(/^exorcism\//);
    expect(await exists(join(daemonRepo, ".kiro"))).toBe(false);
  });

  it("keeps the ritual guards: branch conflict, unknown file, unknown project, invalid body", async () => {
    expectError((await run({ projectId, filePath: "src/legacy.ts" })).json, "BRANCH_CONFLICT");
    const missing = await run({ projectId, filePath: "src/missing.ts" });
    expect(missing.status).toBe(404);
    expectError(missing.json, "FILE_NOT_FOUND");
    const ghost = await run({ projectId: "ghost", filePath: "src/legacy.ts" });
    expect(ghost.status).toBe(404);
    expectError(ghost.json, "PROJECT_NOT_FOUND");
    for (const body of [{ projectId: "../x", filePath: "a.ts" }, { projectId, filePath: "../a.ts" }, { projectId }, { projectId, filePath: "a.ts", extra: 1 }]) {
      expect((await run(body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("409 on a dirty working tree of the project: the user's work is never mixed into the ritual", async () => {
    git(external, ["switch", "-q", "-"]);
    await writeFile(join(external, "wip.ts"), "export const wip = 1;\n");
    const res = await run({ projectId, filePath: "src/ok.ts" });
    expect(res.status).toBe(409);
    expectError(res.json, "DIRTY_WORKING_TREE");
  });

  it("409 for a folder inside another repository, so the enclosing repository never switches branch", async () => {
    const id = await audit(join(nested, "inner"));
    const res = await run({ projectId: id, filePath: "src/x.ts" });
    expect(res.status).toBe(409);
    expectError(res.json, "NOT_REPOSITORY_ROOT");
    expect(branchOf(nested)).not.toMatch(/^exorcism\//);
  });

  it("409 when the project's folder is unknown (interred before folders were recorded)", async () => {
    await interProject(join(root, "public"), "orphan", buildState("orphan", 1_700_000_000, []));
    expectError((await run({ projectId: "orphan", filePath: "a.ts" })).json, "PROJECT_PATH_UNKNOWN");
  });

  it("the internal project still targets the daemon's repository", async () => {
    await mkdir(join(daemonRepo, "public"), { recursive: true });
    expect((await postJson(running.port, "/scan", {})).status).toBe(200);
    const res = await run({ projectId: INTERNAL_ID, filePath: "src/own.ts" });
    expect(res.status).toBe(201);
    expect(branchOf(daemonRepo)).toBe("exorcism/src-own-ts");
  });

  it("disinterring a project forgets its folder", async () => {
    const before: unknown = JSON.parse(await readFile(pathsFileOf(root), "utf8"));
    expect(before).toHaveProperty(projectId);
    expect((await postJson(running.port, "/api/projects/remove", { id: projectId })).status).toBe(200);
    const after: unknown = JSON.parse(await readFile(pathsFileOf(root), "utf8"));
    expect(after).not.toHaveProperty(projectId);
  });
});
