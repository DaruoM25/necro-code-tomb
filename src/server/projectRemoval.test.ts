import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { removeDir } from "../../tests/helpers/gitRepo.js";
import { postJson } from "../../tests/helpers/httpClient.js";
import { expectError } from "../../tests/helpers/openapi.js";
import { buildState } from "../engine/stateExporter.js";
import { INTERNAL_ID, interProject, parseRegistry } from "./projectRegistry.js";
import { startServer, type RunningServer } from "./server.js";

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);

describe("POST /api/projects/remove (disinter an audited project)", () => {
  let root = "";
  let running: RunningServer;
  const failures: unknown[] = [];
  const pub = (): string => join(root, "public");
  const registry = async () => parseRegistry(JSON.parse(await readFile(join(pub(), "data", "projects.json"), "utf8")));

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "necro-remove-"));
    await mkdir(pub(), { recursive: true });
    await writeFile(join(pub(), "necro-state.json"), JSON.stringify(buildState(INTERNAL_ID, 1_700_000_000, [])));
    await interProject(pub(), "chalk", buildState("chalk", 1_700_000_000, []));
    await interProject(pub(), "Ledger-hub-web", buildState("Ledger-hub-web", 1_700_000_000, []));
    running = await startServer({ repoRoot: root, auditRoot: root, port: 0, onError: (e) => failures.push(e) });
  });
  afterAll(async () => {
    await running.close();
    await removeDir(root);
    expect(failures).toEqual([]);
  });

  it("403: the internal sanctum can never be removed, and stays untouched", async () => {
    const res = await postJson(running.port, "/api/projects/remove", { id: INTERNAL_ID }, { Origin: "http://127.0.0.1:5173" });
    expect(res.status).toBe(403);
    expectError(res.json, "SANCTUM_PROTECTED");
    expect(res.json).toMatchObject({ message: "The internal Crypt sanctum cannot be deleted." });
    // Readable by the dashboard: a refused action is not a rejected origin.
    expect(res.headers["access-control-allow-origin"]).toBe("http://127.0.0.1:5173");
    expect((await registry()).map((p) => p.id)).toContain(INTERNAL_ID);
    expect(await exists(join(pub(), "necro-state.json"))).toBe(true);
  });

  it("200: removes an external project's entry and state file, and returns the updated list", async () => {
    const file = join(pub(), "data", "projects", "chalk.necro-state.json");
    expect(await exists(file)).toBe(true);
    const res = await postJson(running.port, "/api/projects/remove", { id: "chalk" });
    expect(res.status).toBe(200);
    const ids = [INTERNAL_ID, "ledger-hub-web"];
    expect(Array.isArray(res.json) && res.json.map((p: { id: string }) => p.id)).toEqual(ids);
    expect((await registry()).map((p) => p.id)).toEqual(ids);
    expect(await exists(file)).toBe(false);
    expect(await exists(join(pub(), "data", "projects", "Ledger-hub-web.necro-state.json"))).toBe(true);
  });

  it("404 for an unknown id, 400 for a malformed one", async () => {
    const missing = await postJson(running.port, "/api/projects/remove", { id: "chalk" });
    expect(missing.status).toBe(404);
    expectError(missing.json, "PROJECT_NOT_FOUND");
    for (const body of [{ id: "../../etc" }, { id: "" }, { id: 7 }, { id: "a", extra: true }, {}]) {
      const res = await postJson(running.port, "/api/projects/remove", body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expectError(res.json, "INVALID_REQUEST");
    }
  });
});
