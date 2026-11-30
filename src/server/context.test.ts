import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computeFileHaunt } from "../engine/hauntScore.js";
import { buildState } from "../engine/stateExporter.js";
import { removeDir } from "../../tests/helpers/gitRepo.js";
import { OperationLock, loadState } from "./context.js";
import { HttpError } from "./http.js";

const AS_OF = 1_800_000_000;
const validState = buildState("repo", AS_OF, [
  computeFileHaunt({ path: "a.ts", lines: 10, functionCount: 1, maxCC: 6, avgCC: 6 }, undefined, false, AS_OF),
]);

describe("loadState", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "necro-ctx-"));
  });
  afterAll(async () => {
    await removeDir(dir);
  });

  it("returns null when the state file does not exist", async () => {
    expect(await loadState(join(dir, "absent.json"))).toBeNull();
  });

  it("returns the parsed state when it satisfies the contract", async () => {
    const file = join(dir, "valid.json");
    await writeFile(file, JSON.stringify(validState));
    expect(await loadState(file)).toEqual(validState);
  });

  it.each([
    ["malformed JSON", "{ not json"],
    ["empty file", ""],
    ["valid JSON with the wrong shape", JSON.stringify({ schemaVersion: "1.0.0" })],
    ["tampered score", JSON.stringify({ ...validState, totalScore: (validState.totalScore + 1) % 101 })],
  ])("throws HttpError 500 INTERNAL_ERROR for %s", async (_name, content) => {
    const file = join(dir, "corrupt.json");
    await writeFile(file, content);
    const error: unknown = await loadState(file).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 500, code: "INTERNAL_ERROR" });
  });

  it("rethrows unexpected file-system errors unchanged", async () => {
    const folder = join(dir, "a-directory");
    await mkdir(folder);
    const error: unknown = await loadState(folder).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ code: expect.stringMatching(/^E/) as unknown });
  });
});

describe("OperationLock", () => {
  it("returns the task result and allows the next task afterwards", async () => {
    const lock = new OperationLock();
    await expect(lock.run("X", () => Promise.resolve(42))).resolves.toBe(42);
    await expect(lock.run("X", () => Promise.resolve("again"))).resolves.toBe("again");
  });

  it("refuses an overlapping task with the given 409 code", async () => {
    const lock = new OperationLock();
    let release: () => void = () => undefined;
    const pending = lock.run("SCAN_CONFLICT", () => new Promise<void>((resolve) => (release = resolve)));
    await expect(lock.run("SCAN_CONFLICT", () => Promise.resolve())).rejects.toMatchObject({ status: 409, code: "SCAN_CONFLICT" });
    release();
    await pending;
  });
});
