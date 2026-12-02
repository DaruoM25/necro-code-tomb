import fc from "fast-check";
import { describe, it } from "vitest";
import { LAYOUT, placeTombs, tombHeight, tombTilt } from "../../public/js/3d/layout.js";
import { bandOf, type Stele } from "../../public/js/model.js";

const pathArb = fc
  .tuple(fc.constantFrom("src", "lib", "fixtures", "tests", ""), fc.stringMatching(/^[a-z]{1,6}$/))
  .map(([dir, name]) => (dir === "" ? `${name}.ts` : `${dir}/${name}.ts`));
const steleArb: fc.Arbitrary<Stele> = fc.record({
  path: pathArb,
  score: fc.integer({ min: 0, max: 100 }),
  daysInactive: fc.nat(3000),
  maxCC: fc.nat(80),
  hasTest: fc.boolean(),
});
/** Unique paths, as in a real necro-state.json. */
const filesArb = fc.uniqueArray(steleArb, { selector: (s) => s.path, maxLength: 40 });

describe("crypt layout properties", () => {
  it("places every file exactly once, with its band", () => {
    fc.assert(
      fc.property(filesArb, (files) => {
        const { tombs } = placeTombs(files);
        const paths = tombs.map((t) => t.path).sort();
        const expected = files.map((f) => f.path).sort();
        const bands = tombs.every((t) => t.band === bandOf(files.find((f) => f.path === t.path)?.score ?? -1));
        return JSON.stringify(paths) === JSON.stringify(expected) && bands;
      }),
    );
  });

  it("never lets two tomb footprints, or a tomb and a zone marker, overlap", () => {
    fc.assert(
      fc.property(filesArb, (files) => {
        const { tombs, aisles } = placeTombs(files);
        const tombsApart = tombs.every((a, i) =>
          tombs.every((b, j) => j <= i || Math.hypot(a.x - b.x, a.z - b.z) >= (a.footprint + b.footprint) / 2 + 0.5),
        );
        const markersApart = aisles.every((m) => tombs.every((t) => Math.hypot(t.x - m.entranceX, t.z - m.z) >= t.footprint / 2 + 0.8));
        return tombsApart && markersApart;
      }),
      { numRuns: 200 },
    );
  });

  it("is deterministic and independent of the input order", () => {
    fc.assert(
      fc.property(filesArb, (files) => JSON.stringify(placeTombs(files)) === JSON.stringify(placeTombs([...files].reverse()))),
    );
  });

  it("keeps all tombstones of a zone in contiguous rows of one aisle", () => {
    fc.assert(
      fc.property(filesArb, (files) => {
        const { tombs, aisles } = placeTombs(files);
        const zonesInOrder = [...new Set(tombs.map((t) => t.zone))];
        const zMonotonic = tombs.every((t, i) => i === 0 || (tombs[i - 1]?.z ?? -Infinity) <= t.z + 1e-9);
        return JSON.stringify(zonesInOrder) === JSON.stringify(aisles.map((a) => a.zone)) && zMonotonic;
      }),
    );
  });

  it("height is monotonic in the score and tilt magnitude in inactivity, both bounded", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), fc.nat(5000), fc.nat(5000), fc.nat(50), (s1, s2, d1, d2, i) => {
        const heights = s1 > s2 || tombHeight(s1) <= tombHeight(s2);
        const tilts = d1 > d2 || Math.abs(tombTilt(d1, i)) <= Math.abs(tombTilt(d2, i));
        const bounded = tombHeight(s1) >= LAYOUT.minHeight && tombHeight(s1) <= LAYOUT.maxHeight && Math.abs(tombTilt(d1, i)) <= LAYOUT.maxTilt + 1e-12;
        return heights && tilts && bounded;
      }),
    );
  });
});
