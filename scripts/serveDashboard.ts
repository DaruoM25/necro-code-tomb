/**
 * Read-only static server for the 2D fallback dashboard (`npm run ui`).
 * Listens on 127.0.0.1 only, serves GET/HEAD from `public/`, refuses any path
 * that leaves the root (including through symbolic links) and non-local Host
 * headers. Only Node built-ins are imported so it runs with --experimental-strip-types.
 */
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

export const UI_HOST = "127.0.0.1";
export const UI_DEFAULT_PORT = 5173;

export const MIME_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/** Mirrors the meta CSP of index.html and adds what only a header can express. */
export const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
  "connect-src 'self' http://127.0.0.1:3030; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface DashboardServer {
  readonly server: Server;
  readonly port: number;
  close(): Promise<void>;
}

export interface DashboardOptions {
  readonly root: string;
  /** 0 asks the OS for a free port (tests). */
  readonly port?: number;
}

export function isLocalHostHeader(host: string | undefined): boolean {
  if (host === undefined || host === "") return false;
  try {
    return LOCAL_HOSTNAMES.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/**
 * Maps a request URL to a path inside `root`, or null when it must be refused:
 * bad encoding, NUL byte, backslash, `..` or dot-file segment.
 */
export function resolveRequestPath(root: string, url: string): string | null {
  // Inspect the raw path: the WHATWG URL parser would silently normalise `..`.
  const rawPath = url.split(/[?#]/)[0] ?? "";
  if (!rawPath.startsWith("/")) return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (pathname.includes("\0") || pathname.includes("\\")) return null;
  const segments = pathname.split("/").filter((segment) => segment !== "");
  if (segments.some((segment) => segment.startsWith("."))) return null;
  const target = resolve(root, ...(segments.length === 0 ? ["index.html"] : segments));
  const rel = relative(root, target);
  return rel === "" || rel.startsWith("..") || isAbsolute(rel) ? null : target;
}

function send(res: ServerResponse, status: number, body: string | Buffer, type: string, head: boolean): void {
  res.writeHead(status, {
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": CSP,
  });
  res.end(head ? undefined : body);
}

const text = (res: ServerResponse, status: number, message: string, head: boolean): void =>
  send(res, status, `${message}\n`, "text/plain; charset=utf-8", head);

/** Real path of an existing regular file inside `realRoot`, or null. */
async function servableFile(realRoot: string, candidate: string): Promise<string | null> {
  try {
    const real = await realpath(candidate);
    const inside = real === realRoot || real.startsWith(realRoot + sep);
    return inside && (await stat(real)).isFile() ? real : null;
  } catch {
    return null;
  }
}

async function handle(realRoot: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? "GET";
  const head = method === "HEAD";
  if (!isLocalHostHeader(req.headers.host)) return text(res, 403, "Forbidden host", head);
  if (method !== "GET" && !head) {
    res.setHeader("Allow", "GET, HEAD");
    return text(res, 405, "Method not allowed", false);
  }
  const candidate = resolveRequestPath(realRoot, req.url ?? "/");
  const file = candidate === null ? null : await servableFile(realRoot, candidate);
  const type = file === null ? undefined : MIME_TYPES[extname(file).toLowerCase()];
  if (file === null || type === undefined) return text(res, 404, "Not found", head);
  send(res, 200, await readFile(file), type, head);
}

/** Starts the dashboard server on 127.0.0.1 and resolves once it is listening. */
export async function startDashboardServer(options: DashboardOptions): Promise<DashboardServer> {
  const realRoot = await realpath(resolve(options.root));
  const server = createServer((req, res) => {
    handle(realRoot, req, res).catch(() => {
      if (!res.headersSent) text(res, 500, "Internal error", false);
    });
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen({ host: UI_HOST, port: options.port ?? UI_DEFAULT_PORT, exclusive: true }, () => {
      server.off("error", fail);
      done();
    });
  });
  const { port } = server.address() as AddressInfo;
  return {
    server,
    port,
    close: () =>
      new Promise<void>((done, fail) => {
        server.close((error) => (error ? fail(error) : done()));
        server.closeAllConnections();
      }),
  };
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  const { values } = parseArgs({
    options: { port: { type: "string", default: String(UI_DEFAULT_PORT) }, root: { type: "string" } },
  });
  const port = Number(values.port);
  const root = values.root ?? join(fileURLToPath(new URL("..", import.meta.url)), "public");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    process.stderr.write(`necro-ui: invalid --port ${values.port}\n`);
    process.exitCode = 2;
  } else {
    const running = await startDashboardServer({ root, port });
    process.stdout.write(`necro-ui: dashboard on http://${UI_HOST}:${running.port} (serving ${root})\n`);
    const stop = (): void => void running.close().then(() => process.exit(0));
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  }
}
