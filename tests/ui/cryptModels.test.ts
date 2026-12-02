import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { EPITAPH, createEngraving, createEpitaphSprite, drawEpitaph, epitaphLines, revealOpacity, setLabelOpacity, truncate } from "../../public/js/3d/epitaphs.js";
import { HEADSTONE, archOutline, buildHeadstone, type TombMaterials } from "../../public/js/3d/headstones.js";
import { placeTombs } from "../../public/js/3d/layout.js";
import { MAUSOLEUM, buildMausoleum } from "../../public/js/3d/mausoleum.js";
import { seededRandom } from "../../public/js/3d/random.js";
import { fakeCanvasFactory, steleOf } from "./cryptHarness.js";

const materials: TombMaterials = {
  stone: new THREE.MeshStandardMaterial(),
  plinth: new THREE.MeshStandardMaterial(),
  dark: new THREE.MeshStandardMaterial(),
  glow: new THREE.MeshBasicMaterial(),
};
const layout = placeTombs([steleOf("a/healthy.ts", 10, { maxCC: 5 }), steleOf("a/aging.ts", 60, { daysInactive: 500 }), steleOf("a/cursed.ts", 95, { maxCC: 30 })]);
const placement = (path: string) => {
  const found = layout.tombs.find((t) => t.path === path);
  if (found === undefined) throw new Error(path);
  return found;
};
const height = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());

describe("archOutline", () => {
  it("draws a rectangle topped by a half circle", () => {
    const points = archOutline(1, 2);
    expect(points).toHaveLength(HEADSTONE.arcSegments + 3);
    expect(Math.max(...points.map((p) => p.y))).toBeCloseTo(2, 2);
    expect(points.every((p) => Math.abs(p.x) <= 0.5 + 1e-9 && p.y >= 0)).toBe(true);
  });

  it("notches the arc where chips are requested", () => {
    const whole = archOutline(1, 2);
    const chipped = archOutline(1, 2, [{ index: 2, depth: 0.3 }]);
    const centre = new THREE.Vector2(0, 1.5);
    expect(chipped[4]?.distanceTo(centre)).toBeCloseTo(0.35, 6);
    expect(whole[4]?.distanceTo(centre)).toBeCloseTo(0.5, 6);
  });
});

describe("buildHeadstone", () => {
  it("healthy: arched stele, plinth and one horizontal ledger slab, no cracks", () => {
    const model = buildHeadstone(placement("a/healthy.ts"), materials, seededRandom("a/healthy.ts"));
    expect(model.parts).toHaveLength(3);
    expect(model.parts[1]?.geometry).toBeInstanceOf(THREE.ExtrudeGeometry);
    const slab = model.parts[2];
    expect(slab && height(slab).y).toBeLessThan(0.1);
    expect(slab && height(slab).z).toBeGreaterThan(1);
    expect(model.top).toBeCloseTo(placement("a/healthy.ts").height, 6);
    expect(model.pediment).toBeNull();
  });

  it("aging: cracked slab in two halves, three crack grooves, askew stone", () => {
    const model = buildHeadstone(placement("a/aging.ts"), materials, seededRandom("a/aging.ts"));
    expect(model.parts.filter((p) => p.material === materials.dark)).toHaveLength(3);
    expect(model.parts.filter((p) => p.material === materials.plinth)).toHaveLength(3);
    expect(model.parts[1]?.rotation.y).not.toBe(0);
    expect(model.candleSpots).toHaveLength(2);
  });

  it("is deterministic for a given file", () => {
    const a = buildHeadstone(placement("a/aging.ts"), materials, seededRandom("a/aging.ts"));
    const b = buildHeadstone(placement("a/aging.ts"), materials, seededRandom("a/aging.ts"));
    expect(a.parts.map((p) => p.rotation.toArray())).toEqual(b.parts.map((p) => p.rotation.toArray()));
  });
});

describe("buildMausoleum", () => {
  const p = placement("a/cursed.ts");
  const model = buildMausoleum(p, materials);

  it("has four columns, a triangular pediment and a glowing door", () => {
    expect(model.parts.filter((m) => m.geometry instanceof THREE.CylinderGeometry)).toHaveLength(4);
    expect(model.parts.filter((m) => m.geometry instanceof THREE.ExtrudeGeometry)).toHaveLength(1);
    expect(model.group.getObjectByName("door-glow")).toBeDefined();
    expect(model.pediment?.width).toBeGreaterThan(0);
    expect(model.webSpots).toHaveLength(2);
  });

  it("shows red only through glowing openings: door and two slits use the glow material", () => {
    const glowing = model.parts.filter((m) => m.material === materials.glow).map((m) => m.name);
    expect(glowing.sort()).toEqual(["door-glow", "slit-glow", "slit-glow"]);
    expect(model.parts.filter((m) => m.material === materials.stone).length).toBeGreaterThan(5);
  });

  it("matches the placement height and stays within its footprint", () => {
    const size = height(model.group);
    expect(model.top).toBeCloseTo(Math.max(p.height, MAUSOLEUM.stepHeight * 2 + MAUSOLEUM.minBody + MAUSOLEUM.corniceHeight + p.footprint * MAUSOLEUM.pedimentRatio), 6);
    expect(size.y).toBeCloseTo(model.top, 6);
    // Geometry is stored in 32-bit floats.
    expect(size.x).toBeLessThanOrEqual(p.footprint * 1.1 + 1e-5);
  });
});

describe("epitaphs", () => {
  it("composes the name (truncated) and the score with its band", () => {
    expect(epitaphLines(steleOf("src/engine/legacy.ts", 90))).toEqual(["legacy.ts", "Haunt 90 · Maudit"]);
    expect(epitaphLines(steleOf("src/aVeryLongFileNameForTheCrypt.ts", 40))[0]).toHaveLength(EPITAPH.maxChars);
    expect(truncate("abc", 3)).toBe("abc");
    expect(truncate("abcd", 3)).toBe("ab…");
  });

  it("is fully legible by day, and only near the torch at night", () => {
    expect(revealOpacity(100, 0)).toBe(1);
    expect(revealOpacity(1, 1)).toBe(1);
    expect(revealOpacity(5, 1)).toBeCloseTo(0.5, 10);
    expect(revealOpacity(50, 1)).toBe(0);
    expect(revealOpacity(50, 0.5)).toBeCloseTo(0.5, 10);
  });

  it("draws text with fillText on a 2D canvas, and gives up without one", () => {
    const factory = fakeCanvasFactory();
    const texture = drawEpitaph(["legacy.ts", "Haunt 90"], "#ff4d5a", factory.create);
    expect(texture).toBeInstanceOf(THREE.CanvasTexture);
    expect(factory.texts).toEqual(["legacy.ts", "Haunt 90"]);
    expect(drawEpitaph(["x"], "#fff", () => null)).toBeNull();
    expect(drawEpitaph(["x"], "#fff", () => ({ width: 0, height: 0, getContext: () => null }))).toBeNull();
  });

  it("builds a fog-aware sprite and a lit engraving, both fading with setLabelOpacity", () => {
    const sprite = createEpitaphSprite(["a"], "#fff", fakeCanvasFactory().create);
    const engraving = createEngraving(["a"], "#fff", 1.2, fakeCanvasFactory().create);
    expect((sprite?.material as THREE.SpriteMaterial).fog).toBe(true);
    expect(engraving?.material).toBeInstanceOf(THREE.MeshLambertMaterial);
    if (sprite === null || engraving === null) throw new Error("labels");
    setLabelOpacity(sprite, 0);
    setLabelOpacity(engraving, 0.6);
    expect([sprite.visible, engraving.visible, (engraving.material as THREE.Material).opacity]).toEqual([false, true, 0.6]);
    expect(createEpitaphSprite(["a"], "#fff", () => null)).toBeNull();
  });
});
