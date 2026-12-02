import { describe, expect, it } from "vitest";
import { LAYOUT, placeTombs, tombFootprint, tombHeight, tombTilt, tombWidth } from "../../public/js/3d/layout.js";

const stele = (path: string, score: number, daysInactive = 0, maxCC = 0) => ({ path, score, daysInactive, maxCC, hasTest: false });

describe("tomb dimensions", () => {
  it("maps the score to a height between minHeight and maxHeight", () => {
    expect(tombHeight(0)).toBe(LAYOUT.minHeight);
    expect(tombHeight(100)).toBe(LAYOUT.maxHeight);
    expect(tombHeight(50)).toBeCloseTo((LAYOUT.minHeight + LAYOUT.maxHeight) / 2, 10);
    expect(tombHeight(-5)).toBe(LAYOUT.minHeight);
    expect(tombHeight(500)).toBe(LAYOUT.maxHeight);
  });

  it("widens the base with maxCC up to the cap", () => {
    expect(tombWidth(0)).toBe(LAYOUT.baseWidth);
    expect(tombWidth(LAYOUT.ccCap)).toBeCloseTo(LAYOUT.baseWidth + LAYOUT.extraWidth, 10);
    expect(tombWidth(1000)).toBe(tombWidth(LAYOUT.ccCap));
  });

  it("gives mausoleums a wider footprint than steles", () => {
    expect(tombFootprint("healthy", 1)).toBe(1);
    expect(tombFootprint("aging", 1)).toBe(1);
    expect(tombFootprint("cursed", 1)).toBe(LAYOUT.mausoleumScale);
  });

  it("leans with inactivity, alternating direction", () => {
    expect(tombTilt(0, 0)).toBe(0);
    expect(tombTilt(LAYOUT.tiltDays, 0)).toBeCloseTo(LAYOUT.maxTilt, 10);
    expect(tombTilt(LAYOUT.tiltDays, 1)).toBeCloseTo(-LAYOUT.maxTilt, 10);
    expect(tombTilt(99_999, 2)).toBeCloseTo(LAYOUT.maxTilt, 10);
  });
});

describe("placeTombs", () => {
  it("returns an empty crypt for no files", () => {
    expect(placeTombs([])).toEqual({ tombs: [], aisles: [], radius: 0 });
  });

  it("groups files into one aisle per zone, sorted, and centres the crypt", () => {
    const layout = placeTombs([stele("src/b.ts", 90), stele("fixtures/a.ts", 7), stele("src/a.ts", 54), stele("root.ts", 40)]);
    expect(layout.aisles.map((a) => a.zone)).toEqual(["(racine)", "fixtures", "src"]);
    expect(layout.tombs.map((t) => t.path)).toEqual(["root.ts", "fixtures/a.ts", "src/a.ts", "src/b.ts"]);
    expect(layout.tombs.map((t) => t.band)).toEqual(["aging", "healthy", "aging", "cursed"]);
    const zs = layout.tombs.map((t) => t.z);
    expect(Math.min(...zs) + Math.max(...zs)).toBeCloseTo(0, 10);
    const src = layout.tombs.filter((t) => t.zone === "src");
    expect(src.map((t) => t.x)).toEqual([-LAYOUT.spacing / 2, LAYOUT.spacing / 2]);
    expect(new Set(src.map((t) => t.z)).size).toBe(1);
  });

  it("wraps long aisles into rows of perRow", () => {
    const files = Array.from({ length: LAYOUT.perRow + 3 }, (_, i) => stele(`src/f${String(i).padStart(2, "0")}.ts`, 50));
    const { tombs } = placeTombs(files);
    const rows = [...new Set(tombs.map((t) => t.z))];
    expect(rows).toHaveLength(2);
    expect(tombs.filter((t) => t.z === rows[0])).toHaveLength(LAYOUT.perRow);
    expect(rows[1]! - rows[0]!).toBeCloseTo(LAYOUT.spacing, 10);
  });

  it("puts each zone marker at the head of its aisle, before the first tombstone", () => {
    const layout = placeTombs([stele("src/a.ts", 10), stele("src/b.ts", 80), stele("src/c.ts", 50), stele("lib/x.ts", 5)]);
    for (const aisle of layout.aisles) {
      const members = layout.tombs.filter((t) => t.zone === aisle.zone);
      expect(aisle.entranceX).toBeCloseTo(Math.min(...members.map((t) => t.x)) - LAYOUT.entranceGap * LAYOUT.spacing, 10);
    }
    expect(layout.tombs.find((t) => t.path === "src/b.ts")?.footprint).toBeCloseTo(tombWidth(0) * LAYOUT.mausoleumScale, 10);
  });

  it("encloses every tomb in the radius", () => {
    const layout = placeTombs([stele("a/x.ts", 10), stele("b/y.ts", 80, 900, 50), stele("c/z.ts", 50)]);
    expect(layout.tombs.every((t) => Math.hypot(t.x, t.z) + t.footprint <= layout.radius + 1e-9)).toBe(true);
    expect(layout.aisles.every((a) => Math.hypot(a.entranceX, a.z) <= layout.radius)).toBe(true);
  });
});
