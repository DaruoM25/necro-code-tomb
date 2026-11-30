import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ALL_ZONES,
  BANDS,
  ROOT_ZONE,
  bandLabel,
  bandOf,
  fileNameOf,
  filterFiles,
  isExorcisable,
  isTombState,
  summarize,
  zoneOf,
  zonesOf,
} from "../../public/js/model.js";

const stele = (path: string, score: number) => ({ path, score, daysInactive: 10, maxCC: 3, hasTest: false });
const files = [stele("src/a.ts", 90), stele("src/b.ts", 7), stele("lib/c.ts", 54), stele("root.ts", 76), stele("src/aa.ts", 90)];
const all = new Set(["healthy", "aging", "cursed"] as const);

describe("score bands", () => {
  it.each([
    [0, "healthy"], [34, "healthy"], [35, "aging"], [54, "aging"], [75, "aging"], [76, "cursed"], [90, "cursed"], [100, "cursed"],
  ])("bandOf(%i) = %s", (score, band) => {
    expect(bandOf(score)).toBe(band);
  });

  it("declares contiguous ranges covering 0-100 and French labels", () => {
    expect(BANDS.map((b) => [b.min, b.max])).toEqual([[0, 34], [35, 75], [76, 100]]);
    expect(["healthy", "aging", "cursed"].map((id) => bandLabel(id as "healthy"))).toEqual(["Sain", "Vieillissant", "Maudit"]);
  });

  it("allows exorcism from score 35 (orange and red)", () => {
    expect([34, 35, 76].map((score) => isExorcisable(stele("x.ts", score)))).toEqual([false, true, true]);
  });
});

describe("zones and names", () => {
  it("uses the first directory, or the root zone", () => {
    expect([zoneOf("src/engine/a.ts"), zoneOf("a.ts"), zoneOf("/odd.ts")]).toEqual(["src", ROOT_ZONE, ROOT_ZONE]);
    expect(fileNameOf("src/engine/a.ts")).toBe("a.ts");
    expect(zonesOf(files)).toEqual([ROOT_ZONE, "lib", "src"]);
  });
});

describe("filterFiles", () => {
  it("sorts by score descending then path", () => {
    expect(filterFiles(files, { zone: ALL_ZONES, bands: all }).map((f) => f.path)).toEqual(["src/a.ts", "src/aa.ts", "root.ts", "lib/c.ts", "src/b.ts"]);
  });

  it("filters by zone and by band, without mutating the input", () => {
    const before = files.map((f) => f.path);
    expect(filterFiles(files, { zone: "src", bands: new Set(["cursed"] as const) }).map((f) => f.path)).toEqual(["src/a.ts", "src/aa.ts"]);
    expect(filterFiles(files, { zone: ROOT_ZONE, bands: all }).map((f) => f.path)).toEqual(["root.ts"]);
    expect(filterFiles(files, { zone: ALL_ZONES, bands: new Set() })).toEqual([]);
    expect(files.map((f) => f.path)).toEqual(before);
  });
});

describe("summarize", () => {
  it("computes the mirror test ratio", () => {
    const state = { asOf: "2026-06-01T00:00:00.000Z", repository: "r", totalScore: 46, summary: { fileCount: 3, untestedCount: 2 }, files: [] };
    expect(summarize(state)).toEqual({ totalScore: 46, fileCount: 3, testedCount: 1, mirrorRatio: 33, asOf: state.asOf, repository: "r" });
    expect(summarize({ ...state, summary: { fileCount: 0, untestedCount: 0 } }).mirrorRatio).toBeNull();
  });
});

describe("isTombState", () => {
  const valid = { asOf: "x", repository: "r", totalScore: 46, summary: { fileCount: 1, untestedCount: 1 }, files: [stele("a.ts", 46)] };

  it("accepts the committed public/necro-state.json", () => {
    expect(isTombState(JSON.parse(readFileSync("public/necro-state.json", "utf8")) as unknown)).toBe(true);
    expect(isTombState(valid)).toBe(true);
  });

  it.each([
    ["null", null],
    ["array", []],
    ["score above 100", { ...valid, totalScore: 101 }],
    ["missing summary", { ...valid, summary: undefined }],
    ["files not an array", { ...valid, files: {} }],
    ["file with empty path", { ...valid, files: [stele("", 1)] }],
    ["file score fractional", { ...valid, files: [stele("a.ts", 1.5)] }],
    ["file hasTest not boolean", { ...valid, files: [{ ...stele("a.ts", 1), hasTest: "no" }] }],
    ["negative maxCC", { ...valid, files: [{ ...stele("a.ts", 1), maxCC: -1 }] }],
  ])("rejects %s", (_name, value) => {
    expect(isTombState(value)).toBe(false);
  });
});
