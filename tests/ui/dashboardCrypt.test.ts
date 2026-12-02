// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { boot } from "../../public/app.js";
import type { CryptLoader } from "../../public/js/cryptSwitch.js";
import * as cryptModule from "../../public/js/3d/crypt.js";
import { required } from "../../public/js/view.js";
import { fakeRenderer, manualFrames } from "./cryptHarness.js";
import { fakeBackend, flush, jsonResponse, mountDashboard, stateWith, stele } from "./domHarness.js";

const STATE = stateWith([stele("src/cursed.ts", 90), stele("src/aging.ts", 54), stele("lib/healthy.ts", 7, { hasTest: true })]);
const CREATED = { filePath: "src/cursed.ts", branch: "exorcism/src-cursed-ts", specDir: ".kiro/specs/src-cursed-ts" };

let doc: Document;
beforeEach(() => {
  doc = mountDashboard();
});

/** Real crypt module (Three.js scene graph) with a fake GPU; counts loads. */
function realCrypt() {
  const renderer = fakeRenderer();
  const frames = manualFrames();
  let loads = 0;
  const loadCrypt: CryptLoader = () => {
    loads += 1;
    return Promise.resolve(cryptModule);
  };
  return { loadCrypt, renderer, frames, loads: () => loads, crypt: { rendererFactory: () => renderer, reducedMotion: true, ...frames } };
}

const toggle = (): HTMLElement => required(doc, "#view-toggle");
const mount = (): HTMLElement => required(doc, "#crypt-3d-mount");

describe("2D/3D switch", () => {
  it("loads the crypt lazily, once, and swaps views without reloading", async () => {
    const fake = realCrypt();
    const { view } = await boot(doc, { fetchImpl: fakeBackend({ daemon: STATE }).fetchImpl }, fake);
    expect(fake.loads()).toBe(0);
    toggle().click();
    await view.settled();
    expect(fake.loads()).toBe(1);
    expect(mount().querySelector("canvas.crypt-canvas")).not.toBeNull();
    expect([required(doc, "#view-2d").hidden, required(doc, "#view-3d").hidden]).toEqual([true, false]);
    fake.frames.run(16);
    expect(fake.renderer.renders).toBe(1);
    toggle().click();
    await view.settled();
    fake.frames.run(32);
    expect([fake.renderer.renders, fake.frames.pending()]).toEqual([1, 0]);
    toggle().click();
    await view.settled();
    expect(fake.loads()).toBe(1);
    expect(fake.frames.pending()).toBe(1);
  });

  it("keeps the 2D dashboard intact when WebGL cannot start", async () => {
    const failing: CryptLoader = () =>
      Promise.resolve({ ...cryptModule, mountCrypt: () => { throw new Error("WebGL indisponible"); } });
    const { view } = await boot(doc, { fetchImpl: fakeBackend({ daemon: STATE }).fetchImpl }, { loadCrypt: failing });
    toggle().click();
    await view.settled();
    expect(mount().textContent).toBe("La crypte 3D n'a pas pu démarrer (WebGL indisponible). Le tableau de bord 2D reste disponible.");
    toggle().click();
    expect(required(doc, "#view-2d").hidden).toBe(false);
    expect(doc.querySelectorAll("#tomb-grid article.stele")).toHaveLength(3);
  });

  it("reports a failed download of Three.js the same way", async () => {
    const { view } = await boot(doc, { fetchImpl: fakeBackend({ daemon: STATE }).fetchImpl }, { loadCrypt: () => Promise.reject(new Error("module introuvable")) });
    toggle().click();
    await view.settled();
    expect(mount().textContent).toContain("(module introuvable)");
  });

  it("mounts the crypt as soon as the data arrives when 3D was chosen during loading", async () => {
    const fake = realCrypt();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { fetchImpl } = fakeBackend({ daemon: STATE });
    const slow: typeof fetchImpl = (url, init) => (url.endsWith("/state") ? gate.then(() => fetchImpl(url, init)) : fetchImpl(url, init));
    const booting = boot(doc, { fetchImpl: slow }, fake);
    toggle().click();
    await flush();
    expect(mount().textContent).toBe("Aucune donnée à afficher : la crypte 3D attend un état valide.");
    release();
    const { view } = await booting;
    await view.settled();
    expect(mount().querySelector("canvas.crypt-canvas")).not.toBeNull();
    expect(fake.loads()).toBe(1);
    expect(fake.frames.pending()).toBe(1);
  });

  it("explains that the crypt needs data when no state could be loaded", async () => {
    const fake = realCrypt();
    const { view } = await boot(doc, { fetchImpl: fakeBackend({}).fetchImpl }, fake);
    toggle().click();
    await view.settled();
    expect(fake.loads()).toBe(0);
    expect(mount().textContent).toBe("Aucune donnée à afficher : la crypte 3D attend un état valide.");
  });
});

describe("shared exorcism state", () => {
  it("a 2D exorcism lights the tombstone in an already mounted crypt and survives filtering", async () => {
    const fake = realCrypt();
    const backend = fakeBackend({ daemon: STATE, exorcise: () => jsonResponse(201, CREATED) });
    const { view } = await boot(doc, { fetchImpl: backend.fetchImpl }, fake);
    toggle().click();
    await view.settled();
    toggle().click();
    (doc.querySelector('article.stele[data-path="src/cursed.ts"] button') as HTMLButtonElement).click();
    await flush();
    const select = required(doc, "#zone-filter") as HTMLSelectElement;
    select.value = "src";
    select.dispatchEvent(new Event("change"));
    const card = doc.querySelector('article.stele[data-path="src/cursed.ts"]') as HTMLElement;
    expect(card.classList.contains("stele--exorcised")).toBe(true);
    expect(card.querySelector(".stele__status")?.textContent).toBe(`Branche créée : ${CREATED.branch} (spec : ${CREATED.specDir})`);
    expect(backend.posted).toHaveLength(1);
  });

  it("an exorcism in 3D is reflected in the 2D grid", async () => {
    const fake = realCrypt();
    let captured: cryptModule.CryptOptions | null = null;
    const spying: CryptLoader = () =>
      Promise.resolve({
        ...cryptModule,
        mountCrypt: (container: HTMLElement, options: cryptModule.CryptOptions) => {
          captured = options;
          return cryptModule.mountCrypt(container, options);
        },
      });
    const { view } = await boot(doc, { fetchImpl: fakeBackend({ daemon: STATE }).fetchImpl }, { ...fake, loadCrypt: spying });
    toggle().click();
    await view.settled();
    const options = captured as cryptModule.CryptOptions | null;
    expect(options?.canExorcise).toBe(true);
    options?.onExorcised({ ok: true, ...CREATED });
    expect(options?.exorcisedOutcome("src/cursed.ts")).toEqual({ ok: true, ...CREATED });
    const card = doc.querySelector('article.stele[data-path="src/cursed.ts"]') as HTMLElement;
    expect(card.classList.contains("stele--exorcised")).toBe(true);
    options?.onExorcised({ ok: false, code: "X", message: "y" });
    expect(doc.querySelectorAll("#tomb-grid article.stele--exorcised")).toHaveLength(1);
  });
});
