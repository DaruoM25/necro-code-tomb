// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { LIMITS, applyInput, cameraPosition, initialOrbit, stepCamera, type OrbitInput } from "../../public/js/3d/controls.js";
import { attachControls } from "../../public/js/3d/input.js";

const settle = (state: ReturnType<typeof initialOrbit>, frames = 600) => {
  let s = state;
  for (let i = 0; i < frames; i += 1) s = stepCamera(s, 1 / 60);
  return s;
};

describe("orbit maths", () => {
  it("starts inside the bounds, clamping the requested distance", () => {
    expect(initialOrbit(1).distance).toBe(LIMITS.distanceMin);
    expect(initialOrbit(999).distance).toBe(LIMITS.distanceMax);
    expect(initialOrbit(20).velocity).toEqual({ azimuth: 0, polar: 0, distance: 0, x: 0, z: 0 });
  });

  it("turns a drag into inertia that moves the camera then fades out", () => {
    const start = initialOrbit(20);
    const pushed = applyInput(start, { kind: "rotate", dx: 100, dy: 0 });
    expect(pushed.azimuth).toBe(start.azimuth);
    const moved = settle(pushed);
    expect(moved.azimuth).toBeLessThan(start.azimuth);
    expect(moved.velocity.azimuth).toBe(0);
    expect(settle(moved, 10).azimuth).toBe(moved.azimuth);
  });

  it("moves immediately and without drift under prefers-reduced-motion", () => {
    const start = initialOrbit(20);
    const moved = applyInput(start, { kind: "rotate", dx: 100, dy: 0 }, { reducedMotion: true });
    expect(moved.azimuth).toBeCloseTo(start.azimuth - 100 * LIMITS.rotateSpeed, 10);
    expect(stepCamera(moved, 1 / 60)).toEqual(moved);
  });

  it("clamps the polar angle above the ground and the zoom distance", () => {
    const up = applyInput(initialOrbit(20), { kind: "rotate", dx: 0, dy: 10_000 }, { reducedMotion: true });
    const down = applyInput(initialOrbit(20), { kind: "rotate", dx: 0, dy: -10_000 }, { reducedMotion: true });
    expect([up.polar, down.polar]).toEqual([LIMITS.polarMin, LIMITS.polarMax]);
    const far = applyInput(initialOrbit(20), { kind: "zoom", delta: 1e6 }, { reducedMotion: true });
    const near = applyInput(initialOrbit(20), { kind: "zoom", delta: -1e6 }, { reducedMotion: true });
    expect([far.distance, near.distance]).toEqual([LIMITS.distanceMax, LIMITS.distanceMin]);
  });

  it("pans the target relative to the view and keeps it inside the crypt", () => {
    let s = initialOrbit(20);
    for (let i = 0; i < 500; i += 1) s = applyInput(s, { kind: "pan", dx: 1, dz: 0 }, { reducedMotion: true, targetRadius: 10 });
    expect(Math.hypot(s.targetX, s.targetZ)).toBeCloseTo(10, 6);
  });

  it("places the camera on the orbit sphere around the target", () => {
    const s = { ...initialOrbit(10), targetX: 2, targetZ: -3 };
    const p = cameraPosition(s);
    expect(Math.hypot(p.x - 2, p.y, p.z + 3)).toBeCloseTo(10, 10);
    expect(p.y).toBeGreaterThan(0);
  });
});

describe("attachControls (DOM)", () => {
  const record = () => {
    const element = document.createElement("canvas");
    document.body.append(element);
    const inputs: OrbitInput[] = [];
    const detach = attachControls(element, (input) => inputs.push(input));
    return { element, inputs, detach };
  };
  const pointer = (type: string, x: number, y: number) => new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true });

  it("maps a drag to rotate inputs, only while the pointer is pressed", () => {
    const { element, inputs } = record();
    element.dispatchEvent(pointer("pointermove", 10, 10));
    element.dispatchEvent(pointer("pointerdown", 10, 10));
    element.dispatchEvent(pointer("pointermove", 25, 4));
    element.dispatchEvent(pointer("pointerup", 25, 4));
    element.dispatchEvent(pointer("pointermove", 90, 90));
    expect(inputs).toEqual([{ kind: "rotate", dx: 15, dy: -6 }]);
  });

  it("maps the wheel to zoom and prevents page scrolling", () => {
    const { element, inputs } = record();
    const wheel = new WheelEvent("wheel", { deltaY: 120, cancelable: true });
    element.dispatchEvent(wheel);
    expect(inputs).toEqual([{ kind: "zoom", delta: 120 }]);
    expect(wheel.defaultPrevented).toBe(true);
  });

  it("maps arrows, WASD/ZQSD and +/- keys, ignoring others", () => {
    const { element, inputs } = record();
    const keys: ReadonlyArray<readonly [string, string]> = [["ArrowUp", ""], ["KeyQ", "q"], ["KeyD", "d"], ["Equal", "+"], ["Minus", "-"], ["KeyX", "x"]];
    for (const [code, key] of keys) {
      element.dispatchEvent(new KeyboardEvent("keydown", { code, key, cancelable: true }));
    }
    expect(inputs).toEqual([
      { kind: "pan", dx: 0, dz: -1 },
      { kind: "pan", dx: -1, dz: 0 },
      { kind: "pan", dx: 1, dz: 0 },
      { kind: "zoom", delta: -120 },
      { kind: "zoom", delta: 120 },
    ]);
  });

  it("stops listening once detached", () => {
    const { element, inputs, detach } = record();
    detach();
    element.dispatchEvent(new WheelEvent("wheel", { deltaY: 1 }));
    element.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp" }));
    expect(inputs).toEqual([]);
  });
});
