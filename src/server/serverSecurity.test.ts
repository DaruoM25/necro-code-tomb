import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commitFiles, makeRepo, removeDir } from "../../tests/helpers/gitRepo.js";
import { http, postJson } from "../../tests/helpers/httpClient.js";
import { expectError } from "../../tests/helpers/openapi.js";
import { MAX_BODY_BYTES } from "./http.js";
import { startServer, type RunningServer } from "./server.js";

describe("RPC server: network and request hardening", () => {
  let repo = "";
  let running: RunningServer;
  const failures: unknown[] = [];

  beforeAll(async () => {
    repo = await makeRepo("necro-sec-");
    await commitFiles(repo, { "src/a.ts": "export const a = 1;\n" }, "2020-01-01T00:00:00Z");
    running = await startServer({ repoRoot: repo, port: 0, onError: (e) => failures.push(e) });
  });
  afterAll(async () => {
    await running.close();
    await removeDir(repo);
    expect(failures).toEqual([]);
  });

  it("listens on the IPv4 loopback interface only", () => {
    const address = running.server.address() as AddressInfo;
    expect(address.address).toBe("127.0.0.1");
    expect(address.family).toBe("IPv4");
  });

  it("refuses to start twice on the same port (exclusive listen)", async () => {
    await expect(startServer({ repoRoot: repo, port: running.port })).rejects.toMatchObject({ code: "EADDRINUSE" });
  });

  it.each(["evil.example", "evil.example:3030", "127.0.0.1.evil.example"])("403 for Host %s (DNS rebinding)", async (host) => {
    const res = await http(running.port, "/state", { headers: { Host: host } });
    expect(res.status).toBe(403);
    expectError(res.json, "FORBIDDEN_HOST");
  });

  it.each(["localhost:3030", "127.0.0.1:3030", "[::1]:3030"])("accepts Host %s", async (host) => {
    const res = await http(running.port, "/state", { headers: { Host: host } });
    expect(res.status).toBe(404); // reaches the route: no scan yet
  });

  it.each(["https://evil.example", "http://localhost.evil.example", "null", "not a url"])(
    "403 for Origin %s, and the action is not executed",
    async (origin) => {
      const res = await postJson(running.port, "/scan", {}, { Origin: origin });
      expect(res.status).toBe(403);
      expectError(res.json, "FORBIDDEN_ORIGIN");
      expect(res.headers["access-control-allow-origin"]).toBeUndefined();
      await expect(access(join(repo, "public", "necro-state.json"))).rejects.toThrow();
    },
  );

  it("sends CORS headers to a local frontend origin", async () => {
    const res = await http(running.port, "/state", { headers: { Origin: "http://localhost:5173" } });
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(res.headers["vary"]).toBe("Origin");
  });

  it("answers the CORS preflight with 204", async () => {
    const res = await http(running.port, "/exorcise", {
      method: "OPTIONS",
      headers: { Origin: "http://127.0.0.1:5173", "Access-Control-Request-Method": "POST" },
    });
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-methods"]).toBe("GET, POST, OPTIONS");
    expect(res.headers["allow"]).toBe("POST, OPTIONS");
  });

  it.each(["/api/exorcisms/run", "/api/audit", "/api/projects/remove"])("answers the CORS preflight of %s with 204 and readable CORS headers", async (path) => {
    const res = await http(running.port, path, {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:5173", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
    });
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(res.headers["access-control-allow-methods"]).toBe("GET, POST, OPTIONS");
    expect(res.headers["access-control-allow-headers"]).toBe("Content-Type");
    expect(res.headers["allow"]).toBe("POST, OPTIONS");
  });

  it("a preflight on an unknown path succeeds, so the browser can read the real 404 (outdated daemon)", async () => {
    const preflight = await http(running.port, "/api/future", { method: "OPTIONS", headers: { Origin: "http://127.0.0.1:5173", "Access-Control-Request-Method": "POST" } });
    expect([preflight.status, preflight.headers["allow"], preflight.headers["access-control-allow-origin"]]).toEqual([204, "OPTIONS", "http://127.0.0.1:5173"]);
    const real = await http(running.port, "/api/future", { method: "POST", headers: { Origin: "http://127.0.0.1:5173" } });
    expect(real.status).toBe(404);
    expect(real.headers["access-control-allow-origin"]).toBe("http://127.0.0.1:5173");
    expectError(real.json, "ROUTE_NOT_FOUND");
    const foreign = await http(running.port, "/api/future", { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    expect([foreign.status, foreign.headers["access-control-allow-origin"]]).toEqual([403, undefined]);
  });

  it("404 ROUTE_NOT_FOUND for unknown paths, 405 for wrong methods", async () => {
    const unknown = await http(running.port, "/admin");
    expect(unknown.status).toBe(404);
    expectError(unknown.json, "ROUTE_NOT_FOUND");
    for (const [method, path] of [["DELETE", "/state"], ["GET", "/scan"], ["PUT", "/exorcise"]] as const) {
      const res = await http(running.port, path, { method });
      expect(res.status).toBe(405);
      expectError(res.json, "METHOD_NOT_ALLOWED");
    }
  });

  it("ignores the query string when routing", async () => {
    expect((await http(running.port, "/state?x=1")).status).toBe(404);
  });

  it("400 when the body exceeds the size limit", async () => {
    const body = JSON.stringify({ filePath: "a".repeat(MAX_BODY_BYTES) });
    const res = await http(running.port, "/exorcise", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    expect(res.status).toBe(400);
    expectError(res.json, "INVALID_REQUEST");
  });

  it("marks every response non-cacheable and non-sniffable", async () => {
    const res = await http(running.port, "/state");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
  });
});

describe("RPC server: failure modes", () => {
  let repo = "";
  const failures: unknown[] = [];
  beforeAll(async () => {
    repo = await makeRepo("necro-fail-");
  });
  afterAll(async () => {
    await removeDir(repo);
  });

  it("POST /scan -> 409 SCAN_CONFLICT on a repository without commit, 200 once asOf is given", async () => {
    const running = await startServer({ repoRoot: repo, port: 0 });
    try {
      const refused = await http(running.port, "/scan", { method: "POST" });
      expect(refused.status).toBe(409);
      expectError(refused.json, "SCAN_CONFLICT");
      expect((await postJson(running.port, "/scan", { asOf: "2021-01-01T00:00:00Z" })).status).toBe(200);
    } finally {
      await running.close();
    }
  });

  it("POST /scan -> 500 (generic) when the directory is not a Git repository", async () => {
    const plain = await makeRepo("necro-plain-");
    await removeDir(join(plain, ".git"));
    const errors: unknown[] = [];
    const running = await startServer({ repoRoot: plain, port: 0, onError: (e) => errors.push(e) });
    try {
      const res = await http(running.port, "/scan", { method: "POST" });
      expect(res.status).toBe(500);
      expectError(res.json, "INTERNAL_ERROR");
      expect(res.text).not.toContain(plain);
      expect(errors).toHaveLength(1);
    } finally {
      await running.close();
      await removeDir(plain);
    }
  });

  it("GET /state -> 500 INTERNAL_ERROR on a corrupted state, without leaking details", async () => {
    await mkdir(join(repo, "public"), { recursive: true });
    await writeFile(join(repo, "public", "necro-state.json"), "{ not json");
    const running = await startServer({ repoRoot: repo, port: 0 });
    try {
      const res = await http(running.port, "/state");
      expect(res.status).toBe(500);
      expectError(res.json, "INTERNAL_ERROR");
      expect(res.text).not.toContain(repo);
    } finally {
      await running.close();
    }
  });

  it("an unexpected failure returns a generic 500 and is reported to onError", async () => {
    // The state "file" is a directory: reading it fails with EISDIR, not ENOENT.
    await mkdir(join(repo, "stateDir"), { recursive: true });
    const running = await startServer({ repoRoot: repo, stateFile: "stateDir", port: 0, onError: (e) => failures.push(e) });
    try {
      const res = await http(running.port, "/state");
      expect(res.status).toBe(500);
      expectError(res.json, "INTERNAL_ERROR");
      expect(res.text).not.toContain("EISDIR");
      expect(failures).toHaveLength(1);
    } finally {
      await running.close();
    }
  });
});
