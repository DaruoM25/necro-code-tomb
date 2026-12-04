// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { boot } from "../../public/app.js";
import type { FetchLike } from "../../public/js/api.js";
import type { CryptLoader } from "../../public/js/cryptSwitch.js";
import * as cryptModule from "../../public/js/3d/crypt.js";
import { INTERNAL_ID, postProjectExorcise, type ProjectEntry } from "../../public/js/projects.js";
import { required } from "../../public/js/view.js";
import { fakeRenderer, manualFrames } from "./cryptHarness.js";
import { cards, fakeBackend, flush, jsonResponse, mountDashboard, stateWith, stele } from "./domHarness.js";

const LIVE = { ...stateWith([stele("src/own.ts", 90)], 40), repository: INTERNAL_ID };
const LEDGER = { ...stateWith([stele("src/app/page.tsx", 80), stele("src/lib/ok.ts", 10)], 60), repository: "Ledger-hub-web" };
const PROJECT: ProjectEntry = { id: "ledger-hub-web", name: "Ledger hub web", file: "data/projects/Ledger-hub-web.necro-state.json", score: 60, files: 2, weather: "Misty dawn", updatedAt: "2026-12-03T10:00:00.000Z" };
const CREATED = { projectId: PROJECT.id, filePath: "src/app/page.tsx", branch: "exorcism/src-app-page-tsx", specDir: ".kiro/specs/src-app-page-tsx" };

function backend(run: (body: string) => Response, daemon: unknown = LIVE): { fetchImpl: FetchLike; runs: string[]; internal: string[] } {
  const runs: string[] = [];
  const internal: string[] = [];
  const base = fakeBackend({ daemon, fallback: LIVE, exorcise: (body) => (internal.push(body), jsonResponse(201, {})) }).fetchImpl;
  const fetchImpl: FetchLike = (url, init) => {
    if (url === "./data/projects.json") return Promise.resolve(jsonResponse(200, [PROJECT]));
    if (url === `./${PROJECT.file}`) return Promise.resolve(jsonResponse(200, LEDGER));
    if (url.endsWith("/api/exorcisms/run")) {
      const body = typeof init?.body === "string" ? init.body : "";
      runs.push(body);
      return Promise.resolve(run(body));
    }
    return base(url, init);
  };
  return { fetchImpl, runs, internal };
}

let doc: Document;
beforeEach(() => {
  doc = mountDashboard();
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i += 1) await flush();
};
const choose = async (id: string): Promise<void> => {
  const select = required(doc, "#project-select") as HTMLSelectElement;
  select.value = id;
  select.dispatchEvent(new Event("change"));
  await settle();
};
const exorciseButton = (path: string): HTMLButtonElement =>
  cards(doc).find((c) => c.dataset["path"] === path)?.querySelector("button[data-action='exorcise']") as HTMLButtonElement;

describe("exorcism of an audited project", () => {
  it("runs the ritual in the project's repository and lights the tombstone in 2D and 3D", async () => {
    const api = backend(() => jsonResponse(201, CREATED));
    const renderer = fakeRenderer();
    const loadCrypt: CryptLoader = () => Promise.resolve(cryptModule);
    const { view } = await boot(doc, { fetchImpl: api.fetchImpl }, { loadCrypt, crypt: { rendererFactory: () => renderer, reducedMotion: true, ...manualFrames() } });
    await choose(PROJECT.id);
    required(doc, "#view-toggle").click();
    await view.settled();
    const weather = () => required(doc, "#crypt-3d-mount").querySelector(".crypt-weather")?.textContent ?? "";
    expect(weather()).toContain("Purification 0/1");
    exorciseButton(CREATED.filePath).click();
    await settle();
    expect(api.runs).toEqual([JSON.stringify({ projectId: PROJECT.id, filePath: CREATED.filePath })]);
    expect(api.internal).toEqual([]);
    const card = cards(doc).find((c) => c.dataset["path"] === CREATED.filePath);
    expect(card?.classList.contains("stele--exorcised")).toBe(true);
    expect(card?.querySelector(".stele__status")?.textContent).toBe(`Branche créée : ${CREATED.branch} (spec : ${CREATED.specDir})`);
    expect(weather()).toContain("Purification 1/1");
    expect(weather()).toContain("Projection après exorcismes");
  });

  it("shows the daemon's refusal (e.g. dirty tree) on the tombstone", async () => {
    const api = backend(() => jsonResponse(409, { code: "DIRTY_WORKING_TREE", message: "Working tree is not clean; commit or stash your changes." }));
    await boot(doc, { fetchImpl: api.fetchImpl });
    await choose(PROJECT.id);
    exorciseButton(CREATED.filePath).click();
    await settle();
    const card = cards(doc).find((c) => c.dataset["path"] === CREATED.filePath);
    expect(card?.classList.contains("stele--failed")).toBe(true);
    expect(card?.querySelector(".stele__status")?.textContent).toContain("Working tree is not clean");
  });

  it("stays read-only while the daemon is offline", async () => {
    await boot(doc, { fetchImpl: backend(() => jsonResponse(201, CREATED), null).fetchImpl });
    await choose(PROJECT.id);
    expect(exorciseButton(CREATED.filePath).disabled).toBe(true);
    expect(required(doc, "#source-banner").textContent).toContain("lecture seule");
  });

  it("explains an outdated daemon instead of a vague failure", async () => {
    const old = backend(() => jsonResponse(404, { code: "ROUTE_NOT_FOUND", message: "No route for /api/exorcisms/run." }));
    expect(await postProjectExorcise(PROJECT.id, CREATED.filePath, { fetchImpl: old.fetchImpl })).toEqual({
      ok: false,
      code: "ROUTE_NOT_FOUND",
      message: "Le démon tourne avec une version antérieure qui ne connaît pas cette action : relancez npm run server.",
    });
  });

  it("calls the daemon at 127.0.0.1:3030 whatever the dashboard origin", async () => {
    const urls: string[] = [];
    const spy: FetchLike = (url) => (urls.push(url), Promise.resolve(jsonResponse(201, CREATED)));
    await postProjectExorcise(PROJECT.id, CREATED.filePath, { fetchImpl: spy });
    expect(urls).toEqual(["http://127.0.0.1:3030/api/exorcisms/run"]);
  });

  it("postProjectExorcise maps success, refusal and network failure", async () => {
    expect(await postProjectExorcise(PROJECT.id, CREATED.filePath, { fetchImpl: backend(() => jsonResponse(201, CREATED)).fetchImpl })).toEqual({
      ok: true, filePath: CREATED.filePath, branch: CREATED.branch, specDir: CREATED.specDir,
    });
    const refused = backend(() => jsonResponse(409, { code: "PROJECT_PATH_UNKNOWN", message: "audit it again" }));
    expect(await postProjectExorcise(PROJECT.id, "x.ts", { fetchImpl: refused.fetchImpl })).toEqual({ ok: false, code: "PROJECT_PATH_UNKNOWN", message: "audit it again" });
    const down: FetchLike = () => Promise.reject(new TypeError("Failed to fetch"));
    expect(await postProjectExorcise(PROJECT.id, "x.ts", { fetchImpl: down })).toMatchObject({ ok: false, code: "NETWORK_ERROR" });
  });
});
