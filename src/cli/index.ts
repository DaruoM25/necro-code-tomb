#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { join, resolve } from "node:path";
import { isNecroState } from "../engine/stateGuard.js";
import { INSTALL_ROOT } from "../server/audit.js";
import { interProject } from "../server/projectRegistry.js";
import { checkStaged, formatReport } from "../engine/gatekeeper.js";
import { scanRepository } from "../engine/scan.js";
import { writeState } from "../engine/stateExporter.js";

const DEFAULT_OUT = "public/necro-state.json";

const USAGE = `NecroCLI - offline Haunt Score engine

Usage:
  necro scan [path] [--out <file>] [--as-of <ISO date>]
  necro check-staged [path]

Commands:
  scan          Compute the Haunt Score and write necro-state.json
  check-staged  Audit staged changes; exit 0 = OK, 1 = blocked or gate error
  inter         Add a report to the Crypt registry: necro inter <report.json> [--name <project>] [--path <project dir>]

Options:
  --out    Output file (default: ${DEFAULT_OUT})
  --as-of  Reference date for file age (default: date of the HEAD commit)
  -h, --help
`;

class UsageError extends Error {}

/** Fail-closed: any internal failure of the gate blocks the commit (exit 1). */
async function runCheckStaged(target: string): Promise<number> {
  let report;
  try {
    report = await checkStaged(target);
  } catch (error) {
    throw new Error(`GATE_ERROR: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const text = formatReport(report);
  if (report.violations.length > 0) {
    process.stderr.write(text);
    return 1;
  }
  process.stdout.write(text);
  return 0;
}

/** Inters an audit report in the Crypt registry of this installation (public/data/). */
async function runInter(report: string | undefined, name: string | undefined, path: string | undefined): Promise<number> {
  if (report === undefined) throw new UsageError("inter needs the path of a necro-state.json report.");
  const state: unknown = JSON.parse(await readFile(report, "utf8"));
  if (!isNecroState(state)) throw new UsageError(`${report} is not a valid necro-state.json.`);
  // --path: the project's folder, so the Crypt can run exorcisms inside its own repository.
  const entry = await interProject(join(INSTALL_ROOT, "public"), name ?? state.repository, state, new Date(), path === undefined ? undefined : resolve(path));
  process.stdout.write(`${JSON.stringify(entry)}\n`);
  return 0;
}

const isParseArgsError = (error: unknown): boolean =>
  error instanceof Error && "code" in error && typeof error.code === "string" && error.code.startsWith("ERR_PARSE_ARGS_");

function parseAsOf(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const millis = Date.parse(value);
  if (Number.isNaN(millis)) throw new UsageError(`Invalid --as-of date: ${value}`);
  return Math.floor(millis / 1000);
}

async function run(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      out: { type: "string", default: DEFAULT_OUT },
      "as-of": { type: "string" },
      name: { type: "string" },
      path: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [command, target = "."] = positionals;
  if (values.help || command === undefined) {
    process.stdout.write(USAGE);
    return values.help ? 0 : 2;
  }
  if (command === "check-staged") return runCheckStaged(target);
  if (command === "inter") return runInter(positionals[1], values.name, values.path);
  if (command !== "scan") throw new UsageError(`Unknown command: ${command}`);

  const state = await scanRepository(target, parseAsOf(values["as-of"]));
  const out = resolve(values.out);
  await writeState(out, state);
  const worst = [...state.files].sort((a, b) => b.score - a.score).slice(0, 5);
  process.stdout.write(
    `Haunt Score: ${state.totalScore}/100 (${state.summary.fileCount} files, ` +
      `${state.summary.untestedCount} untested)\nWritten to ${out}\n`,
  );
  for (const file of worst) process.stdout.write(`  ${String(file.score).padStart(3)}  ${file.path}\n`);
  return 0;
}

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`necro: ${message}\n`);
    process.exitCode = error instanceof UsageError || isParseArgsError(error) ? 2 : 1;
  },
);
