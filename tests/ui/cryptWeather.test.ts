import { describe, expect, it } from "vitest";
import { TRANSITION_SECONDS, createAtmosphere } from "../../public/js/3d/atmosphere.js";
import { between, hashString, seededRandom } from "../../public/js/3d/random.js";
import { DAY_SCORE, NIGHT_SCORE, PRESETS, approach, blendWeather, lerpColor, projectedScore, weatherFor } from "../../public/js/3d/weather.js";

const file = (path: string, score: number, lines?: number) => ({ path, score, daysInactive: 0, maxCC: 0, hasTest: false, ...(lines === undefined ? {} : { lines }) });
const rgb = (hex: number) => [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff] as const;

describe("random", () => {
  it("hashes with FNV-1a (reference values)", () => {
    expect(hashString("")).toBe(0x811c9dc5);
    expect(hashString("a")).toBe(0xe40c292c);
    expect(hashString("src/a.ts")).not.toBe(hashString("src/b.ts"));
  });

  it("replays the same sequence for the same seed", () => {
    const a = seededRandom("fixtures/cursed.ts");
    const b = seededRandom("fixtures/cursed.ts");
    const seqA = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(seqA);
    expect(between(() => 0.5, 2, 4)).toBe(3);
  });
});

describe("Halloween skies", () => {
  it("keeps the azure sky for the purified daybreak only; debt skies stay warm or dark", () => {
    expect(Object.keys(PRESETS)).toEqual(["day", "dusk", "dawn", "night"]);
    for (const preset of [PRESETS.dusk, PRESETS.dawn, PRESETS.night]) {
      const [r, , b] = rgb(preset.sky);
      expect(b).toBeLessThanOrEqual(r);
    }
    const [r, g, b] = rgb(PRESETS.day.sky);
    expect(b).toBeGreaterThan(r);
    expect(Math.min(r, g, b)).toBeGreaterThan(150);
  });

  it("bathes the clear day in strong, contrasted light with an almost clear fog", () => {
    expect([PRESETS.day.ambient.intensity, PRESETS.day.sun.intensity]).toEqual([0.75, 1.8]);
    expect(PRESETS.day.fog.density).toBeLessThan(PRESETS.dusk.fog.density / 2);
    expect([PRESETS.day.torch, PRESETS.day.spectral, PRESETS.day.darkness]).toEqual([0, 0, 0]);
  });

  it("always paints the sky in the fog colour, so the ground melts into the horizon", () => {
    for (const preset of Object.values(PRESETS)) expect(preset.sky).toBe(preset.fog.color);
  });

  it("makes the night dark enough for the torch: ink sky, thick fog, faint moonlight", () => {
    expect(rgb(PRESETS.night.sky).every((c) => c < 12)).toBe(true);
    expect(PRESETS.night.fog.density).toBeGreaterThan(PRESETS.dawn.fog.density);
    expect(PRESETS.night.ambient.intensity).toBeGreaterThan(0);
    expect(PRESETS.night.ambient.intensity).toBeLessThan(0.1);
    expect([PRESETS.night.torch, PRESETS.night.darkness]).toEqual([1, 1]);
  });
});

describe("weatherFor", () => {
  it("is clear day below 25, golden dusk at 35, misty dawn at 55, blood-black night from 76", () => {
    expect(weatherFor(0)).toEqual(PRESETS.day);
    expect(weatherFor(DAY_SCORE - 1)).toEqual(PRESETS.day);
    expect(weatherFor(DAY_SCORE).darkness).toBeGreaterThan(0);
    expect(weatherFor(35)).toEqual(PRESETS.dusk);
    expect(weatherFor(55)).toEqual(PRESETS.dawn);
    expect(weatherFor(NIGHT_SCORE)).toEqual(PRESETS.night);
    expect(weatherFor(100)).toEqual(PRESETS.night);
  });

  it("clamps out-of-range and invalid scores", () => {
    expect(weatherFor(-20)).toEqual(PRESETS.day);
    expect(weatherFor(250)).toEqual(PRESETS.night);
    expect(weatherFor(Number.NaN)).toEqual(PRESETS.night);
  });

  it("interpolates between presets", () => {
    const mid = weatherFor(45);
    expect(mid.fog.density).toBeCloseTo((PRESETS.dusk.fog.density + PRESETS.dawn.fog.density) / 2, 10);
    expect(lerpColor(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(blendWeather(PRESETS.dusk, PRESETS.night, 1)).toEqual(PRESETS.night);
  });
});

describe("projectedScore and approach", () => {
  const files = [file("a.ts", 90, 100), file("b.ts", 10, 300)];

  it("is the line-weighted mean, exorcised files counting as purified", () => {
    expect(projectedScore(files, () => false)).toBe(30);
    expect(projectedScore(files, (p) => p === "a.ts")).toBe(8);
    expect(projectedScore([file("a.ts", 80), file("b.ts", 20)], () => false)).toBe(50);
    expect(projectedScore([], () => false)).toBe(0);
  });

  it("moves without overshoot, instantly with no duration", () => {
    expect(approach(90, 30, 1.5, 3)).toBe(40);
    expect(approach(90, 30, 10, 3)).toBe(30);
    expect(approach(30, 90, 0.3, 0)).toBe(90);
  });
});

describe("createAtmosphere: night while a cursed tomb remains", () => {
  const files = [file("cursed.ts", 90, 100), file("aging.ts", 50, 100), file("calm.ts", 10, 200)];

  it("stays in the blood-black night even when the mean score is low", () => {
    const sky = createAtmosphere({ files, totalScore: 24, isExorcised: () => false, reducedMotion: true });
    expect([sky.target(), sky.cursedLeft()]).toEqual([100, 1]);
    expect(sky.step(1)).toEqual(PRESETS.night);
    expect(sky.describe()).toBe("Nuit noire de sang · 1 tombe maudite à exorciser · Haunt Score réel 24");
  });

  it("keeps the night while other files are exorcised, then dawns once the last cursed tomb is", () => {
    const done = new Set<string>();
    const sky = createAtmosphere({ files, totalScore: 40, isExorcised: (p) => done.has(p), reducedMotion: true });
    done.add("aging.ts");
    sky.refresh();
    expect(sky.target()).toBe(100);
    expect(sky.describe()).toBe("Nuit noire de sang · 1 tombe maudite à exorciser · Haunt Score réel 40 · Projection après exorcismes : 28");
    done.add("cursed.ts");
    sky.refresh();
    expect([sky.cursedLeft(), sky.projection(), sky.target()]).toEqual([0, 5, 5]);
    expect(sky.step(1)).toEqual(PRESETS.day);
    expect(sky.describe()).toBe("Aube claire · Haunt Score réel 40 · Projection après exorcismes : 5");
  });

  it("gives a misty dawn to a repository without cursed files, never the night", () => {
    const sky = createAtmosphere({ files: [file("a.ts", 70), file("b.ts", 60)], totalScore: 65, isExorcised: () => false, reducedMotion: true });
    expect(sky.target()).toBe(65);
    expect(sky.describe()).toBe("Aube brumeuse · Haunt Score réel 65");
    expect(sky.step(1).darkness).toBeLessThan(1);
  });

  it("brightens gradually after the last cursed exorcism, instantly under reduced motion", () => {
    const done = new Set<string>();
    const slow = createAtmosphere({ files, totalScore: 40, isExorcised: (p) => done.has(p), reducedMotion: false });
    done.add("cursed.ts");
    slow.refresh();
    expect(slow.current()).toBe(100);
    slow.step(TRANSITION_SECONDS / 5);
    expect(slow.current()).toBe(80);
    for (let i = 0; i < 400; i += 1) slow.step(1 / 60);
    expect(slow.current()).toBe(slow.target());
  });
});
