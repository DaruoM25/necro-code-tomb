// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { createStele, renderGrid, renderSource, renderSummary, renderZoneOptions, required } from "../../public/js/view.js";
import { cards, mountDashboard, stele } from "./domHarness.js";

let doc: Document;
beforeEach(() => {
  doc = mountDashboard();
});

describe("createStele", () => {
  it("renders name, zone, metrics and a band badge", () => {
    const card = createStele(doc, stele("src/engine/legacy.ts", 90, { daysInactive: 547, maxCC: 34 }), { canExorcise: true });
    expect(card.dataset).toMatchObject({ path: "src/engine/legacy.ts", band: "cursed" });
    expect(card.classList.contains("stele--cursed")).toBe(true);
    expect(card.querySelector(".stele__name")?.textContent).toBe("legacy.ts");
    expect(card.querySelector(".badge")?.textContent).toBe("90 · Maudit");
    expect(card.querySelector(".badge")?.className).toBe("badge badge--cursed");
    expect([...card.querySelectorAll("dd")].map((dd) => dd.textContent)).toEqual(["src", "547 j", "34", "non"]);
  });

  it.each([
    [7, "healthy", "7 · Sain"],
    [34, "healthy", "34 · Sain"],
    [35, "aging", "35 · Vieillissant"],
    [75, "aging", "75 · Vieillissant"],
    [76, "cursed", "76 · Maudit"],
  ])("score %i -> band %s", (score, band, label) => {
    const card = createStele(doc, stele("a.ts", score), { canExorcise: true });
    expect([card.dataset["band"], card.querySelector(".badge")?.textContent]).toEqual([band, label]);
  });

  it("offers the ritual from score 35, and marks healthy files as 'Périmètre sain'", () => {
    const healthy = createStele(doc, stele("a.ts", 34), { canExorcise: true });
    expect(healthy.querySelector("button")).toBeNull();
    expect(healthy.querySelector(".stele__safe")?.textContent).toBe("Périmètre sain");
    for (const score of [35, 90]) {
      const button = createStele(doc, stele("a.ts", score), { canExorcise: true }).querySelector("button");
      expect([button?.textContent, button?.disabled, button?.dataset["action"]]).toEqual(["Exorciser", false, "exorcise"]);
    }
  });

  it("disables the ritual when the daemon is offline", () => {
    const button = createStele(doc, stele("a.ts", 90), { canExorcise: false }).querySelector("button");
    expect(button?.disabled).toBe(true);
    expect(button?.title).toContain("npm run server");
  });

  it("renders hostile file paths as inert text (no HTML injection)", () => {
    const evil = `src/<img src=x onerror="alert(1)">.ts`;
    const card = createStele(doc, stele(evil, 90), { canExorcise: true });
    expect(card.querySelector("img")).toBeNull();
    expect(card.querySelector(".stele__path")?.textContent).toBe(evil);
    expect(card.dataset["path"]).toBe(evil);
  });
});

describe("renderGrid / renderZoneOptions / renderSummary / renderSource", () => {
  it("replaces the grid content and shows an empty state", () => {
    const grid = required(doc, "#tomb-grid");
    renderGrid(grid, [stele("a.ts", 10), stele("b.ts", 80)], { canExorcise: true });
    expect(cards(doc).map((c) => c.dataset["path"])).toEqual(["a.ts", "b.ts"]);
    renderGrid(grid, [], { canExorcise: true });
    expect(cards(doc)).toHaveLength(0);
    expect(grid.textContent).toBe("Aucune stèle ne correspond aux filtres.");
  });

  it("lists every zone after 'Toutes les zones'", () => {
    const select = required(doc, "#zone-filter") as HTMLSelectElement;
    renderZoneOptions(select, ["(racine)", "lib", "src"]);
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
      ["all", "Toutes les zones"], ["(racine)", "(racine)"], ["lib", "lib"], ["src", "src"],
    ]);
  });

  it("fills the header statistics", () => {
    renderSummary(doc, { totalScore: 46, fileCount: 3, testedCount: 1, mirrorRatio: 33, asOf: "2026-06-01T00:00:00.000Z", repository: "repo" });
    expect(["#total-score", "#file-count", "#mirror-ratio", "#repository", "#as-of"].map((s) => required(doc, s).textContent)).toEqual([
      "46", "3", "33 % (1/3)", "repo", "2026-06-01",
    ]);
    expect(required(doc, "#total-score").dataset["band"]).toBe("aging");
    renderSummary(doc, { totalScore: 0, fileCount: 0, testedCount: 0, mirrorRatio: null, asOf: "x", repository: "r" });
    expect(required(doc, "#mirror-ratio").textContent).toBe("—");
  });

  it("states the data source", () => {
    const banner = required(doc, "#source-banner");
    const state = { asOf: "x", repository: "r", totalScore: 1, summary: { fileCount: 0, untestedCount: 0 }, files: [] };
    renderSource(banner, { source: "daemon", state });
    expect([banner.dataset["source"], banner.textContent]).toEqual(["daemon", "Démon en ligne : 127.0.0.1:3030 (exorcismes actifs)"]);
    renderSource(banner, { source: "fallback", state, reason: { key: "reason.unreachable", params: { detail: { key: "reason.timeout" } } } });
    expect(banner.textContent).toBe("Mode hors ligne (lecture seule) : démon injoignable (délai dépassé). Données de necro-state.json.");
  });

  it("fails loudly when the page misses a required element", () => {
    expect(() => required(doc, "#does-not-exist")).toThrow("Missing dashboard element #does-not-exist");
  });
});
