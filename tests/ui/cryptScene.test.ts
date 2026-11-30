import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createPicker, toNdc, tooltipLines } from "../../public/js/3d/interaction.js";
import { placeTombs } from "../../public/js/3d/layout.js";
import { CRYPT_COLORS, FOG_DENSITY, createScene } from "../../public/js/3d/scene.js";
import { BAND_STYLE, EXORCISED_STYLE, buildTombs } from "../../public/js/3d/tombs.js";
import { fakeRenderer, manualFrames, steleOf } from "./cryptHarness.js";

const canvas = {} as HTMLCanvasElement;
const FILES = [steleOf("src/cursed.ts", 90), steleOf("src/aging.ts", 54), steleOf("lib/healthy.ts", 7), steleOf("root.ts", 76)];

describe("createScene (headless, fake renderer)", () => {
  it("sets up fog, background, camera, ambient and spectral lights", () => {
    const crypt = createScene({ canvas, rendererFactory: fakeRenderer, pixelRatio: 3 });
    expect(crypt.scene.fog).toBeInstanceOf(THREE.FogExp2);
    expect((crypt.scene.fog as THREE.FogExp2).density).toBe(FOG_DENSITY);
    expect((crypt.scene.background as THREE.Color).getHex()).toBe(CRYPT_COLORS.night);
    expect(crypt.camera).toBeInstanceOf(THREE.PerspectiveCamera);
    expect(crypt.scene.children.some((c) => c instanceof THREE.AmbientLight)).toBe(true);
    expect(crypt.spectralLights.map((l) => l.color.getHex())).toEqual([CRYPT_COLORS.ectoplasm, CRYPT_COLORS.violet]);
    expect(crypt.scene.getObjectByName("ground")).toBeDefined();
  });

  it("resizes renderer and camera, ignoring empty sizes", () => {
    const renderer = fakeRenderer();
    const crypt = createScene({ canvas, rendererFactory: () => renderer });
    crypt.resize(800, 400);
    crypt.resize(0, 300);
    expect(renderer.sizes).toEqual([[800, 400]]);
    expect(crypt.camera.aspect).toBe(2);
  });

  it("renders only while started, pulses lights, and stops cleanly", () => {
    const renderer = fakeRenderer();
    const frames = manualFrames();
    const crypt = createScene({ canvas, rendererFactory: () => renderer, ...frames });
    const first: number[] = [];
    const second: number[] = [];
    crypt.start((dt) => first.push(dt));
    crypt.start((dt) => second.push(dt));
    expect([crypt.isRunning(), frames.pending()]).toEqual([true, 1]);
    frames.run(1000);
    frames.run(1100);
    expect(renderer.renders).toBe(2);
    expect(first).toEqual([]);
    expect(second[0]).toBeCloseTo(1 / 60, 10);
    expect(second[1]).toBeCloseTo(0.1, 10);
    expect(crypt.spectralLights[0]?.intensity).not.toBe(30);
    crypt.stop();
    frames.run(2000);
    expect([crypt.isRunning(), renderer.renders]).toEqual([false, 2]);
    crypt.dispose();
    expect(renderer.disposed).toBe(true);
  });

  it("keeps lights steady with reduced motion and clamps long pauses", () => {
    const frames = manualFrames();
    const crypt = createScene({ canvas, rendererFactory: fakeRenderer, reducedMotion: true, ...frames });
    const dts: number[] = [];
    crypt.start((dt) => dts.push(dt));
    frames.run(1000);
    frames.run(9000);
    expect(dts[1]).toBe(0.25);
    expect(crypt.spectralLights.map((l) => l.intensity)).toEqual([30, 24]);
  });
});

describe("buildTombs", () => {
  const layout = placeTombs(FILES);

  it("creates one pickable stele per file, coloured by band", () => {
    const tombs = buildTombs(layout);
    expect(tombs.pickables).toHaveLength(FILES.length);
    const colour = (path: string) => ((tombs.byPath.get(path)?.stele.material as THREE.MeshStandardMaterial).color.getHex());
    expect(colour("src/cursed.ts")).toBe(BAND_STYLE.cursed.color);
    expect(colour("root.ts")).toBe(BAND_STYLE.cursed.color);
    expect(colour("src/aging.ts")).toBe(BAND_STYLE.aging.color);
    expect(colour("lib/healthy.ts")).toBe(BAND_STYLE.healthy.color);
    expect(tombs.pickables.map((m) => m.userData["path"] as unknown)).toEqual(layout.tombs.map((t) => t.path));
  });

  it("illuminates only the exorcised tombstone in spectral green, idempotently", () => {
    const tombs = buildTombs(layout);
    expect(tombs.illuminate("src/cursed.ts")).toBe(true);
    expect(tombs.illuminate("src/cursed.ts")).toBe(true);
    expect(tombs.illuminate("missing.ts")).toBe(false);
    const handle = tombs.byPath.get("src/cursed.ts");
    expect((handle?.stele.material as THREE.MeshStandardMaterial).emissive.getHex()).toBe(EXORCISED_STYLE.emissive);
    expect(handle?.group.children.filter((c) => c instanceof THREE.PointLight)).toHaveLength(1);
    expect([tombs.isIlluminated("src/cursed.ts"), tombs.isIlluminated("src/aging.ts")]).toEqual([true, false]);
    expect((tombs.byPath.get("src/aging.ts")?.stele.material as THREE.MeshStandardMaterial).color.getHex()).toBe(BAND_STYLE.aging.color);
    tombs.tick(1234);
    tombs.dispose();
  });

  it("lifts the hovered tombstone only", () => {
    const tombs = buildTombs(layout);
    tombs.highlight("src/aging.ts");
    tombs.highlight("src/aging.ts");
    expect(tombs.byPath.get("src/aging.ts")?.group.position.y).toBeGreaterThan(0);
    tombs.highlight("lib/healthy.ts");
    expect(tombs.byPath.get("src/aging.ts")?.group.position.y).toBe(0);
    tombs.highlight("unknown.ts");
    expect(tombs.byPath.get("lib/healthy.ts")?.group.position.y).toBe(0);
  });
});

describe("picking", () => {
  it("returns the tombstone under the pointer, null on empty sky", () => {
    const tombs = buildTombs(placeTombs(FILES));
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 250);
    const target = tombs.byPath.get("src/aging.ts");
    if (target === undefined) throw new Error("missing tomb");
    camera.position.set(target.group.position.x, 1.5, target.group.position.z + 8);
    camera.lookAt(target.group.position.x, 1, target.group.position.z);
    const pick = createPicker(camera, tombs.pickables);
    expect(pick({ x: 0, y: 0 })).toBe("src/aging.ts");
    expect(pick({ x: 0, y: 0.99 })).toBeNull();
  });

  it("converts client coordinates to normalised device coordinates", () => {
    const rect = { left: 100, top: 50, width: 400, height: 200 };
    expect(toNdc(300, 150, rect)).toEqual({ x: 0, y: -0 });
    expect(toNdc(100, 50, rect)).toEqual({ x: -1, y: 1 });
    expect(toNdc(99, 150, rect)).toBeNull();
    expect(toNdc(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });

  it("describes a tombstone for the tooltip", () => {
    expect(tooltipLines(steleOf("src/engine/legacy.ts", 90, { daysInactive: 547, maxCC: 34 }))).toEqual([
      "legacy.ts",
      "Zone src · 547 j d'inactivité · maxCC 34",
      "Haunt Score 90/100 · Maudit",
    ]);
  });
});
