// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { boot } from "../../public/app.js";
import type { FetchLike } from "../../public/js/api.js";
import type { CryptLoader } from "../../public/js/cryptSwitch.js";
import * as cryptModule from "../../public/js/3d/crypt.js";
import { setLanguage } from "../../public/js/i18n.js";
import { INTERNAL_ID, fetchRegistry, isProjectEntry, postAudit, type ProjectEntry } from "../../public/js/projects.js";
import { required } from "../../public/js/view.js";
import { fakeRenderer, manualFrames } from "./cryptHarness.js";
import { cards, fakeBackend, flush, jsonResponse, mountDashboard, stateWith, stele } from "./domHarness.js";

const LIVE = { ...stateWith([stele("src/cursed.ts", 90), stele("lib/ok.ts", 7)], 40), repository: "necro-code-tomb" };
const CHALK = { ...stateWith([stele("source/index.js", 65), stele("source/vendor.js", 40), stele("test/a.js", 10)], 39), repository: "chalk" };
const LEDGER = { ...stateWith([stele("app/page.tsx", 80)], 80), repository: "Ledger-hub-web" };
const entry = (id: string, name: string, score: number): ProjectEntry => ({
  id, name, file: `data/projects/${name}.necro-state.json`, score, files: 1, weather: "Misty dawn", updatedAt: "2026-12-03T10:00:00.000Z",
});
const REGISTRY = [{ ...entry(INTERNAL_ID, "Necro Code Tomb (Internal)", 40), file: "necro-state.json" }, entry("chalk", "chalk", 39)];

interface Backend { daemon?: unknown; registry?: unknown; audit?: (body: string) => Response }
function backend(spec: Backend): { fetchImpl: FetchLike; audits: string[] } {
  const audits: string[] = [];
  const base = fakeBackend({ daemon: spec.daemon }).fetchImpl;
  const fetchImpl: FetchLike = (url, init) => {
    if (url === "./data/projects.json") return spec.registry === undefined ? Promise.resolve(jsonResponse(404, {})) : Promise.resolve(jsonResponse(200, spec.registry));
    if (url === "./data/projects/chalk.necro-state.json") return Promise.resolve(jsonResponse(200, CHALK));
    if (url.endsWith("/api/audit") && spec.audit !== undefined) {
      const body = typeof init?.body === "string" ? init.body : "";
      audits.push(body);
      return Promise.resolve(spec.audit(body));
    }
    return base(url, init);
  };
  return { fetchImpl, audits };
}

let doc: Document;
beforeEach(() => {
  doc = mountDashboard();
});
afterEach(() => setLanguage("fr"));

const picker = (): HTMLSelectElement => required(doc, "#project-select") as HTMLSelectElement;
const options = (): string[] => [...picker().options].map((o) => o.textContent ?? "");
const choose = async (id: string): Promise<void> => {
  picker().value = id;
  picker().dispatchEvent(new Event("change"));
  await flush();
  await flush();
};

describe("project registry helpers", () => {
  it("accepts only registry state files, never an arbitrary URL", () => {
    expect(isProjectEntry(entry("a", "a", 1))).toBe(true);
    for (const file of ["https://evil.test/x.json", "../secret.json", "data/projects/../x.necro-state.json", "data/projects/a.json"]) {
      expect(isProjectEntry({ ...entry("a", "a", 1), file }), file).toBe(false);
    }
  });

  it("an unreadable registry is an empty one", async () => {
    expect(await fetchRegistry({ fetchImpl: backend({ registry: { not: "a list" } }).fetchImpl })).toEqual([]);
    expect(await fetchRegistry({ fetchImpl: backend({}).fetchImpl })).toEqual([]);
    expect(await fetchRegistry({ fetchImpl: backend({ registry: [...REGISTRY, { id: 3 }] }).fetchImpl })).toEqual(REGISTRY);
  });

  it("postAudit returns the project, the daemon error, or a network error", async () => {
    const ok = backend({ audit: () => jsonResponse(201, { project: entry("chalk", "chalk", 39), state: CHALK }) });
    expect(await postAudit("https://github.com/sindresorhus/chalk.git", { fetchImpl: ok.fetchImpl })).toMatchObject({ ok: true, project: { id: "chalk" } });
    expect(JSON.parse(ok.audits[0] ?? "{}")).toEqual({ source: "https://github.com/sindresorhus/chalk.git" });
    const refused = backend({ audit: () => jsonResponse(400, { code: "INVALID_SOURCE", message: "Unsupported Git transport." }) });
    expect(await postAudit("ext::sh", { fetchImpl: refused.fetchImpl })).toEqual({ ok: false, code: "INVALID_SOURCE", message: "Unsupported Git transport." });
    expect(await postAudit("x", { fetchImpl: backend({}).fetchImpl })).toMatchObject({ ok: false, code: "NETWORK_ERROR" });
  });
});

describe("project selector", () => {
  it("stays hidden without audited projects", async () => {
    await boot(doc, { fetchImpl: backend({ daemon: LIVE }).fetchImpl });
    expect(picker().hidden).toBe(true);
  });

  it("lists the live project first, then the audited ones, and swaps the cemetery without reloading", async () => {
    await boot(doc, { fetchImpl: backend({ daemon: LIVE, registry: REGISTRY }).fetchImpl });
    expect([picker().hidden, ...options()]).toEqual([false, "Necro Code Tomb (interne)", "chalk · 39/100"]);
    await choose("chalk");
    expect(cards(doc).map((c) => c.dataset["path"])).toEqual(["source/index.js", "source/vendor.js", "test/a.js"]);
    expect([required(doc, "#repository").textContent, required(doc, "#total-score").textContent]).toEqual(["chalk", "39"]);
    expect(required(doc, "#source-banner").dataset["source"]).toBe("project");
    expect(required(doc, "#source-banner").textContent).toBe("Projet audité chalk : exorcismes actifs dans son propre dépôt Git.");
    const button = cards(doc)[0]?.querySelector("button");
    expect(button?.disabled).toBe(false);
    await choose(INTERNAL_ID);
    expect(cards(doc).map((c) => c.dataset["path"])).toEqual(["src/cursed.ts", "lib/ok.ts"]);
    expect(required(doc, "#source-banner").dataset["source"]).toBe("daemon");
  });

  it("names the project the daemon really serves when it is not the internal one", async () => {
    await boot(doc, { fetchImpl: backend({ daemon: { ...LIVE, repository: "Ledger-hub-web" }, registry: REGISTRY }).fetchImpl });
    expect(options()[0]).toBe("Ledger-hub-web (démon en direct)");
    expect(required(doc, "#repository").textContent).toBe("Ledger-hub-web");
  });

  it("rebuilds the 3D crypt with the selected project", async () => {
    const mounted: string[] = [];
    const loadCrypt: CryptLoader = () =>
      Promise.resolve({ ...cryptModule, mountCrypt: (container, opts) => (mounted.push(opts.state.repository), cryptModule.mountCrypt(container, opts)) });
    const renderer = fakeRenderer();
    const { view } = await boot(doc, { fetchImpl: backend({ daemon: LIVE, registry: REGISTRY }).fetchImpl }, { loadCrypt, crypt: { rendererFactory: () => renderer, reducedMotion: true, ...manualFrames() } });
    required(doc, "#view-toggle").click();
    await view.settled();
    await choose("chalk");
    await view.settled();
    expect(mounted).toEqual(["necro-code-tomb", "chalk"]);
    expect(required(doc, "#crypt-3d-mount").querySelector(".crypt-weather")?.textContent).toContain("Purification 0/2");
  });
});

describe("exhumation modal", () => {
  const dialog = (): HTMLElement => required(doc, "#exhume-dialog");
  const submit = async (source: string): Promise<void> => {
    (required(doc, "#exhume-source") as HTMLInputElement).value = source;
    required(doc, "#exhume-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await flush();
    await flush();
  };

  it("audits through the daemon, then selects and shows the new project", async () => {
    const api = backend({ daemon: LIVE, registry: REGISTRY, audit: () => jsonResponse(201, { project: entry("ledger-hub-web", "Ledger-hub-web", 80), state: LEDGER }) });
    await boot(doc, { fetchImpl: api.fetchImpl });
    required(doc, "#exhume-open").click();
    expect(dialog().hidden).toBe(false);
    await submit("  https://github.com/me/Ledger-hub-web.git ");
    expect(api.audits).toEqual([JSON.stringify({ source: "https://github.com/me/Ledger-hub-web.git" })]);
    expect([dialog().hidden, picker().value]).toEqual([true, "ledger-hub-web"]);
    expect(options()).toContain("Ledger-hub-web · 80/100");
    expect(cards(doc).map((c) => c.dataset["path"])).toEqual(["app/page.tsx"]);
  });

  it("keeps the cemetery intact and explains a failure", async () => {
    const api = backend({ daemon: LIVE, audit: () => jsonResponse(502, { code: "CLONE_FAILED", message: "git clone failed: repository not found" }) });
    await boot(doc, { fetchImpl: api.fetchImpl });
    setLanguage("en");
    required(doc, "#exhume-open").click();
    await submit("https://github.com/me/ghost.git");
    expect(required(doc, "#exhume-status").textContent).toBe("Dark magic failed: git clone failed: repository not found. The cemetery remains intact.");
    expect([dialog().hidden, cards(doc).length]).toEqual([false, 2]);
  });

  it("is disabled while the daemon is offline", async () => {
    await boot(doc, { fetchImpl: fakeBackend({ fallback: LIVE }).fetchImpl });
    expect((required(doc, "#exhume-open") as HTMLButtonElement).disabled).toBe(true);
  });
});
