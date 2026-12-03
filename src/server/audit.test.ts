import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commitFiles, makeRepo, removeDir } from "../../tests/helpers/gitRepo.js";
import { postJson } from "../../tests/helpers/httpClient.js";
import { expectConforms, expectError } from "../../tests/helpers/openapi.js";
import { classifySource } from "./audit.js";
import { HttpError } from "./http.js";
import { startServer, type RunningServer } from "./server.js";

const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
    return undefined;
  } catch (error) {
    return error instanceof HttpError ? error.code : "OTHER";
  }
};

describe("classifySource", () => {
  it("recognises Git URLs and local paths", () => {
    for (const url of ["https://github.com/a/b.git", "http://host/x", "ssh://git@host/x.git", "git://host/x", "git@github.com:a/b.git"]) {
      expect(classifySource(`  ${url} `)).toEqual({ kind: "git", url });
    }
    expect(classifySource("C:\\code\\proj")).toEqual({ kind: "local", path: "C:\\code\\proj" });
    expect(classifySource("../sibling")).toEqual({ kind: "local", path: "../sibling" });
  });

  it("refuses transports that can run commands, option injection and other schemes", () => {
    for (const bad of ["ext::sh -c touch% /tmp/pwned", "file::/etc", "--upload-pack=evil", "ftp://host/x", "", "   ", "x".repeat(2049)]) {
      expect(code(() => classifySource(bad)), bad).toBe("INVALID_SOURCE");
    }
  });
});

describe("POST /api/audit", () => {
  let root = "";
  let project = "";
  let running: RunningServer;
  const failures: unknown[] = [];

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "necro-audit-root-"));
    await mkdir(join(root, "audited-repos", "squatter"), { recursive: true });
    project = await makeRepo("necro-audit-target-");
    await commitFiles(project, { "src/a.ts": "export const a = (x: number) => (x > 1 ? 1 : 2);\n" }, "2020-01-01T00:00:00Z");
    running = await startServer({ repoRoot: root, auditRoot: root, port: 0, onError: (e) => failures.push(e) });
  });
  afterAll(async () => {
    await running.close();
    await removeDir(root);
    await removeDir(project);
    expect(failures).toEqual([]);
  });

  it("201: audits a local repository and inters it in the registry", async () => {
    const res = await postJson(running.port, "/api/audit", { source: project });
    expect(res.status).toBe(201);
    expectConforms("AuditResult", res.json);
    expect(res.json).toMatchObject({ project: { file: expect.stringMatching(/^data\/projects\/necro-audit-target-.+\.necro-state\.json$/) as unknown, files: 1 } });
    const registry: unknown = JSON.parse(await readFile(join(root, "public", "data", "projects.json"), "utf8"));
    expect(Array.isArray(registry) && registry.length).toBe(1);
  });

  it("400 for an invalid body or a forbidden transport", async () => {
    expectError((await postJson(running.port, "/api/audit", { source: 42 })).json, "INVALID_REQUEST");
    expectError((await postJson(running.port, "/api/audit", { source: "x", extra: 1 })).json, "INVALID_REQUEST");
    const res = await postJson(running.port, "/api/audit", { source: "ext::sh -c id" });
    expect(res.status).toBe(400);
    expectError(res.json, "INVALID_SOURCE");
  });

  it("404 for a missing folder, 400 for a folder outside Git", async () => {
    const missing = await postJson(running.port, "/api/audit", { source: join(root, "nowhere") });
    expect(missing.status).toBe(404);
    expectError(missing.json, "SOURCE_NOT_FOUND");
    const outside = await mkdtemp(join(tmpdir(), "necro-no-git-"));
    const plain = await postJson(running.port, "/api/audit", { source: outside });
    await removeDir(outside);
    expect(plain.status).toBe(400);
    expectError(plain.json, "INVALID_SOURCE");
  });

  it("409 when the clone folder is taken, 502 when git cannot reach the repository", async () => {
    const taken = await postJson(running.port, "/api/audit", { source: "https://127.0.0.1:1/owner/squatter.git" });
    expect(taken.status).toBe(409);
    expectError(taken.json, "CLONE_CONFLICT");
    const unreachable = await postJson(running.port, "/api/audit", { source: "https://127.0.0.1:1/owner/ghost.git" });
    expect(unreachable.status).toBe(502);
    expectError(unreachable.json, "CLONE_FAILED");
  });
});
