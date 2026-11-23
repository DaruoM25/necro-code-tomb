import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scanRepository } from "../../src/engine/scan.js";
import { isNecroState } from "../../src/engine/stateGuard.js";
import type { FileHaunt, NecroState } from "../../src/engine/types.js";
import { commitFiles, makeRepo, removeDir } from "../helpers/gitRepo.js";

/**
 * Reference date used by the audit command:
 *   node dist/cli/index.js scan fixtures --as-of 2026-06-01
 * Each fixture is committed at a back-dated instant so its age is realistic.
 */
const AS_OF = Date.parse("2026-06-01T00:00:00Z") / 1000;
const read = (name: string): Promise<string> => readFile(`fixtures/${name}`, "utf8");

describe("fixtures end to end (real Git history, offline)", () => {
  let dir = "";
  let state: NecroState;
  const byPath = (path: string): FileHaunt => {
    const file = state.files.find((f) => f.path === path);
    if (file === undefined) throw new Error(`missing ${path}`);
    return file;
  };

  beforeAll(async () => {
    dir = await makeRepo("necro-fixtures-");
    await commitFiles(
      dir,
      { "healthyService.ts": await read("healthyService.ts"), "healthyService.test.ts": await read("healthyService.test.ts") },
      "2026-05-01T00:00:00Z", // 31 days before as-of
    );
    await commitFiles(dir, { "agingModule.ts": await read("agingModule.ts") }, "2025-12-01T00:00:00Z"); // 182 days
    await commitFiles(
      dir,
      { "cursedLegacySpaghetti.ts": await read("cursedLegacySpaghetti.ts") },
      "2024-12-01T00:00:00Z", // 547 days
    );
    state = await scanRepository(dir, AS_OF);
  });
  afterAll(async () => {
    await removeDir(dir);
  });

  it("produces a valid state and scores the test file out of the report", () => {
    expect(isNecroState(state)).toBe(true);
    expect(state.files.map((f) => f.path)).toEqual(["agingModule.ts", "cursedLegacySpaghetti.ts", "healthyService.ts"]);
  });

  it("healthyService: healthy tombstone, score < 35", () => {
    const file = byPath("healthyService.ts");
    expect(file).toMatchObject({ hasTest: true, maxCC: 3, daysInactive: 31, score: 7 });
    expect(file.score).toBeLessThan(35);
  });

  it("agingModule: medium complexity without test, score within 40-65", () => {
    const file = byPath("agingModule.ts");
    expect(file).toMatchObject({ hasTest: false, maxCC: 11, daysInactive: 182, score: 54 });
    expect(file.score).toBeGreaterThanOrEqual(40);
    expect(file.score).toBeLessThanOrEqual(65);
  });

  it("cursedLegacySpaghetti: critical spaghetti without test, score > 75", () => {
    const file = byPath("cursedLegacySpaghetti.ts");
    expect(file).toMatchObject({ hasTest: false, maxCC: 34, daysInactive: 547, score: 90 });
    expect(file.score).toBeGreaterThan(75);
  });

  it("orders the fixtures healthy < aging < cursed", () => {
    expect(byPath("healthyService.ts").score).toBeLessThan(byPath("agingModule.ts").score);
    expect(byPath("agingModule.ts").score).toBeLessThan(byPath("cursedLegacySpaghetti.ts").score);
  });
});
