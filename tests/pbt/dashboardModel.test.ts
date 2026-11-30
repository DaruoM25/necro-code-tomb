import fc from "fast-check";
import { describe, it } from "vitest";
import { ALL_ZONES, BANDS, bandOf, filterFiles, isExorcisable, zoneOf, type BandId, type Stele } from "../../public/js/model.js";

const ORDER: readonly BandId[] = ["healthy", "aging", "cursed"];
const scoreArb = fc.integer({ min: 0, max: 100 });
const steleArb: fc.Arbitrary<Stele> = fc.record({
  path: fc.constantFrom("src/a.ts", "src/b.ts", "lib/c.ts", "root.ts", "lib/deep/d.ts"),
  score: scoreArb,
  daysInactive: fc.nat(2000),
  maxCC: fc.nat(60),
  hasTest: fc.boolean(),
});
const bandsArb = fc.subarray([...ORDER]).map((list) => new Set<BandId>(list));
const zoneArb = fc.constantFrom(ALL_ZONES, "src", "lib", "(racine)", "missing");

describe("dashboard model properties", () => {
  it("every score 0-100 falls in exactly one declared band, matching bandOf", () => {
    fc.assert(
      fc.property(scoreArb, (score) => {
        const matching = BANDS.filter((band) => score >= band.min && score <= band.max);
        return matching.length === 1 && matching[0]?.id === bandOf(score);
      }),
    );
  });

  it("bands are monotonic in the score", () => {
    fc.assert(fc.property(scoreArb, scoreArb, (a, b) => a > b || ORDER.indexOf(bandOf(a)) <= ORDER.indexOf(bandOf(b))));
  });

  it("isExorcisable is exactly 'not healthy'", () => {
    fc.assert(fc.property(steleArb, (file) => isExorcisable(file) === (bandOf(file.score) !== "healthy")));
  });

  it("filtering returns a sorted subset that respects zone and bands", () => {
    fc.assert(
      fc.property(fc.array(steleArb, { maxLength: 30 }), zoneArb, bandsArb, (files, zone, bands) => {
        const result = filterFiles(files, { zone, bands });
        const subset = result.every((file) => files.includes(file));
        const respected = result.every((file) => (zone === ALL_ZONES || zoneOf(file.path) === zone) && bands.has(bandOf(file.score)));
        const sorted = result.every((file, i) => i === 0 || (result[i - 1]?.score ?? 101) >= file.score);
        const complete = files.filter((f) => (zone === ALL_ZONES || zoneOf(f.path) === zone) && bands.has(bandOf(f.score))).length === result.length;
        return subset && respected && sorted && complete;
      }),
    );
  });

  it("no filter keeps every file, and filtering is idempotent", () => {
    fc.assert(
      fc.property(fc.array(steleArb, { maxLength: 30 }), zoneArb, bandsArb, (files, zone, bands) => {
        const everything = filterFiles(files, { zone: ALL_ZONES, bands: new Set(ORDER) }).length === files.length;
        const once = filterFiles(files, { zone, bands });
        return everything && JSON.stringify(filterFiles(once, { zone, bands })) === JSON.stringify(once);
      }),
    );
  });
});
