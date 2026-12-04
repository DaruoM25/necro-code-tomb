import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { OperationLock, type AppContext } from "./context.js";
import { HttpError, isLocalHost, isLocalOrigin, sendJson } from "./http.js";
import { ROUTES } from "./routes.js";

/** The server only ever listens on the loopback interface. */
export const HOST = "127.0.0.1";
export const DEFAULT_PORT = 3030;
export const DEFAULT_STATE_FILE = "public/necro-state.json";

export interface ServerOptions {
  readonly repoRoot: string;
  readonly stateFile?: string;
  /** Root holding public/ and audited-repos/ for POST /api/audit (tests use a temp dir). */
  readonly auditRoot?: string;
  /** 0 asks the OS for a free port (used by tests). */
  readonly port?: number;
  readonly onError?: (error: unknown) => void;
}

export interface RunningServer {
  readonly server: Server;
  readonly port: number;
  close(): Promise<void>;
}

function corsHeaders(origin: string | undefined): Record<string, string> {
  if (origin === undefined) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

async function dispatch(
  ctx: AppContext,
  req: IncomingMessage,
  res: ServerResponse,
  cors: Record<string, string>,
): Promise<void> {
  const pathname = new URL(req.url ?? "/", `http://${HOST}`).pathname;
  const methods = ROUTES.get(pathname);
  const method = req.method ?? "GET";
  if (method === "OPTIONS") {
    // Preflights always succeed for local origins, even on an unknown path: the browser then
    // sends the real request and the dashboard can read its explicit 404 ROUTE_NOT_FOUND
    // (e.g. a daemon started before an upgrade) instead of an opaque network error.
    res.writeHead(204, { Allow: [...(methods?.keys() ?? []), "OPTIONS"].join(", "), ...cors });
    res.end();
    return;
  }
  if (methods === undefined) throw new HttpError(404, "ROUTE_NOT_FOUND", `No route for ${pathname}.`);
  const handler = methods.get(method);
  if (handler === undefined) {
    throw new HttpError(405, "METHOD_NOT_ALLOWED", `${method} is not allowed on ${pathname}.`);
  }
  await handler(ctx, req, res, cors);
}

function createHandler(ctx: AppContext, onError: (error: unknown) => void) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    const origin = req.headers.origin;
    void (async () => {
      try {
        if (!isLocalHost(req.headers.host)) {
          throw new HttpError(403, "FORBIDDEN_HOST", "Only localhost, 127.0.0.1 and [::1] are accepted.");
        }
        if (origin !== undefined && !isLocalOrigin(origin)) {
          throw new HttpError(403, "FORBIDDEN_ORIGIN", "Cross-origin requests are limited to local origins.");
        }
        await dispatch(ctx, req, res, corsHeaders(origin));
      } catch (error) {
        if (res.headersSent) return;
        if (error instanceof HttpError) {
          // Rejected hosts and origins never get CORS headers; other refusals (e.g. the
          // protected sanctum) must stay readable by the local dashboard.
          const rejected = error.code === "FORBIDDEN_HOST" || error.code === "FORBIDDEN_ORIGIN";
          const cors = rejected ? {} : corsHeaders(origin);
          sendJson(res, error.status, { code: error.code, message: error.message }, cors);
          return;
        }
        onError(error);
        sendJson(res, 500, { code: "INTERNAL_ERROR", message: "Unexpected error." }, corsHeaders(origin));
      }
    })();
  };
}

/** Starts the local RPC server on 127.0.0.1 and resolves once it is listening. */
export function startServer(options: ServerOptions): Promise<RunningServer> {
  const repoRoot = resolve(options.repoRoot);
  const ctx: AppContext = {
    repoRoot,
    stateFile: resolve(repoRoot, options.stateFile ?? join(DEFAULT_STATE_FILE)),
    lock: new OperationLock(),
    ...(options.auditRoot === undefined ? {} : { auditRoot: resolve(options.auditRoot) }),
  };
  const server = createServer(createHandler(ctx, options.onError ?? ((error) => console.error(error))));
  return new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen({ host: HOST, port: options.port ?? DEFAULT_PORT, exclusive: true }, () => {
      server.off("error", reject);
      const { port } = server.address() as AddressInfo;
      resolvePromise({
        server,
        port,
        close: () =>
          new Promise<void>((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
            server.closeAllConnections();
          }),
      });
    });
  });
}
