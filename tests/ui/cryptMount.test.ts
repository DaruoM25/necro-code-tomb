// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import type { ExorciseOutcome } from "../../public/js/api.js";
import { mountCrypt } from "../../public/js/3d/crypt.js";
import { fakeRenderer, manualFrames, steleOf, tombState } from "./cryptHarness.js";

const STATE = tombState([steleOf("src/cursed.ts", 90), steleOf("src/aging.ts", 54), steleOf("lib/healthy.ts", 7)]);
const RECT = { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) };
const CREATED: ExorciseOutcome = { ok: true, filePath: "src/aging.ts", branch: "exorcism/src-aging-ts", specDir: ".kiro/specs/src-aging-ts" };

let container: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="mount"></div>';
  container = document.getElementById("mount") as HTMLElement;
});

function mount(overrides: Partial<Parameters<typeof mountCrypt>[1]> = {}) {
  const renderer = fakeRenderer();
  const frames = manualFrames();
  const exorcised: ExorciseOutcome[] = [];
  const handle = mountCrypt(container, {
    state: STATE,
    canExorcise: true,
    exorcise: () => Promise.resolve(CREATED),
    exorcisedOutcome: () => undefined,
    onExorcised: (outcome) => exorcised.push(outcome),
    rendererFactory: () => renderer,
    reducedMotion: true,
    ...frames,
    ...overrides,
  });
  handle.canvas.getBoundingClientRect = () => RECT;
  return { handle, renderer, frames, exorcised };
}

describe("mountCrypt", () => {
  it("mounts an accessible canvas, a hidden tooltip and a hidden panel", () => {
    const { handle } = mount();
    expect([...container.children].map((c) => c.className)).toEqual(["crypt-canvas", "crypt-tooltip", "crypt-panel", "crypt-weather"]);
    expect(handle.canvas.tabIndex).toBe(0);
    expect(handle.canvas.getAttribute("aria-label")).toContain("Crypte 3D");
    expect(container.querySelector<HTMLElement>(".crypt-tooltip")?.hidden).toBe(true);
    expect(container.querySelector<HTMLElement>(".crypt-panel")?.hidden).toBe(true);
  });

  it("renders only while shown (no GPU work behind the 2D view)", () => {
    const { handle, renderer, frames } = mount();
    frames.run(16);
    expect(renderer.renders).toBe(0);
    handle.show();
    frames.run(32);
    frames.run(48);
    expect(renderer.renders).toBe(2);
    handle.hide();
    frames.run(64);
    expect([renderer.renders, frames.pending()]).toEqual([2, 0]);
  });

  it("pre-illuminates tombstones already exorcised in the 2D view", () => {
    const { handle } = mount({ exorcisedOutcome: (path) => (path === "src/aging.ts" ? CREATED : undefined) });
    expect(handle.illuminate("src/aging.ts")).toBe(true);
    expect(handle.illuminate("nope.ts")).toBe(false);
  });

  it("throws without touching the container when WebGL cannot start", () => {
    container.textContent = "placeholder";
    expect(() =>
      mountCrypt(container, {
        state: STATE,
        canExorcise: true,
        exorcise: () => Promise.resolve(CREATED),
        exorcisedOutcome: () => undefined,
        onExorcised: () => undefined,
        rendererFactory: () => {
          throw new Error("WebGL context unavailable");
        },
      }),
    ).toThrow("WebGL context unavailable");
    expect(container.textContent).toBe("placeholder");
  });

  it("states the session weather, then the projection after an exorcism", () => {
    const { handle } = mount();
    const label = container.querySelector(".crypt-weather");
    expect(label?.getAttribute("role")).toBe("status");
    expect(label?.textContent).toBe("Nuit noire de sang · 1 tombe maudite à exorciser · Purification 0/2 · Haunt Score réel 50");
    handle.illuminate("src/aging.ts");
    expect(label?.textContent).toBe("Nuit noire de sang · 1 tombe maudite à exorciser · Purification 1/2 · Haunt Score réel 50 · Projection après exorcismes : 32");
    handle.illuminate("src/cursed.ts");
    expect(label?.textContent).toBe("Aube claire · Purification 2/2 · Haunt Score réel 50 · Projection après exorcismes : 2");
  });

  it("sizes the renderer from the canvas box, only when it changes (no ResizeObserver feedback loop)", () => {
    const { handle, renderer } = mount();
    const box = { width: 800, height: 400 };
    Object.defineProperty(handle.canvas, "clientWidth", { get: () => box.width });
    Object.defineProperty(handle.canvas, "clientHeight", { get: () => box.height });
    Object.defineProperty(container, "clientHeight", { get: () => 9999 });
    handle.show();
    handle.hide();
    handle.show();
    expect(renderer.sizes).toEqual([[800, 400]]);
    box.width = 1000;
    handle.show();
    expect(renderer.sizes).toEqual([[800, 400], [1000, 400]]);
  });

  it("keeps the stage size independent of its content in crypt.css", () => {
    const css = readFileSync("public/crypt.css", "utf8");
    const rule = (selector: string) => new RegExp(`${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    expect(rule(".view-3d__mount")).toMatch(/\bheight:\s*max\(/);
    expect(rule(".crypt-canvas")).toMatch(/position:\s*absolute/);
    expect(rule(".crypt-weather")).toMatch(/position:\s*absolute/);
  });

  it("cleans up on dispose", () => {
    const { handle, renderer } = mount();
    handle.dispose();
    expect([renderer.disposed, container.children.length]).toEqual([true, 0]);
  });

  it("exposes no internals beyond its handle", () => {
    const { handle } = mount();
    expect(Object.keys(handle).sort()).toEqual(["canvas", "dispose", "hide", "illuminate", "show"]);
  });
});
