// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { boot } from "../../public/app.js";
import { required } from "../../public/js/view.js";
import { cards, fakeBackend, flush, jsonResponse, mountDashboard, stateWith, stele } from "./domHarness.js";

const STATE = stateWith([
  stele("fixtures/cursedLegacySpaghetti.ts", 90),
  stele("fixtures/agingModule.ts", 54),
  stele("fixtures/healthyService.ts", 7, { hasTest: true }),
  stele("src/engine/legacy.ts", 80),
  stele("README.ts", 20),
]);
const CREATED = { filePath: "fixtures/cursedLegacySpaghetti.ts", branch: "exorcism/fixtures-cursedlegacyspaghetti-ts", specDir: ".kiro/specs/fixtures-cursedlegacyspaghetti-ts" };

let doc: Document;
beforeEach(() => {
  doc = mountDashboard();
});

const paths = (): string[] => cards(doc).map((c) => c.dataset["path"] ?? "");
const select = (): HTMLSelectElement => required(doc, "#zone-filter") as HTMLSelectElement;
const bandBox = (band: string): HTMLInputElement => doc.querySelector<HTMLInputElement>(`input[name="band"][value="${band}"]`) as HTMLInputElement;
const change = (node: HTMLElement): boolean => node.dispatchEvent(new Event("change", { bubbles: true }));
const buttonOf = (path: string): HTMLButtonElement =>
  doc.querySelector<HTMLButtonElement>(`article.stele[data-path="${path}"] button`) as HTMLButtonElement;

describe("boot with the daemon online", () => {
  it("renders header, zones and every tombstone sorted by score", async () => {
    const { fetchImpl } = fakeBackend({ daemon: STATE });
    expect((await boot(doc, { fetchImpl })).loaded).toMatchObject({ source: "daemon" });
    expect(required(doc, "#total-score").textContent).toBe("60");
    expect(required(doc, "#file-count").textContent).toBe("5");
    expect(required(doc, "#mirror-ratio").textContent).toBe("20 % (1/5)");
    expect(required(doc, "#source-banner").dataset["source"]).toBe("daemon");
    expect([...select().options].map((o) => o.value)).toEqual(["all", "(racine)", "fixtures", "src"]);
    expect(paths()).toEqual(["fixtures/cursedLegacySpaghetti.ts", "src/engine/legacy.ts", "fixtures/agingModule.ts", "README.ts", "fixtures/healthyService.ts"]);
    expect(required(doc, "#visible-count").textContent).toBe("5");
  });

  it("filters by zone and by curse level", async () => {
    await boot(doc, { fetchImpl: fakeBackend({ daemon: STATE }).fetchImpl });
    select().value = "fixtures";
    change(select());
    expect(paths()).toEqual(["fixtures/cursedLegacySpaghetti.ts", "fixtures/agingModule.ts", "fixtures/healthyService.ts"]);
    bandBox("healthy").checked = false;
    change(bandBox("healthy"));
    bandBox("aging").checked = false;
    change(bandBox("aging"));
    expect(paths()).toEqual(["fixtures/cursedLegacySpaghetti.ts"]);
    expect(required(doc, "#visible-count").textContent).toBe("1");
    bandBox("cursed").checked = false;
    change(bandBox("cursed"));
    expect(required(doc, "#tomb-grid").textContent).toBe("Aucune stèle ne correspond aux filtres.");
  });

  it("runs the exorcism ritual: POST, spectral success state and branch name", async () => {
    const backend = fakeBackend({ daemon: STATE, exorcise: () => jsonResponse(201, CREATED) });
    await boot(doc, { fetchImpl: backend.fetchImpl });
    const button = buttonOf(CREATED.filePath);
    button.click();
    expect([button.disabled, button.textContent]).toEqual([true, "Rituel en cours…"]);
    await flush();
    const card = button.closest("article") as HTMLElement;
    expect(backend.posted).toEqual([JSON.stringify({ filePath: CREATED.filePath })]);
    expect(card.classList.contains("stele--exorcised")).toBe(true);
    expect(card.querySelector(".stele__status")?.textContent).toBe(`Branche créée : ${CREATED.branch} (spec : ${CREATED.specDir})`);
    expect([button.disabled, button.textContent]).toEqual([true, "Exorcisé"]);
    button.click();
    await flush();
    expect(backend.posted).toHaveLength(1);
  });

  it("shows the daemon error (409) and lets the user retry", async () => {
    const conflict = { code: "DIRTY_WORKING_TREE", message: "Working tree is not clean; commit or stash your changes." };
    const backend = fakeBackend({ daemon: STATE, exorcise: () => jsonResponse(409, conflict) });
    await boot(doc, { fetchImpl: backend.fetchImpl });
    const button = buttonOf("fixtures/agingModule.ts");
    button.click();
    await flush();
    const card = button.closest("article") as HTMLElement;
    expect(card.classList.contains("stele--failed")).toBe(true);
    expect(card.querySelector(".stele__status")?.textContent).toBe(`Échec ${conflict.code} : ${conflict.message}`);
    expect([button.disabled, button.textContent]).toEqual([false, "Réessayer"]);
  });

  it("only healthy files show 'Périmètre sain'", async () => {
    await boot(doc, { fetchImpl: fakeBackend({ daemon: STATE }).fetchImpl });
    const safe = cards(doc).filter((c) => c.querySelector(".stele__safe") !== null).map((c) => c.dataset["path"]);
    expect(safe).toEqual(["README.ts", "fixtures/healthyService.ts"]);
  });
});

describe("boot without the daemon", () => {
  it("falls back to necro-state.json in read-only mode", async () => {
    const backend = fakeBackend({ fallback: STATE, exorcise: () => jsonResponse(201, CREATED) });
    expect((await boot(doc, { fetchImpl: backend.fetchImpl })).loaded).toMatchObject({ source: "fallback" });
    expect(required(doc, "#source-banner").dataset["source"]).toBe("fallback");
    expect(required(doc, "#source-banner").textContent).toContain("Mode hors ligne (lecture seule)");
    const buttons = [...doc.querySelectorAll<HTMLButtonElement>("#tomb-grid button")];
    expect(buttons).toHaveLength(3);
    expect(buttons.every((b) => b.disabled)).toBe(true);
    buttons[0]?.click();
    await flush();
    expect(backend.posted).toEqual([]);
  });

  it("shows a fatal banner when no data source works", async () => {
    expect((await boot(doc, { fetchImpl: fakeBackend({}).fetchImpl })).loaded).toBeNull();
    expect(required(doc, "#source-banner").dataset["source"]).toBe("error");
    expect(required(doc, "#source-banner").textContent).toContain("Aucune donnée disponible");
    expect(cards(doc)).toHaveLength(0);
  });
});

describe("3D/2D toggle", () => {
  it("switches views and keeps aria-pressed in sync", async () => {
    const loadCrypt = () => Promise.reject(new Error("not needed here"));
    await boot(doc, { fetchImpl: fakeBackend({ daemon: STATE }).fetchImpl }, { loadCrypt });
    const toggle = required(doc, "#view-toggle");
    expect([toggle.getAttribute("aria-pressed"), required(doc, "#view-2d").hidden, required(doc, "#view-3d").hidden]).toEqual(["false", false, true]);
    toggle.click();
    expect([toggle.getAttribute("aria-pressed"), toggle.textContent, required(doc, "#view-2d").hidden, required(doc, "#view-3d").hidden]).toEqual(["true", "Vue 2D", true, false]);
    toggle.click();
    expect([toggle.getAttribute("aria-pressed"), toggle.textContent, required(doc, "#view-3d").hidden]).toEqual(["false", "Vue 3D", true]);
  });
});
