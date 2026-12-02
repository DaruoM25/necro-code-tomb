// @vitest-environment happy-dom
import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { POOL_SIZES, TORCH_LIGHT, createLightPool } from "../../public/js/3d/lights.js";
import { FLAME, STEADY_FLAME, buildTorchFlame, flameColor, flameProfile, flameState } from "../../public/js/3d/flame.js";
import { TORCH, attachTorch, createTorch, groundPoint } from "../../public/js/3d/torch.js";

const RECT = { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) };

function overheadCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(55, 800 / 600, 0.1, 250);
  camera.position.set(3, 10, 4);
  camera.lookAt(3, 0, 4.0001);
  return camera;
}

describe("light pool", () => {
  it("creates every light up front, switched off, and adds them all to the scene", () => {
    const scene = new THREE.Scene();
    const pool = createLightPool(scene);
    const expected = 1 + POOL_SIZES.ground + POOL_SIZES.pumpkins + POOL_SIZES.halos;
    expect(pool.all()).toHaveLength(expected);
    expect(scene.children.filter((c) => c instanceof THREE.PointLight)).toHaveLength(expected);
    expect(pool.all().every((l) => l.intensity === 0)).toBe(true);
  });

  it("hands out halos until exhausted and takes them back, without adding lights", () => {
    const scene = new THREE.Scene();
    const pool = createLightPool(scene);
    const lights = Array.from({ length: POOL_SIZES.halos + 2 }, (_, i) => pool.claimHalo(0xff0000, 5, { x: i, y: 1, z: 0 }));
    expect(lights.filter((l) => l !== null)).toHaveLength(POOL_SIZES.halos);
    expect(lights.slice(-2)).toEqual([null, null]);
    const first = lights[0];
    if (!first) throw new Error("no halo");
    expect([first.color.getHex(), first.intensity, first.position.x]).toEqual([0xff0000, 5, 0]);
    pool.releaseHalo(first);
    expect(first.intensity).toBe(0);
    expect(pool.claimHalo(0x00ff00, 3, { x: 9, y: 1, z: 9 })).toBe(first);
    expect(scene.children.filter((c) => c instanceof THREE.PointLight)).toHaveLength(pool.all().length);
  });
});

describe("torch maths", () => {
  it("keeps a soft, wide light pool", () => {
    expect(TORCH_LIGHT.distance).toBeGreaterThanOrEqual(14);
    expect(TORCH_LIGHT.decay).toBeLessThanOrEqual(1.3);
  });

  it("finds the ground point under the screen centre, and nothing in the sky", () => {
    const camera = overheadCamera();
    const centre = groundPoint(camera, { x: 0, y: 0 });
    expect(centre?.x).toBeCloseTo(3, 3);
    expect(centre?.z).toBeCloseTo(4, 3);
    const horizon = new THREE.PerspectiveCamera(55, 1, 0.1, 250);
    horizon.position.set(0, 2, 0);
    horizon.lookAt(0, 2, -10);
    expect(groundPoint(horizon, { x: 0, y: 0.5 })).toBeNull();
  });
});

describe("createTorch", () => {
  it("follows the pointer at full strength, pulsing and tinted like the flame", () => {
    const light = new THREE.PointLight();
    const torch = createTorch(light);
    torch.aim({ x: 2, z: -1 });
    for (let i = 0; i < 60; i += 1) torch.update(1000 + i * 16, 1 / 60, 1, { x: 0, z: 0 });
    const last = flameState(1000 + 59 * 16);
    expect(torch.presence()).toBe(1);
    expect([light.position.x, light.position.y, light.position.z]).toEqual([2, TORCH.height, -1]);
    expect(light.intensity).toBeCloseTo(TORCH_LIGHT.intensity * last.intensity, 10);
    expect(light.color.getHex()).toBe(flameColor(last.warmth, new THREE.Color()).getHex());
  });

  it("fades to a dim lantern following the camera target when the pointer leaves", () => {
    const light = new THREE.PointLight();
    const torch = createTorch(light, { reducedMotion: true });
    torch.aim({ x: 5, z: 5 });
    torch.update(0, 1 / 60, 1, { x: 0, z: 0 });
    torch.aim(null);
    torch.update(16, 1 / 60, 1, { x: -3, z: 7 });
    expect(torch.presence()).toBe(TORCH.idlePresence);
    expect(torch.position()).toEqual({ x: -3, z: 7 });
    expect(light.intensity).toBe(TORCH_LIGHT.intensity * TORCH.idlePresence);
  });

  it("goes out completely in broad daylight (strength 0) and never exceeds its maximum", () => {
    const light = new THREE.PointLight();
    const torch = createTorch(light, { reducedMotion: true });
    torch.aim({ x: 0, z: 0 });
    torch.update(0, 1, 0, { x: 0, z: 0 });
    expect(light.intensity).toBe(0);
    torch.update(0, 1, 5, { x: 0, z: 0 });
    expect(light.intensity).toBe(TORCH_LIGHT.intensity);
  });
});

describe("torch flame", () => {
  it("shows a bright flame and its halo at the torch position in the night, hidden when the torch is out", () => {
    const light = new THREE.PointLight();
    const flame = buildTorchFlame();
    const torch = createTorch(light, { reducedMotion: true, flame });
    torch.aim({ x: 4, z: -2 });
    torch.update(0, 1, 1, { x: 0, z: 0 });
    expect([flame.group.visible, flame.group.position.x, flame.group.position.y, flame.group.position.z]).toEqual([true, 4, TORCH.height, -2]);
    expect((flame.halo.material as THREE.MeshBasicMaterial).opacity).toBeCloseTo(FLAME.haloOpacity * STEADY_FLAME.intensity, 10);
    expect((flame.halo.material as THREE.MeshBasicMaterial).blending).toBe(THREE.AdditiveBlending);
    expect((flame.core.material as THREE.MeshBasicMaterial).fog).toBe(false);
    torch.update(0, 1, 0, { x: 0, z: 0 });
    expect(flame.group.visible).toBe(false);
  });

  it("turns its halo towards the camera", () => {
    const camera = overheadCamera();
    const flame = buildTorchFlame();
    const torch = createTorch(new THREE.PointLight(), { reducedMotion: true, flame, camera });
    torch.aim({ x: 0, z: 0 });
    torch.update(0, 1, 1, { x: 0, z: 0 });
    expect(flame.halo.quaternion.angleTo(camera.quaternion)).toBeCloseTo(0, 6);
  });
});

describe("flame maths", () => {
  const T = fc.double({ min: 0, max: 1e9, noNaN: true });

  it("pulses deterministically within its bounds", () => {
    expect(flameState(1234)).toEqual(flameState(1234));
    expect(flameState(Number.NaN)).toEqual(flameState(0));
    fc.assert(
      fc.property(T, (t) => {
        const s = flameState(t);
        return s.intensity >= 0.7 && s.intensity <= 1.1 && s.warmth >= 0 && s.warmth <= 1 && s.stretch >= 0.85 && s.stretch <= 1.2;
      }),
    );
  });

  it("never repeats on a short period (organic rhythm)", () => {
    const samples = Array.from({ length: 200 }, (_, i) => flameState(i * 50).intensity);
    for (const lag of [1, 2, 5, 10, 20]) expect(samples.some((v, i) => i + lag < samples.length && Math.abs(v - (samples[i + lag] ?? v)) > 0.01)).toBe(true);
    expect(new Set(samples.map((v) => v.toFixed(3))).size).toBeGreaterThan(50);
  });

  it("goes from warm yellow to amber", () => {
    expect(flameColor(0, new THREE.Color()).getHex()).toBe(FLAME.warm);
    expect(flameColor(1, new THREE.Color()).getHex()).toBe(FLAME.amber);
    expect(flameColor(5, new THREE.Color()).getHex()).toBe(FLAME.amber);
  });

  it("shapes a teardrop: closed base and pointed tip", () => {
    const profile = flameProfile(0.4, 0.1);
    expect(profile[0]?.x).toBe(0);
    expect(profile.at(-1)?.x).toBeCloseTo(0, 10);
    expect(profile.at(-1)?.y).toBeCloseTo(0.4, 10);
    expect(Math.max(...profile.map((p) => p.x))).toBeCloseTo(0.1, 2);
    const flame = buildTorchFlame();
    expect(flame.outer.geometry).toBeInstanceOf(THREE.LatheGeometry);
    flame.animate(STEADY_FLAME, 0, null);
    expect(flame.group.visible).toBe(false);
  });
});

describe("attachTorch (DOM)", () => {
  it("aims at the ground under the pointer and lets go when it leaves", () => {
    const canvas = document.createElement("canvas");
    canvas.getBoundingClientRect = () => RECT;
    const aims: Array<{ x: number; z: number } | null> = [];
    const detach = attachTorch(canvas, overheadCamera(), { aim: (p) => aims.push(p), update: () => undefined, position: () => ({ x: 0, z: 0 }), presence: () => 0 });
    canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 400, clientY: 300 }));
    canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 900, clientY: 300 }));
    canvas.dispatchEvent(new PointerEvent("pointerleave"));
    detach();
    canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 400, clientY: 300 }));
    expect(aims).toHaveLength(3);
    expect(aims[0]?.x).toBeCloseTo(3, 3);
    expect(aims.slice(1)).toEqual([null, null]);
  });
});
