import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { ScanError, scanRepository } from "../engine/scan.js";
import { writeState } from "../engine/stateExporter.js";
import { loadState, type AppContext } from "./context.js";
import { exorcise } from "./exorcise.js";
import { HttpError, readJsonBody, sendJson } from "./http.js";
import { INSTALL_ROOT, SOURCE_MAX_LENGTH, runAudit } from "./audit.js";
import { exorciseProject } from "./projectExorcise.js";
import { removeProject } from "./projectRegistry.js";
import { parseAuditRequest, parseExorciseRequest, parseProjectExorciseRequest, parseRemoveProjectRequest, parseScanRequest } from "./validation.js";

/** `cors` holds the CORS headers of a verified local Origin (empty without Origin). */
export type Handler = (
  ctx: AppContext,
  req: IncomingMessage,
  res: ServerResponse,
  cors: Readonly<Record<string, string>>,
) => Promise<void>;

/** GET /state: the last necro-state.json, without recomputation. */
const getState: Handler = async (ctx, _req, res, cors) => {
  const state = await loadState(ctx.stateFile);
  if (state === null) {
    throw new HttpError(404, "STATE_NOT_FOUND", "No necro-state.json found. Run POST /scan first.");
  }
  sendJson(res, 200, state, cors);
};

/** POST /scan: recompute the Haunt Score and rewrite necro-state.json. */
const postScan: Handler = async (ctx, req, res, cors) => {
  const asOfEpoch = parseScanRequest(await readJsonBody(req, false));
  const state = await ctx.lock.run("SCAN_CONFLICT", async () => {
    try {
      const scanned = await scanRepository(ctx.repoRoot, asOfEpoch);
      await writeState(ctx.stateFile, scanned);
      return scanned;
    } catch (error) {
      if (error instanceof ScanError) throw new HttpError(409, "SCAN_CONFLICT", error.message);
      throw error;
    }
  });
  sendJson(res, 200, state, cors);
};

/** POST /exorcise: create the local exorcism branch for one scanned file. */
const postExorcise: Handler = async (ctx, req, res, cors) => {
  const filePath = parseExorciseRequest(await readJsonBody(req, true));
  const result = await ctx.lock.run("OPERATION_IN_PROGRESS", () => exorcise(ctx, filePath));
  sendJson(res, 201, result, cors);
};

/** POST /api/audit: exhume a Git repository or a local folder and inter it in the Crypt registry. */
const postAudit: Handler = async (ctx, req, res, cors) => {
  const source = parseAuditRequest(await readJsonBody(req, true), SOURCE_MAX_LENGTH);
  const result = await ctx.lock.run("OPERATION_IN_PROGRESS", () => runAudit(ctx.auditRoot ?? INSTALL_ROOT, source));
  sendJson(res, 201, result, cors);
};

/** POST /api/projects/remove: disinter an audited project (never the internal sanctum). */
const postRemoveProject: Handler = async (ctx, req, res, cors) => {
  const id = parseRemoveProjectRequest(await readJsonBody(req, true));
  const projects = await ctx.lock.run("OPERATION_IN_PROGRESS", () => removeProject(join(ctx.auditRoot ?? INSTALL_ROOT, "public"), id));
  sendJson(res, 200, projects, cors);
};

/** POST /api/exorcisms/run: the ritual on any registry project, inside that project's repository. */
const postProjectExorcise: Handler = async (ctx, req, res, cors) => {
  const { projectId, filePath } = parseProjectExorciseRequest(await readJsonBody(req, true));
  const result = await ctx.lock.run("OPERATION_IN_PROGRESS", () => exorciseProject(ctx, ctx.auditRoot ?? INSTALL_ROOT, projectId, filePath));
  sendJson(res, 201, result, cors);
};

export const ROUTES: ReadonlyMap<string, ReadonlyMap<string, Handler>> = new Map([
  ["/state", new Map([["GET", getState]])],
  ["/scan", new Map([["POST", postScan]])],
  ["/exorcise", new Map([["POST", postExorcise]])],
  ["/api/audit", new Map([["POST", postAudit]])],
  ["/api/projects/remove", new Map([["POST", postRemoveProject]])],
  ["/api/exorcisms/run", new Map([["POST", postProjectExorcise]])],
]);
