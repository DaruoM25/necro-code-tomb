import { readFileSync } from "node:fs";
import type { FetchLike } from "../../public/js/api.js";

const INDEX_HTML = readFileSync("public/index.html", "utf8");

const BODY = /<body[^>]*>([\s\S]*)<\/body>/i.exec(INDEX_HTML)?.[1];
if (BODY === undefined) throw new Error("public/index.html has no <body>");

/**
 * Loads the real <body> of public/index.html into the happy-dom document. Only the
 * body is injected: the <head> stylesheet and module script must not be fetched.
 */
export function mountDashboard(): Document {
  document.body.innerHTML = BODY ?? "";
  return document;
}

export const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const stele = (path: string, score: number, extra: Record<string, unknown> = {}) => ({
  path,
  score,
  daysInactive: 120,
  maxCC: 12,
  hasTest: false,
  ...extra,
});

export function stateWith(files: ReadonlyArray<ReturnType<typeof stele>>, totalScore = 60) {
  return {
    schemaVersion: "1.0.0",
    asOf: "2026-06-01T00:00:00.000Z",
    repository: "haunted-repo",
    totalScore,
    summary: { fileCount: files.length, totalLines: 100, untestedCount: files.filter((f) => !f.hasTest).length, maxScore: 90 },
    files,
  };
}

export interface FakeBackend {
  /** Answer of GET /state; undefined means the daemon is down. */
  readonly daemon?: unknown;
  /** Content of ./necro-state.json; undefined means it is missing. */
  readonly fallback?: unknown;
  readonly exorcise?: (body: string) => Response;
}

/** fetch double for the dashboard; records every POST /exorcise body. */
export function fakeBackend(backend: FakeBackend): { fetchImpl: FetchLike; posted: string[] } {
  const posted: string[] = [];
  const down = (): Promise<Response> => Promise.reject(new TypeError("Failed to fetch"));
  const fetchImpl: FetchLike = (url, init) => {
    if (url.endsWith("/state")) return backend.daemon === undefined ? down() : Promise.resolve(jsonResponse(200, backend.daemon));
    if (url.endsWith("necro-state.json")) return backend.fallback === undefined ? Promise.resolve(jsonResponse(404, {})) : Promise.resolve(jsonResponse(200, backend.fallback));
    if (url.endsWith("/exorcise") && backend.exorcise !== undefined) {
      const body = typeof init?.body === "string" ? init.body : "";
      posted.push(body);
      return Promise.resolve(backend.exorcise(body));
    }
    return down();
  };
  return { fetchImpl, posted };
}

/** Lets pending promise callbacks (fetch, rendering) run. */
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export const cards = (doc: Document): HTMLElement[] => [...doc.querySelectorAll<HTMLElement>("#tomb-grid article.stele")];
