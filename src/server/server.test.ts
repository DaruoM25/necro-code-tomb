import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commitFiles, git, makeRepo, removeDir } from "../../tests/helpers/gitRepo.js";
import { http, postJson } from "../../tests/helpers/httpClient.js";
import { expectConforms, expectError } from "../../tests/helpers/openapi.js";
import { startServer, type RunningServer } from "./server.js";

const BRANCHY = `export function f(a) {
  ${Array.from({ length: 8 }, (_, i) => `if (a === ${i}) return ${i};`).join("\n  ")}
  return -1;
}
`;

describe("RPC server: /state, /scan and /exorcise (200, 201, 400, 404, 409)", () => {
  let repo = "";
  let running: RunningServer;
  const failures: unknown[] = [];
  const stateFile = (): string => join(repo, "public", "necro-state.json");

  beforeAll(async () => {
    repo = await makeRepo("necro-srv-");
    await commitFiles(
      repo,
      { "src/legacy.ts": BRANCHY, "src/ok.ts": "export const ok = 1;\n", "tests/ok.test.ts": "// mirror\n" },
      "2020-01-01T00:00:00Z",
    );
    running = await startServer({ repoRoot: repo, port: 0, onError: (e) => failures.push(e) });
  });
  afterAll(async () => {
    await running.close();
    await removeDir(repo);
    expect(failures).toEqual([]);
  });

  it("GET /state -> 404 before any scan", async () => {
    const res = await http(running.port, "/state");
    expect(res.status).toBe(404);
    expectError(res.json, "STATE_NOT_FOUND");
  });

  it("POST /exorcise -> 404 when no state exists yet", async () => {
    const res = await postJson(running.port, "/exorcise", { filePath: "src/legacy.ts" });
    expect(res.status).toBe(404);
    expectError(res.json, "FILE_NOT_FOUND");
  });

  it("POST /scan -> 200 with a state that conforms to the contract and is persisted", async () => {
    const res = await http(running.port, "/scan", { method: "POST" });
    expect(res.status).toBe(200);
    expectConforms("NecroState", res.json);
    expect(JSON.parse(await readFile(stateFile(), "utf8"))).toEqual(res.json);
  });

  it("GET /state -> 200 returns exactly the persisted state", async () => {
    const res = await http(running.port, "/state");
    expect(res.status).toBe(200);
    expectConforms("NecroState", res.json);
    expect(res.json).toMatchObject({ summary: { fileCount: 2 } });
  });

  it("successful 200 responses carry CORS headers for the local dashboard origin", async () => {
    const origin = { Origin: "http://127.0.0.1:5173" };
    const state = await http(running.port, "/state", { headers: origin });
    const scan = await postJson(running.port, "/scan", {}, origin);
    for (const res of [state, scan]) {
      expect(res.status).toBe(200);
      expect(res.headers["access-control-allow-origin"]).toBe("http://127.0.0.1:5173");
      expect(res.headers["vary"]).toBe("Origin");
    }
    expect((await http(running.port, "/state")).headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("POST /scan honours asOf", async () => {
    const res = await postJson(running.port, "/scan", { asOf: "2021-01-01T00:00:00Z" });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ asOf: "2021-01-01T00:00:00.000Z" });
  });

  it.each([
    ["asOf is not a date", JSON.stringify({ asOf: "yesterday" }), "application/json"],
    ["asOf is not a string", JSON.stringify({ asOf: 1_600_000_000 }), "application/json"],
    ["unknown property", JSON.stringify({ asOf: "2021-01-01T00:00:00Z", extra: true }), "application/json"],
    ["body is an array", "[]", "application/json"],
    ["malformed JSON", "{oops", "application/json"],
    ["wrong content type", "{}", "text/plain"],
  ])("POST /scan -> 400 when %s", async (_name, body, contentType) => {
    const res = await http(running.port, "/scan", { method: "POST", headers: { "Content-Type": contentType }, body });
    expect(res.status).toBe(400);
    expectError(res.json, "INVALID_REQUEST");
  });

  it.each([
    ["missing filePath", {}],
    ["non-string filePath", { filePath: 5 }],
    ["empty filePath", { filePath: "" }],
    ["absolute POSIX path", { filePath: "/etc/passwd" }],
    ["Windows drive path", { filePath: "C:/Windows/system.ini" }],
    ["parent traversal", { filePath: "../secret.ts" }],
    ["embedded traversal", { filePath: "src/../../secret.ts" }],
    ["too long", { filePath: "a".repeat(1025) }],
    ["unknown property", { filePath: "src/legacy.ts", branch: "main" }],
  ])("POST /exorcise -> 400 for %s", async (_name, body) => {
    const res = await postJson(running.port, "/exorcise", body);
    expect(res.status).toBe(400);
    expectError(res.json, "INVALID_REQUEST");
  });

  it("POST /exorcise -> 400 without body", async () => {
    const res = await http(running.port, "/exorcise", { method: "POST" });
    expect(res.status).toBe(400);
    expectError(res.json, "INVALID_REQUEST");
  });

  it("POST /exorcise -> 404 for a file that is not in the state", async () => {
    const res = await postJson(running.port, "/exorcise", { filePath: "src/missing.ts" });
    expect(res.status).toBe(404);
    expectError(res.json, "FILE_NOT_FOUND");
  });

  it("POST /exorcise -> 409 DIRTY_WORKING_TREE, and creates no branch", async () => {
    await writeFile(join(repo, "notes.txt"), "uncommitted\n");
    const res = await postJson(running.port, "/exorcise", { filePath: "src/legacy.ts" });
    expect(res.status).toBe(409);
    expectError(res.json, "DIRTY_WORKING_TREE");
    expect(git(repo, ["branch", "--list", "exorcism/*"]).trim()).toBe("");
    await removeDir(join(repo, "notes.txt"));
  });

  it("POST /exorcise -> 201: branch created and checked out, spec workspace prepared", async () => {
    const res = await postJson(running.port, "/exorcise", { filePath: "src/legacy.ts" }, { Origin: "http://127.0.0.1:5173" });
    expect(res.status).toBe(201);
    expect(res.headers["access-control-allow-origin"]).toBe("http://127.0.0.1:5173");
    expectConforms("ExorciseResult", res.json);
    expect(res.json).toEqual({
      filePath: "src/legacy.ts",
      branch: "exorcism/src-legacy-ts",
      specDir: ".kiro/specs/src-legacy-ts",
    });
    expect(git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).trim()).toBe("exorcism/src-legacy-ts");
    const target: unknown = JSON.parse(await readFile(join(repo, ".kiro/specs/src-legacy-ts/target.json"), "utf8"));
    expect(target).toMatchObject({ filePath: "src/legacy.ts", hasTest: false, maxCC: 9 });
    const spec = await readFile(join(repo, ".kiro/specs/src-legacy-ts/requirements.md"), "utf8");
    expect(spec.split("\n")[0]).toBe("# Requirements Specification: src-legacy-ts");
    expect(spec).toContain("- File: `src/legacy.ts`");
    expect(spec).toContain("- Max Cyclomatic Complexity (maxCC): `9`");
    expect(spec).toContain("WHEN an operation is invoked on `legacy.ts` THEN the system SHALL preserve transactional atomicity.");
  });

  it("POST /exorcise -> 409 BRANCH_CONFLICT when the branch already exists", async () => {
    const res = await postJson(running.port, "/exorcise", { filePath: "src/legacy.ts" });
    expect(res.status).toBe(409);
    expectError(res.json, "BRANCH_CONFLICT");
  });

  it("our own outputs (state file, .kiro/specs) never make the tree dirty", async () => {
    await access(stateFile());
    const res = await postJson(running.port, "/exorcise", { filePath: "src/ok.ts" });
    expect(res.status).toBe(201);
  });
});
