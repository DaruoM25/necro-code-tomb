import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DAEMON_URL, FALLBACK_URL, loadState, postExorcise, type FetchLike } from "../../public/js/api.js";
import { setLanguage, translate } from "../../public/js/i18n.js";

const STATE: unknown = JSON.parse(readFileSync("public/necro-state.json", "utf8"));
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

interface Call {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

/** Fake fetch answering from a routing table; records every call. */
function fakeFetch(routes: Readonly<Record<string, () => Promise<Response>>>): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = (url, init) => {
    calls.push({ url, init });
    const route = routes[url];
    return route === undefined ? Promise.reject(new TypeError("Failed to fetch")) : route();
  };
  return { fetchImpl, calls };
}

/** Never answers; rejects with AbortError once the caller aborts. */
const hanging = (signal: AbortSignal | null | undefined): Promise<Response> =>
  new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));

describe("loadState", () => {
  it("uses the daemon when GET /state answers a valid state", async () => {
    const { fetchImpl, calls } = fakeFetch({ [`${DAEMON_URL}/state`]: () => Promise.resolve(json(200, STATE)) });
    expect(await loadState({ fetchImpl })).toEqual({ source: "daemon", state: STATE });
    expect(calls.map((c) => [c.url, c.init?.method])).toEqual([[`${DAEMON_URL}/state`, "GET"]]);
  });

  it.each([
    ["the daemon is down", () => Promise.reject(new TypeError("Failed to fetch")), "démon injoignable (Failed to fetch)"],
    ["the daemon has no state yet (404)", () => Promise.resolve(json(404, { code: "STATE_NOT_FOUND", message: "x" })), "le démon n'a pas encore d'état (lancez un scan)"],
    ["the daemon answers an invalid payload", () => Promise.resolve(json(200, { totally: "wrong" })), "réponse inattendue du démon (HTTP 200)"],
    ["the daemon answers 500 with HTML", () => Promise.resolve(new Response("<h1>oops</h1>", { status: 500 })), "réponse inattendue du démon (HTTP 500)"],
  ])("falls back to necro-state.json when %s", async (_name, daemon, reason) => {
    const { fetchImpl, calls } = fakeFetch({ [`${DAEMON_URL}/state`]: daemon, [FALLBACK_URL]: () => Promise.resolve(json(200, STATE)) });
    const loaded = await loadState({ fetchImpl });
    if (loaded.source !== "fallback") throw new Error("expected the fallback");
    expect({ ...loaded, reason: translate(loaded.reason) }).toEqual({ source: "fallback", state: STATE, reason });
    expect(calls.map((c) => c.url)).toEqual([`${DAEMON_URL}/state`, FALLBACK_URL]);
  });

  it("falls back when the daemon does not answer within the timeout, with a re-translatable reason", async () => {
    const fetchImpl: FetchLike = (url, init) => (url === FALLBACK_URL ? Promise.resolve(json(200, STATE)) : hanging(init?.signal));
    const loaded = await loadState({ fetchImpl, timeoutMs: 20 });
    if (loaded.source !== "fallback") throw new Error("expected the fallback");
    expect(translate(loaded.reason)).toBe("démon injoignable (délai dépassé)");
    setLanguage("en");
    try {
      expect(translate(loaded.reason)).toBe("daemon unreachable (timed out)");
    } finally {
      setLanguage("fr");
    }
  });

  it("fails with an explicit message when both sources are unusable", async () => {
    const invalid = fakeFetch({ [FALLBACK_URL]: () => Promise.resolve(json(404, {})) });
    await expect(loadState({ fetchImpl: invalid.fetchImpl })).rejects.toThrow(
      "Aucune donnée disponible : démon injoignable (Failed to fetch), et necro-state.json est absent ou invalide (HTTP 404).",
    );
    const unreachable = fakeFetch({});
    await expect(loadState({ fetchImpl: unreachable.fetchImpl })).rejects.toThrow("necro-state.json est illisible (Failed to fetch)");
  });

  it("honours custom daemon and fallback URLs", async () => {
    const { fetchImpl, calls } = fakeFetch({ "http://x/state": () => Promise.reject(new Error("down")), "/s.json": () => Promise.resolve(json(200, STATE)) });
    await loadState({ fetchImpl, daemonUrl: "http://x", fallbackUrl: "/s.json" });
    expect(calls.map((c) => c.url)).toEqual(["http://x/state", "/s.json"]);
  });
});

describe("postExorcise", () => {
  const url = `${DAEMON_URL}/exorcise`;
  const created = { filePath: "src/a.ts", branch: "exorcism/src-a-ts", specDir: ".kiro/specs/src-a-ts" };

  it("sends a JSON POST and returns the created branch on 201", async () => {
    const { fetchImpl, calls } = fakeFetch({ [url]: () => Promise.resolve(json(201, created)) });
    expect(await postExorcise("src/a.ts", { fetchImpl })).toEqual({ ok: true, ...created });
    expect(calls[0]?.init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" }, body: '{"filePath":"src/a.ts"}' });
  });

  it("returns the contract error code and message (409, 400, 404)", async () => {
    for (const [status, code] of [[409, "DIRTY_WORKING_TREE"], [400, "INVALID_REQUEST"], [404, "FILE_NOT_FOUND"]] as const) {
      const { fetchImpl } = fakeFetch({ [url]: () => Promise.resolve(json(status, { code, message: `m${status}` })) });
      expect(await postExorcise("src/a.ts", { fetchImpl })).toEqual({ ok: false, code, message: `m${status}` });
    }
  });

  it("maps unexpected answers and network failures to explicit errors", async () => {
    const weird = fakeFetch({ [url]: () => Promise.resolve(new Response("nope", { status: 502 })) });
    expect(await postExorcise("a.ts", { fetchImpl: weird.fetchImpl })).toEqual({ ok: false, code: "HTTP_502", message: "Réponse inattendue du démon." });
    const malformed = fakeFetch({ [url]: () => Promise.resolve(json(201, { branch: 42 })) });
    expect(await postExorcise("a.ts", { fetchImpl: malformed.fetchImpl })).toMatchObject({ ok: false, code: "HTTP_201" });
    const down = fakeFetch({});
    expect(await postExorcise("a.ts", { fetchImpl: down.fetchImpl })).toEqual({ ok: false, code: "NETWORK_ERROR", message: "Démon injoignable (Failed to fetch)." });
    const slow: FetchLike = (_u, init) => hanging(init?.signal);
    expect(await postExorcise("a.ts", { fetchImpl: slow, timeoutMs: 20 })).toMatchObject({ code: "NETWORK_ERROR", message: "Démon injoignable (délai dépassé)." });
  });
});
