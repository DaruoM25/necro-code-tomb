import { describe, expect, it } from "vitest";
import { TRANSITION_SECONDS, createAtmosphere } from "../../public/js/3d/atmosphere.js";
import { between, hashString, seededRandom } from "../../public/js/3d/random.js";
import { PRESETS, SKY_STOPS, THREAT_SCORE, approach, blendWeather, lerpColor, projectedScore, purification, skyColor, weatherForRatio } from "../../public/js/3d/weather.js";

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

describe("purification presets", () => {
  it("starts in a dark night-blue crypt and ends in a clear azure-gold daybreak", () => {
    expect(Object.keys(PRESETS)).toEqual(["night", "day"]);
    expect([PRESETS.night.sky, PRESETS.day.sky]).toEqual([0x0f172a, 0xb8d4e8]);
    expect(SKY_STOPS.map(([, c]) => c)).toEqual([0x0f172a, 0x1e293b, 0xb8d4e8]);
    expect(Math.min(...rgb(PRESETS.day.sky))).toBeGreaterThan(150);
  });

  it("uses the requested light and fog ranges", () => {
    expect([PRESETS.night.ambient.intensity, PRESETS.day.ambient.intensity]).toEqual([0.25, 0.75]);
    expect([PRESETS.night.sun.intensity, PRESETS.day.sun.intensity]).toEqual([0.35, 1.8]);
    expect([PRESETS.night.fog.density, PRESETS.day.fog.density]).toEqual([0.022, 0.007]);
    expect([PRESETS.day.torch, PRESETS.day.spectral, PRESETS.day.darkness]).toEqual([0, 0, 0]);
  });

  it("always paints the sky in the fog colour, so the ground melts into the horizon", () => {
    for (const preset of Object.values(PRESETS)) expect(preset.sky).toBe(preset.fog.color);
    for (const r of [0, 0.2, 0.35, 0.5, 0.99]) expect(weatherForRatio(r).sky).toBe(weatherForRatio(r).fog.color);
  });
});

describe("weatherForRatio", () => {
  it("goes from night (0) to the locked daybreak (1), through the slate stop", () => {
    expect(weatherForRatio(0)).toEqual(PRESETS.night);
    expect(weatherForRatio(1)).toEqual(PRESETS.day);
    expect(skyColor(0.35)).toBe(0x1e293b);
    expect(weatherForRatio(0.35).sky).toBe(0x1e293b);
  });

  it("interpolates linearly every light component", () => {
    const half = weatherForRatio(0.5);
    expect(half.ambient.intensity).toBeCloseTo(0.5, 10);
    expect(half.sun.intensity).toBeCloseTo(1.075, 10);
    expect(half.fog.density).toBeCloseTo(0.0145, 10);
    expect(lerpColor(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(blendWeather(PRESETS.day, PRESETS.night, 1)).toEqual(PRESETS.night);
  });

  it("clamps out-of-range and invalid ratios", () => {
    expect(weatherForRatio(-2)).toEqual(PRESETS.night);
    expect(weatherForRatio(7)).toEqual(PRESETS.day);
    expect(weatherForRatio(Number.NaN)).toEqual(PRESETS.night);
  });
});

describe("purification", () => {
  it("counts cursed and aging tombs as threats, healthy ones never", () => {
    const files = [file("c.ts", 90), file("a.ts", THREAT_SCORE), file("h.ts", THREAT_SCORE - 1)];
    expect(purification(files, () => false)).toEqual({ total: 2, exorcised: 0, ratio: 0 });
    expect(purification(files, (p) => p === "a.ts")).toEqual({ total: 2, exorcised: 1, ratio: 0.5 });
    expect(purification(files, (p) => p === "h.ts").ratio).toBe(0);
    expect(purification([file("h.ts", 10)], () => false).ratio).toBe(1);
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

describe("createAtmosphere: one visible step per exorcised threat", () => {
  const files = [file("cursed.ts", 90, 100), file("aging.ts", 50, 100), file("old.ts", 40, 100), file("calm.ts", 10, 200)];

  it("starts in the night, with the threats still to purify", () => {
    const sky = createAtmosphere({ files, totalScore: 37, isExorcised: () => false, reducedMotion: true });
    expect([sky.target(), sky.cursedLeft()]).toEqual([0, 1]);
    expect(sky.step(1)).toEqual(PRESETS.night);
    expect(sky.describe()).toBe("Nuit noire de sang · 1 tombe maudite à exorciser · Purification 0/3 · Haunt Score réel 37");
  });

  it("brightens at each orange or red exorcism, then locks the clear daybreak", () => {
    const done = new Set<string>();
    const sky = createAtmosphere({ files, totalScore: 37, isExorcised: (p) => done.has(p), reducedMotion: true });
    const ambient: number[] = [sky.step(1).ambient.intensity];
    for (const path of ["aging.ts", "old.ts", "cursed.ts"]) {
      done.add(path);
      sky.refresh();
      ambient.push(sky.step(1).ambient.intensity);
    }
    const steps = ambient.slice(1).map((v, i) => v - (ambient[i] ?? 0));
    expect(steps.every((d) => d > 0)).toBe(true);
    for (const d of steps) expect(d).toBeCloseTo(0.5 / 3, 10);
    expect(sky.step(1)).toEqual(PRESETS.day);
    expect(sky.describe()).toBe("Aube claire · Purification 3/3 · Haunt Score réel 37 · Projection après exorcismes : 1");
  });

  it("says misty dawn while aging tombs remain and no cursed one", () => {
    const sky = createAtmosphere({ files: [file("a.ts", 70), file("b.ts", 60)], totalScore: 65, isExorcised: (p) => p === "a.ts", reducedMotion: true });
    expect(sky.target()).toBe(50);
    expect(sky.describe()).toBe("Aube brumeuse · Purification 1/2 · Haunt Score réel 65 · Projection après exorcismes : 30");
  });

  it("is already the daybreak for a crypt without threats", () => {
    const sky = createAtmosphere({ files: [file("a.ts", 10)], totalScore: 10, isExorcised: () => false, reducedMotion: true });
    expect(sky.step(1)).toEqual(PRESETS.day);
    expect(sky.describe()).toBe("Aube claire · Haunt Score réel 10");
  });

  it("brightens gradually after an exorcism, instantly under reduced motion", () => {
    const done = new Set<string>();
    const slow = createAtmosphere({ files, totalScore: 37, isExorcised: (p) => done.has(p), reducedMotion: false });
    done.add("cursed.ts");
    done.add("aging.ts");
    done.add("old.ts");
    slow.refresh();
    expect(slow.current()).toBe(0);
    slow.step(TRANSITION_SECONDS / 5);
    expect(slow.current()).toBe(20);
    for (let i = 0; i < 400; i += 1) slow.step(1 / 60);
    expect(slow.current()).toBe(slow.target());
  });
});
