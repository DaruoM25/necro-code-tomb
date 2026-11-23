import { mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scanRepository, ScanError } from "../../src/engine/scan.js";
import { buildState, writeState } from "../../src/engine/stateExporter.js";
import { isNecroState } from "../../src/engine/stateGuard.js";
import { commitFiles, makeRepo, removeDir } from "../helpers/gitRepo.js";

const COMMIT_EPOCH = 1_577_836_800; // 2020-01-01T00:00:00Z
const COMPLEX = `export function f(a) {
  ${Array.from({ length: 20 }, (_, i) => `if (a === ${i}) return ${i};`).join("\n  ")}
  return -1;
}
`;

describe("scanRepository + writeState (end to end, offline)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await makeRepo("necro-e2e-");
    await commitFiles(
      dir,
      {
        "src/tested.ts": "export const t = 1;\n",
        "tests/tested.test.ts": "// mirror\n",
        "src/legacy.js": COMPLEX,
      },
      "2020-01-01T00:00:00Z",
    );
  });
  afterAll(async () => {
    await removeDir(dir);
  });

  it("scores files with the official formula, excluding test files", async () => {
    const asOf = COMMIT_EPOCH + 730 * 86_400;
    const state = await scanRepository(dir, asOf);
    expect(state.files.map((f) => f.path)).toEqual(["src/legacy.js", "src/tested.ts"]);
    // legacy: 0.40*100 + 0.35*100 + 0.25*100 = 100 ; tested (CC 0): 0.40*100 + 0 + 0 = 40
    expect(state.files[0]).toMatchObject({ score: 100, maxCC: 21, hasTest: false, daysInactive: 730 });
    expect(state.files[1]).toMatchObject({ score: 40, hasTest: true });
    expect(isNecroState(state)).toBe(true);
  });

  it("is reproducible and defaults the reference date to HEAD", async () => {
    const first = await scanRepository(dir);
    const second = await scanRepository(dir);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.asOf).toBe("2020-01-01T00:00:00.000Z");
    expect(first.files.every((f) => f.daysInactive === 0)).toBe(true);
  });

  it("writes a schema-valid necro-state.json atomically", async () => {
    const out = join(dir, "public", "necro-state.json");
    await writeState(out, await scanRepository(dir));
    const parsed: unknown = JSON.parse(await readFile(out, "utf8"));
    expect(isNecroState(parsed)).toBe(true);
    expect((await readdir(join(dir, "public"))).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("refuses to write a corrupted state and leaves no file behind", async () => {
    const state = await scanRepository(dir);
    const corrupted = { ...state, totalScore: 101 };
    const out = join(dir, "corrupt", "necro-state.json");
    await mkdir(join(dir, "corrupt"));
    await expect(writeState(out, corrupted)).rejects.toThrow(/schema/);
    expect(await readdir(join(dir, "corrupt"))).toEqual([]);
  });

  it("fails clearly on a repository without commits", async () => {
    const empty = await makeRepo("necro-empty-");
    try {
      await expect(scanRepository(empty)).rejects.toBeInstanceOf(ScanError);
      await expect(scanRepository(empty, COMMIT_EPOCH)).resolves.toMatchObject({ totalScore: 0 });
    } finally {
      await removeDir(empty);
    }
  });
});

describe("buildState", () => {
  it("sorts files by path and derives the summary", () => {
    const state = buildState("repo", COMMIT_EPOCH, []);
    expect(state.summary).toEqual({ fileCount: 0, totalLines: 0, untestedCount: 0, maxScore: 0 });
    expect(state.asOf).toBe("2020-01-01T00:00:00.000Z");
  });
});
