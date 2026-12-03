// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { boot } from "../../public/app.js";
import type { FetchLike } from "../../public/js/api.js";
import { INTERNAL_ID, postRemoveProject, type ProjectEntry } from "../../public/js/projects.js";
import { required } from "../../public/js/view.js";
import { cards, fakeBackend, flush, jsonResponse, mountDashboard, stateWith, stele } from "./domHarness.js";

const LIVE = { ...stateWith([stele("src/cursed.ts", 90), stele("lib/ok.ts", 7)], 40), repository: INTERNAL_ID };
const CHALK = { ...stateWith([stele("source/index.js", 65)], 39), repository: "chalk" };
const entry = (id: string, name: string, file: string): ProjectEntry => ({ id, name, file, score: 39, files: 1, weather: "Misty dawn", updatedAt: "2026-12-03T10:00:00.000Z" });
const INTERNAL = entry(INTERNAL_ID, "Necro Code Tomb (Internal)", "necro-state.json");
const REGISTRY = [INTERNAL, entry("chalk", "chalk", "data/projects/chalk.necro-state.json")];

function backend(remove: (body: string) => Response, daemon: unknown = LIVE): { fetchImpl: FetchLike; removals: string[] } {
  const removals: string[] = [];
  const base = fakeBackend({ daemon, fallback: LIVE }).fetchImpl;
  const fetchImpl: FetchLike = (url, init) => {
    if (url === "./data/projects.json") return Promise.resolve(jsonResponse(200, REGISTRY));
    if (url === "./data/projects/chalk.necro-state.json") return Promise.resolve(jsonResponse(200, CHALK));
    if (url.endsWith("/api/projects/remove")) {
      const body = typeof init?.body === "string" ? init.body : "";
      removals.push(body);
      return Promise.resolve(remove(body));
    }
    return base(url, init);
  };
  return { fetchImpl, removals };
}

let doc: Document;
beforeEach(() => {
  doc = mountDashboard();
});

const button = (): HTMLButtonElement => required(doc, "#disinter-project") as HTMLButtonElement;
const picker = (): HTMLSelectElement => required(doc, "#project-select") as HTMLSelectElement;
const settle = async (): Promise<void> => {
  await flush();
  await flush();
};
const choose = async (id: string): Promise<void> => {
  picker().value = id;
  picker().dispatchEvent(new Event("change"));
  await settle();
};

describe("disinter button", () => {
  it("is hidden on the internal sanctum and shown for an audited project", async () => {
    await boot(doc, { fetchImpl: backend(() => jsonResponse(200, [INTERNAL])).fetchImpl }, { confirm: () => true });
    expect(button().hidden).toBe(true);
    await choose("chalk");
    expect([button().hidden, button().disabled]).toEqual([false, false]);
    await choose(INTERNAL_ID);
    expect(button().hidden).toBe(true);
  });

  it("asks for confirmation, removes the project, and goes back to the internal crypt without reloading", async () => {
    const asked: string[] = [];
    const api = backend(() => jsonResponse(200, [INTERNAL]));
    await boot(doc, { fetchImpl: api.fetchImpl }, { confirm: (message) => (asked.push(message), true) });
    await choose("chalk");
    expect(cards(doc).map((c) => c.dataset["path"])).toEqual(["source/index.js"]);
    button().click();
    await settle();
    expect(asked).toEqual(["Voulez-vous vraiment retirer ce projet de la Crypte ?\nchalk"]);
    expect(api.removals).toEqual([JSON.stringify({ id: "chalk" })]);
    expect([...picker().options].map((o) => o.value)).toEqual([INTERNAL_ID]);
    expect([picker().value, button().hidden]).toEqual([INTERNAL_ID, true]);
    expect(cards(doc).map((c) => c.dataset["path"])).toEqual(["src/cursed.ts", "lib/ok.ts"]);
    expect(required(doc, "#source-banner").dataset["source"]).toBe("daemon");
  });

  it("does nothing when the user cancels", async () => {
    const api = backend(() => jsonResponse(200, [INTERNAL]));
    await boot(doc, { fetchImpl: api.fetchImpl }, { confirm: () => false });
    await choose("chalk");
    button().click();
    await settle();
    expect([api.removals.length, picker().value]).toEqual([0, "chalk"]);
  });

  it("reports a refusal and keeps the project", async () => {
    const api = backend(() => jsonResponse(404, { code: "PROJECT_NOT_FOUND", message: "No audited project with id chalk." }));
    await boot(doc, { fetchImpl: api.fetchImpl }, { confirm: () => true });
    await choose("chalk");
    button().click();
    await settle();
    expect(required(doc, "#source-banner").textContent).toBe("Impossible de retirer chalk : No audited project with id chalk.");
    expect(picker().value).toBe("chalk");
  });

  it("is disabled while the daemon is offline", async () => {
    // null: the daemon answers garbage, so the dashboard falls back to the static snapshot.
    await boot(doc, { fetchImpl: backend(() => jsonResponse(200, []), null).fetchImpl }, { confirm: () => true });
    expect(required(doc, "#source-banner").dataset["source"]).toBe("fallback");
    await choose("chalk");
    expect([button().hidden, button().disabled]).toEqual([false, true]);
  });

  it("postRemoveProject surfaces the sanctum refusal", async () => {
    const api = backend(() => jsonResponse(403, { code: "SANCTUM_PROTECTED", message: "The internal Crypt sanctum cannot be deleted." }));
    expect(await postRemoveProject(INTERNAL_ID, { fetchImpl: api.fetchImpl })).toEqual({
      ok: false,
      code: "SANCTUM_PROTECTED",
      message: "The internal Crypt sanctum cannot be deleted.",
    });
  });
});
