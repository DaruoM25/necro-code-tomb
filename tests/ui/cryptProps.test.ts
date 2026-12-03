import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { COBWEB, buildCobweb, cobwebGeometry, needsCobweb } from "../../public/js/3d/cobwebs.js";
import { GROUND, MIST, buildGround, isAisleTile, tileCentres } from "../../public/js/3d/ground.js";
import { placeTombs } from "../../public/js/3d/layout.js";
import { PROP_COLORS, PUMPKIN, animateCarvings, buildCandles, buildPumpkin, ribbedSphere } from "../../public/js/3d/props.js";
import { seededRandom } from "../../public/js/3d/random.js";
import { PRESETS, weatherForRatio } from "../../public/js/3d/weather.js";
import { fakeCanvasFactory, steleOf } from "./cryptHarness.js";

describe("jack-o'-lanterns and candles", () => {
  it("ribs and squashes the pumpkin body", () => {
    const geometry = ribbedSphere(1, 8, 0.1);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox ?? new THREE.Box3();
    expect(box.max.y).toBeCloseTo(PUMPKIN.squash, 5);
    expect(box.max.x).toBeLessThanOrEqual(1 + 1e-6);
    const position = geometry.getAttribute("position");
    const radii = Array.from({ length: position.count }, (_, i) => Math.hypot(position.getX(i), position.getZ(i)));
    expect(Math.min(...radii.filter((r) => r > 0.9 * Math.max(...radii)))).toBeLessThan(Math.max(...radii));
  });

  it("carves a glowing face (two eyes, one mouth) on an orange body with a stem", () => {
    const pumpkin = buildPumpkin(seededRandom("p"));
    const meshes = pumpkin.group.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    expect(meshes.filter((m) => m.material === pumpkin.carving)).toHaveLength(3);
    expect(((meshes[0]?.material) as THREE.MeshLambertMaterial).color.getHex()).toBe(PROP_COLORS.pumpkin);
    expect(pumpkin.group.position.y).toBeCloseTo(PUMPKIN.radius * PUMPKIN.squash, 10);
  });

  it("draws every conical candle in two instanced draw calls, flames above the wax", () => {
    const spots = [{ x: 1, y: 0.16, z: 2 }, { x: -3, y: 0.24, z: 0 }];
    const candles = buildCandles(spots, seededRandom("c"));
    expect([candles.wax.count, candles.flames.count, candles.group.children.length]).toEqual([2, 2, 2]);
    const geometry = candles.wax.geometry as THREE.CylinderGeometry;
    expect(geometry.parameters.radiusTop).toBeLessThan(geometry.parameters.radiusBottom);
    const at = (mesh: THREE.InstancedMesh, i: number) => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(i, m);
      return { p: new THREE.Vector3().setFromMatrixPosition(m), s: new THREE.Vector3().setFromMatrixScale(m) };
    };
    const wax = at(candles.wax, 0);
    const flame = at(candles.flames, 0);
    expect([wax.p.x, wax.p.z, flame.p.x]).toEqual([1, 2, 1]);
    expect(flame.p.y).toBeGreaterThan(0.16 + wax.s.y);
  });

  it("flickers flames and carvings, steady under reduced motion", () => {
    const candles = buildCandles([{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }], seededRandom("f"));
    const carvings = [buildPumpkin(seededRandom("p")).carving];
    const flameScale = (i: number) => {
      const m = new THREE.Matrix4();
      candles.flames.getMatrixAt(i, m);
      return new THREE.Vector3().setFromMatrixScale(m).y;
    };
    candles.tick(1234, false);
    animateCarvings(carvings, 1234, false);
    expect([flameScale(0), flameScale(1)].every((k) => k >= 0.7 && k <= 1.15)).toBe(true);
    expect(carvings[0]?.opacity).toBeGreaterThanOrEqual(0.78);
    candles.tick(1234, true);
    animateCarvings(carvings, 1234, true);
    expect([flameScale(0), carvings[0]?.opacity]).toEqual([1, 1]);
  });
});

describe("cobwebs", () => {
  it("covers cursed files and steles untouched for over a year", () => {
    expect(needsCobweb(steleOf("a.ts", 80, { daysInactive: 0 }))).toBe(true);
    expect(needsCobweb(steleOf("a.ts", 20, { daysInactive: 400 }))).toBe(true);
    expect(needsCobweb(steleOf("a.ts", 20, { daysInactive: 100 }))).toBe(false);
  });

  it("draws spokes and rings as semi-transparent line segments in a quarter circle", () => {
    const geometry = cobwebGeometry(1, seededRandom("w"), false);
    const segments = geometry.getAttribute("position").count / 2;
    expect(segments).toBe(COBWEB.spokes + COBWEB.rings * (COBWEB.spokes - 1) * 2);
    const position = geometry.getAttribute("position");
    const inQuarter = Array.from({ length: position.count }, (_, i) => position.getX(i) >= -1e-6 && position.getY(i) <= 1e-6);
    expect(inQuarter.every(Boolean)).toBe(true);
    const flipped = cobwebGeometry(1, seededRandom("w"), true).getAttribute("position");
    expect(flipped.getX(3)).toBeCloseTo(-position.getX(3), 6);
    const web = buildCobweb(0.5, seededRandom("w"), false);
    expect((web.material as THREE.LineBasicMaterial).opacity).toBe(COBWEB.opacity);
  });
});

describe("ground", () => {
  const layout = placeTombs([steleOf("src/a.ts", 90), steleOf("src/b.ts", 40), steleOf("lib/c.ts", 10)]);

  it("tiles the whole crypt with contrasted flagstones and lighter aisles", () => {
    const ground = buildGround(layout, seededRandom("g"), fakeCanvasFactory().create);
    expect(ground.tiles.count).toBe(tileCentres(layout.radius).length);
    const extent = Math.max(...tileCentres(layout.radius).map((c) => Math.abs(c.x)));
    expect(extent).toBeGreaterThanOrEqual(layout.radius + GROUND.margin - 1);
    const aisle = layout.aisles[0];
    if (aisle === undefined) throw new Error("aisle");
    expect(isAisleTile(0, aisle.z, layout.aisles)).toBe(true);
    expect(isAisleTile(0, aisle.z + 50, layout.aisles)).toBe(false);
    expect(ground.tiles.instanceColor).not.toBeNull();
  });

  it("erects one named marker per project folder, with its label", () => {
    const factory = fakeCanvasFactory();
    const ground = buildGround(layout, seededRandom("g"), factory.create);
    expect(ground.markers.map((m) => m.name)).toEqual(["marker:lib", "marker:src"]);
    expect(factory.texts).toEqual(["lib/", "1 ✝", "src/", "2 ✝"]);
    expect(ground.markers[1]?.position.x).toBe(layout.aisles[1]?.entranceX);
  });

  it("thickens the ground mist with the fog and keeps it still under reduced motion", () => {
    const ground = buildGround(layout, seededRandom("g"), () => null);
    expect(ground.mist).toHaveLength(MIST.layers.length);
    ground.tick(5000, PRESETS.night, true);
    expect(ground.mist.map((m) => (m.material as THREE.MeshBasicMaterial).opacity)).toEqual(MIST.layers.map(() => MIST.maxOpacity));
    expect(ground.mist.every((m) => m.position.x === 0)).toBe(true);
    ground.tick(5000, weatherForRatio(0.6), false);
    const duskMist = (ground.mist[0]?.material as THREE.MeshBasicMaterial).opacity;
    expect(duskMist).toBeGreaterThan(0);
    expect(duskMist).toBeLessThan(MIST.maxOpacity);
    expect(ground.mist[0]?.position.x).not.toBe(0);
  });

  it("extends a dark outer floor far beyond the flagstones, so no edge shows through the fog", () => {
    const ground = buildGround(layout, seededRandom("g"), () => null);
    const outer = ground.group.getObjectByName("outer-floor") as THREE.Mesh;
    const radius = (outer.geometry as THREE.CircleGeometry).parameters.radius;
    const tileReach = Math.max(...tileCentres(layout.radius).map((c) => Math.hypot(c.x, c.z)));
    expect(radius).toBeGreaterThan(tileReach * 3);
    expect((outer.material as THREE.MeshLambertMaterial).color.getHex()).toBe(GROUND.joint);
  });
});
