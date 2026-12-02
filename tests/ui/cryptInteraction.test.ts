// @vitest-environment happy-dom
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ExorciseOutcome } from "../../public/js/api.js";
import { attachInteraction } from "../../public/js/3d/interaction.js";
import { steleOf, tombField } from "./cryptHarness.js";

const FILES = [steleOf("src/cursed.ts", 90), steleOf("src/aging.ts", 54), steleOf("lib/healthy.ts", 7)];
const CENTRE = { clientX: 400, clientY: 300 };
const SKY = { clientX: 400, clientY: 2 };
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function setup(target: string, overrides: { canExorcise?: boolean; outcome?: ExorciseOutcome; already?: ExorciseOutcome } = {}) {
  document.body.innerHTML = '<canvas></canvas><div class="tip" hidden></div><aside class="panel" hidden></aside>';
  const canvas = document.querySelector("canvas") as HTMLCanvasElement;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
  const tooltip = document.querySelector<HTMLElement>(".tip") as HTMLElement;
  const panel = document.querySelector<HTMLElement>(".panel") as HTMLElement;
  const { tombs } = tombField(FILES);
  const aim = tombs.byPath.get(target)?.group.position ?? new THREE.Vector3();
  const camera = new THREE.PerspectiveCamera(55, 800 / 600, 0.1, 250);
  camera.position.set(aim.x, 1.5, aim.z + 7);
  camera.lookAt(aim.x, 1, aim.z);
  const posted: string[] = [];
  const exorcised: ExorciseOutcome[] = [];
  const detach = attachInteraction({
    canvas,
    tooltip,
    panel,
    camera,
    tombs,
    files: new Map(FILES.map((f) => [f.path, f])),
    canExorcise: overrides.canExorcise ?? true,
    exorcise: (path) => {
      posted.push(path);
      return Promise.resolve(overrides.outcome ?? { ok: true, filePath: path, branch: "exorcism/x", specDir: ".kiro/specs/x" });
    },
    exorcisedOutcome: (path) => (path === target ? overrides.already : undefined),
    onExorcised: (outcome) => exorcised.push(outcome),
  });
  const fire = (type: string, at: { clientX: number; clientY: number }) =>
    canvas.dispatchEvent(new MouseEvent(type, { ...at, bubbles: true }));
  return { canvas, tooltip, panel, tombs, posted, exorcised, detach, fire };
}

describe("hover", () => {
  it("shows the tooltip and lifts the tombstone under the pointer", () => {
    const { tooltip, tombs, canvas, fire } = setup("src/aging.ts");
    fire("pointermove", CENTRE);
    expect(tooltip.hidden).toBe(false);
    expect([...tooltip.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "aging.ts",
      "Haunt Score 54/100 · Vieillissant",
      "Zone src · 200 j d'inactivité · maxCC 10",
      "Test miroir : Manquant",
    ]);
    expect([tooltip.dataset["band"], tooltip.dataset["exorcised"]]).toEqual(["aging", "false"]);
    expect(tombs.byPath.get("src/aging.ts")?.group.position.y).toBeGreaterThan(0);
    expect(canvas.style.cursor).toBe("pointer");
    fire("pointermove", SKY);
    expect([tooltip.hidden, tombs.byPath.get("src/aging.ts")?.group.position.y]).toEqual([true, 0]);
  });

  it("hides the tooltip when the pointer leaves the canvas", () => {
    const { tooltip, fire } = setup("src/cursed.ts");
    fire("pointermove", CENTRE);
    expect(tooltip.dataset["band"]).toBe("cursed");
    fire("pointerleave", CENTRE);
    expect(tooltip.hidden).toBe(true);
  });
});

describe("click and ritual", () => {
  it("opens the details panel with the same card as the 2D view", () => {
    const { panel, fire } = setup("src/cursed.ts");
    fire("pointerdown", CENTRE);
    fire("click", CENTRE);
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector("article.stele")?.getAttribute("data-path")).toBe("src/cursed.ts");
    expect(panel.querySelector(".badge")?.textContent).toBe("90 · Maudit");
  });

  it("ignores clicks that end a camera drag, and clicks on empty sky", () => {
    const { panel, fire } = setup("src/cursed.ts");
    fire("pointerdown", { clientX: 300, clientY: 300 });
    fire("click", CENTRE);
    fire("pointerdown", SKY);
    fire("click", SKY);
    expect(panel.hidden).toBe(true);
  });

  it("runs the exorcism from the panel and reports the 201 to light the tombstone", async () => {
    const { panel, posted, exorcised, fire } = setup("src/aging.ts");
    fire("click", CENTRE);
    const button = panel.querySelector("button[data-action='exorcise']") as HTMLButtonElement;
    button.click();
    await flush();
    expect(posted).toEqual(["src/aging.ts"]);
    expect(exorcised).toEqual([{ ok: true, filePath: "src/aging.ts", branch: "exorcism/x", specDir: ".kiro/specs/x" }]);
    expect(panel.querySelector(".stele__status")?.textContent).toBe("Branche créée : exorcism/x (spec : .kiro/specs/x)");
    button.click();
    await flush();
    expect(posted).toHaveLength(1);
  });

  it("shows a failed ritual without reporting it as exorcised", async () => {
    const { panel, exorcised, fire } = setup("src/aging.ts", { outcome: { ok: false, code: "DIRTY_WORKING_TREE", message: "dirty" } });
    fire("click", CENTRE);
    (panel.querySelector("button[data-action='exorcise']") as HTMLButtonElement).click();
    await flush();
    expect(exorcised).toEqual([]);
    expect(panel.querySelector(".stele__status")?.textContent).toBe("Échec DIRTY_WORKING_TREE : dirty");
  });

  it("restores an exorcism done in the 2D view, and disables the ritual offline", () => {
    const already: ExorciseOutcome = { ok: true, filePath: "src/aging.ts", branch: "exorcism/2d", specDir: "s" };
    const shared = setup("src/aging.ts", { already });
    shared.fire("click", CENTRE);
    const card = shared.panel.querySelector("article") as HTMLElement;
    expect(card.classList.contains("stele--exorcised")).toBe(true);
    expect((card.querySelector("button[data-action='exorcise']") as HTMLButtonElement).disabled).toBe(true);
    const offline = setup("src/cursed.ts", { canExorcise: false });
    offline.fire("click", CENTRE);
    expect((offline.panel.querySelector("button[data-action='exorcise']") as HTMLButtonElement).disabled).toBe(true);
  });

  it("closes the panel with Escape or the close button, and detaches cleanly", () => {
    const { panel, fire, detach } = setup("src/cursed.ts");
    fire("click", CENTRE);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(panel.hidden).toBe(true);
    fire("click", CENTRE);
    (panel.querySelector(".crypt-panel__close") as HTMLButtonElement).click();
    expect([panel.hidden, panel.children.length]).toEqual([true, 0]);
    detach();
    fire("click", CENTRE);
    expect(panel.hidden).toBe(true);
  });
});
