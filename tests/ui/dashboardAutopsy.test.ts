// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { AUTOPSY, diagnose, exorcismPlan, slugify } from "../../public/js/autopsy.js";
import { createAutopsy, createStele } from "../../public/js/cards.js";
import { setLanguage } from "../../public/js/i18n.js";
import { stele } from "./domHarness.js";

afterEach(() => setLanguage("fr"));

const keys = (file: ReturnType<typeof stele>) => diagnose(file).map((m) => m.key);
const text = (root: Element, selector: string) => [...root.querySelectorAll(selector)].map((n) => n.textContent ?? "");

describe("diagnose", () => {
  it("grades complexity, inactivity and test coverage at the documented thresholds", () => {
    expect(keys(stele("a.ts", 90, { maxCC: AUTOPSY.criticalCC, daysInactive: AUTOPSY.abandonedDays }))).toEqual([
      "finding.complexity.critical",
      "finding.inactivity.abandoned",
      "finding.test.missing",
    ]);
    expect(keys(stele("a.ts", 50, { maxCC: AUTOPSY.highCC, daysInactive: AUTOPSY.dormantDays, hasTest: true }))).toEqual([
      "finding.complexity.high",
      "finding.inactivity.dormant",
      "finding.test.covered",
    ]);
    expect(keys(stele("a.ts", 10, { maxCC: AUTOPSY.moderateCC, daysInactive: 0 })).slice(0, 2)).toEqual(["finding.complexity.moderate", "finding.inactivity.fresh"]);
    expect(keys(stele("a.ts", 5, { maxCC: 1 }))[0]).toBe("finding.complexity.low");
  });

  it("flags large files only when the line count is known", () => {
    expect(diagnose(stele("a.ts", 80, { lines: AUTOPSY.largeLoc }))).toContainEqual({ key: "finding.size.large", params: { loc: AUTOPSY.largeLoc } });
    expect(keys(stele("a.ts", 80))).not.toContain("finding.size.large");
  });
});

describe("exorcismPlan", () => {
  it("announces the branch and EARS spec of the ritual, or none for a healthy file", () => {
    expect(exorcismPlan(stele("src/Legacy Code.ts", 35))).toEqual({
      key: "plan.exorcise",
      params: { branch: "exorcism/src-legacy-code-ts", spec: ".kiro/specs/src-legacy-code-ts" },
    });
    expect(exorcismPlan(stele("ok.ts", 34))).toEqual({ key: "plan.healthy" });
  });

  it("slugs are always Git-ref and folder safe", () => {
    fc.assert(fc.property(fc.string({ maxLength: 300 }), (path) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slugify(path)) && slugify(path).length <= AUTOPSY.maxSlug));
  });
});

describe("createAutopsy (3D inspection panel)", () => {
  it("shows the file, its zone, the coloured gauge, every metric, the debt and the plan", () => {
    const report = createAutopsy(document, stele("src/engine/legacy.ts", 90, { maxCC: 25, daysInactive: 400, lines: 512 }), { canExorcise: true });
    expect(report.classList.contains("stele--cursed")).toBe(true);
    expect(report.querySelector(".stele__name")?.textContent).toBe("legacy.ts");
    const facts = text(report, "dd");
    expect(facts.slice(0, 2)).toEqual(["src/engine/legacy.ts", "src"]);
    expect(facts.slice(2)).toEqual(["400", "25", "512", "Manquant"]);
    const gauge = report.querySelector(".gauge");
    expect([gauge?.getAttribute("role"), gauge?.getAttribute("aria-valuenow"), gauge?.className]).toEqual(["meter", "90", "gauge gauge--cursed"]);
    expect(report.querySelector<HTMLElement>(".gauge__fill")?.style.width).toBe("90%");
    expect(text(report, ".autopsy__heading")).toEqual(["Autopsie de la dette", "Plan d'exorcisme Kiro"]);
    expect(text(report, ".autopsy__findings li")).toHaveLength(4);
    expect(report.querySelector(".autopsy__plan")?.textContent).toContain("exorcism/src-engine-legacy-ts");
    expect(report.querySelector("button[data-action=exorcise]")?.textContent).toBe("Exorciser");
  });

  it("reports a covered file with unknown size, and a healthy one without a ritual", () => {
    const report = createAutopsy(document, stele("ok.ts", 7, { hasTest: true }), { canExorcise: true });
    expect(text(report, "dd").slice(-2)).toEqual(["inconnu", "Couvert"]);
    expect(report.querySelector(".gauge")?.className).toBe("gauge gauge--healthy");
    expect(report.querySelector("button")).toBeNull();
    expect(report.querySelector(".stele__safe")?.textContent).toBe("Périmètre sain");
  });

  it("speaks English for the judges", () => {
    setLanguage("en");
    const report = createAutopsy(document, stele("a.ts", 50), { canExorcise: true });
    expect(text(report, ".autopsy__heading")).toEqual(["Debt autopsy", "Kiro exorcism plan"]);
    expect(text(report, "dd").at(-1)).toBe("Missing");
    expect(report.querySelector("button")?.textContent).toBe("Exorcise");
  });
});

describe("band borders (2D)", () => {
  const css = readFileSync("public/style.css", "utf8");

  it("uses emerald, orange and blood-red borders, and the ectoplasm green only once exorcised", () => {
    expect(css).toMatch(/--healthy:\s*#22c55e/);
    expect(css).toMatch(/--aging:\s*#f97316/);
    expect(css).toMatch(/--cursed:\s*#ef4444/);
    for (const band of ["healthy", "aging", "cursed"]) expect(css).toMatch(new RegExp(`\\.stele--${band}\\s*\\{\\s*--band:\\s*var\\(--${band}\\)`));
    expect(css).toMatch(/\.stele--exorcised\s*\{\s*--band:\s*var\(--ectoplasm\)/);
    const button = /\.stele__exorcise\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(button).toContain("var(--band)");
    expect(button).not.toContain("ectoplasm");
  });

  it("colours the 3D inspection ticket and the autopsy title by band, never green for a cursed tomb", () => {
    const crypt = readFileSync("public/crypt.css", "utf8");
    for (const band of ["healthy", "aging", "cursed"]) expect(crypt).toMatch(new RegExp(`\\.crypt-tooltip\\[data-band="${band}"\\]\\s*\\{\\s*--band:\\s*var\\(--${band}\\)`));
    const ticket = /\.crypt-tooltip\s*\{([^}]*)\}/.exec(crypt)?.[1] ?? "";
    expect(ticket).toContain("var(--band");
    expect(ticket).not.toContain("ectoplasm");
    expect(crypt).toMatch(/\.crypt-tooltip p:first-child\s*\{[^}]*color:\s*var\(--band/);
    expect(crypt).toMatch(/\.autopsy \.stele__name\s*\{\s*color:\s*var\(--band\)/);
  });

  it("gives a not-yet-exorcised card its band class only", () => {
    for (const [score, band] of [[90, "cursed"], [50, "aging"], [10, "healthy"]] as const) {
      const card = createStele(document, stele("a.ts", score), { canExorcise: true });
      expect([...card.classList]).toEqual(["stele", `stele--${band}`]);
    }
    const done = createStele(document, stele("a.ts", 90), { canExorcise: true, exorcised: { ok: true, filePath: "a.ts", branch: "exorcism/a-ts", specDir: ".kiro/specs/a-ts" } });
    expect(done.classList.contains("stele--exorcised")).toBe(true);
  });
});
