import fc from "fast-check";
import { describe, it } from "vitest";
import { LIMITS, applyInput, initialOrbit, stepCamera, type OrbitInput, type OrbitState } from "../../public/js/3d/controls.js";

const inputArb: fc.Arbitrary<OrbitInput> = fc.oneof(
  fc.record({ kind: fc.constant("rotate" as const), dx: fc.integer({ min: -2000, max: 2000 }), dy: fc.integer({ min: -2000, max: 2000 }) }),
  fc.record({ kind: fc.constant("zoom" as const), delta: fc.integer({ min: -5000, max: 5000 }) }),
  fc.record({ kind: fc.constant("pan" as const), dx: fc.integer({ min: -1, max: 1 }), dz: fc.integer({ min: -1, max: 1 }) }),
);
const eventArb = fc.oneof(
  inputArb.map((input) => ({ type: "input" as const, input })),
  fc.double({ min: 0, max: 0.5, noNaN: true }).map((dt) => ({ type: "step" as const, dt })),
);

const inBounds = (s: OrbitState, radius: number): boolean =>
  s.polar >= LIMITS.polarMin &&
  s.polar <= LIMITS.polarMax &&
  s.distance >= LIMITS.distanceMin &&
  s.distance <= LIMITS.distanceMax &&
  Math.hypot(s.targetX, s.targetZ) <= radius + 1e-9 &&
  [s.azimuth, s.polar, s.distance, s.targetX, s.targetZ].every(Number.isFinite);

describe("orbit camera properties", () => {
  it("any sequence of gestures and frames keeps the camera within its bounds", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 60 }), fc.boolean(), fc.integer({ min: 6, max: 40 }), (events, reducedMotion, radius) => {
        let s = initialOrbit(20);
        for (const event of events) {
          s = event.type === "input" ? applyInput(s, event.input, { reducedMotion, targetRadius: radius }) : stepCamera(s, event.dt, { targetRadius: radius });
          if (event.type === "step" && !inBounds(s, radius)) return false;
        }
        return inBounds(stepCamera(s, 1 / 60, { targetRadius: radius }), radius);
      }),
      { numRuns: 300 },
    );
  });

  it("inertia always comes to a complete stop without new input", () => {
    fc.assert(
      fc.property(fc.array(inputArb, { minLength: 1, maxLength: 10 }), (inputs) => {
        let s = inputs.reduce((state, input) => applyInput(state, input), initialOrbit(20));
        for (let i = 0; i < 2000; i += 1) s = stepCamera(s, 1 / 60);
        return Object.values(s.velocity).every((v) => v === 0);
      }),
      { numRuns: 100 },
    );
  });

  it("with reduced motion, frames never move the camera", () => {
    fc.assert(
      fc.property(fc.array(inputArb, { maxLength: 20 }), fc.double({ min: 0, max: 1, noNaN: true }), (inputs, dt) => {
        const s = inputs.reduce((state, input) => applyInput(state, input, { reducedMotion: true }), initialOrbit(20));
        return JSON.stringify(stepCamera(s, dt)) === JSON.stringify(s);
      }),
    );
  });
});
