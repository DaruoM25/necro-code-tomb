// Network access of the dashboard: the local daemon first, the static snapshot as fallback.
import { translate } from "./i18n.js";
import { isTombState } from "./model.js";

/** @typedef {import("./model.js").TombState} TombState */
/** @typedef {import("./i18n.js").Message} Message */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} FetchLike */

export const DAEMON_URL = "http://127.0.0.1:3030";
export const FALLBACK_URL = "./necro-state.json";
export const STATE_TIMEOUT_MS = 3000;
export const EXORCISE_TIMEOUT_MS = 20000;

/**
 * @typedef {object} ApiOptions
 * @property {FetchLike} [fetchImpl]
 * @property {string} [daemonUrl]
 * @property {string} [fallbackUrl]
 * @property {number} [timeoutMs]
 */

/**
 * @typedef {{ source: "daemon", state: TombState } | { source: "fallback", state: TombState, reason: Message }} LoadedState
 */

/**
 * What the dashboard shows: the live project, or an audited project of the Crypt registry (read-only).
 * @typedef {LoadedState | { source: "project", state: TombState, project: import("./projects.js").ProjectEntry }} ShownState
 */

/**
 * @typedef {{ ok: true, filePath: string, branch: string, specDir: string } | { ok: false, code: string, message: string }} ExorciseOutcome
 */

/** @returns {FetchLike} */
export const defaultFetch = () => (input, init) => fetch(input, init);

/**
 * fetch() aborted after `timeoutMs`; the body is parsed as JSON (undefined if not JSON).
 * @param {FetchLike} fetchImpl
 * @param {string} url
 * @param {RequestInit} init
 * @param {number} timeoutMs
 * @returns {Promise<{ status: number, body: unknown }>}
 */
export async function requestJson(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await response.text();
    /** @type {unknown} */
    let body;
    try {
      body = text === "" ? undefined : JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {unknown} error
 * @returns {string | Message} a translatable timeout, or the raw technical error text
 */
export const describeError = (error) =>
  error instanceof Error && error.name === "AbortError" ? { key: "reason.timeout" } : error instanceof Error ? error.message : String(error);

/** Raised when neither the daemon nor necro-state.json can provide a state. */
export class NoDataError extends Error {
  /** @param {Message} detail translatable explanation shown in the banner */
  constructor(detail) {
    super(translate(detail));
    this.name = "NoDataError";
    this.detail = detail;
  }
}

/**
 * Loads the state from `GET /state`; falls back to the static snapshot when the
 * daemon is down, slow, has no state yet (404) or returns an invalid payload.
 * @param {ApiOptions} [options]
 * @returns {Promise<LoadedState>}
 */
export async function loadState(options = {}) {
  const fetchImpl = options.fetchImpl ?? defaultFetch();
  const timeoutMs = options.timeoutMs ?? STATE_TIMEOUT_MS;
  /** @type {Message} */
  let reason;
  try {
    const { status, body } = await requestJson(fetchImpl, `${options.daemonUrl ?? DAEMON_URL}/state`, { method: "GET" }, timeoutMs);
    if (status === 200 && isTombState(body)) return { source: "daemon", state: body };
    reason = status === 404 ? { key: "reason.empty" } : { key: "reason.unexpected", params: { status } };
  } catch (error) {
    reason = { key: "reason.unreachable", params: { detail: describeError(error) } };
  }
  /** @type {Message} */
  let fallbackProblem;
  try {
    const { status, body } = await requestJson(fetchImpl, options.fallbackUrl ?? FALLBACK_URL, { method: "GET" }, timeoutMs);
    if (status === 200 && isTombState(body)) return { source: "fallback", state: body, reason };
    fallbackProblem = { key: "problem.missing", params: { status } };
  } catch (error) {
    fallbackProblem = { key: "problem.unreadable", params: { detail: describeError(error) } };
  }
  throw new NoDataError({ key: "fatal.noData", params: { reason, problem: fallbackProblem } });
}

/**
 * @param {unknown} body
 * @returns {body is { filePath: string, branch: string, specDir: string }}
 */
function isExorciseResult(body) {
  if (typeof body !== "object" || body === null) return false;
  const record = /** @type {Record<string, unknown>} */ (body);
  return typeof record["filePath"] === "string" && typeof record["branch"] === "string" && typeof record["specDir"] === "string";
}

/**
 * @param {unknown} body
 * @param {number} status
 * @returns {{ code: string, message: string }}
 */
export function errorOf(body, status) {
  const record = typeof body === "object" && body !== null ? /** @type {Record<string, unknown>} */ (body) : {};
  const code = typeof record["code"] === "string" ? record["code"] : `HTTP_${status}`;
  // A daemon started before an upgrade does not know the newer routes: say how to fix it.
  if (code === "ROUTE_NOT_FOUND") return { code, message: translate({ key: "daemon.outdated" }) };
  const message = typeof record["message"] === "string" ? record["message"] : "Réponse inattendue du démon.";
  return { code, message };
}

/**
 * Triggers the exorcism ritual (`POST /exorcise`). Never throws: failures are returned.
 * @param {string} filePath
 * @param {ApiOptions} [options]
 * @returns {Promise<ExorciseOutcome>}
 */
export async function postExorcise(filePath, options = {}) {
  const fetchImpl = options.fetchImpl ?? defaultFetch();
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filePath }) };
  try {
    const { status, body } = await requestJson(fetchImpl, `${options.daemonUrl ?? DAEMON_URL}/exorcise`, init, options.timeoutMs ?? EXORCISE_TIMEOUT_MS);
    if (status === 201 && isExorciseResult(body)) return { ok: true, ...body };
    return { ok: false, ...errorOf(body, status) };
  } catch (error) {
    const detail = describeError(error);
    return { ok: false, code: "NETWORK_ERROR", message: translate({ key: "exorcise.unreachable", params: { detail } }) };
  }
}
