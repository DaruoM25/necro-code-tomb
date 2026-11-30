import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CSP,
  isLocalHostHeader,
  resolveRequestPath,
  startDashboardServer,
  type DashboardServer,
} from "../../scripts/serveDashboard.js";
import { http } from "../helpers/httpClient.js";

describe("resolveRequestPath", () => {
  const root = join(tmpdir(), "ui-root");
  it.each([
    ["/", join(root, "index.html")],
    ["/js/app.js?v=1#x", join(root, "js", "app.js")],
    ["/dossier%20%C3%A9/a.css", join(root, "dossier é", "a.css")],
  ])("maps %s inside the root", (url, expected) => {
    expect(resolveRequestPath(root, url)).toBe(expected);
  });

  it.each(["/../secret.txt", "/js/../../secret.txt", "/%2e%2e/secret.txt", "/.env", "/.git/config", "/a%00.js", "/a%5c..%5csecret", "/%E0%A4%A"])(
    "refuses %s",
    (url) => {
      expect(resolveRequestPath(root, url)).toBeNull();
    },
  );
});

describe("isLocalHostHeader", () => {
  it.each([["127.0.0.1:5173", true], ["localhost", true], ["[::1]:5173", true], ["evil.example", false], ["", false], [undefined, false], ["bad host", false]])(
    "%j -> %s",
    (host, expected) => {
      expect(isLocalHostHeader(host)).toBe(expected);
    },
  );
});

describe("startDashboardServer (real HTTP)", () => {
  let root = "";
  let outside = "";
  let running: DashboardServer;
  let symlinkCreated = false;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "necro-ui-"));
    outside = await mkdtemp(join(tmpdir(), "necro-ui-outside-"));
    await mkdir(join(root, "js"));
    await mkdir(join(root, "empty-dir"));
    await writeFile(join(root, "index.html"), "<!doctype html><title>tomb</title>");
    await writeFile(join(root, "js", "app.js"), "export {};\n");
    await writeFile(join(root, "style.css"), "body{}\n");
    await writeFile(join(root, "necro-state.json"), "{}\n");
    await writeFile(join(root, "notes.txt"), "not a served type\n");
    await writeFile(join(outside, "secret.html"), "secret");
    try {
      await symlink(join(outside, "secret.html"), join(root, "escape.html"), "file");
      symlinkCreated = true;
    } catch {
      symlinkCreated = false; // Windows without symlink privilege
    }
    running = await startDashboardServer({ root, port: 0 });
  });
  afterAll(async () => {
    await running.close();
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it("listens on the IPv4 loopback interface only", () => {
    expect((running.server.address() as AddressInfo).address).toBe("127.0.0.1");
  });

  it.each([
    ["/", "text/html; charset=utf-8", "<!doctype html><title>tomb</title>"],
    ["/js/app.js", "text/javascript; charset=utf-8", "export {};\n"],
    ["/style.css", "text/css; charset=utf-8", "body{}\n"],
    ["/necro-state.json", "application/json; charset=utf-8", "{}\n"],
  ])("GET %s -> 200 with the right MIME type", async (path, type, body) => {
    const res = await http(running.port, path);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe(type);
    expect(res.text).toBe(body);
  });

  it("sends security headers on every response", async () => {
    for (const path of ["/", "/missing.js"]) {
      const res = await http(running.port, path);
      expect(res.headers).toMatchObject({
        "content-security-policy": CSP,
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
      });
    }
  });

  it("HEAD returns headers without a body", async () => {
    const res = await http(running.port, "/js/app.js", { method: "HEAD" });
    expect([res.status, res.text, res.headers["content-length"]]).toEqual([200, "", "11"]);
  });

  it.each(["/missing.js", "/js", "/empty-dir", "/notes.txt", "/.env", "/%2e%2e/package.json"])("GET %s -> 404", async (path) => {
    expect((await http(running.port, path)).status).toBe(404);
  });

  it("refuses to follow a symbolic link out of the root", async (context) => {
    if (!symlinkCreated) context.skip();
    expect((await http(running.port, "/escape.html")).status).toBe(404);
  });

  it.each(["POST", "PUT", "DELETE"])("%s -> 405 with an Allow header", async (method) => {
    const res = await http(running.port, "/", { method });
    expect(res.status).toBe(405);
    expect(res.headers["allow"]).toBe("GET, HEAD");
  });

  it("403 for a non-local Host header (DNS rebinding)", async () => {
    expect((await http(running.port, "/", { headers: { Host: "evil.example" } })).status).toBe(403);
  });

  it("refuses to start twice on the same port", async () => {
    await expect(startDashboardServer({ root, port: running.port })).rejects.toMatchObject({ code: "EADDRINUSE" });
  });
});
