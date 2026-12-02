import fc from "fast-check";
import { describe, it } from "vitest";
import { seededRandom } from "../../public/js/3d/random.js";
import { approach, projectedScore, weatherFor } from "../../public/js/3d/weather.js";
import type { Stele } from "../../public/js/model.js";

const scoreArb = fc.double({ min: 0, max: 100, noNaN: true });
const fileArb: fc.Arbitrary<Stele> = fc.record({
  path: fc.stringMatching(/^[a-z]{1,8}\.ts$/),
  score: fc.integer({ min: 0, max: 100 }),
  daysInactive: fc.nat(1000),
  maxCC: fc.nat(40),
  hasTest: fc.boolean(),
  lines: fc.integer({ min: 1, max: 2000 }),
});
const filesArb = fc.uniqueArray(fileArb, { selector: (f) => f.path, maxLength: 30 });

describe("weather properties", () => {
  it("darkness, fog density and torch never decrease when the debt grows", () => {
    fc.assert(
      fc.property(scoreArb, scoreArb, (a, b) => {
        const [low, high] = a <= b ? [weatherFor(a), weatherFor(b)] : [weatherFor(b), weatherFor(a)];
        return (
          low.darkness <= high.darkness + 1e-12 &&
          low.fog.density <= high.fog.density + 1e-12 &&
          low.torch <= high.torch + 1e-12 &&
          low.ambient.intensity >= high.ambient.intensity - 1e-12
        );
      }),
    );
  });

  it("is continuous: a tiny score change gives a tiny weather change", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 99.99, noNaN: true }), (s) => {
        const a = weatherFor(s);
        const b = weatherFor(s + 0.01);
        return Math.abs(a.darkness - b.darkness) < 0.01 && Math.abs(a.fog.density - b.fog.density) < 0.001;
      }),
    );
  });

  it("every numeric output stays within its preset range", () => {
    fc.assert(
      fc.property(scoreArb, (s) => {
        const w = weatherFor(s);
        return [w.darkness, w.torch, w.spectral].every((v) => v >= 0 && v <= 1) && w.fog.density > 0 && w.ambient.intensity > 0;
      }),
    );
  });

  it("the projection never exceeds the real score and decreases with each exorcism", () => {
    fc.assert(
      fc.property(filesArb, fc.nat(30), (files, count) => {
        const exorcised = new Set(files.slice(0, count).map((f) => f.path));
        const more = new Set(files.slice(0, count + 1).map((f) => f.path));
        const real = projectedScore(files, () => false);
        const projected = projectedScore(files, (p) => exorcised.has(p));
        return projected <= real && projectedScore(files, (p) => more.has(p)) <= projected && projected >= 0 && projected <= 100;
      }),
    );
  });

  it("approach always lands between current and target and reaches it eventually", () => {
    fc.assert(
      fc.property(scoreArb, scoreArb, fc.double({ min: 0, max: 1, noNaN: true }), (current, target, dt) => {
        const next = approach(current, target, dt, 3);
        let s = current;
        for (let i = 0; i < 400; i += 1) s = approach(s, target, 1 / 60, 3);
        return next >= Math.min(current, target) && next <= Math.max(current, target) && s === target;
      }),
    );
  });

  it("seeded random values always lie in [0, 1)", () => {
    fc.assert(
      fc.property(fc.string(), (seed) => {
        const random = seededRandom(seed);
        return Array.from({ length: 20 }, random).every((v) => v >= 0 && v < 1);
      }),
    );
  });
});
