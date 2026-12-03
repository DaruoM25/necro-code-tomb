import fc from "fast-check";
import { describe, it } from "vitest";
import { seededRandom } from "../../public/js/3d/random.js";
import { approach, projectedScore, purification, weatherForRatio } from "../../public/js/3d/weather.js";
import type { Stele } from "../../public/js/model.js";

const scoreArb = fc.double({ min: 0, max: 100, noNaN: true });
const ratioArb = fc.double({ min: 0, max: 1, noNaN: true });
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
  it("every purification step brightens: light grows, darkness, fog and torch never grow", () => {
    fc.assert(
      fc.property(ratioArb, ratioArb, (a, b) => {
        const [less, more] = a <= b ? [weatherForRatio(a), weatherForRatio(b)] : [weatherForRatio(b), weatherForRatio(a)];
        return (
          more.darkness <= less.darkness + 1e-12 &&
          more.fog.density <= less.fog.density + 1e-12 &&
          more.torch <= less.torch + 1e-12 &&
          more.ambient.intensity >= less.ambient.intensity - 1e-12 &&
          more.sun.intensity >= less.sun.intensity - 1e-12
        );
      }),
    );
  });

  it("is continuous: a tiny ratio change gives a tiny weather change", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 0.9999, noNaN: true }), (r) => {
        const a = weatherForRatio(r);
        const b = weatherForRatio(r + 0.0001);
        return Math.abs(a.darkness - b.darkness) < 0.001 && Math.abs(a.fog.density - b.fog.density) < 0.0001 && Math.abs(a.ambient.intensity - b.ambient.intensity) < 0.001;
      }),
    );
  });

  it("every numeric output stays within its requested range", () => {
    fc.assert(
      fc.property(ratioArb, (r) => {
        const w = weatherForRatio(r);
        return (
          [w.darkness, w.torch, w.spectral].every((v) => v >= 0 && v <= 1) &&
          w.fog.density >= 0.007 - 1e-12 && w.fog.density <= 0.022 + 1e-12 &&
          w.ambient.intensity >= 0.25 - 1e-12 && w.ambient.intensity <= 0.75 + 1e-12 &&
          w.sun.intensity >= 0.35 - 1e-12 && w.sun.intensity <= 1.8 + 1e-12
        );
      }),
    );
  });

  it("the purification ratio stays in [0, 1] and only grows with exorcisms", () => {
    fc.assert(
      fc.property(filesArb, fc.nat(30), (files, count) => {
        const some = new Set(files.slice(0, count).map((f) => f.path));
        const more = new Set(files.slice(0, count + 1).map((f) => f.path));
        const a = purification(files, (p) => some.has(p));
        const b = purification(files, (p) => more.has(p));
        return a.ratio >= 0 && a.ratio <= 1 && b.ratio >= a.ratio && a.exorcised <= a.total;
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
