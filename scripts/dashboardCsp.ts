/**
 * Content-Security-Policy of the 2D/3D dashboard, derived from public/index.html.
 * The inline import map (which maps the bare specifier "three" to the local
 * /vendor/three/ route) is authorised by its SHA-256 hash, never by 'unsafe-inline'.
 * Only Node built-ins are imported so it runs with --experimental-strip-types.
 */
import { createHash } from "node:crypto";

const IMPORT_MAP = /<script\s+type=["']importmap["']\s*>([\s\S]*?)<\/script>/gi;
const META_CSP = /<meta\s+http-equiv=["']Content-Security-Policy["']\s+content=(?:"([^"]*)"|'([^']*)')/i;

/** CSP source expression of an inline script, as browsers compute it (exact text). */
export function scriptHash(content: string): string {
  return `'sha256-${createHash("sha256").update(content, "utf8").digest("base64")}'`;
}

/** Hash source expressions of every inline import map of `html`. */
export function importMapHashes(html: string): string[] {
  return [...html.matchAll(IMPORT_MAP)].map((match) => scriptHash(match[1] ?? ""));
}

/** Policy sent as an HTTP header: the meta policy plus what only a header can express. */
export function buildCsp(html: string): string {
  const scriptSources = ["'self'", ...importMapHashes(html)].join(" ");
  return [
    "default-src 'none'",
    `script-src ${scriptSources}`,
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self' http://127.0.0.1:3030",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** The policy declared by the `<meta http-equiv="Content-Security-Policy">` tag, if any. */
export function metaCsp(html: string): string | null {
  const match = META_CSP.exec(html);
  return match === null ? null : (match[1] ?? match[2] ?? null);
}
