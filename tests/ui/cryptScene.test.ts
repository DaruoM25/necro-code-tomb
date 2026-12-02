import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createPicker, toNdc, tooltipLines } from "../../public/js/3d/interaction.js";
import { GROUND_LIGHT, POOL_SIZES } from "../../public/js/3d/lights.js";
import { createScene } from "../../public/js/3d/scene.js";
import { BAND_STYLE, EXORCISED_STYLE, HALO } from "../../public/js/3d/tombs.js";
import { PRESETS, weatherFor } from "../../public/js/3d/weather.js";
import { fakeRenderer, manualFrames, steleOf, tombField } from "./cryptHarness.js";

const canvas = {} as HTMLCanvasElement;
const FILES = [steleOf("src/cursed.ts", 90), steleOf("src/aging.ts", 54, { daysInactive: 500 }), steleOf("lib/healthy.ts", 7), steleOf("root.ts", 76)];
const pointLights = (scene: THREE.Scene) => {
  let count = 0;
  scene.traverse((node) => (count += node instanceof THREE.PointLight ? 1 : 0));
  return count;
};

describe("createScene (headless, fake renderer)", () => {
  it("starts in the black night, with a FogExp2 and the full fixed light pool", () => {
    const crypt = createScene({ canvas, rendererFactory: fakeRenderer, pixelRatio: 3 });
    expect(crypt.scene.fog).toBeInstanceOf(THREE.FogExp2);
    expect((crypt.scene.fog as THREE.FogExp2).density).toBe(PRESETS.night.fog.density);
    expect((crypt.scene.background as THREE.Color).getHex()).toBe(PRESETS.night.sky);
    expect(crypt.ambient.intensity).toBe(PRESETS.night.ambient.intensity);
    expect(crypt.sun.intensity).toBeGreaterThan(0);
    expect(pointLights(crypt.scene)).toBe(1 + POOL_SIZES.ground + POOL_SIZES.pumpkins + POOL_SIZES.halos);
  });

  it("applies the weather: misty dawn, golden dusk, then clear day, sky always in the fog colour", () => {
    const crypt = createScene({ canvas, rendererFactory: fakeRenderer });
    crypt.applyWeather(weatherFor(55));
    expect([(crypt.scene.background as THREE.Color).getHex(), crypt.sun.color.getHex()]).toEqual([PRESETS.dawn.sky, PRESETS.dawn.sun.color]);
    crypt.applyWeather(weatherFor(35));
    expect((crypt.scene.fog as THREE.FogExp2).density).toBe(PRESETS.dusk.fog.density);
    expect(crypt.ambient.intensity).toBe(PRESETS.dusk.ambient.intensity);
    crypt.applyWeather(weatherFor(0));
    expect((crypt.scene.background as THREE.Color).getHex()).toBe(PRESETS.day.sky);
    expect((crypt.scene.background as THREE.Color).getHex()).toBe((crypt.scene.fog as THREE.FogExp2).color.getHex());
    expect([crypt.ambient.intensity, crypt.sun.intensity]).toEqual([0.75, 1.8]);
  });

  it("resizes renderer and camera, ignoring empty sizes", () => {
    const renderer = fakeRenderer();
    const crypt = createScene({ canvas, rendererFactory: () => renderer });
    crypt.resize(800, 400);
    crypt.resize(0, 300);
    expect(renderer.sizes).toEqual([[800, 400]]);
    expect(crypt.camera.aspect).toBe(2);
  });

  it("renders only while started, pulses ground lights, and stops cleanly", () => {
    const renderer = fakeRenderer();
    const frames = manualFrames();
    const crypt = createScene({ canvas, rendererFactory: () => renderer, ...frames });
    const first: number[] = [];
    const second: number[] = [];
    crypt.start((dt) => first.push(dt));
    crypt.start((dt) => second.push(dt));
    frames.run(1000);
    frames.run(1100);
    expect([renderer.renders, first.length, second.length]).toEqual([2, 0, 2]);
    expect(second[1]).toBeCloseTo(0.1, 10);
    expect(crypt.pool.ground[0]?.intensity).not.toBe(GROUND_LIGHT.intensity);
    crypt.stop();
    frames.run(2000);
    expect([crypt.isRunning(), renderer.renders]).toEqual([false, 2]);
    crypt.dispose();
    expect(renderer.disposed).toBe(true);
  });

  it("keeps ground lights steady with reduced motion and clamps long pauses", () => {
    const frames = manualFrames();
    const crypt = createScene({ canvas, rendererFactory: fakeRenderer, reducedMotion: true, ...frames });
    const dts: number[] = [];
    crypt.start((dt) => dts.push(dt));
    frames.run(1000);
    frames.run(9000);
    expect(dts[1]).toBe(0.25);
    expect(crypt.pool.ground.every((l) => l.intensity === GROUND_LIGHT.intensity * PRESETS.night.spectral)).toBe(true);
  });
});

describe("buildTombs", () => {
  it("builds a mausoleum for cursed files and steles otherwise, coloured by band", () => {
    const { tombs } = tombField(FILES);
    expect(tombs.pickables).toHaveLength(FILES.length);
    const cursed = tombs.byPath.get("src/cursed.ts");
    expect(cursed?.model.pediment).not.toBeNull();
    expect(tombs.byPath.get("lib/healthy.ts")?.model.pediment).toBeNull();
    const stoneColour = (path: string) => (tombs.byPath.get(path)?.model.parts.find((p) => p.geometry instanceof THREE.ExtrudeGeometry)?.material as THREE.MeshLambertMaterial).color.getHex();
    expect([stoneColour("src/cursed.ts"), stoneColour("src/aging.ts"), stoneColour("lib/healthy.ts")]).toEqual([BAND_STYLE.cursed.color, BAND_STYLE.aging.color, BAND_STYLE.healthy.color]);
  });

  it("adds two instanced candles per tomb, cobwebs to cursed and long-forgotten ones, and epitaphs", () => {
    const { tombs, texts } = tombField(FILES);
    const count = (path: string, name: string) => {
      let n = 0;
      tombs.byPath.get(path)?.group.traverse((node) => (n += node.name === name ? 1 : 0));
      return n;
    };
    expect([tombs.candles.wax.count, tombs.candles.flames.count]).toEqual([FILES.length * 2, FILES.length * 2]);
    expect([count("src/cursed.ts", "cobweb"), count("src/aging.ts", "cobweb"), count("lib/healthy.ts", "cobweb")]).toEqual([2, 1, 0]);
    expect([count("src/cursed.ts", "engraving"), count("lib/healthy.ts", "epitaph")]).toEqual([1, 1]);
    expect(texts).toContain("Haunt 90/100");
  });

  it("works without any 2D canvas (no epitaphs, no crash)", () => {
    const { tombs } = tombField(FILES, { canvas: false });
    expect([...tombs.byPath.values()].every((h) => h.label === null)).toBe(true);
  });

  it("uses invisible hit boxes as click targets, carrying the file path", () => {
    const { tombs, layout } = tombField(FILES);
    expect(tombs.pickables.map((m) => m.userData["path"] as unknown)).toEqual(layout.tombs.map((t) => t.path));
    expect(tombs.pickables.every((m) => (m.material as THREE.Material).visible === false)).toBe(true);
  });

  it("turns every part of an exorcised tomb spectral green and lights its halo", () => {
    const { tombs } = tombField(FILES);
    expect([tombs.illuminate("src/cursed.ts"), tombs.illuminate("src/cursed.ts"), tombs.illuminate("missing.ts")]).toEqual([true, true, false]);
    const handle = tombs.byPath.get("src/cursed.ts");
    expect(handle?.model.parts.every((p) => (p.material as THREE.MeshLambertMaterial).emissive.getHex() === EXORCISED_STYLE.emissive)).toBe(true);
    expect(handle?.halo?.color.getHex()).toBe(HALO.exorcised);
    expect([tombs.isIlluminated("src/cursed.ts"), tombs.isIlluminated("src/aging.ts")]).toEqual([true, false]);
    tombs.dispose();
  });

  it("never adds a light: red halos for the worst mausoleums, the pool size stays constant", () => {
    const many = Array.from({ length: 12 }, (_, i) => steleOf(`src/m${String(i).padStart(2, "0")}.ts`, 80 + i));
    const { scene, tombs, pool } = tombField(many);
    const before = pointLights(scene);
    const red = [...tombs.byPath.values()].filter((h) => h.halo !== null);
    expect(red).toHaveLength(POOL_SIZES.halos - HALO.reservedForExorcism);
    expect(red.every((h) => h.placement.score >= 84)).toBe(true);
    for (const path of tombs.byPath.keys()) tombs.illuminate(path);
    expect(pointLights(scene)).toBe(before);
    expect(pool.halos.every((l) => l.color.getHex() === HALO.exorcised)).toBe(true);
  });

  it("reveals epitaphs near the torch at night, all of them by day", () => {
    const { tombs } = tombField(FILES);
    const healthy = tombs.byPath.get("lib/healthy.ts");
    const far = tombs.byPath.get("src/cursed.ts");
    if (!healthy || !far) throw new Error("tombs");
    tombs.tick(0, { torch: { x: healthy.placement.x, z: healthy.placement.z }, darkness: 1, reducedMotion: true });
    expect(healthy.label?.visible).toBe(true);
    tombs.tick(0, { torch: { x: 999, z: 999 }, darkness: 1, reducedMotion: true });
    expect([healthy.label?.visible, far.label?.visible]).toEqual([false, false]);
    tombs.tick(0, { torch: { x: 999, z: 999 }, darkness: 0, reducedMotion: true });
    expect([healthy.label?.visible, far.label?.visible]).toEqual([true, true]);
    tombs.illuminate("src/cursed.ts");
    tombs.tick(0, { torch: { x: 999, z: 999 }, darkness: 1, reducedMotion: true });
    expect(far.label?.visible).toBe(true);
  });

  it("lifts the hovered tomb only", () => {
    const { tombs } = tombField(FILES);
    tombs.highlight("src/aging.ts");
    expect(tombs.byPath.get("src/aging.ts")?.group.position.y).toBeGreaterThan(0);
    tombs.highlight("lib/healthy.ts");
    expect(tombs.byPath.get("src/aging.ts")?.group.position.y).toBe(0);
    tombs.highlight("unknown.ts");
    expect(tombs.byPath.get("lib/healthy.ts")?.group.position.y).toBe(0);
  });
});

describe("picking", () => {
  it("returns the tomb under the pointer, null on empty sky", () => {
    const { tombs } = tombField(FILES);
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
  });

  it("describes a tomb for the tooltip", () => {
    expect(tooltipLines(steleOf("src/engine/legacy.ts", 90, { daysInactive: 547, maxCC: 34 }))).toEqual([
      "legacy.ts",
      "Haunt Score 90/100 · Maudit",
      "Zone src · 547 j d'inactivité · maxCC 34",
      "Test miroir : Manquant",
    ]);
    expect(tooltipLines(steleOf("ok.ts", 5, { hasTest: true })).at(-1)).toBe("Test miroir : Couvert");
  });
});
