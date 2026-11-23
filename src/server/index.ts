#!/usr/bin/env node
import { parseArgs } from "node:util";
import { DEFAULT_PORT, DEFAULT_STATE_FILE, HOST, startServer } from "./server.js";

const USAGE = `NecroSpec local RPC server (listens on ${HOST} only)

Usage:
  necro-server [--repo <path>] [--state <file>] [--port <number>]

Options:
  --repo   Repository to scan and exorcise (default: current directory)
  --state  necro-state.json location (default: ${DEFAULT_STATE_FILE})
  --port   TCP port (default: ${DEFAULT_PORT})
  -h, --help
`;

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid --port: ${value}`);
  }
  return port;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      repo: { type: "string", default: process.cwd() },
      state: { type: "string", default: DEFAULT_STATE_FILE },
      port: { type: "string", default: String(DEFAULT_PORT) },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    process.stdout.write(USAGE);
    return;
  }
  const running = await startServer({
    repoRoot: values.repo,
    stateFile: values.state,
    port: parsePort(values.port),
  });
  process.stdout.write(`necro-server listening on http://${HOST}:${running.port}\n`);
  const stop = (): void => {
    void running.close().then(() => process.exit(0));
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((error: unknown) => {
  process.stderr.write(`necro-server: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
